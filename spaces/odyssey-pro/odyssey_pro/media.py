"""What Odyssey Pro does to everything it makes before handing it back: a safety check, the watermark
(Bloom's mark and "Odyssey Pro", static on images and animated on videos), and encoding."""

from __future__ import annotations

import base64
import io
import math
import os
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

from .errors import Refused
from .h3 import VIDEO_FPS, VIDEO_FRAMES

SAFETY_MODEL = "Falconsai/nsfw_image_detection"
SAFETY_THRESHOLD = 0.5
# The mark in the bottom-right corner of everything it makes.
WATERMARK = "Odyssey Pro"
# small enough to pass back through a website's API as a data URL
MAX_VIDEO_BYTES = 2_500_000

_safety = None


def load_safety():
    """The safety classifier. Small enough to run on the CPU, so checking costs no GPU time."""
    global _safety
    if _safety is None:
        from transformers import pipeline

        _safety = pipeline("image-classification", model=SAFETY_MODEL, device=-1)
    return _safety


def nsfw_score(image: Image.Image) -> float:
    scores = {s["label"].lower(): s["score"] for s in load_safety()(image.convert("RGB"))}
    return scores.get("nsfw", 0.0)


def is_unsafe(image: Image.Image) -> bool:
    return nsfw_score(image) >= SAFETY_THRESHOLD


def find_font() -> str | None:
    """Inter if it's installed (packages.txt), else DejaVu Sans. ODYSSEY_FONT overrides both."""
    if os.environ.get("ODYSSEY_FONT"):
        return os.environ["ODYSSEY_FONT"]
    root = Path("/usr/share/fonts")
    for pattern in ("Inter-Medium.*", "Inter*Medium*", "Inter*.ttf", "Inter*.otf", "DejaVuSans.ttf"):
        found = next(root.rglob(pattern), None) if root.exists() else None
        if found:
            return str(found)
    return None


FONT = find_font()


def mark_size(width: int, height: int) -> tuple[int, int]:
    """The watermark's font size and its distance from the corner, for a picture this size."""
    size = max(14, round(min(width, height) * 0.028))
    return size, round(size * 1.15)


def bloom_mark(size: int) -> Image.Image:
    """Bloom's mark at rest, as a mask `size` pixels square: the soft three-lobed outline with its two
    rounded eyes cut out, the same shape the website draws (lib/mark-path.ts, viewBox 24). Drawn four
    times larger and shrunk, for smooth edges."""
    big, scale = size * 4, size * 4 / 24
    mask = Image.new("L", (big, big), 0)
    draw = ImageDraw.Draw(mask)
    outline = []
    for i in range(360):
        a = i / 360 * 2 * math.pi
        r = 8.9 * (1 + 0.17 * math.cos(3 * (a + math.pi / 2)))  # one lobe points up
        outline.append(((12 + r * math.cos(a)) * scale, (12 + r * math.sin(a)) * scale))
    draw.polygon(outline, fill=255)
    w, h = 2.7, 4.6
    for side in (-1, 1):
        cx, cy = 12 + side * 3, 12.4
        draw.rounded_rectangle(
            [(cx - w / 2) * scale, (cy - h / 2) * scale, (cx + w / 2) * scale, (cy + h / 2) * scale],
            radius=w / 2 * scale, fill=0,
        )
    return mask.resize((size, size), Image.LANCZOS)


