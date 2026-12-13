"use client";

import { motion, useReducedMotion } from "motion/react";
import { ArrowUpRight, Download } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Step } from "@/lib/use-chat";
import { ease } from "../ui/primitives";
import { useProjectOpener } from "../project-modal";

type Folded = {
  model: string;
  name?: string;
  sequence: string;
  length: number;
  pdb: string;
  frames: number[][];
  contacts: { size: number; data: string };
  longRangeContacts: number;
  seconds: number;
};

function folded(result: unknown): Folded | null {
  const r = result as Partial<Folded> | null;
  if (!r || typeof r.pdb !== "string" || !r.length || !Array.isArray(r.frames) || !r.frames.length) return null;
  return r.frames.every((f) => Array.isArray(f) && f.length === r.length! * 3) ? (r as Folded) : null;
}

/** A pair of residues picked on the contact map (0-based). */
type Pair = { i: number; j: number } | null;

const FOLD_SECONDS = 2.6;
const TURN_PER_SECOND = 0.28;

/**
 * A protein FRACTAL is folding for the visitor. While it works, the card reads along the sequence;
 * when the structure arrives, the backbone folds from where the optimisation started into its
 * final shape, then turns slowly. Drag to turn it. FRACTAL's predicted contact map sits in the
 * corner: hovering a cell marks that pair of residues in 3D and shows how far apart they ended up.
 */
export function ProteinCard({ step }: { step: Step }) {
  const openProject = useProjectOpener();
  const result = folded(step.result);
  const running = step.status === "running";
  const sequence = typeof step.args.sequence === "string" ? step.args.sequence : (result?.sequence ?? "");
  const name = result?.name ?? (typeof step.args.name === "string" ? step.args.name : undefined);
  const [pdbUrl, setPdbUrl] = useState<string>();

  useEffect(() => {
    if (!result) return;
    const url = URL.createObjectURL(new Blob([result.pdb], { type: "chemical/x-pdb" }));
    setPdbUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [result?.pdb]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!running && !result) return null; // stopped, or it couldn't fold (Bloom says why)

  return (
    <motion.figure
      initial={{ opacity: 0, y: 8, filter: "blur(6px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      transition={{ duration: 0.45, ease }}
      className="w-full max-w-[480px] overflow-hidden rounded-2xl border border-border bg-surface"
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-muted/40">
        {result ? <Structure folded={result} /> : <Reading sequence={sequence} />}
      </div>
      {result && (
        <motion.figcaption
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.4, delay: 0.3 }}
          className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border px-3.5 py-2.5 text-xs text-muted-foreground"
        >
          {name && (
            <>
              <span className="font-medium text-foreground">{name}</span>
              <span className="text-subtle">·</span>
            </>
          )}
          <span className="tabular-nums">{result.length} residues</span>
          <span className="text-subtle">·</span>
          <span className="tabular-nums">{result.longRangeContacts} long-range contacts</span>
          {result.seconds > 0 && (
            <>
              <span className="text-subtle">·</span>
              <span className="tabular-nums">{result.seconds.toFixed(1)}s</span>
            </>
          )}
          <span className="rounded-full border border-border px-2 py-0.5 text-[10.5px] text-subtle">Backbone only</span>
          <span className="ml-auto flex items-center gap-3">
            {pdbUrl && (
              <a
                href={pdbUrl}
                download={`fractal-${(name ?? `${result.length}aa`).toLowerCase().replace(/[^a-z0-9]+/g, "-")}.pdb`}
                className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
              >
                <Download className="size-3.5" />
                PDB
              </a>
            )}
            {openProject && (
              <button
                type="button"
                onClick={() => openProject("fractal")}
                className="group inline-flex items-center gap-0.5 transition-colors hover:text-foreground"
              >
                About FRACTAL
                <ArrowUpRight className="size-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </button>
            )}
          </span>
        </motion.figcaption>
      )}
    </motion.figure>
  );
}

/** While FRACTAL works: the sequence, with a highlight reading along it, and a count of seconds. */
function Reading({ sequence }: { sequence: string }) {
  const still = useReducedMotion();
  const [at, setAt] = useState(0);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const started = Date.now();
    const id = setInterval(() => {
      if (!still) setAt((a) => (a + 1) % Math.max(1, sequence.length));
      setElapsed(Math.floor((Date.now() - started) / 1000));
    }, 45);
    return () => clearInterval(id);
  }, [sequence.length, still]);

  const span = 7;
  return (
    <>
      <p aria-hidden className="absolute inset-0 overflow-hidden px-4 py-3.5 font-mono text-[11px] leading-5 tracking-[0.08em] break-all text-subtle">
        {still ? (
          sequence
        ) : (
          <>
            {sequence.slice(0, at)}
            <span className="text-foreground">{sequence.slice(at, at + span)}</span>
            {sequence.slice(at + span)}
          </>
        )}
      </p>
      <span className="absolute bottom-2 left-2 rounded-md bg-black/55 px-1.5 py-0.5 font-mono text-[10px] text-white/90 tabular-nums backdrop-blur-sm">
        FRACTAL · {elapsed}s
      </span>
    </>
  );
}

