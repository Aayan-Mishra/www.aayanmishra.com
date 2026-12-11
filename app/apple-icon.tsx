// The icon iPhones and iPads use for home-screen bookmarks: the AI's mark, without rounded
// corners (iOS rounds them itself).
import { ImageResponse } from "next/og";
import { MARK_PATH } from "@/lib/mark-path";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#09090b" }}
      >
        <svg width="120" height="120" viewBox="0 0 24 24">
          <path d={MARK_PATH} fill="#fafafa" fillRule="evenodd" />
        </svg>
      </div>
    ),
    size,
  );
}
