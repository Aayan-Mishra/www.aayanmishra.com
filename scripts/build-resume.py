"""Build public/aayan-mishra-resume.pdf from content/resume.md, set in Times New Roman.

    python3 scripts/build-resume.py

Needs reportlab (pip install reportlab) and the Times New Roman fonts that come with macOS.
content/resume.md is also what the site's agent reads (lib/server/resume.ts), so edit that file,
then run this to rebuild the PDF.

The Markdown it understands:
  # Name                  the name, then header lines (centred) until the first section
  ## Section              a section heading
  ### Title, Org | Date   an entry: "Title" in bold, the rest after the first comma in roman,
                          and the date (after " | ") on the right
  _text_                  on its own line: an italic line under an entry
  - text                  a bullet
  anything else           a paragraph
Inline: **bold**, _italic_ and [text](url) links.
"""

import html
import re
import sys
from pathlib import Path

from reportlab.lib.colors import HexColor
from reportlab.lib.enums import TA_CENTER, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import HRFlowable, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "content" / "resume.md"
OUT = ROOT / "public" / "aayan-mishra-resume.pdf"
FONTS = Path("/System/Library/Fonts/Supplemental")

pdfmetrics.registerFont(TTFont("TNR", FONTS / "Times New Roman.ttf"))
pdfmetrics.registerFont(TTFont("TNR-Bold", FONTS / "Times New Roman Bold.ttf"))
pdfmetrics.registerFont(TTFont("TNR-Italic", FONTS / "Times New Roman Italic.ttf"))
pdfmetrics.registerFont(TTFont("TNR-BoldItalic", FONTS / "Times New Roman Bold Italic.ttf"))
pdfmetrics.registerFontFamily("TNR", normal="TNR", bold="TNR-Bold", italic="TNR-Italic", boldItalic="TNR-BoldItalic")

INK = HexColor("#111111")
GREY = HexColor("#444444")
RULE = HexColor("#222222")

BODY = 10
def style(name, **kw):
    return ParagraphStyle(name, **{"fontName": "TNR", "fontSize": BODY, "leading": BODY * 1.17, "textColor": INK, **kw})


S = {
    "name": style("name", fontName="TNR-Bold", fontSize=22, leading=25, alignment=TA_CENTER),
    "role": style("role", fontName="TNR-Italic", fontSize=11, leading=14, alignment=TA_CENTER, textColor=GREY),
    "contact": style("contact", fontSize=9.6, leading=12, alignment=TA_CENTER),
    "section": style("section", fontName="TNR-Bold", fontSize=11.2, leading=13),
    "entry": style("entry", fontSize=10.5, leading=12.6),
    "date": style("date", fontName="TNR-Italic", fontSize=10, leading=12.6, alignment=TA_RIGHT),
    "sub": style("sub", fontName="TNR-Italic", fontSize=9.8, leading=12, textColor=GREY),
    "bullet": style("bullet", leftIndent=11, bulletIndent=2),
    "para": style("para"),
}


def inline(text: str) -> str:
    """Markdown inline marks -> reportlab's mini-HTML."""
    links = []

    def keep_link(m):
        links.append((m.group(1), m.group(2)))
        return f"\x00{len(links) - 1}\x00"

    text = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", keep_link, text)
    text = html.escape(text, quote=False)
    text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text)
    text = re.sub(r"(?<![\w/])_(.+?)_(?![\w/])", r"<i>\1</i>", text)
    for i, (label, url) in enumerate(links):
        text = text.replace(f"\x00{i}\x00", f'<a href="{html.escape(url)}">{html.escape(label, quote=False)}</a>')
    return text


NO_PADDING = [
    ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ("LEFTPADDING", (0, 0), (-1, -1), 0),
    ("RIGHTPADDING", (0, 0), (-1, -1), 0),
    ("TOPPADDING", (0, 0), (-1, -1), 0),
    ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
]


