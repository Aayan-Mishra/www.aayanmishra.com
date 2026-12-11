"use client";

// Small pieces shared by the chat cards, the card templates and Regular mode.

import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import type { Project } from "@/lib/portfolio";
import { cn } from "@/lib/utils";

export function ProjectImage({ p, className }: { p: Project; className?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={cn("relative overflow-hidden bg-muted", className)}>
      {!failed ? (
        <img
          src={p.image}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          className="size-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
        />
      ) : (
        <div className="dot-grid grid size-full place-items-center [mask-image:none]">
          <span className="text-2xl font-semibold tracking-tight text-subtle">{p.name}</span>
        </div>
      )}
    </div>
  );
}

export function Tags({ tags }: { tags: string[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {tags.map((t) => (
        <span key={t} className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
          {t}
        </span>
      ))}
    </div>
  );
}

export function LinkRow({ links }: { links: { label: string; href: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
      {links.map((l) => (
        <a
          key={l.href}
          href={l.href}
          target="_blank"
          rel="noreferrer"
          className="group/link relative z-10 inline-flex items-center gap-0.5 font-medium text-foreground/75 transition-colors hover:text-foreground"
        >
          {l.label}
          <ArrowUpRight className="size-3 transition-transform group-hover/link:translate-x-px group-hover/link:-translate-y-px" />
        </a>
      ))}
    </div>
  );
}
