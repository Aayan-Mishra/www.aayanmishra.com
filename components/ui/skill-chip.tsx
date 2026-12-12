import { brandColors, brandColorsOf, issuerIcons, skillIcons, type SkillIcon } from "@/lib/skill-icons";
import { cn } from "@/lib/utils";

export function SkillLogo({ name, className }: { name: string; className?: string }) {
  return <BrandLogo icon={skillIcons[name]} className={className} />;
}

/** A certificate issuer's logo in a round badge: monochrome, taking its brand colour when the parent `group` is hovered. */
export function IssuerBadge({ org, className, logoClassName }: { org: string; className?: string; logoClassName?: string }) {
  const icon = issuerIcons[org];
  const c = brandColorsOf(icon);
  return (
    <span
      aria-hidden
      style={{ "--brand": c.light, "--brand-dark": c.dark } as React.CSSProperties}
      className={cn("grid shrink-0 place-items-center bg-background ring-1 ring-border transition-shadow duration-200 group-hover:ring-border-strong", className)}
    >
      {icon?.kind === "svg" ? (
        <BrandLogo icon={icon} className={cn(hoverColour, logoClassName)} />
      ) : (
        // no logo: a plain initial, which sits better in the round badge than the skills' boxed label
        <span className={cn("text-[11px] leading-none font-semibold", hoverColour)}>{icon?.label ?? org[0]}</span>
      )}
    </span>
  );
}

const hoverColour =
  "text-muted-foreground transition-colors duration-200 group-hover:text-(--brand) group-focus-visible:text-(--brand) dark:group-hover:text-(--brand-dark) dark:group-focus-visible:text-(--brand-dark)";

function BrandLogo({ icon, className }: { icon: SkillIcon | undefined; className?: string }) {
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
