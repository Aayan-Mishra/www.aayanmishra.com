// Dates and milestones for the timeline and comparison templates.
// Everything is derived from lib/portfolio.ts: the AI only picks what to include.

import { education, events, experience, projects } from "./portfolio";

export const TIMELINE_KINDS = ["projects", "experience", "events", "education"] as const;
export type TimelineKind = (typeof TIMELINE_KINDS)[number];

export const KIND_LABEL: Record<TimelineKind, string> = {
  projects: "Project",
  experience: "Role",
  events: "Event",
  education: "Course",
};

type When = { y: number; m: number | null }; // m: 0-11, or null when only the year is known

export type Milestone = {
  id: string;
  kind: TimelineKind;
  title: string;
  subtitle: string;
  start: When;
  ongoing: boolean;
  dateLabel: string;
  href?: string;
  image?: string;
  initial?: string;
  /** a more specific label than the kind's, e.g. "School" */
  tag?: string;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parseWhen(s: string): When | null {
  const y = s.match(/\d{4}/);
  if (!y) return null;
  const m = MONTHS.indexOf(s.trim().slice(0, 3).toLowerCase());
  return { y: Number(y[0]), m: m >= 0 ? m : null };
}

/** "Jan 2025 — Present" -> start Jan 2025, ongoing */
export function parsePeriod(period: string) {
  const [from, to] = period.split(/\s+[—–-]\s+/);
  const start = parseWhen(from) ?? { y: 0, m: null };
  const ongoing = !to || /present|now/i.test(to);
  const end = to && !ongoing ? parseWhen(to) : null;
  return { start, end, ongoing: !!to && ongoing };
}

const fmt = (w: When) => (w.m === null ? String(w.y) : `${SHORT[w.m]} ${w.y}`);

function label(period: string) {
  const { start, end, ongoing } = parsePeriod(period);
  if (ongoing) return `${fmt(start)} – now`;
  if (end && (end.y !== start.y || end.m !== start.m)) return `${fmt(start)} – ${fmt(end)}`;
  return fmt(start);
}

/** Months from a start date until today (at least 1). */
export function monthsSince(w: When, now = new Date()) {
  return Math.max(1, (now.getFullYear() - w.y) * 12 + (now.getMonth() - (w.m ?? 0)) + 1);
}

/** 23 -> "1 yr 11 mo" */
export function formatSpan(months: number) {
  const y = Math.floor(months / 12);
  const m = months % 12;
  return [y && `${y} yr${y > 1 ? "s" : ""}`, m && `${m} mo`].filter(Boolean).join(" ") || "1 mo";
}

export function milestones(include: readonly TimelineKind[] = TIMELINE_KINDS): Milestone[] {
  const want = new Set(include.length ? include : TIMELINE_KINDS);
  const list: Milestone[] = [];

  if (want.has("projects"))
    for (const p of projects) {
      const { start, ongoing } = parsePeriod(p.period);
      list.push({ id: `p-${p.slug}`, kind: "projects", title: p.name, subtitle: p.summary, start, ongoing, dateLabel: label(p.period), href: p.links[0]?.href, image: p.image });
    }
  if (want.has("experience"))
    for (const e of experience) {
      const { start, ongoing } = parsePeriod(e.period);
      list.push({ id: `x-${e.company}`, kind: "experience", title: e.role, subtitle: e.company, start, ongoing, dateLabel: label(e.period), href: e.href, image: e.logo, tag: e.type });
    }
  if (want.has("events"))
    for (const ev of events) {
      const start = parseWhen(ev.date) ?? { y: 0, m: null };
      list.push({ id: `e-${ev.title}`, kind: "events", title: ev.title.replace(/\s+—\s+.*$/, ""), subtitle: ev.location, start, ongoing: false, dateLabel: fmt(start), href: ev.href, tag: ev.tag });
    }
  if (want.has("education"))
    for (const c of education) {
      const { start, ongoing } = parsePeriod(c.period);
      list.push({ id: `c-${c.title}`, kind: "education", title: c.title, subtitle: c.org, start, ongoing, dateLabel: label(c.period), href: c.href, initial: c.org[0], tag: c.kind[0].toUpperCase() + c.kind.slice(1) });
    }

  // newest first; when only the year is known, it goes after that year's dated items
  return list.sort((a, b) => b.start.y - a.start.y || (b.start.m ?? -1) - (a.start.m ?? -1));
}

export const isTimelineKind = (v: unknown): v is TimelineKind => TIMELINE_KINDS.includes(v as TimelineKind);
