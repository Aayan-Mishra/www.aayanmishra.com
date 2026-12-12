"use client";

import { Mail } from "lucide-react";
import { motion, useReducedMotion, type Variants } from "motion/react";
import { profile, referenceCards } from "@/lib/portfolio";
import { cn } from "@/lib/utils";
import { BlurFade } from "../ui/primitives";

/* Three blurred cards fanned into an arch: the outer two smaller, lower and tilted out, the middle one
   on top. They start stacked and fan out when scrolled into view, and spread a little on hover. Each
   card turns from its bottom edge, like cards held in a hand. */
const POSES = {
  stacked: [
    { x: 0, y: 10, rotate: 0, scale: 0.88 },
    { x: 0, y: 0, rotate: 0, scale: 1 },
    { x: 0, y: 10, rotate: 0, scale: 0.88 },
  ],
  fanned: [
    { x: -82, y: 10, rotate: -10, scale: 0.88 },
    { x: 0, y: 0, rotate: 0, scale: 1 },
    { x: 82, y: 10, rotate: 10, scale: 0.88 },
  ],
  spread: [
    { x: -102, y: 14, rotate: -14, scale: 0.88 },
    { x: 0, y: -6, rotate: 0, scale: 1.02 },
    { x: 102, y: 14, rotate: 14, scale: 0.88 },
  ],
};
const card: Variants = {
  stacked: (i: number) => POSES.stacked[i],
  fanned: (i: number) => POSES.fanned[i],
  spread: (i: number) => POSES.spread[i],
};
const spring = { type: "spring", stiffness: 240, damping: 24 } as const;

export function ReferenceFan() {
  const still = useReducedMotion() ?? false;
  const description = referenceCards.map((c) => (c.from ? `${c.label} from ${c.from}` : c.label)).join(", ");

  return (
    <div>
      <motion.div
        role="img"
        aria-label={`Blurred previews: ${description}`}
        className="relative mx-auto h-[214px] w-full max-w-[360px]"
        initial={still ? "fanned" : "stacked"}
        whileInView="fanned"
        whileHover={still ? undefined : "spread"}
        viewport={{ once: true, margin: "-80px" }}
      >
        {referenceCards.map((c, i) => (
          <motion.div
            key={c.src}
            custom={i}
            variants={card}
            transition={still ? { duration: 0 } : { ...spring, delay: i === 1 ? 0 : 0.06 }}
            style={{ transformOrigin: "50% 100%" }}
            className={cn(
              "absolute top-0 left-1/2 -ml-[68px] aspect-[5/7] w-[136px] overflow-hidden rounded-xl border border-black/10 bg-white shadow-[0_10px_30px_-14px_rgb(0_0_0/0.45)] dark:border-white/10 dark:brightness-90",
              i === 1 && "z-10",
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={c.src} alt="" draggable={false} className="size-full object-cover" />
          </motion.div>
        ))}
      </motion.div>
      <BlurFade inView>
        <p className="mx-auto mt-6 max-w-md text-center text-sm text-balance text-muted-foreground">
          A character reference from Steam Explorers and a work experience certificate from Hometown Pharmacy, sent on request.
        </p>
        <div className="mt-4 flex justify-center">
          <a
            href={`mailto:${profile.links.email}?subject=${encodeURIComponent("Reference request")}`}
            className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm font-medium transition hover:border-border-strong hover:bg-muted/50"
          >
            <Mail className="size-4" />
            Request references
          </a>
        </div>
      </BlurFade>
    </div>
  );
}
