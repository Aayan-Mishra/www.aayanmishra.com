"use client";

import { motion } from "motion/react";
import { ArrowUpRight, Award, Check, ChevronLeft, ChevronRight, Copy, FileText, Mail, NotebookPen } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatDate } from "@/lib/blog-date";
import type { BlogCardPost, WidgetSpec } from "@/lib/tool-widgets";
import {
  education,
  certificatePreviews,
  educationGroups,
  events,
  experience,
  profile,
  projects,
  publications,
  skills,
  type Project,
} from "@/lib/portfolio";
import { cn } from "@/lib/utils";
import { GithubIcon, LinkedinIcon, RoleLine, Tag, XIcon, ease } from "../ui/primitives";
import { IssuerBadge, SkillChip } from "../ui/skill-chip";
import { HoverPreview } from "../ui/hover-preview";
import { RichText, Term } from "../ui/term";
import { skillTermId } from "@/lib/skill-info";
import { LinkRow, ProjectImage, Tags } from "./card-parts";
import { ProjectCompare, Timeline } from "./templates";
import { DetectionCard } from "./detection-card";
import { ProjectOpener } from "../project-modal";

export { LinkRow, ProjectImage, Tags };

/* ---------- shared pieces ---------- */

const item = (i: number) => ({
  initial: { opacity: 0, y: 10, filter: "blur(6px)" },
  animate: { opacity: 1, y: 0, filter: "blur(0px)" },
  transition: { duration: 0.45, delay: i * 0.06, ease },
});

export function ProjectCard({ p }: { p: Project }) {
  return (
    <div className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-surface transition-[border-color,box-shadow,transform] duration-300 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-[0_12px_32px_-18px_rgba(0,0,0,0.3)]">
      <ProjectOpener p={p} />
      <ProjectImage p={p} className="aspect-[16/9] border-b border-border" />
      <div className="flex flex-1 flex-col p-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <h4 className="font-medium">{p.name}</h4>
          <span className="shrink-0 text-[11px] text-subtle">{p.period.split(" — ")[0]}</span>
        </div>
        <p className="mt-1 line-clamp-2 text-[13px] leading-5 text-muted-foreground">{p.summary}</p>
        <div className="mt-3">
          <Tags tags={p.tags} />
        </div>
        <div className="mt-auto pt-3">
          <LinkRow links={p.links} />
        </div>
      </div>
    </div>
  );
}

/* ---------- widgets ---------- */

