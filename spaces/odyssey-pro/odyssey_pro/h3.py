"""MiniMax H3 in stable-diffusion.cpp: H3-Image draws pictures, and H3 films short clips with sound.

`budget` is each step's time limit in seconds.
"""

from __future__ import annotations

import tempfile
from pathlib import Path

from PIL import Image

from .runtime import Runtime, run_program

# 16 MP, MiniMax's own sizes for 1:1 and 3:2: H3-Image works from 4 to 20 MP and is at its best around 16.
IMAGE_SIZES = {"square": (4096, 4096), "portrait": (3360, 5024), "landscape": (5024, 3360)}
# The sizes a picture can be asked for at, in megapixels, from the smallest H3-Image works at: the same
# shapes, each halving of the megapixels taking each side down by a factor of √2 (in multiples of 16).
PICTURE_SIZES = {
    16: IMAGE_SIZES,
    8: {"square": (2896, 2896), "portrait": (2368, 3552), "landscape": (3552, 2368)},
    4: {"square": (2048, 2048), "portrait": (1680, 2512), "landscape": (2512, 1680)},
}
IMAGE_STEPS = 6  # H3-Image is distilled to 6 steps without guidance
# Reference pictures, for H3-Image to draw from: at most this many, each read at a 1024 px short side (the
# smallest it reads them at) and no more than twice as long as it's wide (media.reference). They're read along
# with the picture being drawn, so drawing takes longer and needs more memory with them. At 8 MP, four of the
# longest still come to no more than a 16 MP picture on its own, which is known to fit and to finish in time.
MAX_REFERENCES = 4
REFERENCE_MEGAPIXELS = 8
# A video's opening frame, drawn by H3-Image in the clip's own shape (H3 stretches it to the clip's size).
KEYFRAME_SIZES = {"square": (2048, 2048), "portrait": (1536, 2720), "landscape": (2720, 1536)}
# The largest H3 films natively (768p: up to 1344x768 or 1536x672, about a megapixel a frame); square at
# the same area. MiniMax's 2K comes from a separate regenerator that isn't released.
VIDEO_SIZES = {"landscape": (1344, 768), "portrait": (768, 1344), "square": (1024, 1024)}
VIDEO_FRAMES = 124  # 5.2 s at 24 fps, the shortest clip Unsloth's own app offers
VIDEO_FPS = 24
VIDEO_STEPS = 8  # Unsloth's sample clip used 8; MiniMax suggests 20 for the best quality, at 2.5x the time


def draw(rt: Runtime, prompt: str, width: int, height: int, seed: int, budget: float,
         references: list[Image.Image] | None = None) -> Image.Image:
    """Draws a picture. `references` are <Picture 1>, <Picture 2>, ... in the prompt, in order."""
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "image.png"
        shown = []
        for i, picture in enumerate(references or [], 1):
            path = Path(tmp) / f"reference-{i}.png"
            picture.save(path)
            shown += ["-r", str(path)]
        run_program([
            rt.sd_cli, "--diffusion-model", rt.h3_image, "--vae", rt.h3_image_vae, "--llm", rt.text_encoder,
            "-p", prompt, *shown, "-W", str(width), "-H", str(height),
            "--cfg-scale", "1.0", "--steps", str(IMAGE_STEPS), "--sampling-method", "euler",
            "--sigmas", "minimax-h3-image", "--rng", "cpu", "-s", str(seed), "--output", str(out),
            # flash attention and a tiled decode keep 16 MP inside half a GPU
            "--diffusion-fa", "--vae-tiling",
        ], rt.sd_env(), timeout=budget - 3, tag="image")
        image = Image.open(out)
        image.load()
        return image.convert("RGB")


def film(rt: Runtime, prompt: str, width: int, height: int, seed: int, out: str, budget: float, start: str | None = None) -> None:
    """Films a clip to `out` (WebM). With `start`, the clip begins on that picture (H3's I2VA mode)."""
    run_program([
        rt.sd_cli, "--mode", "vid_gen", "--diffusion-model", rt.h3_video, "--llm", rt.text_encoder,
        "--vae", rt.video_vae, "--audio-vae", rt.audio_vae, "--prompt", prompt,
        *(["--init-img", start] if start else []),
        "--width", str(width), "--height", str(height), "--video-frames", str(VIDEO_FRAMES),
        "--steps", str(VIDEO_STEPS), "--cfg-scale", "1.0", "--diffusion-fa", "-s", str(seed), "--output", out,
    ], rt.sd_env(), timeout=budget - 5, tag="video")
