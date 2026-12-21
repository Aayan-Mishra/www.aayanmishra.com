"use client";

// Where people change their profile icon (lib/profile-icons.ts): it's shown big, with every option for each
// part tried on it, and a button to shuffle the lot. Nothing changes until they save.

import { Shuffle } from "lucide-react";
import { useState, useTransition } from "react";
import { saveIcon } from "@/app/playground/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ICON_COUNT, PARTS, PART_NAMES, randomIcon, writeIcon, type Icon, type Part } from "@/lib/profile-icons";
import { cn } from "@/lib/utils";
import { ProfileIcon } from "./profile-icon";
import { chip } from "./ui";

function Editor({ icon, onSaved }: { icon: Icon; onSaved: (icon: Icon) => void }) {
  const [draft, setDraft] = useState(icon);
  const [part, setPart] = useState<Part>("shape");
  const [failed, setFailed] = useState(false);
  const [saving, start] = useTransition();
  const save = () =>
    start(async () => {
      setFailed(false);
      const { ok } = await saveIcon(writeIcon(draft)).catch(() => ({ ok: false }));
      if (ok) onSaved(draft);
      else setFailed(true);
    });

  return (
    <>
      <DialogHeader>
        <DialogTitle>Your icon</DialogTitle>
        <DialogDescription>One of {ICON_COUNT.toLocaleString("en-AU")} combinations. Shuffle it, or put your own together.</DialogDescription>
      </DialogHeader>

      <div className="mt-5 flex flex-col items-center gap-3">
        <ProfileIcon icon={draft} className="size-28" />
        <Button variant="outline" size="sm" onClick={() => setDraft(randomIcon(draft))}>
          <Shuffle className="size-3.5" /> Shuffle
        </Button>
      </div>

      <div role="group" aria-label="What to change" className="mt-5 flex flex-wrap justify-center gap-1">
        {PART_NAMES.map((p) => (
          <button key={p} type="button" aria-pressed={part === p} onClick={() => setPart(p)} className={cn(chip, "px-2.5", part === p && "border-foreground bg-foreground text-background hover:bg-foreground hover:text-background")}>
            {PARTS[p].label}
          </button>
        ))}
      </div>

      {/* room for two rows whatever the part, so nothing jumps */}
      <fieldset className="mt-4 grid min-h-28 grid-cols-6 content-start justify-items-center gap-2">
        <legend className="sr-only">{PARTS[part].label}</legend>
        {Object.entries(PARTS[part].options).map(([key, label]) => (
          <label
            key={key}
            title={label}
            className="relative size-12 cursor-pointer rounded-full p-0.5 ring-foreground transition-shadow hover:ring-2 hover:ring-border-strong has-checked:ring-2 has-checked:ring-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-foreground"
          >
            <input
              type="radio"
              name="icon-option"
              aria-label={label}
              checked={draft[part] === key}
              onChange={() => setDraft({ ...draft, [part]: key } as Icon)}
              className="absolute inset-0 size-full cursor-pointer appearance-none rounded-full outline-none"
            />
            <ProfileIcon icon={{ ...draft, [part]: key } as Icon} className="size-full" />
          </label>
        ))}
      </fieldset>

      {failed && (
        <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
          That couldn&apos;t be saved. Try again in a minute.
        </p>
      )}
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline">Cancel</Button>
        </DialogClose>
        <Button onClick={save} disabled={saving || writeIcon(draft) === writeIcon(icon)}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </>
  );
}

export function IconEditor({ icon, open, onOpenChange, onSaved }: { icon: Icon; open: boolean; onOpenChange: (open: boolean) => void; onSaved: (icon: Icon) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <Editor
          icon={icon}
          onSaved={(saved) => {
            onSaved(saved);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
