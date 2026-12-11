"use client";

// Card templates the AI can choose (compare_projects, get_timeline). The AI only picks
// which projects or kinds of milestone go in; everything shown comes from lib/portfolio.ts.

import { motion } from "motion/react";
import { Award, ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { projects } from "@/lib/portfolio";
import { formatSpan, KIND_LABEL, milestones, monthsSince, parsePeriod, type Milestone, type TimelineKind } from "@/lib/milestones";
import { cn } from "@/lib/utils";
import { ease } from "../ui/primitives";
import { SkillLogo } from "../ui/skill-chip";
import { LinkRow, ProjectImage } from "./card-parts";
import { ProjectOpener } from "../project-modal";

const rise = (i: number) => ({
  initial: { opacity: 0, y: 10, filter: "blur(6px)" },
  animate: { opacity: 1, y: 0, filter: "blur(0px)" },
  transition: { duration: 0.45, delay: i * 0.06, ease },
});

function LiveDot() {
  return (
    <span className="relative flex size-1.5">
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-foreground/50" />
      <span className="relative inline-flex size-1.5 rounded-full bg-foreground" />
    </span>
  );
}

/* ---------- compare ---------- */

function Band({ children }: { children: React.ReactNode }) {
  return (
    <div className="border-t border-border bg-muted/40 px-3.5 py-1.5 text-[11px] font-medium tracking-wide text-subtle uppercase">
      {children}
    </div>
  );
}

export function ProjectCompare({ slugs }: { slugs: string[] }) {
  const list = slugs.map((s) => projects.find((p) => p.slug === s)!).filter(Boolean);
  const n = list.length;
  const cols = { gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` };

  const spans = list.map((p) => {
    const { start, ongoing } = parsePeriod(p.period);
    return { start, ongoing, months: monthsSince(start) };
  });
  const longest = Math.max(...spans.map((s) => s.months));
  const shared = new Set(list[0].tags.filter((t) => list.every((p) => p.tags.includes(t))));

  // one row of cells, one per project (a plain function, so re-renders don't remount it)
  const row = (cell: (i: number) => React.ReactNode) => (
    <div className="grid divide-x divide-border" style={cols}>
      {list.map((p, i) => (
        <motion.div key={p.slug} {...rise(i)} className="min-w-0 p-3.5">
          {cell(i)}
        </motion.div>
      ))}
    </div>
  );

  return (
    <motion.div {...rise(0)} className="overflow-hidden rounded-2xl border border-border bg-surface">
      <div className="no-scrollbar overflow-x-auto">
        <div className={cn(n > 2 && "min-w-[560px]")}>
          {/* images, with a "vs" on each seam */}
          <div className="relative grid divide-x divide-border" style={cols}>
            {list.map((p) => (
              <div key={p.slug} className="group relative">
                <ProjectImage p={p} className="aspect-[16/9]" />
                <ProjectOpener p={p} />
              </div>
            ))}
            {list.slice(1).map((p, i) => (
              <span
                key={p.slug}
                style={{ left: `${((i + 1) / n) * 100}%` }}
                className="absolute top-1/2 grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-border bg-surface text-[10px] font-semibold text-muted-foreground shadow-[0_2px_8px_-2px_rgba(0,0,0,0.25)]"
              >
                vs
              </span>
            ))}
          </div>

          <div className="border-t border-border">
            {row((i) => (
              <>
                <h4 className="font-medium leading-snug">{list[i].name}</h4>
                <p className="mt-1 line-clamp-3 text-[13px] leading-5 text-muted-foreground">{list[i].summary}</p>
              </>
            ))}
          </div>

          <Band>Timeline</Band>
          {row((i) => (
              <>
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-medium tabular-nums">{list[i].period.split(/\s+—\s+/)[0]}</p>
                  {spans[i].ongoing && <LiveDot />}
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {formatSpan(spans[i].months)}
                  {spans[i].ongoing ? " and counting" : ""}
                </p>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${(spans[i].months / longest) * 100}%` }}
                    transition={{ duration: 0.8, delay: 0.2 + i * 0.08, ease }}
                    className="h-full rounded-full bg-foreground/70"
                  />
                </div>
              </>
          ))}

          <Band>{shared.size ? `Built with · ${shared.size} in common` : "Built with"}</Band>
          {row((i) => (
              <div className="flex flex-wrap gap-1">
                {list[i].tags.map((t) => (
                  <span
                    key={t}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px]",
                      shared.has(t) ? "bg-foreground/[0.08] text-foreground ring-1 ring-border-strong" : "bg-muted text-muted-foreground",
                    )}
                  >
                    <SkillLogo name={t} className="size-3" />
                    {t}
                  </span>
                ))}
              </div>
          ))}

          <Band>Try it</Band>
          {row((i) => <LinkRow links={list[i].links} />)}
        </div>
      </div>
    </motion.div>
  );
}

