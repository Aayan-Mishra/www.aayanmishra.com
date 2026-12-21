// Draws a profile icon (lib/profile-icons.ts): a small character on a round background, in Bloom's family
// (lib/mark-path.ts) without being Bloom. Flat colours and simple shapes, so it still reads at 28 pixels.

import type { Icon } from "@/lib/profile-icons";
import { cn } from "@/lib/utils";

const C = 24; // the middle; the viewBox is 48
const r2 = (n: number) => Math.round(n * 100) / 100;

/** A closed outline from its radius at each angle (0 points right, and it goes round clockwise). */
function around(radius: (a: number) => number, cy = C) {
  let d = "";
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    d += `${i ? "L" : "M"}${r2(C + radius(a) * Math.cos(a))} ${r2(cy + radius(a) * Math.sin(a))}`;
  }
  return d + "Z";
}
const UP = -Math.PI / 2;
/** `n` soft lobes, one of them pointing `from` */
const lobes = (r: number, n: number, depth: number, from = UP) => around((a) => r * (1 + depth * Math.cos(n * (a - from))));
/** a soft square, turned by `turn` */
const squarish = (r: number, power: number, turn = 0) =>
  around((a) => r / (Math.abs(Math.cos(a - turn)) ** power + Math.abs(Math.sin(a - turn)) ** power) ** (1 / power));

/** Each body, how high its top is (where a leaf or a hat goes), and where its face sits. */
const SHAPES: Record<Icon["shape"], { d: string; top: number; face: number }> = {
  round: { d: around(() => 16), top: 8, face: 24 },
  clover: { d: lobes(15.4, 4, 0.2, Math.PI / 4), top: 11.4, face: 24 },
  star: { d: lobes(15.8, 5, 0.13), top: 6.2, face: 24.4 },
  cookie: { d: lobes(16, 8, 0.055), top: 7.2, face: 24 },
  sun: { d: lobes(16, 12, 0.065), top: 7, face: 24 },
  square: { d: squarish(14.6, 4.5), top: 9.4, face: 24 },
  diamond: { d: squarish(17.6, 2.7, Math.PI / 4), top: 8.6, face: 24 },
  pebble: { d: around((a) => 15.6 * (1 + 0.1 * Math.cos(2 * a + 0.5) + 0.05 * Math.cos(3 * a + 1.6))), top: 10, face: 24 },
  pick: { d: lobes(15.4, 3, 0.13, -UP), top: 10, face: 22.4 },
  drop: { d: "M24 5.6C26.4 5.6 39 18.4 39 27.4A15 14.2 0 0 1 9 27.4C9 18.4 21.6 5.6 24 5.6Z", top: 5.6, face: 27 },
  ghost: { d: "M9.6 23A14.4 15 0 0 1 38.4 23V37.4C38.4 40.4 35.6 41 33.8 38.8C32 36.6 29.8 36.6 28.6 38.8C27 41.4 21 41.4 19.4 38.8C18.2 36.6 16 36.6 14.2 38.8C12.4 41 9.6 40.4 9.6 37.4Z", top: 8, face: 23 },
  bear: { d: `${around(() => 15, 25.4)}M8.2 13.4a5.6 5.6 0 1 1 11.2 0a5.6 5.6 0 1 1 -11.2 0ZM28.6 13.4a5.6 5.6 0 1 1 11.2 0a5.6 5.6 0 1 1 -11.2 0Z`, top: 10.4, face: 25.4 },
};

const DARK = "#1c1b22";
const LIGHT = "#ffffff";
/** Each body colour, with the face that stands out from it. */
export const BODIES: Record<Icon["colour"], { body: string; face: string }> = {
  slate: { body: "#667085", face: LIGHT },
  brown: { body: "#8f5b33", face: LIGHT },
  red: { body: "#d8433c", face: LIGHT },
  orange: { body: "#f0833a", face: DARK },
  yellow: { body: "#f5b921", face: DARK },
  lime: { body: "#a9cb2f", face: DARK },
  green: { body: "#37863a", face: LIGHT },
  teal: { body: "#0f857b", face: LIGHT },
  sky: { body: "#47b0e6", face: DARK },
  blue: { body: "#2a6fdb", face: LIGHT },
  purple: { body: "#7c50d3", face: LIGHT },
  pink: { body: "#f07cab", face: DARK },
};
export const BACKS: Record<Icon["back"], string> = {
  cloud: "#e6e7ec",
  sand: "#efe3d3",
  rose: "#ffdde2",
  peach: "#ffe3cc",
  lemon: "#fff1bf",
  sage: "#deeeca",
  mint: "#cdf0e6",
  ice: "#d5e8fd",
  lilac: "#e8defc",
  night: "#1f2547",
};

const GAP = 5.6; // from the middle to each eye

function Eye({ kind, x, y, ink, body }: { kind: Icon["eyes"]; x: number; y: number; ink: string; body: string }) {
  const arc = (up: boolean) => (
    <path d={`M${x - 3} ${y + (up ? 1.3 : -0.6)}Q${x} ${y + (up ? -3.3 : 3.2)} ${x + 3} ${y + (up ? 1.3 : -0.6)}`} fill="none" stroke={ink} strokeWidth={2.3} strokeLinecap="round" />
  );
  /** a big eye with something in it */
  const ball = (r: number, dx: number, dy: number, pupil: number) => (
    <>
      <circle cx={x} cy={y} r={r} fill={ink} />
      <circle cx={x + dx} cy={y + dy} r={pupil} fill={body} />
    </>
  );
  switch (kind) {
    case "tall":
      return <rect x={x - 2} y={y - 3.7} width={4} height={7.4} rx={2} fill={ink} />;
    case "dots":
      return <circle cx={x} cy={y} r={2.5} fill={ink} />;
    case "wide":
      return ball(4.7, 0, 0.4, 2.2);
    case "happy":
      return arc(true);
    case "sleepy":
      return arc(false);
    case "wink":
      return x < C ? <Eye kind="tall" x={x} y={y} ink={ink} body={body} /> : arc(true);
    case "side":
      return ball(4.7, 1.9, -0.2, 2.3);
    case "bright":
      return ball(3.9, 1.3, -1.4, 1.25);
  }
}

