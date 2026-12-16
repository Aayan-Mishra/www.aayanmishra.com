// The sizes Odyssey Pro can make a picture at, in megapixels (spaces/odyssey-pro/odyssey_pro/h3.py, whose
// PICTURE_SIZES these follow). People pick one in the Playground's prompt bar (components/playground/
// composer.tsx); 16 is what it always made before, and what Bloom's pictures still are.

export const PICTURE_MP = [4, 8, 16] as const;

export type Megapixels = (typeof PICTURE_MP)[number];

export const DEFAULT_MP: Megapixels = 16;

export const isMegapixels = (v: unknown): v is Megapixels => PICTURE_MP.includes(v as Megapixels);

export type Shape = "square" | "portrait" | "landscape";

/** Each size's width and height for each shape, as the Space draws them. */
export const PICTURE_PIXELS: Record<Megapixels, Record<Shape, [number, number]>> = {
  16: { square: [4096, 4096], portrait: [3360, 5024], landscape: [5024, 3360] },
  8: { square: [2896, 2896], portrait: [2368, 3552], landscape: [3552, 2368] },
  4: { square: [2048, 2048], portrait: [1680, 2512], landscape: [2512, 1680] },
};
