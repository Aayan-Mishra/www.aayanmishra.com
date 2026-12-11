// The browser-tab icon (and the small icon chat apps show next to a shared link): the AI's mark.
import { ImageResponse } from "next/og";
import { MARK_PATH } from "@/lib/mark-path";

export const size = { width: 64, height: 64 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 16,
          background: "#09090b",
        }}
      >
        <svg width="50" height="50" viewBox="0 0 24 24">
          <path d={MARK_PATH} fill="#fafafa" fillRule="evenodd" />
        </svg>
      </div>
    ),
    size,
  );
}
