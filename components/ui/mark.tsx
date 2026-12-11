"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MARK_START, SMILE_WIDTH, eyeBox, markOutline, smilePath } from "@/lib/mark-path";
import { cn } from "@/lib/utils";

export type MarkState = "idle" | "ambient" | "thinking" | "searching" | "writing" | "stopped" | "powering";

/**
 * The agent's mark: a soft three-lobed shape with a face. The lobes turn while it works, and the
 * eyes show what it's doing:
 *   ambient   -> looks around (welcome screen)
 *   thinking  -> puts its glasses on; eyes up and to the side, lobes turning
 *   searching -> eyes scan from side to side
 *   writing   -> holds a pen; looks down and follows each line, the nib moving with it
 *   idle      -> at rest, blinking now and then; straight after writing it gives a quick happy bounce
 *   stopped   -> eyes shut, slumped a little (cut short or failed)
 *   powering  -> the hidden "wake up" reply: eyes shut, a flicker, then wide awake and two quick
 *                turns (the parent colours it gold meanwhile, then it fades back as the reply starts)
 * With `follow`, an idle or ambient mark looks towards the mouse while it moves (see `lookAt`).
 * Still states stop the animation between blinks, so old replies' marks cost next to nothing.
 */

type Pose = {
  lookX: number; // -1 (left) to 1 (right)
  lookY: number; // -1 (up) to 1 (down)
  open: number; // 0 = shut, 1 = open, above 1 = wide awake
  happy: number; // 1 = smiling, closed eyes
  tilt: number; // degrees
  bob: number; // up and down, in viewBox units
  squash: number; // positive squashes, negative stretches
  spin: number; // how fast the lobes turn
  ripple: number; // a wave running round the outline
  glasses: number; // 0 = off, 1 = on
  pen: number; // 0 = put away, 1 = in hand
};

const REST: Pose = { lookX: 0, lookY: 0, open: 1, happy: 0, tilt: 0, bob: 0, squash: 0, spin: 0, ripple: 0, glasses: 0, pen: 0 };
const KEYS = Object.keys(REST) as (keyof Pose)[];

type Mode = MarkState | "cheer";
type Motion = {
  /** the pose at time `t`, `tau` seconds into the state */
  pose: (t: number, tau: number) => Partial<Pose>;
  /** keeps animating; otherwise it settles and only wakes up to blink */
  moving: boolean;
  blink: boolean;
  /** a whole turn of the mark, in degrees, played as is rather than eased (so 720 ends upright) */
  turn?: (tau: number) => number;
};

const dwell = (s: number) => Math.sign(s) * Math.abs(s) ** 0.45; // lingers at each side
const ASLEEP: Partial<Pose> = { open: 0, lookY: 0.4, tilt: -7, bob: 0.7, squash: 0.05 };
const CHEER_SECONDS = 1.9;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeInOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
// the wake-up's spin: two full turns, starting just after the eyes open
const SPIN_FROM = 1.0;
const SPIN_FOR = 0.9;