def entry(line: str, width: float, split=0.8, size=None):
    left, bar, date = line.rpartition("|")
    left, date = (left, date) if bar else (date, "")
    left, date = left.strip(), date.strip()
    title, comma, rest = left.partition(", ")
    text = f"<b>{inline(title)}</b>" + (f", {inline(rest)}" if comma else "")
    e, d = S["entry"], S["date"]
    if size:
        e, d = ParagraphStyle("e", parent=e, fontSize=size), ParagraphStyle("d", parent=d, fontSize=size)
    # The date column is at most (1 - split) of the width, and no wider than its date needs, so a short
    # date ("In progress") leaves a long title room to stay on one line.
    date_w = min(width * (1 - split), pdfmetrics.stringWidth(date, d.fontName, d.fontSize) + 12)
    t = Table([[Paragraph(text, e), Paragraph(inline(date), d)]], colWidths=[width - date_w, date_w])
    t.setStyle(TableStyle(NO_PADDING))
    return t


def two_columns(lines: list[str], width: float):
    """One-line entries (certificates) side by side, filling the left column first."""
    gap = 16
    half = (width - gap) / 2
    rows = (len(lines) + 1) // 2
    cells = [entry(l, half, 0.78, size=10) for l in lines]
    t = Table([[cells[r], "", cells[r + rows] if r + rows < len(lines) else ""] for r in range(rows)], colWidths=[half, gap, half])
    t.setStyle(TableStyle(NO_PADDING + [("BOTTOMPADDING", (0, 0), (-1, -1), 1.5)]))
    return t


def build(source: Path, out: Path) -> int:
    lines = [l.rstrip() for l in source.read_text(encoding="utf-8").splitlines()]
    doc = SimpleDocTemplate(
        str(out), pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm, topMargin=11 * mm, bottomMargin=10 * mm,
        title="Aayan Mishra, Resume", author="Aayan Mishra", subject="Resume", creator="", producer="",
    )
    width = doc.width - 12  # the page frame pads each side by 6pt
    story = []
    group = []  # an entry and the lines under it, kept on one page
    in_header = False
    compact = False  # the certificates section: one-line entries in two columns
    compact_lines = []

    def flush():
        nonlocal group, compact_lines
        if group:
            story.append(KeepTogether(group))
            group = []
        if compact_lines:
            story.append(two_columns(compact_lines, width))
            compact_lines = []

    for line in lines:
        if not line.strip():
            continue
        if line.startswith("# "):
            story.append(Paragraph(inline(line[2:]), S["name"]))
            in_header, first = True, True
            continue
        if line.startswith("## "):
            flush()
            in_header = False
            title = line[3:]
            compact = title.lower().startswith("courses")
            story += [
                Spacer(1, 5.5),
                Paragraph(inline(title.upper()), S["section"]),
                HRFlowable(width="100%", thickness=0.7, color=RULE, spaceBefore=1.5, spaceAfter=3.5),
            ]
            continue
        if in_header:
            style_ = S["role"] if first else S["contact"]
            story.append(Paragraph(inline(line), style_))
            first = False
            continue
        if line.startswith("### "):
            if compact:
                compact_lines.append(line[4:])
                continue
            flush()
            if story and not isinstance(story[-1], HRFlowable):
                group.append(Spacer(1, 3.5))
            group.append(entry(line[4:], width))
            continue
        if line.startswith("_") and line.endswith("_"):
            group.append(Paragraph(inline(line[1:-1]), S["sub"]))
            continue
        if line.startswith("- "):
            group.append(Paragraph(inline(line[2:]), S["bullet"], bulletText="•"))
            continue
        flush()
        story.append(Paragraph(inline(line), S["para"]))
    flush()

    pages = []
    doc.build(story, onFirstPage=lambda c, d: pages.append(1), onLaterPages=lambda c, d: pages.append(1))
    return len(pages)


if __name__ == "__main__":
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else OUT
    n = build(SOURCE, out)
    print(f"wrote {out.relative_to(ROOT) if out.is_relative_to(ROOT) else out} ({n} page{'s' if n != 1 else ''})")
