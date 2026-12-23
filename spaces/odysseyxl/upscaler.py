"""2K video upscaling, with NVIDIA's Open-H3-Regenerate-2K-IC.

It keeps a 1344x768 clip in MiniMax-H3's reference context while H3 redraws it at 2560x1440, so faces,
lettering, timing and layout stay as they were and only the detail is new. The soundtrack is the clip's own.

None of NVIDIA's code is stored in this Space: at startup it's downloaded from GitHub at a pinned commit,
and the weights (about 125 GB) from Hugging Face, in a background thread, so OdysseyXL serves images
straight away. Until both are in place `state()` says so, and the upscale endpoint answers "not_ready".

It's off unless the Space variable UPSCALER_DOWNLOAD is "on". The disk doesn't hold both this and the
language models (llm/), so switching it on switches them off.

The text encoder is Qwen3-VL-32B-Instruct, byte for byte. Its 66.7 GB in bfloat16, beside the rest, ran this
Space out of disk, so it's fetched as Qwen's own 8-bit copy (35.5 GB, the same tensors plus block scales)
and expanded back to bfloat16 as it loads (`dequantize` in its config): the same model in memory, with
weights rounded to 8 bits on disk.

Each upscale runs NVIDIA's infer.py in a child process (ic_runner.py) on one GPU. See ic_runner.py for the
changes that fit it on ZeroGPU's 96 GB card.
"""

from __future__ import annotations

import importlib.util
import json
import os
import subprocess
import sys
import threading
import time
import traceback
import urllib.request
from pathlib import Path

COMMIT = "b4f23614124de8333141ca08ecf847b81db8dd5b"  # NVlabs/Sana, branch sol-engine, 30 Nov 2026
CODE_URL = f"https://raw.githubusercontent.com/NVlabs/Sana/{COMMIT}/models/Open-H3-Regenerate-2K/IC/"
CODE_FILES = [
    "infer.py",
    "download.py",
    *(
        f"ref2va_ic/{name}"
        for name in (
            "__init__.py", "cp.py", "encode.py", "hyperflow.py", "layout.py", "lora.py", "media.py",
            "sharp.py", "upscale.py", "upscaler_node.py", "LICENSE-upscaler-node.txt",
        )
    ),
]
WEIGHTS_REPO = "Efficient-Large-Model/Open-H3-Regenerate-2K-IC"
WEIGHTS_REVISION = "54a7104b204fb46486cf85c2f600942118186d57"
# What infer.py reads, as NVIDIA's download.py fetches it, less the fast VAE decoder (it needs
# FlashAttention-4, so the released decoder is used instead).
# The text encoder isn't fetched from here: see TEXT_ENCODER_REPO.
BASE_PATTERNS = [
    "transformer_ref/*", "vae/*", "tokenizer/*", "processor/*", "scheduler/*",
    "model_index.json", "modular_model_index.json", "LICENSE", "README.md",
]
WEIGHT_PATTERNS = [
    "config.json", "lora/*", "assets/*", "latent_upsampler/*", *(f"base_model/{p}" for p in BASE_PATTERNS),
]
# Qwen's official 8-bit copy of the text encoder above (same config and tensor names, plus 448 block scales)
TEXT_ENCODER_REPO = "Qwen/Qwen3-VL-32B-Instruct-FP8"
TEXT_ENCODER_REVISION = "4bf2c2f39c37c0fede78bede4056e1f18cdf8109"

# Don't keep a second copy of downloaded chunks: the disk is the limit here.
os.environ.setdefault("HF_XET_CHUNK_CACHE_SIZE_BYTES", "0")

ROOT = Path(os.environ.get("UPSCALER_DIR", str(Path.home() / "upscaler")))
CODE_DIR = ROOT / "code"
WEIGHTS_DIR = ROOT / "weights"
READY = ROOT / "ready.json"
RUNNER = Path(__file__).resolve().parent / "ic_runner.py"

_state = {"stage": "starting", "detail": "", "since": time.time()}
_lock = threading.Lock()


def state() -> dict:
    with _lock:
        return dict(_state)


def ready() -> bool:
    return state()["stage"] == "ready"


