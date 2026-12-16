// The Playground's browser-tab icon: its logo (Bloom holding up a picture) on the same dark tile as
// the site's own icon (app/icon.tsx).
import { ImageResponse } from "next/og";
import { LogoShape } from "@/components/playground/logo";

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
        <LogoShape uid="pg" size={50} color="#fafafa" />
      </div>
    ),
    size,
  );
}