function ProjectsCarousel({ slugs }: { slugs?: string[] }) {
  const list = slugs ? projects.filter((p) => slugs.includes(p.slug)) : projects;
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: true });

  const update = () => {
    const el = ref.current;
    if (!el) return;
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  };
  useEffect(update, []);

  const mask = `linear-gradient(to right, ${edges.left ? "transparent" : "black"}, black 32px, black calc(100% - 32px), ${edges.right ? "transparent" : "black"})`;

  return (
    <div>
      <div
        ref={ref}
        onScroll={update}
        style={{ maskImage: mask, WebkitMaskImage: mask }}
        className="no-scrollbar -mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pt-1 pb-2"
      >
        {list.map((p, i) => (
          <motion.div key={p.slug} {...item(i)} className="w-[248px] shrink-0 snap-start">
            <ProjectCard p={p} />
          </motion.div>
        ))}
      </div>
      <div className="mt-1 flex items-center justify-between">
        <span className="text-xs text-subtle">{list.length} projects</span>
        <div className="flex gap-1">
          {[
            { dir: -1, Icon: ChevronLeft, enabled: edges.left, label: "Previous" },
            { dir: 1, Icon: ChevronRight, enabled: edges.right, label: "Next" },
          ].map(({ dir, Icon, enabled, label }) => (
            <button
              key={dir}
              aria-label={label}
              disabled={!enabled}
              onClick={() => ref.current?.scrollBy({ left: dir * 260, behavior: "smooth" })}
              className="grid size-7 place-items-center rounded-full border border-border text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <Icon className="size-3.5" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function ProjectFeature({ slug }: { slug: string }) {
  const p = projects.find((x) => x.slug === slug)!;
  return (
    <motion.div
      {...item(0)}
      className="group relative grid overflow-hidden rounded-2xl border border-border bg-surface sm:grid-cols-[220px_1fr]"
    >
      <ProjectOpener p={p} />
      <ProjectImage p={p} className="aspect-[16/9] border-b border-border sm:aspect-auto sm:border-r sm:border-b-0" />
      <div className="flex flex-col gap-3 p-4">
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <h4 className="font-medium">{p.name}</h4>
            <span className="text-[11px] text-subtle">{p.period}</span>
          </div>
          <p className="mt-1 text-[13px] leading-5 text-muted-foreground">{p.summary}</p>
        </div>
        <Tags tags={p.tags} />
        <div className="mt-auto">
          <LinkRow links={p.links} />
        </div>
      </div>
    </motion.div>
  );
}

function ExperienceWidget() {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-surface">
      {experience.map((e, i) => (
        <motion.a
          key={e.company}
          {...item(i)}
          href={e.href}
          target="_blank"
          rel="noreferrer"
          className={cn("group flex gap-3.5 p-4 transition-colors", i > 0 && "border-t border-border", e.href && "hover:bg-muted/50")}
        >
          <img src={e.logo} alt="" className="size-10 shrink-0 rounded-xl object-cover ring-1 ring-border" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="flex flex-wrap items-center gap-x-2 font-medium">
                {e.role} <Tag>{e.type}</Tag>
              </p>
              <span className="text-xs text-subtle">{e.period}</span>
            </div>
            <p className="text-sm text-muted-foreground">{e.company}</p>
            <p className="mt-2 text-[13px] leading-5 text-muted-foreground">{e.summary}</p>
          </div>
        </motion.a>
      ))}
      {events.map((ev, i) => (
        <motion.a
          key={ev.title}
          {...item(experience.length + i)}
          href={ev.href}
          target="_blank"
          rel="noreferrer"
          className="flex gap-3.5 border-t border-border p-4 transition-colors hover:bg-muted/50"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground ring-1 ring-border">
            <Award className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="flex flex-wrap items-center gap-x-2 font-medium">
                {ev.title} <Tag>{ev.tag}</Tag>
              </p>
              <span className="text-xs text-subtle">{ev.date}</span>
            </div>
            <p className="text-sm text-muted-foreground">{ev.location}</p>
          </div>
        </motion.a>
      ))}
    </div>
  );
}

function SkillsWidget() {
  let k = 0;
  return (
    <div className="space-y-3 rounded-2xl border border-border bg-surface p-4">
      {Object.entries(skills).map(([group, list]) => (
        <div key={group}>
          <p className="mb-2 text-xs font-medium text-subtle">{group}</p>
          <div className="flex flex-wrap gap-1.5">
            {list.map((s) => (
              <motion.span
                key={s}
                initial={{ opacity: 0, scale: 0.85, filter: "blur(4px)" }}
                animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
                transition={{ duration: 0.35, delay: k++ * 0.025, ease }}
                className="inline-flex"
              >
                <Term id={skillTermId(s)} className="inline-flex rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--term-accent) aria-expanded:[&>span]:border-border-strong aria-expanded:[&>span]:text-foreground">
                  <SkillChip name={s} className="bg-background" />
                </Term>
              </motion.span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function EducationWidget() {
  let k = 0;
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-surface">
      {educationGroups
        .filter((g) => g.items.length > 0)
        .map((g, gi) => (
          <div key={g.label} className={cn(gi > 0 && "border-t border-border")}>
            <p className="px-4 pt-3 pb-1 text-xs font-medium text-subtle">{g.label}</p>
            <div className="divide-y divide-border">
              {g.items.map((e) => (
                <HoverPreview key={e.title} image={certificatePreviews[e.title]}>
                  <motion.a
                    {...item(k++)}
                    href={e.href}
                    target="_blank"
                    rel="noreferrer"
                    className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
                  >
                    <IssuerBadge org={e.org} className="size-8 rounded-lg bg-muted" logoClassName="size-4" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{e.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {e.org} · {e.period}
                      </p>
                    </div>
                    <ArrowUpRight className="size-4 shrink-0 text-subtle transition group-hover:text-foreground" />
                  </motion.a>
                </HoverPreview>
              ))}
            </div>
          </div>
        ))}
    </div>
  );
}

function PublicationsWidget() {
  return (
    <div className="grid gap-2.5">
      {publications.map((p, i) => (
        <motion.a
          key={p.title}
          {...item(i)}
          href={p.href}
          target="_blank"
          rel="noreferrer"
          className="group rounded-2xl border border-border bg-surface p-4 transition-colors hover:border-border-strong"
        >
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
            <span className="relative flex size-1.5">
              {p.status === "In progress" && (
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-foreground/50" />
              )}
              <span
                className={cn(
                  "relative inline-flex size-1.5 rounded-full",
                  p.status === "In progress" ? "bg-foreground" : "ring-1 ring-subtle",
                )}
              />
            </span>
            {p.status}
          </span>
          <p className="mt-2.5 font-medium leading-snug">{p.title}</p>
          <p className="mt-1.5 text-[13px] leading-5 text-muted-foreground">{p.summary}</p>
        </motion.a>
      ))}
    </div>
  );
}

/** Blog posts a search found. Each opens in a new tab, so the chat stays where it is. */
function BlogWidget({ posts }: { posts: BlogCardPost[] }) {
  return (
    <div className="grid gap-2.5">
      {posts.map((p, i) => (
        <motion.a
          key={p.slug}
          {...item(i)}
          href={`/blog/${p.slug}`}
          target="_blank"
          rel="noreferrer"
          className="group rounded-2xl border border-border bg-surface p-4 transition-colors hover:border-border-strong"
        >
          <span className="flex items-center gap-1.5 text-[11px] text-subtle">
            <NotebookPen className="size-3" />
            <time dateTime={p.date}>{formatDate(p.date)}</time>
            <ArrowUpRight className="ml-auto size-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
          </span>
          <p className="mt-2 font-medium leading-snug">{p.title}</p>
          {p.summary && p.summary !== p.title && (
            <p className="mt-1 line-clamp-2 text-[13px] leading-5 text-muted-foreground">{p.summary}</p>
          )}
        </motion.a>
      ))}
    </div>
  );
}

function ContactWidget() {
  const [copied, setCopied] = useState(false);
  const channels = [
    { label: "X / Twitter", sub: "@Spestly", href: profile.links.x, Icon: XIcon, primary: true },
    { label: "LinkedIn", sub: "mishraayan", href: profile.links.linkedin, Icon: LinkedinIcon },
    { label: "GitHub", sub: "Aayan-Mishra", href: profile.links.github, Icon: GithubIcon },
  ];
  return (
    <div className="space-y-2.5 rounded-2xl border border-border bg-surface p-3">
      <motion.div {...item(0)} className="flex items-center gap-3 rounded-xl bg-muted/60 p-3">
        <span className="grid size-9 place-items-center rounded-lg bg-surface ring-1 ring-border">
          <Mail className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">Email</p>
          <p className="truncate text-sm font-medium">{profile.links.email}</p>
        </div>
        <button
          onClick={() => {
            navigator.clipboard?.writeText(profile.links.email);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium transition hover:border-border-strong"
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </motion.div>
      <div className="grid gap-2 sm:grid-cols-3">
        {channels.map(({ label, sub, href, Icon, primary }, i) => (
          <motion.a
            key={label}
            {...item(i + 1)}
            href={href}
            target="_blank"
            rel="noreferrer"
            className={cn(
              "group flex items-center gap-2.5 rounded-xl border p-3 transition",
              primary
                ? "border-transparent bg-accent text-accent-foreground hover:opacity-90"
                : "border-border hover:border-border-strong hover:bg-muted/50",
            )}
          >
            <Icon className="size-4 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-medium">{label}</p>
              <p className={cn("truncate text-xs", primary ? "opacity-70" : "text-muted-foreground")}>{sub}</p>
            </div>
          </motion.a>
        ))}
      </div>
    </div>
  );
}

function ResumeWidget() {
  return (
    <motion.a
      {...item(0)}
      href={profile.links.resume}
      target="_blank"
      rel="noreferrer"
      className="group flex items-center gap-3.5 rounded-2xl border border-border bg-surface p-3.5 transition hover:border-border-strong"
    >
      <span className="relative grid h-12 w-10 place-items-center rounded-md bg-muted ring-1 ring-border">
        <FileText className="size-4 text-muted-foreground" />
        <span className="absolute -bottom-1 -right-1.5 rounded bg-accent px-1 text-[9px] font-semibold text-accent-foreground">PDF</span>
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{profile.links.resume.split("/").pop()}</p>
        <p className="text-xs text-muted-foreground">Resume · Updated 2026</p>
      </div>
      <span className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium transition group-hover:bg-muted">
        Open <ArrowUpRight className="size-3" />
      </span>
    </motion.a>
  );
}

function ProfileWidget() {
  const stats = [
    { n: projects.length, label: "Projects" },
    { n: publications.length, label: "Research" },
    { n: education.filter((e) => e.kind === "certificate").length, label: "Certificates" },
  ];
  return (
    <motion.div {...item(0)} className="overflow-hidden rounded-2xl border border-border bg-surface">
      <div className="flex items-center gap-3.5 p-4">
        <img src={profile.avatar} alt="" className="size-14 rounded-full object-cover ring-1 ring-border" />
        <div className="min-w-0 flex-1">
          <p className="font-medium">{profile.name}</p>
          <RoleLine className="text-sm text-muted-foreground" />
        </div>
        <div className="hidden gap-1 sm:flex">
          {[
            { href: profile.links.github, Icon: GithubIcon, label: "GitHub" },
            { href: profile.links.x, Icon: XIcon, label: "X" },
            { href: profile.links.linkedin, Icon: LinkedinIcon, label: "LinkedIn" },
          ].map(({ href, Icon, label }) => (
            <a
              key={label}
              href={href}
              aria-label={label}
              target="_blank"
              rel="noreferrer"
              className="grid size-8 place-items-center rounded-lg border border-border text-muted-foreground transition hover:text-foreground"
            >
              <Icon className="size-3.5" />
            </a>
          ))}
        </div>
      </div>
      <motion.p {...item(1)} className="px-4 pb-4 text-sm leading-6 text-muted-foreground">
        <RichText text={profile.bio} />
      </motion.p>
      <div className="grid grid-cols-3 divide-x divide-border border-t border-border">
        {stats.map((s, i) => (
          <motion.div key={s.label} {...item(i + 1)} className="px-4 py-3">
            <p className="text-lg font-semibold tabular-nums">{s.n}</p>
            <p className="text-xs text-muted-foreground">{s.label}</p>
          </motion.div>
        ))}
      </div>
    </motion.div>
  );
}

export function Widget({ spec }: { spec: WidgetSpec }) {
  switch (spec.type) {
    case "projects":
      return <ProjectsCarousel slugs={spec.slugs} />;
    case "project":
      return <ProjectFeature slug={spec.slug} />;
    case "experience":
      return <ExperienceWidget />;
    case "skills":
      return <SkillsWidget />;
    case "education":
      return <EducationWidget />;
    case "publications":
      return <PublicationsWidget />;
    case "contact":
      return <ContactWidget />;
    case "resume":
      return <ResumeWidget />;
    case "profile":
      return <ProfileWidget />;
    case "compare":
      return <ProjectCompare slugs={spec.slugs} />;
    case "timeline":
      return <Timeline include={spec.include} />;
    case "blog":
      return <BlogWidget posts={spec.posts} />;
    case "detection":
      return <DetectionCard spec={spec} />;
  }
}
