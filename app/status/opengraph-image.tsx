// The status page's link preview. It's made when the site builds, and a status only changes
// with a new build, so it always matches the page.

import { HOST, blogImage } from "@/lib/og";
import { profile } from "@/lib/portfolio";
import { summary } from "@/lib/status";

export const alt = `${profile.name}: status`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  const { headline, rollingOut } = summary();
  return blogImage({
    title: headline,
    summary: rollingOut.length ? `Rolling out: ${rollingOut.join(", ")}.` : "OdysseyXL, Odyssey Pro and Stallion.",
    footer: `${HOST}/status`,
    section: "Status",
  });
}
