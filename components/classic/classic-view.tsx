"use client";

import { motion, useScroll, useSpring } from "motion/react";
import { ArrowDown, ArrowUpRight, Award, FileText, Mail } from "lucide-react";
import { useEffect, useRef } from "react";
import {
  certificatePreviews,
  educationGroups,
  events,
  experience,
  profile,
  projects,
  publications,
  skills,
} from "@/lib/portfolio";
import { sections, type SectionId } from "@/lib/sections";
import { cn } from "@/lib/utils";
import { ProjectsSection } from "./projects-section";
import { ReferenceFan } from "./reference-fan";
import { Mark } from "../ui/mark";
import { IssuerBadge, SkillChip } from "../ui/skill-chip";
import { HoverPreview } from "../ui/hover-preview";
import { RichText, Term } from "../ui/term";
import { skillTermId } from "@/lib/skill-info";
import { BlurFade, GithubIcon, LinkedinIcon, RoleLine, Tag, TextReveal, XIcon, ease } from "../ui/primitives";

function Section({
  id,
  index,
  title,
  children,
}: {
  id: SectionId;
  index: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-8 py-12 sm:py-16">
      <BlurFade inView className="mb-7 flex items-baseline gap-3">
        <span className="font-mono text-xs text-subtle tabular-nums">{String(index).padStart(2, "0")}</span>
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        <motion.span
          initial={{ scaleX: 0 }}
          whileInView={{ scaleX: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.9, ease, delay: 0.15 }}
          className="h-px flex-1 origin-left bg-border"
        />
      </BlurFade>
      {children}
    </section>
  );
}

