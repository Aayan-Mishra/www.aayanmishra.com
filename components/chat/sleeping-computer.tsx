"use client";

// What the image card shows once the day's GPU time is used up (lib/server/gpu-budget.ts): a little
// ASCII computer, asleep. Its mouth opens and closes as it breathes, a few z's drift up on each breath
// out, and the visitor can turn on its snoring, made in the browser with the Web Audio API.

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ease } from "../ui/primitives";

/** one breath is 8 steps of 400 ms: in for the first five, out for the rest */
const STEP_MS = 400;
const STEPS = 8;
const SNORE_AT = 1;
const SIGH_AT = 5;
const MOUTH = [" _ ", " _ ", " o ", " O ", " O ", " o ", " ~ ", " _ "];
/** the screen brightens a little as it breathes in */
const GLOW = [0.5, 0.55, 0.63, 0.73, 0.8, 0.72, 0.61, 0.54];

const art = (mouth: string) =>
  [
    ".----------------------.",
    "| .------------------. |",
    "| |                  | |",
    "| |   ---      ---   | |",
    "| |                  | |",
    `| |       ${mouth}        | |`,
    "| |                  | |",
    "| '------------------' |",
    "'----------..----------'",
    "      _____||_____      ",
    "    /::::::::::::::\\    ",
    "   '----------------'   ",
  ].join("\n");

