"use client";

// How something came out: a thumbs up, or a thumbs down and then what was off about it. Each click is saved
// as it's made, and clicking a thumb again takes it back. The admins see it on the Logs page (./logs.tsx).

import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useState } from "react";
import { reasonsFor, type Rating } from "@/lib/playground-ratings";
import type { LibraryItem } from "@/lib/server/library";
import { cn } from "@/lib/utils";
import { chip } from "./ui";

export type Ratings = {
  /** how their things came out, by id */
  ratings: Record<string, Rating>;
  /** saves it (null takes it back), and says whether it could */
  onRate: (item: LibraryItem, rating: Rating | null) => Promise<boolean>;
};

const chosen = "border-foreground bg-foreground text-background hover:bg-foreground hover:text-background";

export function Rate({ item, ratings, onRate, className }: Ratings & { item: LibraryItem; className?: string }) {
  const [failed, setFailed] = useState(false);
  const rating = ratings[item.id];
  const save = async (next: Rating | null) => {
    setFailed(false);
    setFailed(!(await onRate(item, next)));
  };
  const thumb = (good: boolean) => {
    const on = rating?.good === good;
    const Icon = good ? ThumbsUp : ThumbsDown;
    const label = good ? "It came out well" : "It didn't come out well";
    return (
      <button type="button" aria-label={label} title={label} aria-pressed={on} onClick={() => void save(on ? null : { good, reasons: [] })} className={cn(chip, "w-8 justify-center px-0", on && chosen)}>
        <Icon className="size-3.5" />
      </button>
    );
  };
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <span className="text-xs text-muted-foreground">How did it come out?</span>
      {thumb(true)}
      {thumb(false)}
      {rating?.good && (
        <span role="status" className="text-xs text-subtle">
          Thanks
        </span>
      )}
      {rating && !rating.good && (
        <div role="group" aria-label="What was off?" className="flex basis-full flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">What was off?</span>
          {reasonsFor(item.kind).map(({ key, label }) => {
            const on = rating.reasons.includes(key);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                onClick={() => void save({ good: false, reasons: on ? rating.reasons.filter((r) => r !== key) : [...rating.reasons, key] })}
                className={cn(chip, on && chosen)}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}
      {failed && (
        <span role="alert" className="text-xs text-red-700 dark:text-red-300">
          That couldn&apos;t be saved. Try again.
        </span>
      )}
    </div>
  );
}
