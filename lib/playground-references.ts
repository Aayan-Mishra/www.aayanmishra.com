// Reference pictures in Odyssey Playground: up to four pictures that what's made is based on, such as
// someone or something to show again, a place, a look to borrow, or a picture to change. They come from the
// person's device or their Library. The page (components/playground/references.tsx) shrinks a device's picture
// before it's sent, the server (lib/server/references.ts) checks it and passes it on, and the Space
// (spaces/odyssey-pro/odyssey_pro/h3.py) reads it at the same size: change them together. A
// picture from someone's device isn't kept: it's only sent to the Space, which deletes it once it's been read.
// The exception is one they put in a project's References, to use again (lib/server/projects.ts).

import type { Megapixels } from "./picture-size";

export const MAX_REFERENCES = 4;

/** how many a project keeps (supabase/migrations/…_playground_references.sql says the same) */
export const PROJECT_REFERENCES = 8;

/** a picture drawn from references is at most this big, so it still fits and finishes in time */
export const REFERENCE_MAX_MP: Megapixels = 8;

/** the short side a reference is read at, and how many times longer than that its long side can be */
export const REFERENCE_SIDE = 1024;
export const REFERENCE_LONGEST = 2;

/** the biggest one from a device; four of them fit in one request (Vercel takes up to 4.5 MB) */
export const REFERENCE_MAX_BYTES = 1_000_000;

/** The size a picture is made at: what was picked, or the most there can be with references. */
export const sizeWith = (references: number, megapixels: Megapixels): Megapixels => (references && megapixels > REFERENCE_MAX_MP ? REFERENCE_MAX_MP : megapixels);
