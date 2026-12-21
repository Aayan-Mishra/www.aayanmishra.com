"""The programs and model files Odyssey Pro runs on, fetched once per machine.

Everything runs from quantised GGUFs in two prebuilt CUDA programs: llama.cpp runs Qwen4 (planning and
checking) and stable-diffusion.cpp runs MiniMax H3 (images and video). Each step starts its program,
loads only the models that step needs, and stops it again, so the models never have to fit on the GPU
together. A step's GPU time includes reading its models, so `Warmer` reads them into memory beforehand,
on the CPU (see "Keeping the models in memory" below).
"""

from __future__ import annotations

import hashlib
import os
import queue
import re
import shutil
import subprocess
import tarfile
import tempfile
import threading
import time
import urllib.request
from dataclasses import dataclass
from pathlib import Path

from huggingface_hub import hf_hub_download

# Prebuilt CUDA builds, pinned with their published checksums. stable-diffusion.cpp's builds carry no
# CUDA runtime of their own, so it uses llama.cpp's.
RUNTIMES = {
    "llama": (
        "https://github.com/ggml-org/llama.cpp/releases/download/b13171/llama-b13171-bin-ubuntu-cuda-12.8-x64.tar.gz",
        "cf3216ad10c759152cefae78fd99ed06c3463a0fbe0ca90d03acf237cf666742",
    ),
    "cudart": (
        "https://github.com/ggml-org/llama.cpp/releases/download/b13171/cudart-llama-b13171-bin-ubuntu-cuda-12.8-x64.tar.gz",
        "ae71fc04fd352174d58f64280ffec8fef0b082e78abab54cf32b711581878699",
    ),
    # Unsloth's fork: it runs MiniMax-H3's video mode as well as H3-Image. "newer" covers sm_86 to sm_120.
    "sd": (
        "https://github.com/unslothai/stable-diffusion.cpp/releases/download/master-982-0518b34-u1cffa3d/"
        "sd-master-982-0518b34-u1cffa3d-linux-x64-cuda12-newer.tar.gz",
        "cd2d040ba40b913fdbfc6141ec799f1674742a616b48dcbdbfbbb72258314e05",
    ),
}
RUNTIME_DIR = Path(os.environ.get("ODYSSEY_RUNTIME_DIR", str(Path.home() / ".cache" / "odyssey-pro")))

# Model files on the Hugging Face Hub: (repository, file).
QWEN = ("unsloth/Qwen4-35B-A3B-GGUF", [
    # The second part is Qwen4's n-gram table ("engram"): llama.cpp reads it from disk as needed.
    "UD-Q2_K_XL/Qwen4-35B-A3B-UD-Q2_K_XL-00001-of-00002.gguf",
    "UD-Q2_K_XL/Qwen4-35B-A3B-UD-Q2_K_XL-00002-of-00002.gguf",
])
# Qwen4's vision projector, which lets it look at what was made.
QWEN_VISION = ("unsloth/Qwen4-35B-A3B-GGUF", "mmproj-BF16.gguf")
H3_IMAGE = ("unsloth/MiniMax-H3-Image-GGUF", "minimax_h3_image_pruned-UD-Q6_K_XL.gguf")
H3_IMAGE_VAE = ("MiniMaxAI/MiniMax-H3-Image", "vae/diffusion_pytorch_model.safetensors")
# H3's first-and-last-frame model: text alone, or text and a start frame (--init-img).
H3_VIDEO = ("unsloth/MiniMax-H3-GGUF", "minimax_h3_fl2va_pruned-Q6_K.gguf")
TEXT_ENCODER = ("unsloth/MiniMax-H3-GGUF", "qwen3vl_32b_minimax_h3-Q4_K_M.gguf")
VIDEO_VAE = ("unsloth/MiniMax-H3-GGUF", "vae/minimax_h3_video_vae_fp16.safetensors")
AUDIO_VAE = ("unsloth/MiniMax-H3-GGUF", "vae/minimax_h3_audio_vae_fp32.safetensors")