/** a short burst of white noise, looped as the breath in the snore */
function noiseBuffer(ctx: AudioContext) {
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

/** A snore: a low buzzy tone fluttering about 28 times a second, with breath through it. */
function snore(ctx: AudioContext, out: AudioNode, noise: AudioBuffer) {
  const at = ctx.currentTime;
  const dur = 1.4;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(0.5, at + 0.55);
  env.gain.linearRampToValueAtTime(0.38, at + 1.0);
  env.gain.linearRampToValueAtTime(0, at + dur);
  env.connect(out);

  // the flutter: the tone's loudness rises and falls quickly
  const flutter = ctx.createGain();
  flutter.gain.value = 0.55;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 28;
  const depth = ctx.createGain();
  depth.gain.value = 0.45;
  lfo.connect(depth).connect(flutter.gain);
  flutter.connect(env);

  const low = ctx.createBiquadFilter();
  low.type = "lowpass";
  low.frequency.value = 420;
  low.Q.value = 1.2;
  low.connect(flutter);

  const tone = ctx.createOscillator();
  tone.type = "sawtooth";
  tone.frequency.setValueAtTime(68, at);
  tone.frequency.linearRampToValueAtTime(84, at + dur);
  tone.connect(low);

  const breath = ctx.createBufferSource();
  breath.buffer = noise;
  breath.loop = true;
  const breathGain = ctx.createGain();
  breathGain.gain.value = 0.35;
  breath.connect(breathGain).connect(low);

  for (const node of [lfo, tone, breath]) {
    node.start(at);
    node.stop(at + dur + 0.05);
  }
}

/** The breath out: soft, airy noise. */
function sigh(ctx: AudioContext, out: AudioNode, noise: AudioBuffer) {
  const at = ctx.currentTime;
  const dur = 0.9;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(0.07, at + 0.2);
  env.gain.linearRampToValueAtTime(0, at + dur);
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 1100;
  band.Q.value = 0.6;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  src.connect(band).connect(env).connect(out);
  src.start(at);
  src.stop(at + dur + 0.05);
}

type Zs = { id: number };

/** The sleeping computer and its caption; `back` is when GPU time returns ("in about 5 hours"). */
export function SleepingComputer({ back }: { back?: string }) {
  const still = useReducedMotion();
  const [step, setStep] = useState(3);
  const [zs, setZs] = useState<Zs[]>([]);
  const [sound, setSound] = useState(false);
  const audio = useRef<{ ctx: AudioContext; out: GainNode; noise: AudioBuffer } | null>(null);
  const breath = useRef({ i: 3, n: 0 });

  // breathing, and the snore on each breath in while the sound is on
  useEffect(() => {
    if (still && !sound) return;
    const b = breath.current;
    const id = setInterval(() => {
      const i = (b.i = (b.i + 1) % STEPS);
      if (!still) setStep(i);
      const a = audio.current;
      if (sound && a) {
        if (i === SNORE_AT) snore(a.ctx, a.out, a.noise);
        if (i === SIGH_AT) sigh(a.ctx, a.out, a.noise);
      }
      if (!still && i === SIGH_AT) {
        const z = { id: ++b.n };
        setZs((list) => [...list.slice(-2), z]);
      }
    }, STEP_MS);
    return () => clearInterval(id);
  }, [still, sound]);

  // the sound is the visitor's choice; stop it when the card goes
  useEffect(() => () => void audio.current?.ctx.close(), []);

  function toggleSound() {
    if (!sound) {
      if (!audio.current) {
        const ctx = new AudioContext();
        const out = ctx.createGain();
        out.gain.value = 0.55;
        out.connect(ctx.destination);
        audio.current = { ctx, out, noise: noiseBuffer(ctx) };
      }
      void audio.current.ctx.resume();
    } else {
      void audio.current?.ctx.suspend();
    }
    setSound(!sound);
  }

  return (
    <div className="flex flex-col items-center px-4 pt-5 pb-4 text-center">
      <div className="relative" aria-hidden>
        <motion.pre
          animate={{ opacity: still ? 0.7 : GLOW[step] }}
          transition={{ duration: STEP_MS / 1000, ease: "easeInOut" }}
          className="font-mono text-[12px] leading-[1.2] text-foreground select-none"
        >
          {art(MOUTH[still ? 3 : step])}
        </motion.pre>
        <div className="pointer-events-none absolute top-3 -right-6 h-12 w-12">
          {still ? (
            <span className="absolute bottom-0 left-1 font-mono text-[14px] text-foreground/70">z Z</span>
          ) : (
            <AnimatePresence>
              {zs.map((z) => (
                <motion.span key={z.id} className="absolute bottom-0 left-0 flex items-end gap-0.5 font-mono font-medium text-foreground/80">
                  {["z", "z", "Z"].map((c, k) => (
                    <motion.span
                      key={k}
                      initial={{ opacity: 0, x: 0, y: 6 }}
                      animate={{ opacity: [0, 1, 0], x: 8 + k * 6, y: -24 - k * 10 }}
                      transition={{ duration: 2.4, delay: k * 0.25, ease: "easeOut" }}
                      onAnimationComplete={() => k === 2 && setZs((list) => list.filter((x) => x.id !== z.id))}
                      style={{ fontSize: 12 + k * 3 }}
                    >
                      {c}
                    </motion.span>
                  ))}
                </motion.span>
              ))}
            </AnimatePresence>
          )}
        </div>
      </div>
      <p className="mt-4 text-sm font-medium text-foreground">Out of GPU time for today</p>
      <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
        The image makers are asleep. They're back {back ?? "tomorrow"}.
      </p>
      <button
        type="button"
        onClick={toggleSound}
        aria-pressed={sound}
        className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground focus-visible:border-foreground/40 focus-visible:outline-none"
      >
        {sound ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
        {sound ? "Let it sleep quietly" : "Hear it snore"}
      </button>
    </div>
  );
}

/** The card on its own, when the image step couldn't start because GPU time was already used up. */
export function SleepingCard({ back }: { back?: string }) {
  return (
    <motion.figure
      initial={{ opacity: 0, y: 8, filter: "blur(6px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      transition={{ duration: 0.45, ease }}
      aria-label="Out of GPU time for today"
      className="w-full max-w-[400px] overflow-hidden rounded-2xl border border-border bg-surface"
    >
      <SleepingComputer back={back} />
    </motion.figure>
  );
}
