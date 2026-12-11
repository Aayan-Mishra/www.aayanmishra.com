"use client";

import { AnimatePresence, motion } from "motion/react";
import { ArrowUpRight } from "lucide-react";
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { glossary, parseRich } from "@/lib/glossary";
import { cn } from "@/lib/utils";
import { SkillArt, TermArt } from "./term-art";

const OPEN_DELAY = 280;
const CLOSE_DELAY = 220;
const GAP = 10;
const EDGE = 12;
const MAX_WIDTH = 440;
/** below this width the illustration moves under the text */
const STACK_BELOW = 400;

type Pos = { top: number; left: number; arrowX: number; side: "below" | "above" };

const noop = () => () => {};
const useIsClient = () => useSyncExternalStore(noop, () => true, () => false);

/** Renders text containing [[id|label]] markup, turning each term into a previewable link. */
export function RichText({ text }: { text: string }) {
  return (
    <>
      {parseRich(text).map((s, i) =>
        s.type === "text" ? (
          <Fragment key={i}>{s.text}</Fragment>
        ) : glossary[s.id] ? (
          <Term key={i} id={s.id}>
            {s.label}
          </Term>
        ) : (
          <Fragment key={i}>{s.label}</Fragment>
        ),
      )}
    </>
  );
}

/** A word with a dotted underline that opens a small preview card, like Wikipedia's page previews.
 *  With `className`, the trigger drops the underline style and uses that instead (e.g. skill chips). */