@dataclass(frozen=True)
class Runtime:
    """Where the programs and model files are on this machine."""

    llama_server: str
    sd_cli: str
    llama_libs: str
    sd_libs: str
    qwen: str
    qwen_vision: str
    h3_image: str
    h3_image_vae: str
    h3_video: str
    text_encoder: str
    video_vae: str
    audio_vae: str
    qwen_files: tuple[str, ...] = ()  # both parts of Qwen4's GGUF (`qwen` is the first)

    def picture_files(self) -> list[str]:
        """What planning, drawing and checking a picture read, in that order."""
        return [*(self.qwen_files or (self.qwen,)), self.h3_image, self.h3_image_vae, self.text_encoder, self.qwen_vision]

    def planning_files(self) -> list[str]:
        """What planning reads when it's shown a picture (a video that starts from one)."""
        return [*(self.qwen_files or (self.qwen,)), self.qwen_vision]

    def video_files(self) -> list[str]:
        """What filming reads, beyond the picture's files."""
        return [self.text_encoder, self.h3_video, self.video_vae, self.audio_vae]

    # Read when a program starts, inside the step that runs it: on ZeroGPU that's the environment that
    # can see the GPU. Separate environments, so neither program picks up the other's copy of ggml.
    def llama_env(self) -> dict:
        return program_env(self.llama_libs)

    def sd_env(self) -> dict:
        return program_env(self.sd_libs)


def setup() -> Runtime:
    """Fetches the programs and model files (from the cache when they're already there)."""
    llama_dir, cudart_dir, sd_dir = (fetch_runtime(name) for name in ("llama", "cudart", "sd"))
    qwen_files = tuple(hf_hub_download(QWEN[0], f) for f in QWEN[1])  # llama.cpp finds the second part beside the first
    return Runtime(
        llama_server=program(llama_dir, "llama-server"),
        sd_cli=program(sd_dir, "sd-cli"),
        llama_libs=library_path(llama_dir, cudart_dir),
        sd_libs=library_path(sd_dir, cudart_dir),
        qwen=qwen_files[0],
        qwen_vision=hf_hub_download(*QWEN_VISION),
        h3_image=hf_hub_download(*H3_IMAGE),
        h3_image_vae=hf_hub_download(*H3_IMAGE_VAE),
        h3_video=hf_hub_download(*H3_VIDEO),
        text_encoder=hf_hub_download(*TEXT_ENCODER),
        video_vae=hf_hub_download(*VIDEO_VAE),
        audio_vae=hf_hub_download(*AUDIO_VAE),
        qwen_files=qwen_files,
    )


def fetch_runtime(name: str) -> Path:
    """Downloads, checks and unpacks one prebuilt runtime, once per machine."""
    url, sha256 = RUNTIMES[name]
    dest = RUNTIME_DIR / name
    if (dest / ".ready").exists():
        return dest
    shutil.rmtree(dest, ignore_errors=True)
    dest.mkdir(parents=True)
    archive = RUNTIME_DIR / f"{name}.download"
    digest = hashlib.sha256()
    with urllib.request.urlopen(url, timeout=300) as res, open(archive, "wb") as f:
        while chunk := res.read(1 << 20):
            digest.update(chunk)
            f.write(chunk)
    if digest.hexdigest() != sha256:
        archive.unlink(missing_ok=True)
        raise RuntimeError(f"{name}: the download's checksum doesn't match, so it wasn't used")
    with tarfile.open(archive) as tar:
        tar.extractall(dest, filter="data")
    archive.unlink()
    (dest / ".ready").touch()
    return dest


def program(root: Path, name: str) -> str:
    path = next((p for p in root.rglob(name) if p.is_file()), None)
    if path is None:
        raise RuntimeError(f"{name} isn't in {root}")
    path.chmod(path.stat().st_mode | 0o111)
    return str(path)


