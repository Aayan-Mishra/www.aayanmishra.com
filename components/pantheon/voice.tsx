"use client";

// Speaking a message instead of typing it. The mound of characters, and the words that fly out of it, are from
// the GlyphMoundVoiceInput component, which played a scripted phrase; here the browser's own speech recognition
// says which words, and the microphone says how loud, so the mound rises as you speak.
//
// The recognition is the browser's: Chrome and Edge have Google and Microsoft do it, and Safari Apple. The sound
// never reaches this site. The microphone is only allowed on this page (next.config.ts), and only while this is
// showing.

import { RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { cn } from "@/lib/utils";

// --- The browser's speech recognition, which TypeScript doesn't know about ---------------------------------------

type Results = ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
type Recogniser = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((e: { results: Results }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type Speech = { SpeechRecognition?: new () => Recogniser; webkitSpeechRecognition?: new () => Recogniser };
const recogniser = () => (window as unknown as Speech).SpeechRecognition ?? (window as unknown as Speech).webkitSpeechRecognition;

/** Whether this browser can turn speech into words (Firefox can't). */
export const useCanSpeak = () => useSyncExternalStore(() => () => {}, () => !!recogniser(), () => false);

const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const PROBLEMS: Record<string, string> = {
  "not-allowed": "This site isn't allowed to use your microphone. You can change that in your browser's settings for it.",
  "service-not-allowed": "Your browser has speech recognition turned off.",
  "audio-capture": "No microphone was found.",
  "no-speech": "I didn't catch any words.",
  network: "Your browser couldn't reach its speech recognition.",
};

// --- The mound -------------------------------------------------------------------------------------------------

const FLIGHT = 0.62;
const RESOLVE = 0.5;

const noise = (a: number, b: number, c: number) => {
  const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return s - Math.floor(s);
};
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v: number) => {
  const x = clamp01(v);
  return x * x * (3 - 2 * x);
};

// characters by level, densest last: punctuation round the edge, letters on the flanks, heavy ones in the core
const TIERS = [".,:;~-=+'", "()/|1?ijltfrxvnuczj", "JUYXCLQ0Zmwqpdbkhao", "*#%&8$BMW@"];
const pick = (v: number) => {
  const tier = TIERS[v < 0.12 ? 0 : v < 0.38 ? 1 : v < 0.62 ? 2 : 3];
  return tier[(Math.random() * tier.length) | 0];
};

type Particle = { born: number; dur: number; x0: number; y0: number; cx: number; cy: number; x1: number; y1: number; size: number };

const INK = "244,244,244";
const MOUND = 62;

type Phase = "starting" | "listening" | "finishing" | "problem";

/**
 * Listens as soon as it's shown, and hands back what was said. `stopsItself`: finish at the first pause, for a
 * message that's sent as soon as it's spoken; otherwise it listens until it's told to stop.
 */
export function VoiceInput({ stopsItself, onDone, onCancel }: { stopsItself: boolean; onDone: (text: string) => void; onCancel: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const said = useRef<HTMLDivElement>(null);
  const spans = useRef<(HTMLSpanElement | null)[]>([]);
  const [phase, setPhase] = useState<Phase>("starting");
  const [problem, setProblem] = useState("");
  const [words, setWords] = useState<string[]>([]);
  const [seconds, setSeconds] = useState(0);
  const [take, setTake] = useState(0);

  // what the drawing loop reads, so it never has to redraw the component
  const eng = useRef({ clock: 0, rose: Infinity, sank: Infinity, spawns: [] as number[], flown: 0, particles: [] as Particle[], chars: [] as string[], level: 0, heard: false });
  const rec = useRef<Recogniser | null>(null);
  const calls = useRef({ onDone, onCancel });
  useEffect(() => {
    calls.current = { onDone, onCancel };
  });

  const finish = useCallback(() => {
    eng.current.sank = Math.min(eng.current.sank, eng.current.clock);
    setPhase((p) => (p === "listening" || p === "starting" ? "finishing" : p));
    rec.current?.stop();
  }, []);

  // --- Listening ---
  useEffect(() => {
    const Recognition = recogniser();
    if (!Recognition) return;
    let here = true;
    let text = "";
    let trouble = "";
    let over = false;
    let sound: { stream: MediaStream; context: AudioContext; timer: ReturnType<typeof setInterval> } | null = null;
    let landing: ReturnType<typeof setTimeout> | undefined;
    const e = eng.current;
    Object.assign(e, { rose: Infinity, sank: Infinity, spawns: [], flown: 0, particles: [], level: 0, heard: false });

    const r = new Recognition();
    rec.current = r;
    r.lang = navigator.language || "en-AU";
    r.interimResults = true;
    // phones repeat themselves when asked to keep going, so there it finishes at a pause
    r.continuous = !stopsItself && !isPhone();
    r.onstart = () => {
      if (!here) return;
      e.rose = e.clock;
      setPhase((p) => (p === "starting" ? "listening" : p));
    };
    r.onresult = ({ results }) => {
      if (!here) return;
      text = Array.from(results, (x) => x[0]?.transcript ?? "").join(" ").replace(/\s+/g, " ").trim();
      const now = text ? text.split(" ") : [];
      // a word flies out when it's first heard; one that's only corrected changes where it is
      e.spawns.length = Math.min(e.spawns.length, now.length);
      e.flown = Math.min(e.flown, now.length);
      while (e.spawns.length < now.length) e.spawns.push(Math.max(e.clock, (e.spawns.at(-1) ?? 0) + 0.07));
      setWords(now);
    };
    r.onerror = ({ error }) => {
      trouble = error;
    };
    r.onend = () => {
      if (!here || over) return;
      over = true;
      e.sank = Math.min(e.sank, e.clock);
      if (!text) {
        setProblem(PROBLEMS[trouble] ?? PROBLEMS["no-speech"]);
        return setPhase("problem");
      }
      setPhase("finishing");
      // lets the last words land first
      const wait = Math.max(0.25, (e.spawns.at(-1) ?? 0) + FLIGHT + 0.3 - e.clock);
      landing = setTimeout(() => here && calls.current.onDone(text), Math.min(1.6, wait) * 1000);
    };
    try {
      r.start();
    } catch {
      r.onend();
    }

    // How loud it is, for the mound. Phones and Safari give the microphone to one thing at a time, and the
    // recognition needs it, so there (anywhere but Chrome, Edge and the like on a computer) it moves by itself.
    if (!isPhone() && "userAgentData" in navigator)
      void navigator.mediaDevices
        ?.getUserMedia({ audio: true })
        .then((stream) => {
          if (!here) return stream.getTracks().forEach((t) => t.stop());
          const context = new AudioContext();
          const analyser = context.createAnalyser();
          analyser.fftSize = 1024;
          context.createMediaStreamSource(stream).connect(analyser);
          const wave = new Float32Array(analyser.fftSize);
          const timer = setInterval(() => {
            analyser.getFloatTimeDomainData(wave);
            const loud = clamp01(Math.sqrt(wave.reduce((n, v) => n + v * v, 0) / wave.length) * 9);
            // up at once, down gently
            e.level = loud > e.level ? loud : e.level * 0.86 + loud * 0.14;
            e.heard = true;
          }, 33);
          sound = { stream, context, timer };
        })
        .catch(() => {});

    return () => {
      here = false;
      clearTimeout(landing);
      r.onstart = r.onresult = r.onerror = r.onend = null;
      r.abort();
      if (rec.current === r) rec.current = null;
      if (sound) {
        clearInterval(sound.timer);
        sound.stream.getTracks().forEach((t) => t.stop());
        void sound.context.close();
      }
    };
  }, [stopsItself, take]);

  // if the browser never says it has finished, don't wait for ever
  useEffect(() => {
    if (phase !== "finishing") return;
    const t = setTimeout(() => rec.current?.onend?.(), 3500);
    return () => clearTimeout(t);
  }, [phase]);

  useEffect(() => {
    if (phase !== "listening") return;
    const from = Date.now();
    const t = setInterval(() => setSeconds(Math.floor((Date.now() - from) / 1000)), 250);
    return () => clearInterval(t);
  }, [phase]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      calls.current.onCancel();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  // keeps the latest words in view
  useEffect(() => {
    const el = said.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [words]);

  // --- Drawing ---
  useEffect(() => {
    const box = card.current;
    const node = canvas.current;
    const ctx = node?.getContext("2d");
    if (!box || !node || !ctx) return;
    const e = eng.current;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let dpr = 1;
    const resize = () => {
      const r = box.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = r.width;
      h = r.height;
      node.width = Math.round(w * dpr);
      node.height = Math.round(h * dpr);
      node.style.width = `${w}px`;
      node.style.height = `${h}px`;
    };
    resize();
    const seen = new ResizeObserver(resize);
    seen.observe(box);

    // the pile keeps its width on a wide card
    const wide = () => Math.min(w, 560);
    const centre = (t: number) => w * 0.5 + (still ? 0 : wide() * (0.035 * Math.sin(t * 0.9) + 0.02 * Math.sin(t * 2.3 + 1)));

    // a pile of sand: straight-ish flanks softened by a curve, a smaller hump that wanders over it, and a third
    // that comes up on either flank now and then; as tall as the voice is loud
    const shape = (x: number, t: number) => {
      const s = wide();
      const c = centre(t);
      const dx = Math.abs(x - c) / (s * 0.33);
      const flank = dx < 1 ? (1 - dx) ** 1.15 : 0;
      const curve = Math.exp(-(((x - c) / (s * 0.15)) ** 2));
      const hump = 0.3 * Math.exp(-(((x - c - (still ? s * 0.08 : s * 0.1 * Math.sin(t * 1.3 + 1))) / (s * 0.06)) ** 2));
      const third = still ? 0 : 0.22 * Math.max(0, Math.sin(t * 1.9)) * Math.exp(-(((x - c + s * 0.14 * Math.sin(t * 0.7 + 2)) / (s * 0.05)) ** 2));
      const loud = still
        ? 1
        : e.heard
          ? 0.34 + 0.72 * e.level + 0.05 * Math.sin(t * 11.3 + x * 0.035)
          : 0.7 + 0.22 * (0.5 + 0.5 * Math.sin(t * 8.3)) * (0.5 + 0.5 * Math.sin(t * 2.9 + 1)) + 0.08 * Math.sin(t * 11.3 + x * 0.035);
      return ((0.6 * flank + 0.4 * curve + hump + third) / 1.05) * loud;
    };

    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (document.hidden || !w) return;
      e.clock += dt;
      const t = e.clock;

      for (let i = 0; i < e.spawns.length; i++) {
        const el = spans.current[i];
        if (!el) continue;
        const p = clamp01((t - e.spawns[i] - (still ? 0 : FLIGHT) + 0.1) / RESOLVE);
        el.style.opacity = (p <= 0 ? 0 : 0.3 + 0.7 * smooth(p)).toFixed(3);
        const blur = still ? 0 : 7 * (1 - smooth(p));
        el.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : "none";
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      // rises when it starts listening, and sinks to a low shimmer when it stops
      const env = t < e.rose ? 0 : smooth((t - e.rose) / 1) * (1 - 0.76 * smooth((t - e.sank) / 1.1));
      const base = h - 6;

      if (env > 0.005) {
        const cw = 5;
        const rh = 7.6;
        const rows = 12;
        const cols = Math.floor((w - 8) / cw);
        const x0 = (w - cols * cw) / 2;
        const c = centre(t);
        const reach = wide() * 0.34;
        if (e.chars.length !== cols * rows) e.chars = new Array<string>(cols * rows).fill("");
        ctx.font = "500 7.8px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (let ci = 0; ci < cols; ci++) {
          const x = x0 + (ci + 0.5) * cw;
          if (Math.abs(x - c) > reach * 1.25) continue;
          const top = env * MOUND * shape(x, t);
          const floor = env * Math.exp(-(((x - c) / (reach * 0.97)) ** 8));
          for (let r = 0; r < rows; r++) {
            const up = r * rh + rh / 2;
            const d = top - up;
            const at = ci * rows + r;
            let level = d > 0 ? clamp01(d / (30 * Math.max(0.45, env)) + 0.3) : -1;
            if (r === 0 && floor > 0.2) level = Math.max(level, 0.18 + 0.3 * floor);
            let alpha: number;
            if (level < 0) {
              // a few loose characters float just above the surface
              if (d < -14 || still || Math.abs(x - c) > reach || noise(at, Math.floor(t * 9), 0) > 0.1 * env) continue;
              level = 0.05;
              alpha = 0.32 * env;
            } else {
              // each changes its weight about 12 times a second, so the pile looks like loose grains
              const n = still ? 0.7 : noise(ci, r, Math.floor(t * 12));
              if (r > 0 && n < 0.1 * (1 - level)) continue;
              level = clamp01(level * (0.75 + 0.4 * n));
              alpha = (0.22 + 0.78 * level) * Math.min(1, env * 3);
            }
            if (!e.chars[at] || (!still && Math.random() < 0.32)) e.chars[at] = pick(level);
            ctx.fillStyle = `rgba(${INK},${alpha.toFixed(3)})`;
            ctx.fillText(e.chars[at], x, base - up + 2);
          }
        }
      }

      if (!still) {
        // each new word: grains peel off the mound and stream to where it lands
        while (e.flown < e.spawns.length && t >= e.spawns[e.flown]) {
          const el = spans.current[e.flown];
          if (!el) break;
          const born = e.spawns[e.flown++];
          const cr = box.getBoundingClientRect();
          const r = el.getBoundingClientRect();
          const count = Math.min(30, 14 + Math.round((el.textContent?.length ?? 4) * 2));
          for (let k = 0; k < count; k++) {
            const sx = centre(t) + (Math.random() - 0.5) * wide() * 0.13;
            const sy = base - env * MOUND * shape(sx, t) + 4;
            const x1 = r.left - cr.left + Math.random() * r.width;
            const y1 = r.top - cr.top + r.height / 2 + (Math.random() - 0.5) * r.height * 0.7;
            e.particles.push({
              born: born + Math.random() * 0.3,
              dur: 0.42 + Math.random() * 0.22,
              x0: sx,
              y0: sy,
              cx: (sx + x1) / 2 + (Math.random() - 0.3) * 50,
              cy: Math.min(sy, y1) - 6 - Math.random() * 26,
              x1,
              y1,
              size: 1.5 + Math.random() * 1.1,
            });
          }
        }
        const along = (p: Particle, u: number) => {
          const q = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
          const a = 1 - q;
          return [a * a * p.x0 + 2 * a * q * p.cx + q * q * p.x1, a * a * p.y0 + 2 * a * q * p.cy + q * q * p.y1];
        };
        e.particles = e.particles.filter((p) => (t - p.born) / p.dur <= 1.45);
        for (const p of e.particles) {
          const u = (t - p.born) / p.dur;
          if (u < 0) continue;
          // once it lands it lingers over the word for a moment, fading
          const fade = u <= 1 ? 1 : 1 - (u - 1) / 0.45;
          const [x, y] = along(p, Math.min(1, u));
          const shake = () => (u > 1 ? (Math.random() - 0.5) * 1.6 : 0);
          if (u > 0.04 && u < 1) {
            const [bx, by] = along(p, Math.max(0, u - 0.07));
            const g = ctx.createLinearGradient(bx, by, x, y);
            g.addColorStop(0, `rgba(${INK},0)`);
            g.addColorStop(1, `rgba(${INK},${(0.4 * fade).toFixed(3)})`);
            ctx.strokeStyle = g;
            ctx.lineWidth = p.size * 0.7;
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(x, y);
            ctx.stroke();
          }
          ctx.fillStyle = `rgba(${INK},${(0.95 * fade).toFixed(3)})`;
          ctx.fillRect(x + shake() - p.size / 2, y + shake() - p.size / 2, p.size, p.size);
        }
      }

      // one blurred copy over the top, for a soft glow
      if ("filter" in ctx) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.7;
        ctx.filter = `blur(${(3 * dpr).toFixed(1)}px)`;
        ctx.drawImage(node, 0, 0);
        ctx.restore();
      }
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      seen.disconnect();
    };
  }, []);

  const again = () => {
    setWords([]);
    setSeconds(0);
    setProblem("");
    setPhase("starting");
    setTake((n) => n + 1);
  };

  const hint = phase === "starting" ? "Allow the microphone if your browser asks…" : stopsItself ? "Listening. It sends when you pause." : "Listening…";
  const round = "grid size-10 shrink-0 place-items-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white/50";

  return (
    <div
      ref={card}
      role="group"
      aria-label="Voice input"
      // always dark, whatever the theme, so the grains can glow
      style={{ colorScheme: "dark", "--foreground": "#f4f4f4" } as CSSProperties}
      className="relative h-[152px] w-full overflow-hidden rounded-[28px] bg-[#18181b] text-[#f4f4f4] shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_0_0_1px_rgba(255,255,255,0.06),0_24px_48px_-16px_rgba(0,0,0,0.45)]"
    >
      <div ref={said} aria-live="polite" className="absolute top-4 right-24 left-5 max-h-[66px] overflow-hidden text-[15px] leading-[22px]">
        {phase === "problem" ? (
          <p role="alert">{problem}</p>
        ) : words.length ? (
          <p>
            {words.map((word, i) => (
              <span key={i}>
                <span
                  ref={(el) => {
                    spans.current[i] = el;
                  }}
                  className="inline-block"
                  style={{ opacity: 0 }}
                >
                  {word}
                </span>{" "}
              </span>
            ))}
          </p>
        ) : (
          <p className="text-[#8a8a8a]">{phase === "finishing" ? "One moment…" : hint}</p>
        )}
      </div>

      <canvas ref={canvas} aria-hidden className="pointer-events-none absolute top-0 left-0" />

      <div className="absolute top-4 right-5 flex h-[22px] items-center gap-1.5 text-xs text-[#8a8a8a] tabular-nums">
        {(phase === "listening" || phase === "finishing") && (
          <>
            <span className={cn("size-1.5 rounded-full bg-[#f4f4f4]", phase === "finishing" && "animate-pulse motion-reduce:animate-none")} />
            {phase === "finishing" ? "finishing" : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}
          </>
        )}
      </div>

      <button type="button" aria-label="Cancel" title="Cancel" onClick={onCancel} className={cn(round, "absolute bottom-4 left-4 text-[#a1a1aa] hover:bg-white/10 hover:text-white")}>
        <X className="size-4" />
      </button>
      {phase === "problem" ? (
        <button type="button" aria-label="Try again" title="Try again" onClick={again} className={cn(round, "absolute right-4 bottom-4 bg-white/15 hover:bg-white/25")}>
          <RotateCcw className="size-4" />
        </button>
      ) : (
        <button
          type="button"
          autoFocus
          aria-label={stopsItself ? "Stop and send" : "Stop and use these words"}
          title={stopsItself ? "Stop and send" : "Done"}
          disabled={phase === "finishing"}
          onClick={finish}
          className={cn(round, "absolute right-4 bottom-4 bg-white/15 hover:bg-white/25 disabled:opacity-50")}
        >
          <span className="size-3 rounded-[3px] bg-current" />
        </button>
      )}
    </div>
  );
}