export function ClassicView({
  onSectionChange,
  onAskAI,
}: {
  onSectionChange: (id: SectionId) => void;
  onAskAI: (prompt: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ container: scrollRef });
  const progress = useSpring(scrollYProgress, { stiffness: 200, damping: 30, mass: 0.3 });

  // scrollspy -> sidebar
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (hit) onSectionChange(hit.target.id as SectionId);
      },
      { root, rootMargin: "-30% 0px -60% 0px" },
    );
    sections.forEach((s) => {
      const el = document.getElementById(s.id);
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, [onSectionChange]);

  return (
    <div className="relative h-full">
      <motion.div
        style={{ scaleX: progress }}
        className="absolute inset-x-0 top-0 z-20 h-[2px] origin-left bg-foreground"
      />

      <div ref={scrollRef} className="scroll-thin h-full overflow-y-auto">
        <div className="mx-auto max-w-3xl px-5 sm:px-8">
          {/* Hero */}
          <header id="about" className="scroll-mt-8 pt-16 pb-6 sm:pt-24">
            <div className="flex flex-col-reverse gap-8 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
                  <TextReveal text={`Hi, I'm ${profile.firstName}`} />
                  <motion.span
                    className="ml-2 inline-block origin-[70%_70%]"
                    initial={{ rotate: 0, opacity: 0 }}
                    animate={{ rotate: [0, 18, -8, 18, 0], opacity: 1 }}
                    transition={{ delay: 0.5, duration: 1.2 }}
                  >
                    👋
                  </motion.span>
                </h1>
                <BlurFade delay={0.25}>
                  <RoleLine className="mt-3 text-lg text-muted-foreground" />
                </BlurFade>
              </div>
              <BlurFade delay={0.1}>
                <img
                  src={profile.avatar}
                  alt={profile.name}
                  className="size-24 rounded-full object-cover ring-1 ring-border sm:size-28"
                />
              </BlurFade>
            </div>

            <BlurFade delay={0.35}>
              <p className="mt-8 max-w-2xl text-[15px] leading-7 text-foreground/80">
                <RichText text={profile.bio} />
              </p>
            </BlurFade>

            <BlurFade delay={0.45} className="mt-8 flex flex-wrap items-center gap-2">
              <button
                onClick={() => onAskAI("Who is Aayan?")}
                className="group inline-flex items-center gap-2 rounded-full bg-accent px-4 py-2 text-sm font-medium text-accent-foreground transition hover:opacity-90"
              >
                <Mark className="size-4 transition-transform duration-500 group-hover:-translate-y-px" />
                Ask {profile.agent}, my agent
              </button>
              <a
                href={profile.links.resume}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm font-medium transition hover:border-border-strong hover:bg-muted/50"
              >
                <FileText className="size-4" />
                Resume
              </a>
              <div className="ml-1 flex items-center gap-1">
                {[
                  { href: profile.links.github, Icon: GithubIcon, label: "GitHub" },
                  { href: profile.links.x, Icon: XIcon, label: "X" },
                  { href: profile.links.linkedin, Icon: LinkedinIcon, label: "LinkedIn" },
                  { href: `mailto:${profile.links.email}`, Icon: Mail, label: "Email" },
                ].map(({ href, Icon, label }) => (
                  <a
                    key={label}
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={label}
                    className="grid size-9 place-items-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  >
                    <Icon className="size-4" />
                  </a>
                ))}
              </div>
            </BlurFade>
          </header>

          <Section id="experience" index={1} title="Experience & events">
            <p className="mb-4 text-xs font-medium text-subtle">Work</p>
            <div className="space-y-3">
              {experience.map((e, i) => {
                // a role with a website is one big link; one without is a plain card, so its
                // reference link can sit inside it
                const Card = e.href ? "a" : "div";
                return (
                <BlurFade inView delay={i * 0.06} key={e.company}>
                  <Card
                    {...(e.href && { href: e.href, target: "_blank", rel: "noreferrer" })}
                    className={cn(
                      "group flex gap-4 rounded-2xl border border-border bg-surface p-5 transition",
                      e.href && "hover:border-border-strong",
                    )}
                  >
                    <img src={e.logo} alt="" className="size-11 shrink-0 rounded-xl object-cover ring-1 ring-border" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                        <p className="flex flex-wrap items-center gap-x-2 font-medium">
                          {e.company} <Tag>{e.type}</Tag>
                        </p>
                        <span className="text-xs text-subtle">{e.period}</span>
                      </div>
                      <p className="text-sm text-muted-foreground">{e.role}</p>
                      <p className="mt-3 text-sm leading-6 text-foreground/75">{e.summary}</p>
                      {e.reference && !e.href && (
                        <a
                          href="#references"
                          onClick={(ev) => {
                            ev.preventDefault();
                            document.getElementById("references")?.scrollIntoView({ behavior: "smooth", block: "center" });
                          }}
                          className="group/ref mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                        >
                          {e.reference} available
                          <ArrowDown className="size-3.5 transition-transform group-hover/ref:translate-y-0.5" />
                        </a>
                      )}
                    </div>
                  </Card>
                </BlurFade>
                );
              })}
            </div>

            <p className="mt-10 mb-4 text-xs font-medium text-subtle">Events</p>
            <div className="space-y-3">
              {events.map((ev, i) => (
                <BlurFade inView delay={0.08 + i * 0.06} key={ev.title}>
                  <a
                    href={ev.href}
                    target="_blank"
                    rel="noreferrer"
                    className="group flex gap-4 rounded-2xl border border-border bg-surface p-5 transition hover:border-border-strong"
                  >
                    <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground ring-1 ring-border">
                      <Award className="size-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                        <p className="flex flex-wrap items-center gap-x-2 font-medium">
                          {ev.title} <Tag>{ev.tag}</Tag>
                        </p>
                        <span className="text-xs text-subtle">{ev.date}</span>
                      </div>
                      <p className="text-sm text-muted-foreground">{ev.location}</p>
                      <p className="mt-3 text-sm leading-6 text-foreground/75">{ev.summary}</p>
                    </div>
                  </a>
                </BlurFade>
              ))}
            </div>
          </Section>

          <Section id="projects" index={2} title="Projects">
            <ProjectsSection projects={projects} onAskAI={onAskAI} />
          </Section>

          <Section id="research" index={3} title="Research">
            <div className="space-y-3">
              {publications.map((p, i) => (
                <BlurFade inView delay={i * 0.06} key={p.title}>
                  <a
                    href={p.href}
                    target="_blank"
                    rel="noreferrer"
                    className="group block rounded-2xl border border-border bg-surface p-5 transition hover:border-border-strong"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
                        <span
                          className={cn(
                            "size-1.5 rounded-full",
                            p.status === "In progress" ? "bg-foreground" : "ring-1 ring-subtle",
                          )}
                        />
                        {p.status}
                      </span>
                      <ArrowUpRight className="size-4 text-subtle transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground" />
                    </div>
                    <h3 className="mt-3 font-medium leading-snug">{p.title}</h3>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">{p.summary}</p>
                  </a>
                </BlurFade>
              ))}
            </div>
          </Section>

          <Section id="education" index={4} title="Education & certificates">
            <div className="grid gap-10 sm:grid-cols-2 sm:gap-8">
              {educationGroups.map((g, gi) => (
                <div key={g.label}>
                  <BlurFade inView delay={gi * 0.05}>
                    <p className="mb-4 text-xs font-medium text-subtle">{g.label}</p>
                  </BlurFade>
                  {g.items.length === 0 ? (
                    // nothing to list yet (university goes here later)
                    <BlurFade inView delay={gi * 0.05}>
                      <div className="grid h-28 place-items-center rounded-xl border border-dashed border-border-strong text-sm text-subtle">
                        Coming soon
                      </div>
                    </BlurFade>
                  ) : (
                    <div className="relative ml-3 border-l border-border">
                      {g.items.map((e, i) => (
                        <BlurFade inView delay={gi * 0.05 + i * 0.05} key={e.title} className="relative pb-6 pl-7 last:pb-0">
                          <HoverPreview image={certificatePreviews[e.title]}>
                            <a href={e.href} target="_blank" rel="noreferrer" className="group block">
                              <IssuerBadge org={e.org} className="absolute top-0 -left-[12.5px] size-6 rounded-full" logoClassName="size-3.5" />
                              <p className="font-medium decoration-border-strong underline-offset-4 group-hover:underline">{e.title}</p>
                              <p className="text-sm text-muted-foreground">
                                {e.org} · {e.period}
                              </p>
                            </a>
                          </HoverPreview>
                        </BlurFade>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div id="references" className="mt-14 scroll-mt-24">
              <BlurFade inView>
                <p className="mb-6 text-xs font-medium text-subtle">References</p>
              </BlurFade>
              <ReferenceFan />
            </div>
          </Section>

          <Section id="skills" index={5} title="Skills">
            <div className="space-y-6">
              {Object.entries(skills).map(([group, list], gi) => (
                <div key={group}>
                  <BlurFade inView delay={gi * 0.05}>
                    <p className="mb-2.5 text-xs font-medium text-subtle">{group}</p>
                  </BlurFade>
                  <div className="flex flex-wrap gap-2">
                    {list.map((s, i) => (
                      <motion.span
                        key={s}
                        initial={{ opacity: 0, y: 6, filter: "blur(4px)" }}
                        whileInView={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                        viewport={{ once: true, margin: "-40px" }}
                        transition={{ duration: 0.4, delay: i * 0.035, ease }}
                        className="inline-flex"
                      >
                        <Term id={skillTermId(s)} className="inline-flex rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--term-accent) aria-expanded:[&>span]:border-border-strong aria-expanded:[&>span]:text-foreground">
                          <SkillChip name={s} className="gap-2 px-3 py-1.5 text-sm [&>svg]:size-4 [&>span]:size-4" />
                        </Term>
                      </motion.span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Section>

          <Section id="contact" index={6} title="Contact">
            <BlurFade inView>
              <div className="relative overflow-hidden rounded-3xl border border-border bg-surface p-8 sm:p-10">
                <div className="dot-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_80%_80%_at_100%_0%,black,transparent_70%)]" />
                <div className="relative">
                  <h3 className="text-2xl font-semibold tracking-tight">Want to chat?</h3>
                  <p className="mt-2 max-w-md text-[15px] leading-6 text-muted-foreground">
                    Shoot me a DM with a direct question on X and I&apos;ll respond when I can. I ignore solicitations.
                  </p>
                  <div className="mt-6 flex flex-wrap gap-2">
                    <a
                      href={profile.links.x}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 rounded-full bg-accent px-4 py-2 text-sm font-medium text-accent-foreground transition hover:opacity-90"
                    >
                      <XIcon className="size-3.5" /> Message on X
                    </a>
                    <a
                      href={`mailto:${profile.links.email}`}
                      className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm font-medium transition hover:border-border-strong hover:bg-muted/50"
                    >
                      <Mail className="size-4" /> {profile.links.email}
                    </a>
                  </div>
                </div>
              </div>
            </BlurFade>
          </Section>

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-8 text-xs text-subtle">
            <span>© {new Date().getFullYear()} {profile.name}</span>
            <button onClick={() => onAskAI("What is he building right now?")} className="inline-flex items-center gap-1.5 transition hover:text-foreground">
              <Mark className="size-3" /> Prefer to just ask? Chat with {profile.agent}, my agent
            </button>
          </footer>
        </div>
      </div>
    </div>
  );
}
