"use client";

// The Playground's own confirmations, in place of the browser's: an icon in a circle, a title, what will
// happen, then Cancel and the action (laid out like shadcn's dialog example). AskDelete asks before
// something is deleted from someone's Library, with a look at which picture or video it is.

import { CircleAlert, Trash2 } from "lucide-react";
import type { LibraryItem } from "@/lib/server/library";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function Ask({
  open,
  onCancel,
  icon = <CircleAlert className="size-5" />,
  title,
  description,
  children,
  action,
  busyAction,
  destructive,
  onAction,
  busy,
  error,
  cancel = "Cancel",
}: {
  open: boolean;
  onCancel: () => void;
  icon?: React.ReactNode;
  title: string;
  description: React.ReactNode;
  children?: React.ReactNode;
  /** the action's button; without one, there's only the cancel button (a notice) */
  action?: string;
  /** what the action's button says while it's being done */
  busyAction?: string;
  destructive?: boolean;
  onAction?: () => void;
  busy?: boolean;
  error?: string | null;
  cancel?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onCancel()}>
      <DialogContent className="sm:max-w-md" dismissible={!busy}>
        <DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex size-10 items-center justify-center rounded-full bg-muted">{icon}</div>
            <div className="flex flex-col gap-2">
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>{description}</DialogDescription>
            </div>
          </div>
        </DialogHeader>
        {children}
        {error && (
          <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">
            {error}
          </p>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={busy}>
              {cancel}
            </Button>
          </DialogClose>
          {action && (
            <Button variant={destructive ? "destructive" : "default"} onClick={onAction} disabled={busy}>
              {busy && busyAction ? busyAction : action}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Asks before deleting `item` (null: closed), showing which one it is. */
export function AskDelete({
  item,
  onCancel,
  onDelete,
  busy,
  error,
}: {
  item: LibraryItem | null;
  onCancel: () => void;
  onDelete: (item: LibraryItem) => void;
  busy: boolean;
  error: string | null;
}) {
  const what = item?.kind === "video" ? "video" : "picture";
  return (
    <Ask
      open={!!item}
      onCancel={onCancel}
      icon={<Trash2 className="size-5" />}
      title={`Delete this ${what}?`}
      description={`It's deleted from your Library for good, along with its file. This can't be undone.`}
      action="Delete"
      busyAction="Deleting…"
      destructive
      onAction={() => item && onDelete(item)}
      busy={busy}
      error={error}
    >
      {item && (
        <div className="mt-5 flex items-center gap-3 rounded-xl border border-border p-2.5">
          {item.kind === "video" ? (
            <video src={`${item.src}#t=0.1`} muted playsInline preload="metadata" aria-hidden className="size-14 shrink-0 rounded-lg bg-muted object-cover" />
          ) : (
            <img src={item.src} alt="" className="size-14 shrink-0 rounded-lg bg-muted object-cover" />
          )}
          <p className="line-clamp-2 text-sm leading-5 text-muted-foreground">{item.prompt}</p>
        </div>
      )}
    </Ask>
  );
}
