// Thumbs up or down on what the Playground made, and what people can say was off about it. The database keeps
// each reason's key (supabase/migrations/…_playground_ratings.sql), so the wording here can change without
// losing what's been picked. A new key is a short word in lower case.

export type Rating = { good: boolean; reasons: string[] };

/** What can be off, in the order it's offered. */
const REASONS: { key: string; label: string; only?: "image" | "video" }[] = [
  { key: "request", label: "Not what I asked for" },
  { key: "words", label: "Wrong words" },
  { key: "count", label: "Wrong number" },
  { key: "people", label: "Faces or hands" },
  { key: "motion", label: "Movement", only: "video" },
  { key: "sound", label: "Sound", only: "video" },
  { key: "odd", label: "Looks odd" },
];

/** The reasons to offer for a picture or a video. */
export const reasonsFor = (kind: "image" | "video") => REASONS.filter((r) => !r.only || r.only === kind);

export const reasonLabel = (key: string) => REASONS.find((r) => r.key === key)?.label ?? key;

/** A rating sent by a page, tidied; undefined if it isn't one. Null takes a rating back. */
export function tidyRating(value: unknown): Rating | null | undefined {
  if (value === null) return null;
  const { good, reasons } = (value ?? {}) as Partial<Rating>;
  if (typeof good !== "boolean" || !Array.isArray(reasons)) return undefined;
  return { good, reasons: good ? [] : REASONS.map((r) => r.key).filter((k) => reasons.includes(k)) };
}
