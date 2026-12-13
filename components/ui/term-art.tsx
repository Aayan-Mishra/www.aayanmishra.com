"use client";

import { animate, motion, useMotionValue, useMotionValueEvent, useReducedMotion } from "motion/react";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { siMclaren } from "simple-icons";
import type { GlossaryArt } from "@/lib/glossary";
import { brandColors } from "@/lib/skill-icons";
import { SkillLogo } from "./skill-chip";

/** Small animated illustration on the side of a term's preview card. */
export function TermArt({ art }: { art: GlossaryArt }) {
  if (art === "mclaren") return <McLarenArt />;
  if (art === "super-hornet") return <HornetArt />;
  if (art === "sydney") return <SydneyArt />;
  if (art === "machine-learning") return <LearnArt />;
  if (art === "transformers") return <AttentionArt />;
  return <DiffusionArt />;
}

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

/* The three concept cards each show one of my own projects doing the thing the card describes,
   the same way it appears in that project's video. Each runs on one looping clock, so its parts
   stay in step even when the browser slows animation down. */

/** Seconds from 0 to `length`, starting again at the end; held at `stillAt` under reduced motion. */
function useLoop(length: number, stillAt: number) {
  const still = useReducedMotion() ?? false;
  const t = useMotionValue(still ? stillAt : 0);
  useEffect(() => {
    if (still) {
      t.set(stillAt);
      return;
    }
    const run = animate(t, [0, length], { duration: length, ease: "linear", repeat: Infinity });
    return () => run.stop();
  }, [still, t, length, stillAt]);
  return t;
}
const progress = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));
const smooth = (p: number) => p * p * (3 - 2 * p);
const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

/** A small dark caption in a photo's corner. */
function PhotoCaption({ children }: { children: React.ReactNode }) {
  return (
    <span className="absolute bottom-2 left-2 flex max-w-[calc(100%-16px)] items-center gap-1.5 rounded-md bg-black/55 px-1.5 py-0.5 font-mono text-[10px] text-white/90 backdrop-blur-sm">
      {children}
    </span>
  );
}

/* Machine learning: Stallion learning to spot a fighter jet, as in its video. A general detector's
   loose grey "airplane" box tightens onto the Super Hornet as training runs, then becomes
   Stallion's yellow "fighter-jet" box. */
const JET_PHOTO = { src: "/images/super-hornet.webp", w: 640, h: 425 };
const GUESS = { x: 150, y: 24, w: 470, h: 380 }; // where the untrained box starts: too big and off to one side
const JET = { x: 40, y: 48, w: 548, h: 322 }; // the jet itself, from the photo
const LEARN = { show: 0.25, train: 0.9, learned: 2.9, fade: 5.6, end: 6.2 }; // seconds
const YELLOW = "#FEED00";

