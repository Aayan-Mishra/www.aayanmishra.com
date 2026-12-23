"""Downloads the language models' weights after the Space starts, one model at a time in the background, so
images work straight away. Each model can be used as soon as its own files are in."""

from __future__ import annotations

import json
import os
import threading
import time
import traceback
from pathlib import Path

from .registry import LLM

ROOT = Path(os.environ.get("LLM_DIR", str(Path.home() / "llm")))
# what a Transformers repo needs, besides its weights
SMALL_FILES = ["*.json", "*.jinja", "*.model", "*.txt", "*.tiktoken"]
HEADROOM_BYTES = 24 * 10**9  # memory left for OdysseyXL, Gradio and running a model
READ_CHUNK = 16 << 20
# After this long unused, a model's files may have dropped out of memory
STALE_SECONDS = 10 * 60


class Store:
    def __init__(self, models: dict[str, LLM], root: Path = ROOT):
        self.models = models
        self.root = root
        self._lock = threading.Lock()
        self._state = {i: {"stage": "waiting", "detail": ""} for i in models}
        self._used: dict[str, float] = {}

    # --- what callers see

    def state(self, model_id: str) -> dict:
        with self._lock:
            return dict(self._state[model_id])

    def ready(self, model_id: str) -> bool:
        return self.state(model_id)["stage"] == "ready"

    def path(self, model: LLM) -> Path:
        return self.root / f"{model.id}-{model.revision[:12]}"

    def _set(self, model_id: str, stage: str, detail: str = "") -> None:
        with self._lock:
            self._state[model_id] = {"stage": stage, "detail": detail}
        print(f"[llm] {model_id}: {stage} {detail}".rstrip(), flush=True)

    # --- fetching

    def start(self) -> None:
        threading.Thread(target=self.fetch_all, name="llm-download", daemon=True).start()

    def switch_off(self, why: str) -> None:
        for i in self.models:
            self._set(i, "off", why)

    def fetch_all(self) -> None:
        for model in self.models.values():
            try:
                self.fetch(model)
            except Exception as e:  # noqa: BLE001  (one model failing mustn't stop the rest)
                traceback.print_exc()
                self._set(model.id, "failed", type(e).__name__)

    def fetch(self, model: LLM) -> None:
        dest = self.path(model)
        done = dest / ".ready"
        if not done.exists():
            started = time.perf_counter()
            self._set(model.id, "downloading")
            if model.runtime == "llama.cpp":
                from huggingface_hub import hf_hub_download

                from .runtimes import llama_program

                llama_program()
                hf_hub_download(model.repo, model.file, revision=model.revision, local_dir=dest)
            else:
                self._fetch_repo(model, dest)
            done.touch()
            print(f"[llm] {model.id}: fetched in {time.perf_counter() - started:.0f}s", flush=True)
        self._set(model.id, "downloading", "reading it into memory")
        self.warm(model)
        self._set(model.id, "ready")

    def _fetch_repo(self, model: LLM, dest: Path) -> None:
        from huggingface_hub import list_repo_files, snapshot_download

        files = list_repo_files(model.repo, revision=model.revision)
        small = [*SMALL_FILES, *(["*.py"] if model.custom_code else [])]
        if any(f.endswith(".safetensors") for f in files):
            snapshot_download(model.repo, revision=model.revision, local_dir=dest, allow_patterns=[*small, "*.safetensors"],
                              ignore_patterns=["consolidated*"])  # Mistral's second copy of the same weights
        else:
            snapshot_download(model.repo, revision=model.revision, local_dir=dest, allow_patterns=small,
                              ignore_patterns=["*.bin.index.json"])
            self._fetch_as_safetensors(model, dest, sorted(f for f in files if f.endswith(".bin") and "/" not in f
                                                           and f.startswith("pytorch_model")))
        if missing := missing_weights(dest):
            raise FileNotFoundError(f"{model.repo} is missing weight files: {', '.join(missing)}")

    def _fetch_as_safetensors(self, model: LLM, dest: Path, shards: list[str]) -> None:
        """Older repos keep their weights as PyTorch .bin files, which are slow to load. They're rewritten as
        safetensors, one at a time, so the disk never holds two copies of the whole model."""
        import torch
        from huggingface_hub import hf_hub_download
        from safetensors.torch import save_file

        if not shards:
            raise FileNotFoundError(f"{model.repo} has no weights this can load")
        where: dict[str, str] = {}
        total = 0
        for n, shard in enumerate(shards, 1):
            self._set(model.id, "downloading", f"file {n} of {len(shards)}")
            source = Path(hf_hub_download(model.repo, shard, revision=model.revision, local_dir=dest))
            name = f"model-{n:05d}-of-{len(shards):05d}.safetensors"
            state = torch.load(source, map_location="cpu", weights_only=True, mmap=True)
            seen: set[int] = set()
            tensors = {}
            for key, tensor in state.items():
                tensor = tensor.contiguous()
                # safetensors won't store two names for the same memory (tied weights), so the second is copied
                if tensor.untyped_storage().data_ptr() in seen or tensor.numel() * tensor.element_size() != tensor.untyped_storage().nbytes():
                    tensor = tensor.clone()
                seen.add(tensor.untyped_storage().data_ptr())
                tensors[key] = tensor
                where[key] = name
                total += tensor.numel() * tensor.element_size()
            save_file(tensors, dest / name, metadata={"format": "pt"})
            del state, tensors
            source.unlink()
        (dest / "model.safetensors.index.json").write_text(json.dumps({"metadata": {"total_size": total}, "weight_map": where}))

    # --- keeping them quick to load

    def weights(self, model: LLM) -> list[Path]:
        dest = self.path(model)
        return [dest / model.file] if model.file else sorted(dest.glob("*.safetensors"))

    def warm(self, model: LLM) -> None:
        """Reads the weights through, so they're in the computer's memory: loading a model counts as GPU time, and
        from memory it takes seconds. Quick when they're there already."""
        used, self._used[model.id] = self._used.get(model.id), time.monotonic()
        if used is not None and self._used[model.id] - used < STALE_SECONDS:
            return
        files = self.weights(model)
        size = sum(f.stat().st_size for f in files)
        if size > memory_bytes() - HEADROOM_BYTES:
            print(f"[llm] {model.id}: {size / 1e9:.0f} GB, too big to keep in memory", flush=True)
            return
        started = time.perf_counter()
        for f in files:
            read_through(f)
        print(f"[llm] {model.id}: {size / 1e9:.0f} GB read into memory in {time.perf_counter() - started:.0f}s", flush=True)


def missing_weights(folder: Path) -> list[str]:
    """Weight files a repo's index names but that aren't there, as when an upload was cut short."""
    index = folder / "model.safetensors.index.json"
    if not index.exists():
        return []
    named = set(json.loads(index.read_text())["weight_map"].values())
    return sorted(n for n in named if not (folder / n).exists())


def memory_bytes() -> int:
    """The memory this Space may use: the machine's, or its container's limit when that's lower."""
    total = 0
    try:
        for line in Path("/proc/meminfo").read_text().splitlines():
            if line.startswith("MemTotal:"):
                total = int(line.split()[1]) * 1024
        limit = Path("/sys/fs/cgroup/memory.max").read_text().strip()
        if limit.isdigit():
            total = min(total, int(limit))
    except (OSError, ValueError, IndexError):
        pass
    return total


def read_through(path: Path) -> None:
    buf = memoryview(bytearray(READ_CHUNK))
    with open(path, "rb", buffering=0) as f:
        while f.readinto(buf):
            pass
