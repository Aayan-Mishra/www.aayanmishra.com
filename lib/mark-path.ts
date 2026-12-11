// The shape of the assistant's mark (components/ui/mark.tsx), kept free of React and browser
// APIs so the server can draw it too (app/opengraph-image.tsx).

export type MarkMotion = {
  spin: number; // how fast the lobes turn
  ripple: number; // a wave running round the outline
  core: number; // how much the hole wobbles
  breathe: number; // the whole mark growing and shrinking
  lobes: number; // how pronounced the three lobes are
  hole: number; // size of the hole (1 = normal)
  look: number; // how far the hole wanders from the centre (it "looks around")
  open: number; // how open the hole is (1 = round, near 0 = a closed slit)
};

const CENTER = 12;
const RADIUS = 8.9; // outer radius (viewBox is 24)
const HOLE = 3.4; // inner radius
export const MARK_START = -Math.PI / 2; // one lobe points up

/** The mark at rest. */
export const MARK_REST: MarkMotion = { spin: 0, ripple: 0, core: 0, breathe: 0, lobes: 0.17, hole: 1, look: 0, open: 1 };

const r2 = (n: number) => Math.round(n * 100) / 100;

/** SVG path for the mark at a given rotation, time and amount of motion (viewBox 0 0 24 24). */
export function markOutline(phase: number, t: number, m: MarkMotion) {
  const scale = 1 + m.breathe * Math.sin(t * 2.6);
  let d = "";
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const r = RADIUS * scale * (1 + m.lobes * Math.cos(3 * (a - phase)) + m.ripple * Math.sin(5 * a + t * 2.4));
    d += `${i ? "L" : "M"}${r2(CENTER + r * Math.cos(a))} ${r2(CENTER + r * Math.sin(a))}`;
  }
  d += "Z";
  // the hole wanders in a slow figure of eight, and closes to a slit as `open` drops
  const cx = CENTER + m.look * Math.sin(t * 1.5);
  const cy = CENTER + m.look * 0.45 * Math.sin(t * 3);
  const wide = 1 + (1 - m.open) * 0.18;
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const r = HOLE * m.hole * (1 + m.core * Math.sin(2 * a - t * 3.1));
    d += `${i ? "L" : "M"}${r2(cx + r * Math.cos(a) * wide)} ${r2(cy + r * Math.sin(a) * m.open)}`;
  }
  return d + "Z";
}

export const MARK_PATH = markOutline(MARK_START, 0, MARK_REST);
