// The picture shown when the site's link is shared (LinkedIn, X, iMessage, Slack, Discord…).
// Drawn at build time from code, in the site's dark theme: the AI's mark, his name, and a chat
// box with two of the suggested questions, so it reads as "a portfolio you can talk to".

import { ImageResponse } from "next/og";
import { C, HOST, MarkBadge, loadFonts } from "@/lib/og";
import { profile } from "@/lib/portfolio";
import { starterPrompts } from "@/lib/starters";

export const alt = `${profile.name}: ${profile.role}. A portfolio you can ask questions.`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  const questions = starterPrompts.slice(0, 2).map((p) => p.label);
  const host = HOST;
  const title = profile.name;
  const placeholder = `Ask anything about ${profile.firstName}…`;
  const fonts = await loadFonts([profile.role, placeholder, ...questions, host].join(""), title);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: C.background,
          color: C.foreground,
          fontFamily: "Geist",
        }}
      >
        <MarkBadge size={92} />

        <div
          style={{
            marginTop: 34,
            fontSize: 76,
            fontWeight: fonts ? 600 : 400,
            letterSpacing: -2.5,
            lineHeight: 1,
          }}
        >
          {title}
        </div>
        <div style={{ marginTop: 20, fontSize: 30, color: C.muted, letterSpacing: -0.3 }}>{profile.role}</div>

        {/* the chat box */}
        <div
          style={{
            marginTop: 50,
            width: 740,
            height: 78,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 14px 0 30px",
            borderRadius: 24,
            border: `1.5px solid ${C.border}`,
            background: C.surface,
          }}
        >
          <div style={{ fontSize: 27, color: C.subtle }}>{placeholder}</div>
          <div
            style={{
              width: 50,
              height: 50,
              borderRadius: 999,
              background: C.foreground,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={C.background} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
          </div>
        </div>
        <div style={{ marginTop: 16, display: "flex", gap: 12 }}>
          {questions.map((q) => (
            <div
              key={q}
              style={{
                display: "flex",
                padding: "11px 20px",
                borderRadius: 14,
                border: `1.5px solid ${C.border}`,
                fontSize: 22,
                color: C.muted,
              }}
            >
              {q}
            </div>
          ))}
        </div>

        <div style={{ position: "absolute", bottom: 34, display: "flex", fontSize: 22, color: C.subtle }}>{host}</div>
      </div>
    ),
    {
      ...size,
      fonts,
    },
  );
}
