"use client";

import { animate, easeInOut, motion, useMotionValue, useMotionValueEvent, useReducedMotion, useTransform, type MotionValue } from "motion/react";
import { useEffect, useState } from "react";
import { siMclaren } from "simple-icons";
import type { GlossaryArt } from "@/lib/glossary";
import { brandColors } from "@/lib/skill-icons";
import { SkillLogo } from "./skill-chip";

/** Small animated illustration on the side of a term's preview card. */
export function TermArt({ art }: { art: GlossaryArt }) {
  if (art === "mclaren") return <McLarenArt />;
  if (art === "super-hornet") return <HornetArt />;
  if (art === "sydney") return <SydneyArt />;
  return (
    <div className="absolute inset-0 grid place-items-center bg-muted/40 text-foreground">
      {art === "machine-learning" && <LearnArt />}
      {art === "transformers" && <AttentionArt />}
      {art === "diffusion" && <DiffusionArt />}
    </div>
  );
}

const svgClass = "h-[86%] max-h-[150px] w-auto";

/** A skill card's illustration: just the skill's logo in its brand colour. */
export function SkillArt({ name }: { name: string }) {
  const c = brandColors(name);
  return (
    <div
      className="absolute inset-0 grid place-items-center bg-muted/40"
      style={{ "--brand": c.light, "--brand-dark": c.dark } as React.CSSProperties}
    >
      <SkillLogo name={name} className="size-12 text-(--brand) dark:text-(--brand-dark)" />
    </div>
  );
}

/* Machine learning: a model learns a boundary between two kinds of example (rings and dots),
   then labels a point it has never seen. Points on the wrong side of the boundary are circled
   until training fixes them, and the epoch / accuracy readout is worked out from the drawing. */
type Curve = readonly [number, number, number, number, number, number, number, number]; // x0 y0 c1 c2 x1 y1
const BOUNDARY: readonly Curve[] = [
  [6, 62, 50, 64, 90, 74, 134, 80], // epoch 1: nearly flat, tilted the wrong way
  [6, 78, 48, 84, 84, 56, 134, 60],
  [6, 86, 52, 92, 76, 50, 134, 46],
  [6, 96, 54, 104, 66, 30, 134, 36], // trained: an S-curve
];
const EPOCHS = [1, 8, 20, 40];
const RINGS = [[18, 72], [30, 86], [36, 62], [46, 68], [54, 50], [68, 40], [80, 26], [98, 22], [116, 24], [62, 60]] as const;
const DOTS = [[22, 112], [40, 106], [58, 100], [72, 84], [86, 70], [100, 58], [112, 70], [124, 52], [92, 98], [118, 96]] as const;
const UNSEEN = [34, 99] as const;
const FRAME = { x: 6, y: 10, w: 128, h: 110 };

/** Height of the boundary at x (the curve runs left to right, so sampling it is enough). */
function curveY([x0, y0, c1x, c1y, c2x, c2y, x1, y1]: Curve, x: number) {
  let best = [x0, y0];
  for (let i = 0; i <= 200; i++) {
    const t = i / 200;
    const u = 1 - t;
    const bx = u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x1;
    if (Math.abs(bx - x) < Math.abs(best[0] - x)) best = [bx, u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y1];
  }
  return best[1];
}
const linePath = ([x0, y0, c1x, c1y, c2x, c2y, x1, y1]: Curve) => `M${x0} ${y0} C${c1x} ${c1y} ${c2x} ${c2y} ${x1} ${y1}`;
// the rings' side of the boundary, shaded
const regionPath = (c: Curve) => `${linePath(c)} L${c[6]} ${FRAME.y} L${c[0]} ${FRAME.y} Z`;
// which points each boundary gets wrong (rings belong above it, dots below)
const WRONG = BOUNDARY.map((c) => [
  ...RINGS.map(([x, y]) => y >= curveY(c, x)),
  ...DOTS.map(([x, y]) => y <= curveY(c, x)),
]);
const ACCURACY = WRONG.map((w) => Math.round((100 * w.filter((bad) => !bad).length) / w.length));

// The timeline, in seconds. One clock drives the boundary, the circles, the readout and the new
// point, so they stay in step even when the browser slows animation down.
const SHOW_LINE = [0.45, 0.85]; // the first boundary fades in
const TRAIN_AT = [0.9, 1.55, 2.3, 3.0]; // when the boundary reaches each training step
const ASK = 3.35; // the new point appears as "?"
const LABEL = 4.15; // ...and gets its label
const END = 4.6;