def library_path(*roots: Path) -> str:
    """Where one program finds its shared libraries: its own first, then the CUDA runtime."""
    dirs = []
    for root in roots:
        for lib in sorted(root.rglob("*.so*")):
            if str(lib.parent) not in dirs:
                dirs.append(str(lib.parent))
    return ":".join(dirs)


def program_env(libraries: str) -> dict:
    return {**os.environ, "LD_LIBRARY_PATH": ":".join(filter(None, [libraries, os.environ.get("LD_LIBRARY_PATH")]))}


# stable-diffusion.cpp's own timings: "loading tensors completed, taking 6.10s (...)", "sampling completed,
# taking 41.20s", "decode_first_stage completed, taking 3.05s", "generate_image completed in 52.31s", ...
TIMING = re.compile(r"taking\s+[\d.]+\s*m?s|completed in\s+[\d.]+\s*m?s", re.I)


def run_program(cmd: list[str], env: dict, timeout: float, tag: str) -> None:
    """Runs one of the GPU programs and logs how long each of its stages took, what it said about the GPU,
    and how much was in memory beforehand; or why it failed."""
    memory = memory_note()
    started = time.perf_counter()
    with tempfile.TemporaryFile(mode="w+") as log:
        try:
            done = subprocess.run(cmd, env=env, stdout=log, stderr=subprocess.STDOUT, timeout=timeout)
        except subprocess.TimeoutExpired:
            log.seek(0)
            print(f"[{tag}] timed out after {timeout:.0f}s; last output:\n{log.read()[-3000:]}", flush=True)
            raise RuntimeError(f"{tag} ran out of time") from None
        log.seek(0)
        output = log.read()
    lines = output.splitlines()
    stages = [short(line) for line in lines if TIMING.search(line)][:14]
    gpu = [line for line in lines if re.search(r"cuda|device|vram|error", line, re.I)][:12]
    print(f"[{tag}] exit {done.returncode} in {time.perf_counter() - started:.1f}s (before it: {memory})\n  "
          + "\n  ".join(stages + gpu), flush=True)
    if done.returncode != 0:
        print(f"[{tag}] last output:\n{output[-3000:]}", flush=True)
        raise RuntimeError(f"{tag} failed")


def short(line: str) -> str:
    """A log line without stable-diffusion.cpp's "[INFO ] file.cpp:123  - " prefix."""
    return re.sub(r"^\[\w+\s*\]\s*[\w./-]+:\d+\s*-\s*", "", line.strip())[:200]


# --- Keeping the models in memory ----------------------------------------------------------------
#
# Each GPU step reads its models from disk, and that reading counts as GPU time. From memory it takes
# seconds; from disk, once they've dropped out of memory, much longer (planning took up to 74 s instead
# of 9, a picture up to 34 s instead of 18). So the files a job is going to need are read into memory
# ahead of time, on the CPU and outside any GPU step: when the Space starts, when a job starts, and again
# once a job turns out to be a video. A file that's already in memory reads in seconds. It changes
# nothing about what's made, only how long the GPU waits for its models. Only as much as fits is read,
# leaving room for the programs.

GB = 1e9
HEADROOM_BYTES = 16 * 10**9  # left over for the programs, Gradio and everything else
READ_CHUNK = 16 << 20


def memory_bytes() -> int:
    """How much memory the Space may use: the machine's, or its container's limit when that's lower. 0 if
    it can't be told."""
    total = 0
    try:
        with open("/proc/meminfo") as f:
            for line in f:
                if line.startswith("MemTotal:"):
                    total = int(line.split()[1]) * 1024
                    break
    except (OSError, ValueError, IndexError):
        return 0
    for path in ("/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"):
        try:
            value = Path(path).read_text().strip()
        except OSError:
            continue
        if value.isdigit() and 0 < int(value) < total:
            total = int(value)
        break
    return total