/* ---------- timeline ---------- */

function Thumb({ m }: { m: Milestone }) {
  const base = "relative z-10 grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted ring-1 ring-border";
  if (m.image) return <img src={m.image} alt="" loading="lazy" className={cn(base, "object-cover")} />;
  if (m.kind === "events")
    return (
      <span className={cn(base, "text-muted-foreground")}>
        <Award className="size-4" />
      </span>
    );
  return <span className={cn(base, "text-xs font-semibold text-muted-foreground")}>{m.initial}</span>;
}

const COLLAPSED = 6;

export function Timeline({ include }: { include?: TimelineKind[] }) {
  const all = useMemo(() => milestones(include), [include]);
  const [open, setOpen] = useState(all.length <= COLLAPSED + 2);
  const shown = open ? all : all.slice(0, COLLAPSED);

  const years: { year: number; items: Milestone[] }[] = [];
  for (const m of shown) {
    const last = years.at(-1);
    if (last?.year === m.start.y) last.items.push(m);
    else years.push({ year: m.start.y, items: [m] });
  }

  const counts = (Object.keys(KIND_LABEL) as TimelineKind[])
    .map((k) => ({ k, n: all.filter((m) => m.kind === k).length }))
    .filter((c) => c.n > 0);
  const first = all.at(-1);

  let i = 0;
  return (
    <motion.div {...rise(0)} className="overflow-hidden rounded-2xl border border-border bg-surface">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pt-3.5 pb-3">
        <p className="text-sm font-medium">
          {first ? `${first.dateLabel.split(" – ")[0]} – now` : "Timeline"}
          <span className="ml-2 font-normal text-muted-foreground">{all.length} milestones</span>
        </p>
        <p className="text-xs text-subtle">
          {counts.map((c, j) => (
            <span key={c.k}>
              {j > 0 && <span className="mx-1.5">·</span>}
              {c.n} {KIND_LABEL[c.k].toLowerCase()}
              {c.n > 1 ? "s" : ""}
            </span>
          ))}
        </p>
      </div>

      <div className="border-t border-border pb-2">
        {years.map(({ year, items }) => (
          <div key={year}>
            <div className="flex items-center gap-3 px-4 pt-3 pb-1">
              <span className="text-xs font-semibold tabular-nums">{year}</span>
              <span className="h-px flex-1 bg-border" />
            </div>
            <div className="relative">
              {items.length > 1 && <span aria-hidden className="absolute top-7 bottom-7 left-[34px] w-px bg-border" />}
              {items.map((m) => (
                <motion.a
                  key={m.id}
                  {...rise(i++)}
                  href={m.href}
                  target="_blank"
                  rel="noreferrer"
                  className="group relative flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/50"
                >
                  <Thumb m={m} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="truncate text-sm font-medium">{m.title}</p>
                      <span className="shrink-0 text-xs text-subtle tabular-nums">{m.dateLabel}</span>
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      <span className="text-foreground/70">{m.tag ?? KIND_LABEL[m.kind]}</span>
                      <span className="mx-1.5 text-subtle">·</span>
                      {m.subtitle}
                    </p>
                  </div>
                </motion.a>
              ))}
            </div>
          </div>
        ))}
      </div>

      {!open && (
        <button
          onClick={() => setOpen(true)}
          className="flex w-full items-center justify-center gap-1.5 border-t border-border py-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
        >
          Show all {all.length}
          <ChevronDown className="size-3.5" />
        </button>
      )}
    </motion.div>
  );
}