function LearnArt() {
  const still = useReducedMotion();
  const clock = useMotionValue(still ? END : 0);
  const [step, setStep] = useState(still ? 3 : 0);
  const [unseen, setUnseen] = useState<0 | 1 | 2>(still ? 2 : 0); // hidden, "?", labelled

  useEffect(() => {
    if (still) {
      clock.set(END); // reduced motion: show the trained result straight away
      return;
    }
    const run = animate(clock, END, { duration: END, ease: "linear" });
    return () => run.stop();
  }, [still, clock]);
  useMotionValueEvent(clock, "change", (t) => {
    setStep(Math.max(0, TRAIN_AT.filter((at) => t >= at).length - 1));
    setUnseen(t >= LABEL ? 2 : t >= ASK ? 1 : 0);
  });

  const ease = TRAIN_AT.slice(1).map(() => easeInOut);
  const line = useTransform(clock, TRAIN_AT, BOUNDARY.map(linePath), { ease });
  const region = useTransform(clock, TRAIN_AT, BOUNDARY.map(regionPath), { ease });
  const shown = useTransform(clock, SHOW_LINE, [0, 1]);
  const lineOpacity = useTransform(shown, (v) => v * 0.9);
  const points = [...RINGS.map((p) => ({ p, ring: true })), ...DOTS.map((p) => ({ p, ring: false }))];

  return (
    <svg viewBox="0 0 140 140" className={svgClass} aria-hidden>
      <rect x={FRAME.x} y={FRAME.y} width={FRAME.w} height={FRAME.h} rx={9} fill="none" stroke="currentColor" strokeOpacity={0.12} />
      <motion.path d={region} fill="currentColor" fillOpacity={0.07} style={{ opacity: shown }} />
      <motion.path d={line} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" style={{ opacity: lineOpacity }} />

      {points.map(({ p: [x, y] }, i) =>
        WRONG.some((w) => w[i]) ? <WrongMark key={`h${i}`} x={x} y={y} i={i} clock={clock} /> : null,
      )}

      {points.map(({ p: [x, y], ring }, i) => (
        <motion.circle
          key={i}
          cx={x}
          cy={y}
          r={2.5}
          fill={ring ? "none" : "currentColor"}
          fillOpacity={0.85}
          stroke={ring ? "currentColor" : "none"}
          strokeWidth={1.2}
          initial={still ? false : { scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 0.05 + i * 0.02, type: "spring", bounce: 0.5, duration: 0.4 }}
          style={{ transformOrigin: `${x}px ${y}px` }}
        />
      ))}

      {/* the point it has never seen: a question mark, then its label */}
      {unseen === 1 && (
        <motion.g
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", bounce: 0.5, duration: 0.45 }}
          style={{ transformOrigin: `${UNSEEN[0]}px ${UNSEEN[1]}px` }}
        >
          <circle cx={UNSEEN[0]} cy={UNSEEN[1]} r={4.2} fill="none" stroke="currentColor" strokeWidth={1} strokeDasharray="1.6 1.4" />
          <text x={UNSEEN[0]} y={UNSEEN[1] + 2} fontSize={5.5} textAnchor="middle" className="fill-current font-mono">
            ?
          </text>
        </motion.g>
      )}
      {unseen === 2 && (
        <>
          {!still && (
            <motion.circle
              cx={UNSEEN[0]}
              cy={UNSEEN[1]}
              fill="none"
              stroke="currentColor"
              strokeWidth={0.8}
              initial={{ r: 3, opacity: 0.7 }}
              animate={{ r: 11, opacity: 0 }}
              transition={{ duration: 0.8, ease: "easeOut" }}
            />
          )}
          <motion.circle
            cx={UNSEEN[0]}
            cy={UNSEEN[1]}
            r={3.4}
            fill="currentColor"
            initial={still ? false : { scale: 0.4 }}
            animate={{ scale: 1 }}
            transition={{ type: "spring", bounce: 0.55, duration: 0.45 }}
            style={{ transformOrigin: `${UNSEEN[0]}px ${UNSEEN[1]}px` }}
          />
        </>
      )}

      <g className="fill-current font-mono" fontSize={7} opacity={0.5}>
        <text x={FRAME.x + 1} y={133}>
          epoch {String(EPOCHS[step]).padStart(2, "0")}
        </text>
        <text x={FRAME.x + FRAME.w - 1} y={133} textAnchor="end">
          acc {ACCURACY[step]}%
        </text>
      </g>
    </svg>
  );
}

/** A dashed circle around a point the boundary currently gets wrong. */
function WrongMark({ x, y, i, clock }: { x: number; y: number; i: number; clock: MotionValue<number> }) {
  const on = WRONG.map((w) => (w[i] ? 0.6 : 0));
  const opacity = useTransform(clock, [SHOW_LINE[0], SHOW_LINE[1], ...TRAIN_AT.slice(1)], [0, on[0], ...on.slice(1)], {
    ease: easeInOut,
  });
  return (
    <motion.circle cx={x} cy={y} r={5.6} fill="none" stroke="currentColor" strokeWidth={0.9} strokeDasharray="1.6 1.6" style={{ opacity }} />
  );
}

