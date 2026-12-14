"""The programs and model files Odyssey Pro runs on, fetched once per machine.

Everything runs from quantised GGUFs in two prebuilt CUDA programs: llama.cpp runs Qwen4 (planning and
checking) and stable-diffusion.cpp runs MiniMax H3 (images and video). Each step starts its program,
loads only the models that step needs, and stops it again, so the models never have to fit on the GPU
together.
"""

from __future__ import annotations

import hashlib
import os
import re
import shutil
import subprocess
import tarfile
import tempfile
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

    # Read when a program starts, inside the step that runs it: on ZeroGPU that's the environment that
    # can see the GPU. Separate environments, so neither program picks up the other's copy of ggml.
    def llama_env(self) -> dict:
        return program_env(self.llama_libs)

    def sd_env(self) -> dict:
        return program_env(self.sd_libs)


def setup() -> Runtime:
    """Fetches the programs and model files (from the cache when they're already there)."""
    llama_dir, cudart_dir, sd_dir = (fetch_runtime(name) for name in ("llama", "cudart", "sd"))
    return Runtime(
        llama_server=program(llama_dir, "llama-server"),
        sd_cli=program(sd_dir, "sd-cli"),
        llama_libs=library_path(llama_dir, cudart_dir),
        sd_libs=library_path(sd_dir, cudart_dir),
        qwen=[hf_hub_download(QWEN[0], f) for f in QWEN[1]][0],  # llama.cpp finds the second part beside it
        qwen_vision=hf_hub_download(*QWEN_VISION),
        h3_image=hf_hub_download(*H3_IMAGE),
        h3_image_vae=hf_hub_download(*H3_IMAGE_VAE),
        h3_video=hf_hub_download(*H3_VIDEO),
        text_encoder=hf_hub_download(*TEXT_ENCODER),
        video_vae=hf_hub_download(*VIDEO_VAE),
        audio_vae=hf_hub_download(*AUDIO_VAE),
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


def run_program(cmd: list[str], env: dict, timeout: float, tag: str) -> None:
    """Runs one of the GPU programs and logs what it said about the GPU, or why it failed."""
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
    gpu = [line for line in output.splitlines() if re.search(r"cuda|device|vram|error", line, re.I)][:12]
    print(f"[{tag}] exit {done.returncode} in {time.perf_counter() - started:.1f}s\n  " + "\n  ".join(gpu), flush=True)
    if done.returncode != 0:
        print(f"[{tag}] last output:\n{output[-3000:]}", flush=True)
        raise RuntimeError(f"{tag} failed")