function LearnArt() {
  const t = useLoop(LEARN.end, 4);
  const box = useRef<SVGRectElement>(null);
  const tag = useRef<SVGGElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const [learned, setLearned] = useState(false);

  const apply = useCallback((now: number) => {
    const p = smooth(progress(now, LEARN.train, LEARN.learned));
    const r = { x: lerp(GUESS.x, JET.x, p), y: lerp(GUESS.y, JET.y, p), w: lerp(GUESS.w, JET.w, p), h: lerp(GUESS.h, JET.h, p) };
    const shown = Math.min(progress(now, LEARN.show, LEARN.show + 0.35), 1 - progress(now, LEARN.fade, LEARN.end));
    if (box.current) {
      box.current.setAttribute("x", r.x.toFixed(1));
      box.current.setAttribute("y", r.y.toFixed(1));
      box.current.setAttribute("width", r.w.toFixed(1));
      box.current.setAttribute("height", r.h.toFixed(1));
      box.current.style.opacity = shown.toFixed(3);
    }
    if (tag.current) {
      tag.current.setAttribute("transform", `translate(${r.x.toFixed(1)} ${r.y.toFixed(1)})`);
      tag.current.style.opacity = shown.toFixed(3);
    }
    if (bar.current) bar.current.style.transform = `scaleX(${progress(now, LEARN.train, LEARN.learned).toFixed(3)})`;
    setLearned(now >= LEARN.learned && now < LEARN.fade + 0.3);
  }, []);
  useEffect(() => apply(t.get()), [apply, t]);
  useMotionValueEvent(t, "change", apply);

  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: "linear-gradient(#99B0D2, #97AACA)" }}>
      <svg viewBox={`0 0 ${JET_PHOTO.w} ${JET_PHOTO.h}`} className="absolute inset-0 size-full" role="img" aria-label="Stallion learning to spot an F/A-18 Super Hornet">
        <image href={JET_PHOTO.src} width={JET_PHOTO.w} height={JET_PHOTO.h} />
        <rect
          ref={box}
          rx={10}
          fill="none"
          stroke={learned ? YELLOW : "#E4E4E7"}
          strokeWidth={learned ? 7 : 6}
          strokeDasharray={learned ? undefined : "22 14"}
        />
        <g ref={tag}>
          <rect width={learned ? 232 : 186} height={58} rx={10} fill={learned ? YELLOW : "#E4E4E7"} />
          <text x={16} y={40} fontSize={38} fontWeight={600} fill="#18181B" className="font-mono">
            {learned ? "fighter-jet" : "airplane"}
          </text>
        </g>
      </svg>
      <PhotoCaption>
        {learned ? (
          "Stallion"
        ) : (
          <>
            training
            <span className="relative h-[3px] w-8 overflow-hidden rounded-full bg-white/25">
              <span ref={bar} className="absolute inset-0 origin-left rounded-full bg-white" style={{ transform: "scaleX(0)" }} />
            </span>
          </>
        )}
      </PhotoCaption>
    </div>
  );
}

/* Transformers: Athena-3 answering the prompt from its video, one token at a time. As each token
   is written, the earlier words it pays attention to light up, more for the ones that matter most. */
const WORDS = ["Explain", "entropy", "Entropy", "measures", "how", "spread", "out", "energy", "is", "."];
const PROMPT_LENGTH = 2;
// for each word Athena writes: how strongly it attends to each earlier word (by index in WORDS)
const ATTENDS: Record<number, number>[] = [
  { 1: 0.95, 0: 0.35 },
  { 2: 0.85, 0: 0.3 },
  { 3: 0.7, 0: 0.35 },
  { 4: 0.6, 3: 0.55 },
  { 5: 0.95 },
  { 2: 0.65, 5: 0.5, 3: 0.3 },
  { 7: 0.75, 4: 0.4 },
  { 2: 0.45, 8: 0.3 },
];
const TOKEN_AT = (i: number) => 0.6 + i * 0.55;
const WRITE = { done: TOKEN_AT(ATTENDS.length - 1) + 0.55, fade: 7, end: 7.5 };

