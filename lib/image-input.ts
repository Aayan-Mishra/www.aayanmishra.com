// Photos a visitor sends for Stallion: shrunk and re-encoded in the browser before they're sent,
// so uploads stay small (well inside LIMITS.imageChars) and any location data in them is dropped.

import { LIMITS } from "./chat-protocol";

/** Longest side, in pixels. Stallion accepts up to 1280; this keeps a far-off jet visible. */
const MAX_SIDE = 1280;

export type PreparedImage = { dataUrl: string; width: number; height: number };

export class ImageInputError extends Error {}

/** Turns a picked, pasted or dropped file (or a fetched sample) into a JPEG data URL. */
export async function prepareImage(file: Blob): Promise<PreparedImage> {
  if (!file.type.startsWith("image/")) throw new ImageInputError("That isn't a photo. Try a JPEG or PNG.");
  if (file.size > 25 * 1024 * 1024) throw new ImageInputError("That photo is too big. Try one under 25 MB.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ImageInputError("That photo couldn't be opened. Try a JPEG or PNG.");
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  let width = Math.max(1, Math.round(bitmap.width * scale));
  let height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  // try a little smaller each time until it fits
  for (let quality = 0.86; ; quality -= 0.12) {
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = "#fff"; // transparent PNGs become white, not black
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", Math.max(0.5, quality));
    if (dataUrl.length <= LIMITS.imageChars * 0.9) {
      bitmap.close();
      return { dataUrl, width, height };
    }
    if (quality < 0.6) {
      width = Math.round(width * 0.75);
      height = Math.round(height * 0.75);
    }
  }
}

/** Sample photos to try Stallion on, for visitors without one to hand. */
export const SAMPLE_PHOTOS = [{ src: "/images/super-hornet.webp", label: "F/A-18F Super Hornet" }];