/* Transformers: each word attends to the others; line weight is how much. */
const TOKENS = ["The", "model", "reads", "every", "word"];
const WEIGHTS = [
  [0.55, 0.3, 0.05, 0.05, 0.05],
  [0.2, 0.35, 0.3, 0.05, 0.1],
  [0.05, 0.45, 0.2, 0.1, 0.2],
  [0.05, 0.05, 0.15, 0.3, 0.45],
  [0.05, 0.2, 0.35, 0.25, 0.15],
];
const rowY = (i: number) => 18 + i * 23;

function AttentionArt() {
  const still = useReducedMotion();
  const [focus, setFocus] = useState(1);
  useEffect(() => {
    if (still) return;
    const t = setInterval(() => setFocus((f) => (f + 1) % TOKENS.length), 1500);
    return () => clearInterval(t);
  }, [still]);
  const w = WEIGHTS[focus];

  return (
    <svg viewBox="0 0 140 140" className={svgClass} aria-hidden>
      {TOKENS.map((_, j) => (
        <motion.path
          key={j}
          d={`M52 ${rowY(focus)} C70 ${rowY(focus)}, 70 ${rowY(j)}, 88 ${rowY(j)}`}
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          animate={{ d: `M52 ${rowY(focus)} C70 ${rowY(focus)}, 70 ${rowY(j)}, 88 ${rowY(j)}`, opacity: 0.12 + w[j] * 0.88, strokeWidth: 0.6 + w[j] * 3.2 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        />
      ))}
      {TOKENS.map((t, i) => (
        <g key={`l${t}`}>
          <motion.rect
            x={6}
            y={rowY(i) - 8}
            width={46}
            height={16}
            rx={5}
            fill="currentColor"
            animate={{ fillOpacity: i === focus ? 0.92 : 0.08 }}
            transition={{ duration: 0.35 }}
          />
          <motion.text
            x={29}
            y={rowY(i) + 3}
            textAnchor="middle"
            fontSize={8.5}
            className="fill-current"
            animate={{ opacity: i === focus ? 0 : 0.75 }}
            transition={{ duration: 0.25 }}
          >
            {t}
          </motion.text>
          <motion.text
            x={29}
            y={rowY(i) + 3}
            textAnchor="middle"
            fontSize={8.5}
            fontWeight={600}
            className="fill-background"
            animate={{ opacity: i === focus ? 1 : 0 }}
            transition={{ duration: 0.25 }}
          >
            {t}
          </motion.text>
        </g>
      ))}
      {TOKENS.map((t, j) => (
        <g key={`r${t}`}>
          <motion.rect
            x={88}
            y={rowY(j) - 8}
            width={46}
            height={16}
            rx={5}
            fill="currentColor"
            animate={{ fillOpacity: 0.06 + w[j] * 0.35 }}
            transition={{ duration: 0.5 }}
          />
          <text x={111} y={rowY(j) + 3} textAnchor="middle" fontSize={8.5} className="fill-current" opacity={0.8}>
            {t}
          </text>
        </g>
      ))}
      <text x={70} y={134} textAnchor="middle" fontSize={8} className="fill-current font-mono" opacity={0.45}>
        attention
      </text>
    </svg>
  );
}

/* Diffusion: a picture (sun over hills) is recovered from noise one step at a time. */
const PICTURE = [
  ".........",
  ".....oOo.",
  ".....OOO.",
  ".....oOo.",
  ".........",
  ".o.......",
  "oOo...o..",
  "OOOo.oOoo",
  "OOOOOOOOO",
];
const TARGET = PICTURE.flatMap((row) => [...row].map((c) => (c === "O" ? 0.9 : c === "o" ? 0.45 : 0.06)));
const STEPS = 8;
const CELL = 11;
const GAP_PX = 2;
const GRID = 9 * CELL + 8 * GAP_PX;

const noiseFrame = () => TARGET.map(() => Math.random());

function DiffusionArt() {
  const still = useReducedMotion();
  const [state, setState] = useState<{ step: number; noise: number[] }>({ step: still ? 0 : STEPS, noise: TARGET.map(() => 0.5) });

  useEffect(() => {
    if (still) return;
    let step = STEPS;
    let t: ReturnType<typeof setTimeout>;
    const tick = () => {
      setState({ step, noise: noiseFrame() });
      if (step > 0) {
        step -= 1;
        t = setTimeout(tick, 280);
      } else {
        // hold the clean picture, then start again from pure noise
        t = setTimeout(() => {
          step = STEPS;
          tick();
        }, 2200);
      }
    };
    tick();
    return () => clearTimeout(t);
  }, [still]);

  const a = state.step / STEPS; // how much noise is left
  const off = (140 - GRID) / 2;

  return (
    <svg viewBox="0 0 140 140" className={svgClass} aria-hidden>
      {TARGET.map((v, i) => {
        const value = v * (1 - a) + state.noise[i] * a;
        return (
          <rect
            key={i}
            x={off + (i % 9) * (CELL + GAP_PX)}
            y={off - 6 + Math.floor(i / 9) * (CELL + GAP_PX)}
            width={CELL}
            height={CELL}
            rx={2.5}
            fill="currentColor"
            fillOpacity={0.05 + value * 0.85}
            style={{ transition: "fill-opacity 260ms ease-out" }}
          />
        );
      })}
      <text x={70} y={134} textAnchor="middle" fontSize={8} className="fill-current font-mono" opacity={0.45}>
        {state.step === 0 ? "denoised" : `step ${STEPS - state.step}/${STEPS}`}
      </text>
    </svg>
  );
}

/* Sydney: two photos of the harbour that take turns. `position` keeps the landmark in view when
   the photo is cropped to the card's tall side panel. */
const SYDNEY = [
  { src: "/images/sydney-barangaroo.webp", alt: "Barangaroo's towers lit up at night across the harbour", position: "33% 50%" },
  { src: "/images/sydney-harbour.webp", alt: "The Sydney Opera House and Harbour Bridge at dusk", position: "24% 50%" },
];

function SydneyArt() {
  const still = useReducedMotion();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (still) return;
    const id = setInterval(() => setShown((i) => (i + 1) % SYDNEY.length), 4500);
    return () => clearInterval(id);
  }, [still]);
  return (
    <div className="absolute inset-0 bg-[#0B1424]">
      {SYDNEY.map((p, i) => (
        <motion.img
          key={p.src}
          src={p.src}
          alt={p.alt}
          className="absolute inset-0 size-full object-cover"
          style={{ objectPosition: p.position }}
          initial={{ opacity: 0 }}
          animate={{ opacity: i === shown ? 1 : 0 }}
          transition={{ duration: still ? 0 : 1.2, ease: "easeInOut" }}
        />
      ))}
    </div>
  );
}