def _set(stage: str, detail: str = "") -> None:
    with _lock:
        _state.update(stage=stage, detail=detail, since=time.time())
    print(f"[upscaler] {stage} {detail}".rstrip(), flush=True)


def _fetch_code() -> None:
    for name in CODE_FILES:
        out = CODE_DIR / name
        out.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(CODE_URL + name, timeout=120) as response:
            out.write_bytes(response.read())


def _disk() -> str:
    import shutil

    u = shutil.disk_usage(ROOT)
    return f"{u.used / 1e9:.0f} GB used, {u.free / 1e9:.0f} GB free"


def _fetch_weights() -> None:
    from huggingface_hub import snapshot_download

    print(f"[upscaler] disk before: {_disk()}", flush=True)
    text_encoder = WEIGHTS_DIR / "base_model" / "text_encoder"
    snapshot_download(
        TEXT_ENCODER_REPO, revision=TEXT_ENCODER_REVISION, local_dir=text_encoder,
        allow_patterns=["*.safetensors", "*.json"], max_workers=8,
    )
    config = text_encoder / "config.json"
    cfg = json.loads(config.read_text())
    cfg["quantization_config"]["dequantize"] = True  # load it back as bfloat16
    config.write_text(json.dumps(cfg, indent=2))
    print(f"[upscaler] text encoder in (8-bit): {_disk()}", flush=True)
    snapshot_download(
        WEIGHTS_REPO, revision=WEIGHTS_REVISION, local_dir=WEIGHTS_DIR, allow_patterns=WEIGHT_PATTERNS,
        max_workers=8,
    )
    print(f"[upscaler] weights in: {_disk()}", flush=True)
    # LMS Sharp's curve table, read by byte range from a ComfyUI checkpoint by NVIDIA's own helper
    spec = importlib.util.spec_from_file_location("ic_download", CODE_DIR / "download.py")
    helper = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(helper)
    helper.fetch_curve(WEIGHTS_DIR / "sharp" / "lms_curve.bin")


def _prepare() -> None:
    marker = {"commit": COMMIT, "weights": WEIGHTS_REVISION, "text_encoder": TEXT_ENCODER_REVISION}
    try:
        if READY.exists() and json.loads(READY.read_text()) == marker:
            _set("ready", "already downloaded")
            return
        _set("downloading", "code")
        _fetch_code()
        _set("downloading", "weights, about 125 GB")
        _fetch_weights()
        READY.write_text(json.dumps(marker))
        _set("ready")
    except Exception as e:  # noqa: BLE001
        traceback.print_exc()
        _set("failed", repr(e)[:300])


def wanted() -> bool:
    return os.environ.get("UPSCALER_DOWNLOAD", "off").lower() == "on"


def start_background() -> None:
    if not wanted():
        _set("off", "switched off (set UPSCALER_DOWNLOAD=on to use it)")
        return
    ROOT.mkdir(parents=True, exist_ok=True)
    threading.Thread(target=_prepare, name="upscaler-download", daemon=True).start()


def run(draft: str, caption: str, seed: int, out: str, timeout: float) -> None:
    """Upscales `draft` (an MP4, ideally 1344x768) to a 2560x1440 MP4 at `out`, keeping its sound.
    Raises RuntimeError with the end of the log when it fails."""
    cmd = [
        sys.executable, str(RUNNER), str(CODE_DIR), "--",
        "--weights", str(WEIGHTS_DIR), "--input", draft, "--output", out, "--caption", caption,
        "--resolution", "2k", "--sampler", "up3", "--vae", "standard", "--attention", "native",
        "--seed", str(seed),
    ]
    env = {**os.environ, "PYTORCH_CUDA_ALLOC_CONF": "expandable_segments:True", "PYTHONUNBUFFERED": "1"}
    started = time.time()
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=env)
    log = (proc.stdout or "") + (proc.stderr or "")
    print(f"[upscaler] infer exited {proc.returncode} after {time.time() - started:.0f} s\n{log[-6000:]}", flush=True)
    if proc.returncode != 0 or not Path(out).exists():
        raise RuntimeError(log[-1500:] or f"exit {proc.returncode}")