def watermark(width: int, height: int) -> tuple[Image.Image, int, int]:
    """The watermark for a picture this size: Bloom's mark then "Odyssey Pro", in white with a soft
    shadow, on a transparent picture. Also returns the distance from the corner and the clear margin
    around the mark, which is there so the shadow isn't cut off."""
    size, pad = mark_size(width, height)
    font = ImageFont.truetype(FONT, size) if FONT else ImageFont.load_default(size=size)
    icon = bloom_mark(round(size * 1.3))
    gap = round(size * 0.35)
    left, top, right, bottom = font.getbbox(WATERMARK)
    blur = max(1, round(size * 0.15))
    margin = blur * 3
    w = margin + icon.width + gap + (right - left) + margin
    h = margin + max(icon.height, bottom - top) + margin
    mask = Image.new("L", (w, h), 0)
    mask.paste(icon, (margin, (h - icon.height) // 2))
    # the text's ink centred on the mark
    ImageDraw.Draw(mask).text((margin + icon.width + gap - left, h / 2 - (top + bottom) / 2), WATERMARK, font=font, fill=255)
    shadow = Image.new("L", (w, h), 0)
    shadow.paste(mask, (0, max(1, size // 14)))
    shadow = shadow.filter(ImageFilter.GaussianBlur(blur)).point(lambda v: v * 110 // 255)
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    out.paste((0, 0, 0, 255), mask=shadow)
    white = Image.new("RGBA", (w, h), (255, 255, 255, 255))
    white.putalpha(mask)
    return Image.alpha_composite(out, white), pad, margin


def stamp(image: Image.Image) -> Image.Image:
    """The static watermark in the bottom-right corner, at about 75% strength."""
    mark, pad, margin = watermark(*image.size)
    mark.putalpha(mark.getchannel("A").point(lambda v: v * 190 // 255))
    at = (image.width - pad - mark.width + margin, image.height - pad - mark.height + margin)
    base = image.convert("RGBA")
    base.alpha_composite(mark, at)
    return base.convert("RGB")


def clear_of_mark(width: int, height: int) -> tuple[tuple[int, int], tuple[int, int]]:
    """The two parts of a picture this size, from its top left, that leave out the corner with the
    watermark: everything above the mark, and everything to the left of it."""
    mark, pad, margin = watermark(width, height)
    above = (width, height - round((pad + mark.height - margin) * 1.1))
    beside = (width - round((pad + mark.width - margin) * 1.05), height)
    return above, beside


REFERENCE_SIDE = 1024  # the short side H3-Image reads a reference at
REFERENCE_LONGEST = 2  # how many times longer than it's wide one can be; the ends of a longer one are cut off


def reference(picture: Image.Image, made: bool = False) -> Image.Image:
    """A picture someone gave as a reference, at the size H3-Image reads one. One that Odyssey Pro made
    itself (`made`) loses the edge with the watermark, so the mark isn't drawn into the new picture."""
    picture = picture.convert("RGB")
    if made:
        picture = picture.crop((0, 0, *max(clear_of_mark(*picture.size), key=lambda s: s[0] * s[1])))
    w, h = picture.size
    cw, ch = min(w, h * REFERENCE_LONGEST), min(h, w * REFERENCE_LONGEST)
    x, y = (w - cw) // 2, (h - ch) // 2
    scale = REFERENCE_SIDE / min(cw, ch)
    size = tuple(max(REFERENCE_SIDE, round(side * scale / 32) * 32) for side in (cw, ch))
    return picture.crop((x, y, x + cw, y + ch)).resize(size, Image.LANCZOS)


def opening_frame(picture: Image.Image, shapes: dict[str, tuple[int, int]]) -> tuple[str, Image.Image]:
    """A picture Odyssey Pro made earlier, as a video's opening frame: which of the video `shapes` it's
    closest to, and the largest part of it in that shape that leaves out the corner with the watermark,
    since the video gets its own."""
    picture = picture.convert("RGB")
    w, h = picture.size
    shape = "landscape" if w > h * 1.15 else "portrait" if h > w * 1.15 else "square"
    ratio = shapes[shape][0] / shapes[shape][1]
    crops = []
    for aw, ah in clear_of_mark(w, h):
        cw, ch = (aw, round(aw / ratio)) if aw / ratio <= ah else (round(ah * ratio), ah)
        crops.append((cw * ch, cw, ch, (aw - cw) // 2, (ah - ch) // 2))
    _, cw, ch, x, y = max(crops)
    return shape, picture.crop((x, y, x + cw, y + ch))


def video_mark(width: int, height: int, folder: Path) -> tuple[Path, str]:
    """The animated watermark: the picture, saved to `folder`, and the ffmpeg filter that lays it over
    the clip. It fades in while rising a few pixels over the first second, then breathes gently
    (between about 60% and 80% strength) for the rest of the clip."""
    mark, pad, margin = watermark(width, height)
    path = folder / "watermark.png"
    mark.save(path)
    size = mark_size(width, height)[0]
    strength = "if(lt(T,1.1),0.7*clip((T-0.3)/0.8,0,1),0.7+0.1*sin(2*PI*(T-1.1)/4))"
    rise = f"{round(size * 0.4)}*pow(1-clip((t-0.3)/0.8,0,1),2)"
    graph = (
        f"[1:v]format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*({strength})'[mark];"
        f"[0:v][mark]overlay=x=main_w-overlay_w-{pad - margin}:y='main_h-overlay_h-{pad - margin}+{rise}':shortest=1[out]"
    )
    return path, graph


def frames(video: Path, count: int = 3) -> list[Image.Image]:
    """A few stills from across the clip, for the safety check."""
    duration = VIDEO_FRAMES / VIDEO_FPS
    stills = []
    for i in range(count):
        at = duration * (i + 0.5) / count
        done = subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-ss", f"{at:.2f}", "-i", str(video), "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"],
            capture_output=True, timeout=60,
        )
        if done.returncode == 0 and done.stdout:
            stills.append(Image.open(io.BytesIO(done.stdout)).convert("RGB"))
    return stills


def to_mp4(src: Path, width: int, height: int, max_bytes: int = MAX_VIDEO_BYTES) -> bytes:
    """H.264 and AAC in MP4, which every browser plays, with the watermark and the sound brought to an even
    loudness (H3's soundtracks come out anywhere from clear to barely audible), made small enough to pass
    back as a data URL."""
    mark, graph = video_mark(width, height, src.parent)
    for crf in (23, 28, 33):
        dst = src.with_name(f"video-{crf}.mp4")
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-loop", "1", "-i", str(mark),
             "-filter_complex", graph, "-map", "[out]", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast",
             "-crf", str(crf), "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-af", "loudnorm=I=-20:TP=-2:LRA=11", "-ar", "48000", "-c:a", "aac", "-b:a", "128k", str(dst)],
            check=True, timeout=180,
        )
        data = dst.read_bytes()
        if len(data) <= max_bytes:
            return data
    raise Refused("too_large", "The video came out too large to send.")


DELIVERED_SIDE = 2048  # the longest side of the copy sent back: sharp on any screen, and small enough to send


def webp(image: Image.Image, max_side: int = DELIVERED_SIDE) -> bytes:
    """The picture as WebP, scaled down so its longest side is at most `max_side`."""
    if max(image.size) > max_side:
        scale = max_side / max(image.size)
        image = image.resize((round(image.width * scale), round(image.height * scale)), Image.LANCZOS)
    buf = io.BytesIO()
    image.save(buf, format="WEBP", quality=90, method=6)
    return buf.getvalue()


def data_url(data: bytes, mime: str) -> str:
    return f"data:{mime};base64," + base64.b64encode(data).decode()