/* Super Hornet: a photo of one in flight, on a panel the same blue as its sky so the photo's
   edges disappear. */
function HornetArt() {
  const still = useReducedMotion();
  return (
    <div
      className="absolute inset-0 flex items-center justify-center overflow-hidden"
      style={{ background: "linear-gradient(#99B0D2, #97AACA)" }}
    >
      <motion.img
        src="/images/super-hornet.webp"
        alt="An F/A-18F Super Hornet in flight"
        className="max-h-full max-w-full scale-[1.15] [mask-image:linear-gradient(to_bottom,transparent,black_12%,black_88%,transparent)]"
        initial={still ? false : { x: 20, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ delay: 0.1, type: "spring", bounce: 0.15, duration: 0.7 }}
      />
    </div>
  );
}

/* McLaren: papaya, the wordmark, and a few speed streaks. */
const STREAKS = [
  { top: "18%", w: "45%", d: 1.1, delay: 0 },
  { top: "34%", w: "30%", d: 0.8, delay: 0.5 },
  { top: "70%", w: "55%", d: 1.3, delay: 0.2 },
  { top: "84%", w: "25%", d: 0.9, delay: 0.8 },
];

function McLarenArt() {
  const still = useReducedMotion();
  return (
    <div className="absolute inset-0 grid place-items-center overflow-hidden" style={{ background: "#FF8000" }}>
      {!still &&
        STREAKS.map((s, i) => (
          <motion.span
            key={i}
            aria-hidden
            className="absolute right-0 h-px rounded-full bg-white/60"
            style={{ top: s.top, width: s.w }}
            initial={{ x: "110%" }}
            animate={{ x: "-260%" }}
            transition={{ duration: s.d, delay: s.delay, repeat: Infinity, repeatDelay: 0.6, ease: "easeIn" }}
          />
        ))}
      <motion.svg
        viewBox="0 0 24 24"
        className="relative w-[78%] text-[#1a1a1a]"
        fill="currentColor"
        role="img"
        aria-label="McLaren"
        initial={still ? false : { x: -14, opacity: 0, filter: "blur(4px)" }}
        animate={{ x: 0, opacity: 1, filter: "blur(0px)" }}
        transition={{ delay: 0.15, type: "spring", bounce: 0.2, duration: 0.6 }}
      >
        <path d={siMclaren.path} />
      </motion.svg>
    </div>
  );
}
