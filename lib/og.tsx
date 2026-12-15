// Shared pieces for the link-preview images (app/opengraph-image.tsx and the blog's).

import { ImageResponse } from "next/og";
import { MARK_PATH } from "@/lib/mark-path";
import { profile } from "@/lib/portfolio";
import { SITE_URL } from "@/lib/site";

export const OG_SIZE = { width: 1200, height: 630 };

// the site's dark theme (app/globals.css)
export const C = {
  background: "#09090b",
  foreground: "#fafafa",
  surface: "#111113",
  muted: "#a1a1aa",
  subtle: "#71717a",
  border: "#2e2e33",
};

export const HOST = new URL(SITE_URL).host.replace(/^www\./, "");

/** Geist at one weight, cut down to the letters in `text`, fetched from Google Fonts while
 *  building. If anything goes wrong (offline, slow, or Google answering with an error page),
 *  it returns null and the image uses the regular font that comes with next/og instead. */
async function geist(weight: number, text: string) {
  try {
    const cssRes = await fetch(
      `https://fonts.googleapis.com/css2?family=Geist:wght@${weight}&text=${encodeURIComponent(text)}`,
      { signal: AbortSignal.timeout(8000) },
    );
    if (!cssRes.ok) return null;
    const url = (await cssRes.text()).match(/src: url\((.+?)\) format\('(?:opentype|truetype)'\)/)?.[1];
    if (!url) return null;
    const fontRes = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!fontRes.ok) return null;
    const data = await fontRes.arrayBuffer();
    // only accept an actual font file (TrueType, OpenType or WOFF), going by its first 4 bytes
    const sig = new DataView(data).getUint32(0);
    return [0x00010000, 0x4f54544f /* OTTO */, 0x74727565 /* true */, 0x774f4646 /* wOFF */].includes(sig) ? data : null;
  } catch {
    return null;
  }
}

/** Geist regular for `regularText` and semibold for `boldText`. Both or neither: each font only
 *  covers the letters it was cut down to, so mixing one with the fallback would mismatch. */
export async function loadFonts(regularText: string, boldText: string) {
  const [regular, semibold] = await Promise.all([geist(400, regularText), geist(600, boldText)]);
  return regular && semibold
    ? [
        { name: "Geist", data: regular, weight: 400 as const, style: "normal" as const },
        { name: "Geist", data: semibold, weight: 600 as const, style: "normal" as const },
      ]
    : undefined;
}

/** The AI's mark: a dark glyph in a light circle. */
export function MarkBadge({ size }: { size: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: 999,
        background: C.foreground,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <svg width={Math.round(size * 0.67)} height={Math.round(size * 0.67)} viewBox="0 0 24 24">
        <path d={MARK_PATH} fill={C.background} fillRule="evenodd" />
      </svg>
    </div>
  );
}

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/** The blog's preview: "Aayan Mishra · Blog" up top, a big title, a line of summary, and
 *  the date and address along the bottom. */
export async function blogImage({
  title,
  summary,
  footer,
  section = "Blog",
}: {
  title: string;
  summary: string;
  footer: string;
  /** the word after his name up top; the status page uses "Status" */
  section?: string;
}) {
  const brand = `${profile.name} · ${section}`;
  const t = clip(title, 90);
  const s = clip(summary, 150);
  const fonts = await loadFonts([s, footer].join(""), [brand, t].join(""));
  const bold = fonts ? 600 : 400;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 84px",
          background: C.background,
          color: C.foreground,
          fontFamily: "Geist",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <MarkBadge size={52} />
          <div style={{ fontSize: 28, fontWeight: bold, letterSpacing: -0.4 }}>{brand}</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: t.length > 48 ? 64 : 80, fontWeight: bold, letterSpacing: -2.4, lineHeight: 1.05 }}>{t}</div>
          {s && (
            <div style={{ marginTop: 26, fontSize: 30, lineHeight: 1.35, color: C.muted, letterSpacing: -0.3 }}>{s}</div>
          )}
        </div>

        <div style={{ display: "flex", fontSize: 24, color: C.subtle }}>{footer}</div>
      </div>
    ),
    { ...OG_SIZE, fonts },
  );
}
