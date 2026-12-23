// A logo for each model in Pantheon Playground, drawn the way Bloom, Odyssey Pro's own mark, is: one soft solid
// shape with pill-shaped eyes cut out. Athena is her owl; the Atlases hold something up, a lightning bolt for
// Flash and the world for Pro. One colour (currentColor), so they work on any background.

import { useId } from "react";
import { cn } from "@/lib/utils";
import { TempleShape } from "./logo";

const OWL =
  "M3.4 3.4C6 4.6 8.8 4.9 12 4.9C15.2 4.9 18 4.6 20.6 3.4C20.4 5 20.3 6.4 20.7 8C21.1 9.6 21.5 10.8 21.5 12.8C21.5 18.2 17.6 21.7 12 21.7C6.4 21.7 2.5 18.2 2.5 12.8C2.5 10.8 2.9 9.6 3.3 8C3.7 6.4 3.6 5 3.4 3.4Z";
const BEAK = "M10.7 15.1H13.3L12 17.6Z";
const TITAN =
  "M3 7.6C3.2 5.6 5.6 5.6 6.3 7.4C7.6 12 16.4 12 17.7 7.4C18.4 5.6 20.8 5.6 21 7.6C21.2 10 21.6 12.2 21.6 14.6C21.6 19.3 17.5 22.4 12 22.4C6.5 22.4 2.4 19.3 2.4 14.6C2.4 12.2 2.8 10 3 7.6Z";
const BOLT = "M13.3 0.8L8 7.2H11.3L10.7 12L16 5.6H12.7Z";

const Pill = ({ cx, cy, w, h, fill }: { cx: number; cy: number; w: number; h: number; fill: string }) => <rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={w / 2} fill={fill} />;

/** What's drawn in black in `children` is cut out of whatever uses the mask. */
const Cut = ({ id, children }: { id: string; children: React.ReactNode }) => (
  <mask id={id} maskUnits="userSpaceOnUse" x="-2" y="-2" width="28" height="28">
    <rect x="-2" y="-2" width="28" height="28" fill="white" />
    {children}
  </mask>
);

function Athena({ uid }: { uid: string }) {
  return (
    <>
      <Cut id={uid}>
        <circle cx={7.85} cy={11.3} r={3.5} fill="black" />
        <circle cx={16.15} cy={11.3} r={3.5} fill="black" />
        <path d={BEAK} fill="black" stroke="black" strokeWidth={0.8} strokeLinejoin="round" />
      </Cut>
      <path d={OWL} mask={`url(#${uid})`} fill="currentColor" stroke="currentColor" strokeWidth={1.2} strokeLinejoin="round" />
      <Pill cx={8.2} cy={11.3} w={2.1} h={3.6} fill="currentColor" />
      <Pill cx={15.8} cy={11.3} w={2.1} h={3.6} fill="currentColor" />
    </>
  );
}

function Atlas({ uid, holds }: { uid: string; holds: "bolt" | "world" }) {
  return (
    <>
      <Cut id={uid}>
        <Pill cx={9} cy={17.4} w={2.6} h={4.2} fill="black" />
        <Pill cx={15} cy={17.4} w={2.6} h={4.2} fill="black" />
        {/* the hollow between his arms, a little bigger than what he holds */}
        <circle cx={12} cy={6.4} r={6.9} fill="black" />
      </Cut>
      <path d={TITAN} mask={`url(#${uid})`} fill="currentColor" stroke="currentColor" strokeWidth={0.8} strokeLinejoin="round" />
      {holds === "bolt" ? (
        <path d={BOLT} fill="currentColor" stroke="currentColor" strokeWidth={1.3} strokeLinejoin="round" />
      ) : (
        <>
          <Cut id={`${uid}-world`}>
            <g fill="none" stroke="black" strokeWidth={1.1}>
              <ellipse cx={12} cy={6.4} rx={2.5} ry={6.2} />
              <path d="M6 6.4H18" />
            </g>
          </Cut>
          <circle cx={12} cy={6.4} r={5.6} fill="currentColor" mask={`url(#${uid}-world)`} />
        </>
      )}
    </>
  );
}

/** A model's logo by its id, whatever its version or size. One without a logo yet gets the Playground's temple. */
export function ModelLogo({ id, className }: { id: string; className?: string }) {
  const uid = `ml${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const size = cn("size-5 shrink-0 overflow-visible", className);
  const logo = /^athena\b/.test(id) ? <Athena uid={uid} /> : /^atlas-flash\b/.test(id) ? <Atlas uid={uid} holds="bolt" /> : /^atlas-pro\b/.test(id) ? <Atlas uid={uid} holds="world" /> : null;
  if (!logo) return <TempleShape className={size} />;
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={size}>
      {logo}
    </svg>
  );
}