/** The folded backbone in 3D, and the contact map. */
function Structure({ folded: f }: { folded: Folded }) {
  const still = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pair, setPair] = useState<Pair>(null);
  const [turned, setTurned] = useState(false);
  const pairRef = useRef<Pair>(null);
  pairRef.current = pair;

  const frames = useMemo(() => f.frames.map((fr) => Float32Array.from(fr)), [f.frames]);
  // how far each snapshot reaches from the centre: the view zooms in as the chain folds up
  const radii = useMemo(
    () =>
      frames.map((fr) => {
        let r = 1;
        for (let k = 0; k < fr.length; k += 3) r = Math.max(r, Math.hypot(fr[k], fr[k + 1], fr[k + 2]));
        return r;
      }),
    [frames],
  );

  // the view: how it's turned, whether it's being dragged, how far the fold has played
  const view = useRef({ yaw: 0.5, pitch: 0.32, dragging: false, lastX: 0, lastY: 0, resumeAt: 0, playStart: 0, visible: true });

  useEffect(() => {
    const c = canvas.current;
    const holder = box.current;
    if (!c || !holder) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const v = view.current;
    v.playStart = performance.now();
    const L = f.length;
    const pos = new Float32Array(L * 3);
    const proj = new Float32Array(L * 3); // screen x, y, depth (0 far … 1 near)
    const order = new Uint32Array(Math.max(0, L - 1)).map((_, i) => i);
    const depthOf = new Float32Array(Math.max(0, L - 1));
    let raf = 0;
    let last = performance.now();

    const io = new IntersectionObserver(([e]) => {
      v.visible = e.isIntersecting;
      if (v.visible && !raf) raf = requestAnimationFrame(draw);
    });
    io.observe(holder);

    /** Puts the chain where the fold has got to in `pos`; returns how far it has played (0–1) and how far it reaches. */
    function shape(now: number) {
      // (a frame's timestamp can be a moment before playStart, so clamp at 0 too)
      const t = still ? 1 : Math.min(1, Math.max(0, (now - v.playStart) / 1000 / FOLD_SECONDS));
      if (frames.length === 1) {
        pos.set(frames[0]);
        return { t, reach: radii[0] };
      }
      const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const x = eased * (frames.length - 1);
      const k = Math.max(0, Math.min(frames.length - 2, Math.floor(x)));
      const a = frames[k], b = frames[k + 1], u = x - k;
      for (let n = 0; n < pos.length; n++) pos[n] = a[n] + (b[n] - a[n]) * u;
      return { t, reach: radii[k] + (radii[k + 1] - radii[k]) * u };
    }

    function draw(now: number) {
      raf = 0;
      if (!c || !ctx) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const { t: played, reach: radius } = shape(now);
      if (!still && !v.dragging && played >= 1 && now >= v.resumeAt) v.yaw += TURN_PER_SECOND * dt;

      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const color = getComputedStyle(c).color;
      const scale = (Math.min(w, h) / 2 - 18) / radius;
      const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw), cp = Math.cos(v.pitch), sp = Math.sin(v.pitch);
      const D = radius * 4;
      for (let n = 0; n < L; n++) {
        const x = pos[3 * n], y = pos[3 * n + 1], z = pos[3 * n + 2];
        const x1 = x * cy + z * sy, z1 = -x * sy + z * cy;
        const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
        const persp = D / (D + z2);
        proj[3 * n] = w / 2 + x1 * scale * persp;
        proj[3 * n + 1] = h / 2 - y2 * scale * persp;
        proj[3 * n + 2] = Math.min(1, Math.max(0, (radius - z2) / (2 * radius)));
      }
      for (let n = 0; n < L - 1; n++) depthOf[n] = proj[3 * n + 2] + proj[3 * n + 5];
      order.sort((p, q) => depthOf[p] - depthOf[q]); // far first

      const picked = pairRef.current;
      ctx.lineCap = "round";
      ctx.strokeStyle = color;
      for (const n of order) {
        const near = depthOf[n] / 2;
        ctx.globalAlpha = (0.22 + 0.78 * near) * (picked ? 0.45 : 1);
        ctx.lineWidth = 1.1 + 1.9 * near;
        ctx.beginPath();
        ctx.moveTo(proj[3 * n], proj[3 * n + 1]);
        ctx.lineTo(proj[3 * n + 3], proj[3 * n + 4]);
        ctx.stroke();
      }

      // the two ends, so the chain can be followed
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = color;
      ctx.font = "500 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const [n, label] of [[0, "N"], [L - 1, "C"]] as const) {
        ctx.fillText(label, proj[3 * n] + 9, proj[3 * n + 1] - 9);
      }

      // a pair picked on the contact map: both residues, the line between them, and how far apart
      if (picked) {
        const { i, j } = picked;
        const d = Math.hypot(pos[3 * i] - pos[3 * j], pos[3 * i + 1] - pos[3 * j + 1], pos[3 * i + 2] - pos[3 * j + 2]);
        ctx.globalAlpha = 1;
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(proj[3 * i], proj[3 * i + 1]);
        ctx.lineTo(proj[3 * j], proj[3 * j + 1]);
        ctx.stroke();
        ctx.setLineDash([]);
        for (const n of [i, j]) {
          ctx.beginPath();
          ctx.arc(proj[3 * n], proj[3 * n + 1], 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        ctx.fillText(`${f.sequence[i] ?? ""}${i + 1} – ${f.sequence[j] ?? ""}${j + 1} · ${d.toFixed(1)} Å apart`, 12, h - 12);
      }
      ctx.globalAlpha = 1;

      if (v.visible && (!still || picked !== null || v.dragging)) raf = requestAnimationFrame(draw);
    }

    raf = requestAnimationFrame(draw);
    const redraw = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    window.addEventListener("resize", redraw);
    (c as HTMLCanvasElement & { redraw?: () => void }).redraw = redraw;
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener("resize", redraw);
    };
  }, [frames, radii, f.length, f.sequence, still]);

  // drag to turn
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const v = view.current;
    v.dragging = true;
    v.lastX = e.clientX;
    v.lastY = e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
    (e.currentTarget as HTMLCanvasElement & { redraw?: () => void }).redraw?.();
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const v = view.current;
    if (!v.dragging) return;
    v.yaw += (e.clientX - v.lastX) * 0.01;
    v.pitch = Math.max(-1.4, Math.min(1.4, v.pitch + (e.clientY - v.lastY) * 0.01));
    v.lastX = e.clientX;
    v.lastY = e.clientY;
    if (!turned) setTurned(true);
  };
  const onPointerUp = () => {
    const v = view.current;
    v.dragging = false;
    v.resumeAt = performance.now() + 1500;
  };

  // redraw when a pair is picked while the view is otherwise still (reduced motion)
  useEffect(() => {
    (canvas.current as (HTMLCanvasElement & { redraw?: () => void }) | null)?.redraw?.();
  }, [pair]);

  return (
    <div ref={box} className="absolute inset-0">
      <canvas
        ref={canvas}
        aria-label={`FRACTAL's predicted backbone for ${f.name ?? `a ${f.length}-residue protein`}. Drag to turn it.`}
        role="img"
        className="size-full cursor-grab touch-none text-foreground active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
      {!turned && !pair && (
        <span className="pointer-events-none absolute bottom-2.5 left-3 font-mono text-[10px] text-subtle">Drag to turn</span>
      )}
      <ContactMap folded={f} onPick={setPair} />
    </div>
  );
}

