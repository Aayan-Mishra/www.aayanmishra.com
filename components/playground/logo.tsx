// Odyssey Playground's logo: Bloom holding up a picture it made, in front of its lower-right lobe
// (where it holds its pen when it writes), and looking at it. Drawn from Bloom's own shape in
// lib/mark-path.ts, so the two always match. One colour (currentColor): the eyes, the gap round the
// picture and the little landscape in it are cut out, so it works on any background.

import { useId } from "react";
import { MARK_START, eyeBox, markOutline } from "@/lib/mark-path";
import { cn } from "@/lib/utils";

// centred on Bloom and the picture together (the picture sticks out to the lower right)
const VIEWBOX = "0.6 -0.2 25 25";
const OUTLINE = markOutline(MARK_START);
// looking down and to the right, at the picture
const EYES = ([-1, 1] as const).map((side) => eyeBox(side, 0.55, 0.45));
const CARD = { x: 18.3, y: 18.9, w: 9.2, h: 7.2, r: 1.5, angle: -9 };
const CARD_AT = `translate(${CARD.x} ${CARD.y}) rotate(${CARD.angle})`;
const GAP = 1.25; // cut out of Bloom round the picture, so the picture reads as in front
// the picture: a sun and two hills, drawn round the card's middle
const SUN = { cx: -2.1, cy: -1.35, r: 1 };
const HILLS = "M-3.2 2.25L-0.8 -0.55L0.7 1.05L1.85 -0.2L3.2 2.25Z";

const card = (pad: number) => ({
  x: -CARD.w / 2 - pad,
  y: -CARD.h / 2 - pad,
  width: CARD.w + 2 * pad,
  height: CARD.h + 2 * pad,
  rx: CARD.r + pad,
});

/** The logo with fixed mask ids `uid`: for places that can't use hooks (the tab icon). */
export function LogoShape({
  uid,
  className,
  size,
  color = "currentColor",
}: {
  uid: string;
  className?: string;
  size?: number;
  /** a set colour, where currentColor isn't followed (the tab icon) */
  color?: string;
}) {
  return (
    <svg viewBox={VIEWBOX} width={size} height={size} aria-hidden className={className}>
      <defs>
        <mask id={`${uid}-body`} maskUnits="userSpaceOnUse" x="-10" y="-10" width="44" height="44">
          <rect x="-10" y="-10" width="44" height="44" fill="white" />
          {EYES.map((e) => (
            <rect key={e.cx} x={e.x} y={e.y} width={e.w} height={e.h} rx={e.r} fill="black" />
          ))}
          <rect transform={CARD_AT} {...card(GAP)} fill="black" />
        </mask>
        <mask id={`${uid}-card`} maskUnits="userSpaceOnUse" x="-10" y="-10" width="20" height="20">
          <rect x="-10" y="-10" width="20" height="20" fill="white" />
          <circle {...SUN} fill="black" />
          <path d={HILLS} fill="black" stroke="black" strokeWidth={0.5} strokeLinejoin="round" />
        </mask>
      </defs>
      <path d={OUTLINE} fill={color} mask={`url(#${uid}-body)`} />
      <g transform={CARD_AT} mask={`url(#${uid}-card)`}>
        <rect {...card(0)} fill={color} />
      </g>
    </svg>
  );
}

export function PlaygroundLogo({ className }: { className?: string }) {
  const uid = `pg${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return <LogoShape uid={uid} className={cn("size-5 shrink-0 overflow-visible", className)} />;
}
