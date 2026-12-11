// The shape of the agent's mark (components/ui/mark.tsx): a soft three-lobed outline with a face.
// Kept free of React and browser APIs so the server can draw it too (app/icon.tsx, lib/og.tsx).

const CENTER = 12;
const RADIUS = 8.9; // outer radius (viewBox is 24)
const LOBES = 0.17; // how pronounced the three lobes are
export const MARK_START = -Math.PI / 2; // one lobe points up

/** The eyes at rest: distance from the centre line, height, size, and how far they move to look around. */
export const EYE = { x: 3, y: 12.4, w: 2.7, h: 4.6, dx: 1.7, dy: 1.2 };

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The outline at a given rotation and time; `ripple` runs a wave round the edge (viewBox 0 0 24 24). */
export function markOutline(phase: number, t = 0, ripple = 0) {
  let d = "";
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const r = RADIUS * (1 + LOBES * Math.cos(3 * (a - phase)) + ripple * Math.sin(5 * a + t * 2.4));
    d += `${i ? "L" : "M"}${r2(CENTER + r * Math.cos(a))} ${r2(CENTER + r * Math.sin(a))}`;
  }
  return d + "Z";
}

/**
 * One eye (side -1 is the left) as a rounded rectangle. `look` moves it (-1 to 1 each way), and
 * `open` sets how open it is: 0 is shut (a short line), above 1 is wide awake.
 */
export function eyeBox(side: -1 | 1, lookX = 0, lookY = 0, open = 1) {
  const w = EYE.w * (1 + Math.max(0, open - 1) * 0.5);
  const h = Math.max(0.95, EYE.h * Math.max(0, open));
  const cx = CENTER + side * EYE.x + lookX * EYE.dx;
  const cy = EYE.y + lookY * EYE.dy;
  return { x: r2(cx - w / 2), y: r2(cy - h / 2), w: r2(w), h: r2(h), r: r2(Math.min(w, h) / 2), cx: r2(cx), cy: r2(cy) };
}

/** A happy, closed eye (an upturned arc) where the eye at `cx`, `cy` would be, drawn as a stroke. */
export function smilePath(cx: number, cy: number) {
  const w = EYE.w;
  return `M${r2(cx - w * 0.6)} ${r2(cy + w * 0.35)}Q${r2(cx)} ${r2(cy - w * 0.95)} ${r2(cx + w * 0.6)} ${r2(cy + w * 0.35)}`;
}
export const SMILE_WIDTH = r2(EYE.w * 0.72);

const rounded = ({ x, y, w, h, r }: ReturnType<typeof eyeBox>) =>
  `M${r2(x + r)} ${y}H${r2(x + w - r)}A${r} ${r} 0 0 1 ${r2(x + w)} ${r2(y + r)}V${r2(y + h - r)}` +
  `A${r} ${r} 0 0 1 ${r2(x + w - r)} ${r2(y + h)}H${r2(x + r)}A${r} ${r} 0 0 1 ${x} ${r2(y + h - r)}V${r2(y + r)}` +
  `A${r} ${r} 0 0 1 ${r2(x + r)} ${y}Z`;

/** The mark at rest as one path (fill-rule evenodd): the outline with the eyes cut out. */
export const MARK_PATH = markOutline(MARK_START) + rounded(eyeBox(-1)) + rounded(eyeBox(1));