def memory_note() -> str:
    """How much of the Space's memory is in use and how much of that is cached files (mostly the models),
    for the log: "84 GB of files cached, 90 GB used of 104 GB". From the container's own counts: the
    machine's /proc/meminfo describes the whole host."""
    cgroup = Path("/sys/fs/cgroup")
    try:
        stat = dict(line.split() for line in (cgroup / "memory.stat").read_text().splitlines() if len(line.split()) == 2)
        used = int((cgroup / "memory.current").read_text())
        return f"{int(stat['file']) / GB:.0f} GB of files cached, {used / GB:.0f} GB used of {memory_bytes() / GB:.0f} GB"
    except (OSError, ValueError, KeyError):
        pass
    info = {}
    try:
        with open("/proc/meminfo") as f:
            for line in f:
                key, _, rest = line.partition(":")
                if rest.split():
                    info[key] = int(rest.split()[0]) * 1024
    except (OSError, ValueError):
        return "memory unknown"
    return f"{info.get('Cached', 0) / GB:.0f} GB cached, {info.get('MemAvailable', 0) / GB:.0f} GB available on the whole machine"


def read_through(path: str) -> None:
    """Reads a file from start to end into a scratch buffer, which leaves it in the page cache."""
    buf = memoryview(bytearray(READ_CHUNK))
    with open(path, "rb", buffering=0) as f:
        try:
            os.posix_fadvise(f.fileno(), 0, 0, os.POSIX_FADV_SEQUENTIAL)
        except (AttributeError, OSError):
            pass
        while f.readinto(buf):
            pass


class Warmer:
    """Reads model files into memory in a background thread, a batch at a time, in the order they're asked
    for. `last` is the latest batch, for the Space's `memory` API."""

    def __init__(self) -> None:
        self._queue: queue.Queue[tuple[str, list[str]]] = queue.Queue()
        self.last: dict = {}
        threading.Thread(target=self._run, name="odyssey-warm", daemon=True).start()

    def warm(self, why: str, paths: list[str]) -> None:
        self._queue.put((why, [p for p in paths if p]))

    def _run(self) -> None:
        while True:
            whys, paths = [], []
            why, more = self._queue.get()
            while True:  # what queued up meanwhile is read in the same pass
                whys.append(why)
                paths += more
                try:
                    why, more = self._queue.get_nowait()
                except queue.Empty:
                    break
            try:
                self._read(", ".join(whys), list(dict.fromkeys(paths)))
            except Exception as e:  # noqa: BLE001  (warming must never take the Space down)
                print(f"[warm] stopped: {e!r}", flush=True)

    def _read(self, why: str, paths: list[str]) -> None:
        room = memory_bytes() - HEADROOM_BYTES
        if room <= 0:
            print(f"[warm] skipped ({why}): can't tell how much memory there is", flush=True)
            return
        started, read, skipped = time.perf_counter(), [], []
        for path in paths:
            try:
                size = os.path.getsize(path)
                if size > room:
                    skipped.append(Path(path).name)
                    continue
                t = time.perf_counter()
                read_through(path)
            except OSError as e:  # one unreadable file doesn't stop the rest
                print(f"[warm] couldn't read {Path(path).name}: {e!r}", flush=True)
                continue
            room -= size
            read.append({"file": Path(path).name, "gb": round(size / GB, 1), "seconds": round(time.perf_counter() - t, 1)})
        memory = memory_note()
        self.last = {"why": why, "read": read, "skipped": skipped, "seconds": round(time.perf_counter() - started, 1),
                     "memory": memory, "at": round(time.time())}
        print(f"[warm] {why}: " + ("; ".join(f"{r['file']} {r['gb']} GB in {r['seconds']}s" for r in read) or "nothing")
              + (f"; no room for {', '.join(skipped)}" if skipped else "")
              + f" ({self.last['seconds']}s; now {memory})", flush=True)