function AttentionArt() {
  const t = useLoop(WRITE.end, 5);
  const [written, setWritten] = useState(0); // how many reply words are on screen
  const [phase, setPhase] = useState<"writing" | "done" | "fading">("writing");
  const apply = useCallback((now: number) => {
    setWritten(ATTENDS.filter((_, i) => now >= TOKEN_AT(i)).length);
    setPhase(now >= WRITE.fade ? "fading" : now >= WRITE.done ? "done" : "writing");
  }, []);
  useEffect(() => apply(t.get()), [apply, t]);
  useMotionValueEvent(t, "change", apply);

  const writing = written > 0 && phase === "writing";
  const fading = phase === "fading";
  const focus = writing ? ATTENDS[written - 1] : {};
  const word = (i: number) => (
    <span key={i} className="relative">
      <span
        aria-hidden
        className="absolute -inset-x-[2px] -inset-y-px rounded-[3px] bg-current transition-opacity duration-300"
        style={{ opacity: (focus[i] ?? 0) * 0.3 }}
      />
      <span className="relative">{WORDS[i]}</span>
    </span>
  );

  return (
    <div className="absolute inset-0 flex flex-col bg-muted/40 p-3 text-foreground" role="img" aria-label="Athena-3 writing an answer, paying attention to earlier words">
      <p className="flex items-center gap-1.5 font-mono text-[9.5px] text-subtle">
        <span className="size-1.5 rounded-full bg-current" />
        Athena-3-14B
      </p>
      <p className="mt-2 font-mono text-[10px] leading-4 text-muted-foreground">
        › {word(0)} {word(1)}
      </p>
      <motion.p
        className="mt-1.5 text-[12.5px] leading-[19px] font-medium tracking-tight"
        animate={{ opacity: fading ? 0 : 1 }}
        transition={{ duration: 0.4 }}
      >
        {WORDS.slice(PROMPT_LENGTH, PROMPT_LENGTH + written).map((w, k) => {
          const i = PROMPT_LENGTH + k;
          return (
            <Fragment key={i}>
              {k > 0 && w !== "." && " "}
              <motion.span
                className="inline-block"
                initial={{ opacity: 0, y: 2, filter: "blur(3px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                transition={{ duration: 0.3 }}
              >
                {word(i)}
              </motion.span>
            </Fragment>
          );
        })}
        {writing && <span className="ml-0.5 inline-block h-[13px] w-[5px] translate-y-[2px] animate-pulse rounded-[1px] bg-current" />}
      </motion.p>
      <p className="mt-auto pt-2 font-mono text-[9px] text-subtle">{writing ? "attention" : "next-token prediction"}</p>
    </div>
  );
}

/* Diffusion: OdysseyXL 3.0's mountain coming out of noise, as in its video. A coarse field of
   coloured noise fades while the picture sharpens out of a blur, then it all starts again. */
const MOUNTAIN = "/images/terms/odysseyxl-mountain.webp";
const DENOISE = { start: 0.35, clean: 2.6, hold: 5.4, end: 6.0 }; // seconds
const DIFFUSION_STEPS = 30;

export function paintNoise(canvas: HTMLCanvasElement) {
  const c = canvas.getContext("2d");
  if (!c) return;
  const img = c.createImageData(canvas.width, canvas.height);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = 60 + Math.random() * 160;
    img.data[i + 1] = 50 + Math.random() * 140;
    img.data[i + 2] = 70 + Math.random() * 150;
    img.data[i + 3] = 255;
  }
  c.putImageData(img, 0, 0);
}

function DiffusionArt() {
  const t = useLoop(DENOISE.end, DENOISE.clean + 0.5);
  const photo = useRef<HTMLImageElement>(null);
  const noise = useRef<HTMLCanvasElement>(null);
  const lastNoise = useRef(-1);
  const [label, setLabel] = useState(`step 0/${DIFFUSION_STEPS}`);

  const apply = useCallback((now: number) => {
    // p: 0 is pure noise, 1 the finished picture; it runs back to noise before the next loop
    const p = now < DENOISE.hold ? smooth(progress(now, DENOISE.start, DENOISE.clean)) : 1 - smooth(progress(now, DENOISE.hold, DENOISE.end));
    if (photo.current) photo.current.style.filter = `blur(${((1 - p) * 10).toFixed(2)}px) saturate(${(0.4 + 0.6 * p).toFixed(3)})`;
    if (noise.current) {
      noise.current.style.opacity = (1 - p).toFixed(3);
      const frame = Math.floor(now * 12); // new noise 12 times a second, like the video
      if (p < 1 && frame !== lastNoise.current) {
        lastNoise.current = frame;
        paintNoise(noise.current);
      }
    }
    setLabel(p >= 1 ? "OdysseyXL 3.0" : `step ${Math.round(p * DIFFUSION_STEPS)}/${DIFFUSION_STEPS}`);
  }, []);
  useEffect(() => apply(t.get()), [apply, t]);
  useMotionValueEvent(t, "change", apply);

  return (
    <div className="absolute inset-0 overflow-hidden bg-[#2a2420]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={photo}
        src={MOUNTAIN}
        alt="A snow-capped mountain at sunset, made by OdysseyXL 3.0"
        className="absolute inset-0 size-full scale-110 object-cover"
      />
      <canvas ref={noise} width={36} height={36} aria-hidden className="absolute inset-0 size-full object-cover" />
      <PhotoCaption>{label}</PhotoCaption>
    </div>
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