/** FRACTAL's predicted contacts: darker where it expects two residues to sit within 8 Å. */
function ContactMap({ folded: f, onPick }: { folded: Folded; onPick: (p: Pair) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const n = f.contacts.size;

  useEffect(() => {
    const c = canvas.current;
    if (!c || !n || !f.contacts.data) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    // black, as strong as each probability; CSS inverts it in dark mode, so it follows the theme
    const bytes = Uint8Array.from(atob(f.contacts.data), (ch) => ch.charCodeAt(0));
    const img = ctx.createImageData(n, n);
    for (let k = 0; k < n * n; k++) img.data[4 * k + 3] = bytes[k] ?? 0;
    ctx.putImageData(img, 0, 0);
  }, [f.contacts.data, n]);

  if (!n || !f.contacts.data) return null;

  const pick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const cell = (v: number, size: number) => Math.min(n - 1, Math.max(0, Math.floor((v / size) * n)));
    const ci = cell(e.clientY - rect.top, rect.height);
    const cj = cell(e.clientX - rect.left, rect.width);
    const res = (c: number) => Math.min(f.length - 1, Math.floor(((c + 0.5) * f.length) / n));
    const i = res(Math.min(ci, cj)), j = res(Math.max(ci, cj));
    onPick(i === j ? null : { i, j });
  };

  return (
    <figure className="absolute top-2.5 right-2.5 w-[92px] rounded-lg border border-border bg-surface/85 p-1.5 backdrop-blur-sm">
      <canvas
        ref={canvas}
        width={n}
        height={n}
        role="img"
        aria-label="FRACTAL's predicted contact map. Hover a cell to mark that pair of residues in 3D."
        className="aspect-square w-full cursor-crosshair [image-rendering:pixelated] dark:invert"
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={() => onPick(null)}
      />
      <figcaption className="mt-1 text-center font-mono text-[9.5px] leading-none text-subtle">contacts</figcaption>
    </figure>
  );
}
