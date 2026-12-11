import { brandColors, skillIcons } from "@/lib/skill-icons";
import { cn } from "@/lib/utils";

export function SkillLogo({ name, className }: { name: string; className?: string }) {
  const icon = skillIcons[name];
  if (!icon) return null;
  if (icon.kind === "text") {
    return (
      <span
        aria-hidden
        className={cn(
          "grid shrink-0 place-items-center rounded-[4px] border-[1.5px] border-current text-[7px] leading-none font-bold tracking-tight",
          className,
        )}
      >
        {icon.label}
      </span>
    );
  }
  return (
    <svg viewBox={icon.viewBox} fill="currentColor" aria-hidden className={cn("shrink-0", className)}>
      <path d={icon.path} fillRule={icon.fillRule} />
    </svg>
  );
}

/** Skill pill with its logo. Logos stay monochrome and take their brand colour on hover. */
export function SkillChip({ name, className }: { name: string; className?: string }) {
  const c = brandColors(name);
  return (
    <span
      style={{ "--brand": c.light, "--brand-dark": c.dark } as React.CSSProperties}
      className={cn(
        "group/skill inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-[13px] text-foreground/85 transition-colors hover:border-border-strong hover:text-foreground",
        className,
      )}
    >
      <SkillLogo
        name={name}
        className="size-3.5 text-muted-foreground transition-colors duration-200 group-hover/skill:text-(--brand) dark:group-hover/skill:text-(--brand-dark)"
      />
      {name}
    </span>
  );
}