const MOTION: Record<Mode, Motion> = {
  idle: { moving: false, blink: true, pose: () => ({}) },
  ambient: {
    moving: true,
    blink: true,
    pose: (t) => ({
      lookX: 0.85 * dwell(Math.sin(t * 0.7)),
      lookY: -0.2 + 0.25 * Math.sin(t * 0.45),
      tilt: 5 * dwell(Math.sin(t * 0.7)),
      bob: 0.25 * Math.sin(t * 1.6),
      spin: 0.25,
    }),
  },
  thinking: {
    moving: true,
    blink: true,
    pose: (t) => ({ lookX: 0.6 + 0.25 * Math.sin(t * 0.9), lookY: -0.85, open: 0.8, tilt: 8, bob: 0.3 * Math.sin(t * 2.2), spin: 1.1, glasses: 1 }),
  },
  searching: {
    moving: true,
    blink: false,
    pose: (t) => ({ lookX: Math.sin(t * 3.4), lookY: 0.05, open: 0.68, tilt: 3 * Math.sin(t * 3.4), bob: 0.18 * Math.sin(t * 6.8), spin: 2.6 }),
  },
  writing: {
    moving: true,
    blink: true,
    pose: (t) => ({
      lookX: -0.8 + 1.6 * ((t % 1.4) / 1.4), // along a line, then back to the start of the next
      lookY: 0.65,
      open: 0.9,
      tilt: -2,
      bob: 0.28 * Math.abs(Math.sin(t * 7)),
      spin: 0.6,
      ripple: 0.03,
      pen: 1,
    }),
  },
  cheer: {
    moving: true,
    blink: false,
    pose: (_, tau) => {
      const hop = Math.abs(Math.sin(tau * 6.5)) * Math.exp(-tau * 2.4);
      return { happy: 1, bob: -1.3 * hop, squash: -0.06 * hop, tilt: -5 * Math.exp(-tau), spin: 0.5 };
    },
  },
  stopped: { moving: false, blink: false, pose: () => ASLEEP },
  powering: {
    moving: true,
    blink: false,
    pose: (_, tau) => {
      if (tau < 0.5) return ASLEEP;
      if (tau < 0.9) return { open: Math.floor(tau * 16) % 2 ? 0.15 : 0.7 }; // a flicker
      // wide awake: it lifts a little while it spins, then lands with a small bounce
      const lift = Math.sin(Math.PI * clamp01((tau - SPIN_FROM) / SPIN_FOR));
      const landed = Math.max(0, tau - SPIN_FROM - SPIN_FOR);
      const hop = Math.abs(Math.sin(landed * 7)) * Math.exp(-landed * 3);
      return { open: 1.15, bob: -0.9 * lift - 0.8 * hop, squash: -0.05 * lift };
    },
    turn: (tau) => 720 * easeInOut(clamp01((tau - SPIN_FROM) / SPIN_FOR)),
  },
};

/*
 * Glasses: two rounded lenses round the eyes, a small bridge, and arms running out through the
 * sides. They're cut out of the body like the eyes, so they work in any colour. While they're on,
 * the eyes move less so they stay inside the lenses.
 */
const LENSES = [6.35, 12.35].map((x) => ({ x, y: 8.9, width: 5.3, height: 6.1, rx: 2.2 }));
const FRAME = "M11.65 11.3Q12 10.75 12.35 11.3M6.35 11.1L2.4 10.2M17.65 11.1L21.6 10.2";
const LENS_HOLD = 0.6;

/*
 * Pen: drawn with its nib at 0,0 pointing down, then held in the lower-right lobe. A slightly wider
 * copy is cut out of the body so the pen reads as in front of it.
 */
const NIB = "M0 0L-1.05 -2.5L1.05 -2.5Z";
const BARREL = { x: -1.2, y: -11, width: 2.4, height: 8.15, rx: 0.7 };
const PEN_AT = { x: 15.4, y: 23.1, angle: 35 };

/*
 * Following the mouse. One listener for the whole page; marks that follow subscribe to be woken
 * when the mouse moves. Touch is ignored: there's no cursor to follow.
 */
const FOLLOW_FOR = 5; // seconds after the mouse stops, then it looks ahead again
const pointer = { x: 0, y: 0, at: -Infinity };
const followers = new Set<() => void>();
const onMove = (e: PointerEvent) => {
  if (e.pointerType === "touch") return;
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.at = performance.now() / 1000;
  followers.forEach((wake) => wake());
};
const onLeave = () => {
  pointer.at = -Infinity;
  followers.forEach((wake) => wake());
};
function follow(wake: () => void) {
  if (!followers.size) {
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
  }
  followers.add(wake);
  return () => {
    followers.delete(wake);
    if (!followers.size) {
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    }
  };
}

