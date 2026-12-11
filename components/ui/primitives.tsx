"use client";

import { motion, AnimatePresence, type HTMLMotionProps } from "motion/react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState, type SVGProps } from "react";
import { useTheme, type ThemePref } from "@/lib/theme";
import { profile } from "@/lib/portfolio";
import { cn } from "@/lib/utils";

export const ease = [0.21, 0.47, 0.32, 0.98] as const;

/** Blur + fade + rise. Same idea as Magic UI's BlurFade on 21st.dev. */
export function BlurFade({
  children,
  className,
  delay = 0,
  y = 8,
  inView = false,
  duration = 0.5,
  ...rest
}: {
  delay?: number;
  y?: number;
  inView?: boolean;
  duration?: number;
} & HTMLMotionProps<"div">) {
  const hidden = { opacity: 0, y, filter: "blur(6px)" };
  const shown = { opacity: 1, y: 0, filter: "blur(0px)" };
  return (
    <motion.div
      initial={hidden}
      {...(inView
        ? { whileInView: shown, viewport: { once: true, margin: "-60px" } }
        : { animate: shown })}
      transition={{ duration, delay, ease }}
      className={className}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

/** Per-word blur-in for headlines (like motion-primitives' TextEffect "blur" preset). */
export function TextReveal({ text, className, delay = 0 }: { text: string; className?: string; delay?: number }) {
  const words = text.split(" ");
  return (
    <span className={className} aria-label={text}>
      {words.map((w, i) => (
        <motion.span
          key={i}
          aria-hidden
          className="inline-block"
          initial={{ opacity: 0, filter: "blur(8px)", y: 6 }}
          animate={{ opacity: 1, filter: "blur(0px)", y: 0 }}
          transition={{ duration: 0.6, delay: delay + i * 0.07, ease }}
        >
          {w}
          {i < words.length - 1 ? " " : ""}
        </motion.span>
      ))}
    </span>
  );
}

export function TextShimmer({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("text-shimmer", className)}>{children}</span>;
}

/** A small label on a card, e.g. "Paid", "Volunteer" or "Invited". */
export function Tag({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border border-border px-2 text-[11px] leading-[18px] font-medium text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Icon button: flips light <-> dark with a circular reveal from the button. */
export function ThemeToggle({ className }: { className?: string }) {
  const { dark, setTheme } = useTheme();
  return (
    <button
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setTheme(dark ? "light" : "dark", { x: r.left + r.width / 2, y: r.top + r.height / 2 });
      }}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      title={dark ? "Light mode" : "Dark mode"}
      className={cn(
        "relative grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
        className,
      )}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={dark ? "moon" : "sun"}
          initial={{ opacity: 0, rotate: -90, scale: 0.6 }}
          animate={{ opacity: 1, rotate: 0, scale: 1 }}
          exit={{ opacity: 0, rotate: 90, scale: 0.6 }}
          transition={{ duration: 0.25 }}
          className="grid place-items-center"
          suppressHydrationWarning
        >
          {dark ? <Moon className="size-4" /> : <Sun className="size-4" />}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}

/** Labelled Light / Dark / System switch with a sliding pill. */
export function ThemeSwitch({ className }: { className?: string }) {
  const { pref, setTheme } = useTheme();
  const options: { id: ThemePref; label: string; Icon: typeof Sun }[] = [
    { id: "light", label: "Light", Icon: Sun },
    { id: "dark", label: "Dark", Icon: Moon },
    { id: "system", label: "System", Icon: Monitor },
  ];
  return (
    <div role="radiogroup" aria-label="Theme" className={cn("relative grid grid-cols-3 rounded-lg bg-muted p-0.5 text-xs", className)}>
      {options.map(({ id, label, Icon }) => {
        const active = pref === id;
        return (
          <button
            key={id}
            role="radio"
            aria-checked={active}
            onClick={(e) => setTheme(id, { x: e.clientX, y: e.clientY })}
            className={cn(
              "relative z-10 flex items-center justify-center gap-1.5 rounded-md py-1.5 font-medium transition-colors",
              active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {active && (
              <motion.span
                layoutId="theme-pill"
                transition={{ type: "spring", bounce: 0.18, duration: 0.5 }}
                className="absolute inset-0 -z-10 rounded-md bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-border"
              />
            )}
            <Icon className="size-3.5" />
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** "Robotics · Software · Science & Technology" with quiet dots; only wraps at the dots. */
export function RoleLine({ className }: { className?: string }) {
  return (
    <p className={className} aria-label={profile.role}>
      {profile.roles.map((r, i) => (
        <span key={r} aria-hidden>
          <span className="whitespace-nowrap">
            {r}
            {i < profile.roles.length - 1 && <span className="mx-2 text-subtle">·</span>}
          </span>
          {i < profile.roles.length - 1 && <wbr />}
        </span>
      ))}
    </p>
  );
}

/** One role at a time on a single line, sliding up with a soft blur. For tight spaces. */
export function RotatingRole({ className, interval = 2800 }: { className?: string; interval?: number }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % profile.roles.length), interval);
    return () => clearInterval(t);
  }, [interval]);
  return (
    <span title={profile.role} className={cn("relative block h-4 overflow-hidden leading-4", className)}>
      <span className="sr-only">{profile.role}</span>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={i}
          aria-hidden
          initial={{ y: "110%", opacity: 0, filter: "blur(3px)" }}
          animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
          exit={{ y: "-110%", opacity: 0, filter: "blur(3px)" }}
          transition={{ type: "spring", bounce: 0.15, duration: 0.6 }}
          className="block truncate"
        >
          {profile.roles[i]}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/* Brand icons (Lucide no longer ships brand marks) */
type IconProps = SVGProps<SVGSVGElement>;

export const GithubIcon = (p: IconProps) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...p}>
    <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
  </svg>
);

export const XIcon = (p: IconProps) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...p}>
    <path d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.66l-5.21-6.82-5.97 6.82H1.67l7.73-8.84L1.25 2.25h6.83l4.71 6.23 5.45-6.23Zm-1.16 17.52h1.83L7.08 4.13H5.12l11.96 15.64Z" />
  </svg>
);

export const LinkedinIcon = (p: IconProps) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...p}>
    <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.86 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28ZM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13ZM7.12 20.45H3.56V9h3.56v11.45ZM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0Z" />
  </svg>
);

export const HuggingFaceIcon = (p: IconProps) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden {...p}>
    <circle cx="12" cy="12" r="9.5" />
    <path d="M8.5 14.5c1.9 2 5.1 2 7 0" />
    <circle cx="9" cy="10" r=".9" fill="currentColor" stroke="none" />
    <circle cx="15" cy="10" r=".9" fill="currentColor" stroke="none" />
  </svg>
);