export function Term({ id, children, className }: { id: string; children: React.ReactNode; className?: string }) {
  const entry = glossary[id];
  const isClient = useIsClient();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<Pos | null>(null);
  const [width, setWidth] = useState(MAX_WIDTH);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // opened by a click, tap or Enter: stays open when the pointer leaves
  const pinned = useRef(false);
  const cardId = useId();

  const show = (delay = 0) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), delay);
  };
  const hide = (delay = 0) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setOpen(false);
      pinned.current = false;
    }, delay);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const place = useCallback(() => {
    const t = triggerRef.current;
    const c = cardRef.current;
    if (!t || !c) return;
    // first line box, so a term that wraps still points at its start
    const r = t.getClientRects()[0] ?? t.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(MAX_WIDTH, vw - EDGE * 2);
    const h = c.offsetHeight;
    const left = Math.min(Math.max(r.left - 18, EDGE), vw - w - EDGE);
    const fitsBelow = r.bottom + GAP + h + EDGE <= vh;
    const side = fitsBelow || r.top < vh - r.bottom ? "below" : "above";
    const top = side === "below" ? r.bottom + GAP : r.top - GAP - h;
    const arrowX = Math.min(Math.max(r.left + Math.min(r.width / 2, 22) - left, 18), w - 18);
    setWidth(w);
    setPos({ top, left, arrowX, side });
  }, []);

  // measure before paint so the card never flashes in the wrong spot
  useLayoutEffect(() => {
    if (open) place();
  }, [open, place, width]);

  // follow the word while open; close on Escape or a tap elsewhere
  useEffect(() => {
    if (!open) return;
    let raf = 0;
    const onMove = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(place);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        hide();
        triggerRef.current?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      const n = e.target as Node;
      if (!triggerRef.current?.contains(n) && !cardRef.current?.contains(n)) hide();
    };
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open, place]);

  if (!entry) return <>{children}</>;

  const stacked = width < STACK_BELOW;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? cardId : undefined}
        style={{ "--term-accent": entry.accent ?? "var(--foreground)" } as React.CSSProperties}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse" && !pinned.current) show(open ? 0 : OPEN_DELAY);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse" && !pinned.current) hide(CLOSE_DELAY);
        }}
        onFocus={(e) => {
          if (e.currentTarget.matches(":focus-visible") && !open) show();
        }}
        onBlur={() => {
          if (!pinned.current) hide(CLOSE_DELAY);
        }}
        onClick={() => {
          if (!open) {
            pinned.current = true;
            show();
          } else if (!pinned.current) {
            pinned.current = true; // hovered open, now keep it
          } else {
            hide();
          }
        }}
        className={
          className ??
          cn(
            "inline font-medium text-foreground underline decoration-dotted decoration-1 underline-offset-[5px] transition-[text-decoration-color] duration-200",
            "decoration-subtle hover:decoration-(--term-accent) focus-visible:decoration-(--term-accent) focus-visible:outline-none",
            open && "decoration-(--term-accent) decoration-solid",
          )
        }
      >
        {children}
      </button>

      {isClient &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={cardRef}
                id={cardId}
                role="dialog"
                aria-label={entry.title}
                initial={{ opacity: 0, scale: 0.96, y: pos?.side === "above" ? 4 : -4, filter: "blur(4px)" }}
                animate={{ opacity: 1, scale: 1, y: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, scale: 0.97, filter: "blur(4px)", transition: { duration: 0.14 } }}
                transition={{ type: "spring", bounce: 0.16, duration: 0.42 }}
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") clearTimeout(timer.current);
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType === "mouse" && !pinned.current) hide(CLOSE_DELAY);
                }}
                style={{
                  position: "fixed",
                  zIndex: 60,
                  width,
                  top: pos?.top ?? -9999,
                  left: pos?.left ?? -9999,
                  visibility: pos ? "visible" : "hidden",
                  transformOrigin: `${pos?.arrowX ?? 24}px ${pos?.side === "above" ? "100%" : "0px"}`,
                }}
              >
                <div
                  className={cn(
                    "flex overflow-hidden rounded-2xl border border-border bg-surface",
                    "shadow-[0_1px_2px_rgba(0,0,0,0.05),0_18px_48px_-14px_rgba(0,0,0,0.28)] dark:shadow-[0_18px_48px_-14px_rgba(0,0,0,0.8)]",
                    stacked ? "flex-col" : "flex-row",
                  )}
                >
                  <div className="min-w-0 flex-1 p-4">
                    <p className="text-[11px] font-medium tracking-wide text-subtle uppercase">{entry.eyebrow}</p>
                    <p className="mt-1 text-[15px] leading-5 font-semibold tracking-tight">{entry.title}</p>
                    <p className="mt-1.5 text-[13px] leading-5 text-muted-foreground">{entry.body}</p>
                    {entry.facts && (
                      <dl
                        className="mt-3 grid divide-x divide-border rounded-xl border border-border"
                        style={{ gridTemplateColumns: `repeat(${entry.facts.length}, minmax(0, 1fr))` }}
                      >
                        {entry.facts.map((f) => (
                          <div key={f.label} className="min-w-0 px-2.5 py-2">
                            <dt className="text-[10.5px] text-subtle">{f.label}</dt>
                            <dd className="truncate text-xs font-medium">{f.value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {entry.skill && <SkillDetails skill={entry.skill} />}
                    <a
                      href={entry.href}
                      target="_blank"
                      rel="noreferrer"
                      className="group/link mt-3 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {entry.linkLabel}
                      <ArrowUpRight className="size-3 transition-transform group-hover/link:translate-x-px group-hover/link:-translate-y-px" />
                    </a>
                    {entry.credits && (
                      <p className="mt-2 text-[10.5px] leading-4 text-subtle">
                        Photos:{" "}
                        {entry.credits.map((c, i) => (
                          <Fragment key={c.href}>
                            {i > 0 && ", "}
                            <a
                              href={c.href}
                              target="_blank"
                              rel="noreferrer"
                              className="underline decoration-border underline-offset-2 transition-colors hover:text-muted-foreground"
                            >
                              {c.name}
                            </a>{" "}
                            ({c.license})
                          </Fragment>
                        ))}
                      </p>
                    )}
                  </div>
                  <div
                    className={cn(
                      "relative shrink-0 overflow-hidden border-border",
                      stacked ? "h-28 border-t" : "w-[150px] border-l",
                    )}
                  >
                    {entry.skill ? (
                      <SkillArt name={entry.skill.name} />
                    ) : (
                      entry.art && <TermArt art={entry.art} />
                    )}
                  </div>
                </div>

                {/* pointer to the word; drawn after the card so it covers the card's border */}
                <span
                  aria-hidden
                  className={cn(
                    "absolute size-3 rotate-45 border-border bg-surface",
                    pos?.side === "above" ? "-bottom-[5px] border-r border-b" : "-top-[5px] border-t border-l",
                  )}
                  style={{ left: (pos?.arrowX ?? 24) - 6 }}
                />
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}

type SkillDetailsProps = { skill: NonNullable<(typeof glossary)[string]["skill"]> };

/** Where he has used a skill, and what else it's good for. */
function SkillDetails({ skill }: SkillDetailsProps) {
  const used = skill.projects.length + skill.alsoIn.length;
  return (
    <div className="mt-3 space-y-2.5">
      {used > 0 && (
        <div>
          <p className="text-[10.5px] font-medium text-subtle">Used in my projects</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {skill.projects.map((p) => {
              const chip = (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.image} alt="" className="size-4 rounded-[4px] object-cover" />
                  {p.name}
                </>
              );
              const style =
                "inline-flex items-center gap-1.5 rounded-md border border-border bg-background py-0.5 pr-2 pl-0.5 text-xs font-medium";
              // a project with no public link yet isn't a link
              return p.href ? (
                <a key={p.name} href={p.href} target="_blank" rel="noreferrer" className={`${style} transition-colors hover:border-border-strong`}>
                  {chip}
                </a>
              ) : (
                <span key={p.name} className={style}>
                  {chip}
                </span>
              );
            })}
            {skill.alsoIn.map((name) => (
              <span key={name} className="inline-flex items-center rounded-md border border-border bg-background px-2 py-0.5 text-xs font-medium">
                {name}
              </span>
            ))}
          </div>
        </div>
      )}
      <div>
        <p className="text-[10.5px] font-medium text-subtle">{used > 0 ? "Also used for" : "Used for"}</p>
        <p className="mt-0.5 text-xs leading-[18px] text-muted-foreground">{skill.uses}</p>
      </div>
    </div>
  );
}