/** Where to look to face the mouse, or null if it hasn't moved lately. Close by it's a glance; far away, all the way. */
function lookAt(el: Element | null, now: number): Partial<Pose> | null {
  if (!el || now - pointer.at > FOLLOW_FOR) return null;
  const box = el.getBoundingClientRect();
  if (!box.width) return null;
  const dx = pointer.x - (box.left + box.width / 2);
  const dy = pointer.y - (box.top + box.height / 2);
  const dist = Math.hypot(dx, dy) || 1;
  const reach = dist / (dist + 40 + box.width * 0.45);
  const lookX = (dx / dist) * reach;
  const lookY = (dy / dist) * reach * 0.85;
  return { lookX, lookY, tilt: lookX * 5, bob: -Math.max(0, -lookY) * 0.25 };
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Everything drawn for a pose. The squash pivots on the bottom of the mark, the tilt near its middle. */
function geometry(p: Pose, phase: number, t: number, blink = 1, turn = 0) {
  const hold = 1 - LENS_HOLD * p.glasses;
  const away = 1 - p.pen;
  // while writing, the nib runs along the line with the eyes, with a little wobble like handwriting
  const along = p.lookX * 1.35 * p.pen;
  const scribble = 0.22 * Math.sin(t * 23) * p.pen;
  const wobble = 2.5 * Math.sin(t * 11) * p.pen;
  return {
    transform: `rotate(${r2(turn % 360)} 12 12) translate(0 ${r2(p.bob)}) rotate(${r2(p.tilt)} 12 15) translate(12 21) scale(${r3(1 + p.squash)} ${r3(1 - p.squash)}) translate(-12 -21)`,
    outline: markOutline(phase, t, p.ripple),
    eyes: ([-1, 1] as const).map((side) => eyeBox(side, p.lookX * hold, p.lookY * hold, p.open * blink)),
    open: r2(1 - p.happy),
    happy: r2(p.happy),
    glasses: { transform: `translate(0 ${r2(-3 * (1 - p.glasses))})`, opacity: r2(p.glasses) },
    pen: {
      transform: `translate(${r2(PEN_AT.x + along + 3 * away)} ${r2(PEN_AT.y + scribble + 3 * away)}) rotate(${r2(PEN_AT.angle + wobble + 25 * away)})`,
      opacity: r2(p.pen),
    },
  };
}

function Pen() {
  return (
    <>
      <path d={NIB} />
      <rect {...BARREL} />
    </>
  );
}

export function Mark({ state = "idle", follow: following = false, className }: { state?: MarkState; follow?: boolean; className?: string }) {
  const maskId = `mark${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const svg = useRef<SVGSVGElement>(null);
  const body = useRef<SVGGElement>(null);
  const outline = useRef<SVGPathElement>(null);
  const eyes = useRef<(SVGRectElement | null)[]>([]);
  const smiles = useRef<(SVGPathElement | null)[]>([]);
  const glasses = useRef<SVGGElement>(null);
  const pens = useRef<(SVGGElement | null)[]>([]);
  const live = useRef({
    pose: { ...REST, ...MOTION[state].pose(0, 0) },
    phase: MARK_START,
    t: 0,
    prev: state,
    raf: 0,
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
  });
  // drawn once in the first state; after that the animation owns the attributes
  const [first] = useState(() => geometry(live.current.pose, MARK_START, 0));

  useEffect(() => {
    const s = live.current;
    const cheer = s.prev === "writing" && state === "idle"; // an answer just finished
    s.prev = state;
    let mode: Mode = cheer ? "cheer" : state;
    let start = performance.now() / 1000;

    const paint = (blink = 1, turn = 0) => {
      const g = geometry(s.pose, s.phase, s.t, blink, turn);
      body.current?.setAttribute("transform", g.transform);
      outline.current?.setAttribute("d", g.outline);
      g.eyes.forEach((e, i) => {
        const rect = eyes.current[i];
        if (rect) {
          rect.setAttribute("x", String(e.x));
          rect.setAttribute("y", String(e.y));
          rect.setAttribute("width", String(e.w));
          rect.setAttribute("height", String(e.h));
          rect.setAttribute("rx", String(e.r));
          rect.setAttribute("opacity", String(g.open));
        }
        const smile = smiles.current[i];
        if (smile) {
          smile.setAttribute("d", smilePath(e.cx, e.cy));
          smile.setAttribute("opacity", String(g.happy));
        }
      });
      glasses.current?.setAttribute("transform", g.glasses.transform);
      glasses.current?.setAttribute("opacity", String(g.glasses.opacity));
      pens.current.forEach((pen) => {
        pen?.setAttribute("transform", g.pen.transform);
        pen?.setAttribute("opacity", String(g.pen.opacity));
      });
    };

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      s.pose = { ...REST, ...MOTION[state].pose(0.9, 3) };
      paint();
      return;
    }

    let last = performance.now();
    let blinkAt = start + 1.5 + Math.random() * 3;
    let running = false;
    const tick = (ms: number) => {
      const now = ms / 1000;
      const dt = Math.min(0.05, (ms - last) / 1000);
      last = ms;
      if (mode === "cheer" && now - start > CHEER_SECONDS) {
        mode = "idle";
        start = now;
      }
      const m = MOTION[mode];
      const look = following && (mode === "idle" || mode === "ambient") ? lookAt(svg.current, now) : null;
      const target: Pose = { ...REST, ...(look ?? m.pose(now, now - start)) };
      const ease = 1 - Math.exp(-dt * 10); // smooth hand-off between states
      for (const k of KEYS) s.pose[k] += (target[k] - s.pose[k]) * ease;
      s.t += dt;
      s.phase += s.pose.spin * dt;

      // quick blinks at random, sometimes two in a row
      let blink = 1;
      const since = now - blinkAt;
      if (m.blink && since >= 0 && since < 0.17) blink = 1 - 0.92 * Math.sin((Math.PI * since) / 0.17);
      else if (since >= 0.17) blinkAt = now + (Math.random() < 0.2 ? 0.1 : 2.4 + Math.random() * 3.2);
      paint(blink, m.turn?.(now - start) ?? 0);

      const settled = KEYS.every((k) => Math.abs(s.pose[k] - target[k]) < 0.002);
      if (!m.moving && !look && blink === 1 && settled) {
        running = false;
        if (m.blink) s.timer = setTimeout(wake, Math.max(0, (blinkAt - now) * 1000));
        return;
      }
      s.raf = requestAnimationFrame(tick);
    };
    // starts the animation again after it settled (to blink, or because the mouse moved)
    const wake = () => {
      if (running) return;
      running = true;
      clearTimeout(s.timer);
      last = performance.now();
      s.raf = requestAnimationFrame(tick);
    };
    wake();
    const unfollow = following ? follow(wake) : undefined;
    return () => {
      unfollow?.();
      cancelAnimationFrame(s.raf);
      clearTimeout(s.timer);
    };
  }, [state, following]);

  return (
    <svg ref={svg} viewBox="0 0 24 24" aria-hidden className={cn("size-4 overflow-visible", className)}>
      <defs>
        <mask id={maskId} maskUnits="userSpaceOnUse" x="-8" y="-8" width="40" height="40">
          <rect x="-8" y="-8" width="40" height="40" fill="white" />
          {first.eyes.map((e, i) => (
            <g key={i}>
              <rect
                ref={(el) => {
                  eyes.current[i] = el;
                }}
                x={e.x}
                y={e.y}
                width={e.w}
                height={e.h}
                rx={e.r}
                opacity={first.open}
                fill="black"
              />
              <path
                ref={(el) => {
                  smiles.current[i] = el;
                }}
                d={smilePath(e.cx, e.cy)}
                opacity={first.happy}
                fill="none"
                stroke="black"
                strokeWidth={SMILE_WIDTH}
                strokeLinecap="round"
              />
            </g>
          ))}
          <g
            ref={glasses}
            transform={first.glasses.transform}
            opacity={first.glasses.opacity}
            fill="none"
            stroke="black"
            strokeWidth={0.85}
            strokeLinecap="round"
          >
            {LENSES.map((l) => (
              <rect key={l.x} {...l} />
            ))}
            <path d={FRAME} />
          </g>
          <g
            ref={(el) => {
              pens.current[0] = el;
            }}
            transform={first.pen.transform}
            opacity={first.pen.opacity}
            fill="black"
            stroke="black"
            strokeWidth={1.7}
            strokeLinejoin="round"
          >
            <Pen />
          </g>
        </mask>
      </defs>
      <g ref={body} transform={first.transform}>
        <path ref={outline} d={first.outline} fill="currentColor" mask={`url(#${maskId})`} />
        <g
          ref={(el) => {
            pens.current[1] = el;
          }}
          transform={first.pen.transform}
          opacity={first.pen.opacity}
          fill="currentColor"
          stroke="currentColor"
          strokeWidth={0.3}
          strokeLinejoin="round"
        >
          <Pen />
        </g>
      </g>
    </svg>
  );
}

/** Avatar used next to assistant messages. */
export function MarkAvatar({ state = "idle", follow = false, className }: { state?: MarkState; follow?: boolean; className?: string }) {
  return (
    <div className={cn("grid size-7 shrink-0 place-items-center text-foreground", className)}>
      <Mark state={state} follow={follow} className="size-[22px]" />
    </div>
  );
}
