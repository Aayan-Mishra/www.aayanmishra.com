// The sizes Odyssey Pro can make a picture at, in megapixels (spaces/odyssey-pro/odyssey_pro/h3.py). A
// visitor picks one in Bloom's chat box (components/chat/size-picker.tsx); 16 is what it always made before,
// and what the Playground makes.

export const PICTURE_MP = [4, 8, 16] as const;

export type Megapixels = (typeof PICTURE_MP)[number];

export const DEFAULT_MP: Megapixels = 16;

export const isMegapixels = (v: unknown): v is Megapixels => PICTURE_MP.includes(v as Megapixels);