function Mouth({ kind, y, ink }: { kind: Icon["mouth"]; y: number; ink: string }) {
  const line = { fill: "none", stroke: ink, strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  switch (kind) {
    case "none":
      return null;
    case "smile":
      return <path d={`M${C - 3.2} ${y}Q${C} ${y + 3.6} ${C + 3.2} ${y}`} {...line} />;
    case "grin":
      return <path d={`M${C - 3.8} ${y - 0.4}H${C + 3.8}Q${C + 3.2} ${y + 4} ${C} ${y + 4}Q${C - 3.2} ${y + 4} ${C - 3.8} ${y - 0.4}Z`} fill={ink} stroke={ink} strokeWidth={0.8} strokeLinejoin="round" />;
    case "oh":
      return <ellipse cx={C} cy={y + 1.2} rx={1.8} ry={2.2} fill={ink} />;
    case "flat":
      return <path d={`M${C - 2.4} ${y + 1}H${C + 2.4}`} {...line} />;
    case "curl":
      return <path d={`M${C - 3.8} ${y}Q${C - 1.9} ${y + 3} ${C} ${y}Q${C + 1.9} ${y + 3} ${C + 3.8} ${y}`} {...line} strokeWidth={1.7} />;
  }
}

/** What goes on over everything else; headphones have their band behind the body (see below). */
function Extra({ kind, top, y, ink }: { kind: Icon["extra"]; top: number; y: number; ink: string }) {
  switch (kind) {
    case "blush":
      return [C - 9, C + 9].map((x) => <ellipse key={x} cx={x} cy={y + 5} rx={2.3} ry={1.5} fill="#ff5d7a" opacity={0.65} />);
    case "glasses":
      return (
        <g fill="none" stroke={ink} strokeWidth={1.6}>
          <circle cx={C - GAP} cy={y} r={4.9} />
          <circle cx={C + GAP} cy={y} r={4.9} />
        </g>
      );
    case "leaf":
      return (
        <g>
          <path d={`M${C} ${top + 1.6}V${top - 2.6}`} stroke="#3f7d3a" strokeWidth={1.6} strokeLinecap="round" />
          <path d={`M${C} ${top - 2.2}C${C + 0.6} ${top - 6} ${C + 4.6} ${top - 6.6} ${C + 7} ${top - 5.6}C${C + 6} ${top - 2} ${C + 2.6} ${top - 1} ${C} ${top - 2.2}Z`} fill="#58a84f" />
        </g>
      );
    case "party":
      return (
        <g>
          <path d={`M${C - 5} ${top + 2.4}L${C} ${top - 6.4}L${C + 5} ${top + 2.4}Q${C} ${top + 4} ${C - 5} ${top + 2.4}Z`} fill="#7c5cff" stroke="#ffffff" strokeWidth={0.9} strokeLinejoin="round" />
          <path d={`M${C - 2.7} ${top - 1.4}L${C + 3.6} ${top + 0.2}`} stroke="#ffd84d" strokeWidth={1.5} strokeLinecap="round" />
          <circle cx={C} cy={top - 6.2} r={1.7} fill="#ffd84d" />
        </g>
      );
    default:
      return null;
  }
}

export function ProfileIcon({ icon, className }: { icon: Icon; className?: string }) {
  const { body, face } = BODIES[icon.colour];
  const shape = SHAPES[icon.shape];
  // room for what sits on top
  const drop = icon.extra === "leaf" || icon.extra === "party" ? 3 : 0;
  const eyes = shape.face - (icon.mouth === "none" ? 0 : 2);
  const phones = icon.extra === "headphones";
  const pads = icon.back === "night" ? "#f4f4f5" : "#3f3f46";
  return (
    <svg viewBox="0 0 48 48" aria-hidden className={cn("shrink-0 overflow-hidden rounded-full", className)}>
      <rect width="48" height="48" fill={BACKS[icon.back]} />
      <g transform={drop ? `translate(0 ${drop})` : undefined}>
        {phones && <path d={`M7.4 ${eyes + 1}V22A16.6 16.6 0 0 1 40.6 22V${eyes + 1}`} fill="none" stroke={pads} strokeWidth={2.6} />}
        <path d={shape.d} fill={body} />
        {phones && [5.2, 37.4].map((x) => <rect key={x} x={x} y={eyes - 4} width={5.4} height={10.4} rx={2.7} fill={pads} />)}
        {[C - GAP, C + GAP].map((x) => (
          // smaller behind glasses, so both can be made out
          <g key={x} transform={icon.extra === "glasses" ? `translate(${x} ${eyes}) scale(0.6) translate(${-x} ${-eyes})` : undefined}>
            <Eye kind={icon.eyes} x={x} y={eyes} ink={face} body={body} />
          </g>
        ))}
        <Mouth kind={icon.mouth} y={eyes + 6.6} ink={face} />
        <Extra kind={icon.extra} top={shape.top} y={eyes} ink={face} />
      </g>
    </svg>
  );
}
