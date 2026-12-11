// The shape of the assistant's mark (components/ui/mark.tsx), kept free of React and browser
// APIs so the server can draw it too (app/opengraph-image.tsx).

export type MarkMotion = { spin: number; ripple: number; core: number; breathe: number };

const CENTER = 12;
const RADIUS = 8.9; // outer radius (viewBox is 24)
const LOBES = 0.17; // how pronounced the three lobes are
const HOLE = 3.4; // inner radius
export const MARK_START = -Math.PI / 2; // one lobe points up

const r2 = (n: number) => Math.round(n * 100) / 100;

/** SVG path for the mark at a given rotation, time and amount of motion (viewBox 0 0 24 24). */
export function markOutline(phase: number, t: number, m: MarkMotion) {
  const scale = 1 + m.breathe * Math.sin(t * 2.6);
  let d = "";
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const r = RADIUS * scale * (1 + LOBES * Math.cos(3 * (a - phase)) + m.ripple * Math.sin(5 * a + t * 2.4));
    d += `${i ? "L" : "M"}${r2(CENTER + r * Math.cos(a))} ${r2(CENTER + r * Math.sin(a))}`;
  }
  d += "Z";
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const r = HOLE * (1 + m.core * Math.sin(2 * a - t * 3.1));
    d += `${i ? "L" : "M"}${r2(CENTER + r * Math.cos(a))} ${r2(CENTER + r * Math.sin(a))}`;
  }
  return d + "Z";
}

/** The mark at rest. */
export const MARK_PATH = markOutline(MARK_START, 0, { spin: 0, ripple: 0, core: 0, breathe: 0 });
