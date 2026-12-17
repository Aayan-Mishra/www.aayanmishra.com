"use client";

// A modal dialog with shadcn's Dialog parts (Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle,
// DialogDescription, DialogFooter, DialogClose), so its examples work as written, built on the browser's own
// <dialog>: shown with showModal(), so the page behind can't be clicked or reached with the keyboard, focus
// moves into it and goes back where it was when it closes, and Escape or a click outside closes it (unless
// it's `dismissible={false}`). Escape stays inside it, so it doesn't also close what's behind.

import { cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

type State = { open: boolean; setOpen: (open: boolean) => void; titleId: string; descriptionId: string };
const DialogState = createContext<State | null>(null);

function useDialog() {
  const state = useContext(DialogState);
  if (!state) throw new Error("Dialog parts go inside <Dialog>");
  return state;
}

/** Open and closed by its trigger and close buttons, or by `open` and `onOpenChange`. */
export function Dialog({
  open,
  defaultOpen = false,
  onOpenChange,
  children,
}: {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: React.ReactNode;
}) {
  const [own, setOwn] = useState(defaultOpen);
  const setOpen = useCallback(
    (next: boolean) => {
      if (open === undefined) setOwn(next);
      onOpenChange?.(next);
    },
    [open, onOpenChange],
  );
  const titleId = useId();
  const descriptionId = useId();
  return <DialogState.Provider value={{ open: open ?? own, setOpen, titleId, descriptionId }}>{children}</DialogState.Provider>;
}

/** Its child (with `asChild`), or a button, that also opens or closes the dialog when clicked. */
function Toggle({ to, asChild, children, onClick, ...props }: React.ComponentProps<"button"> & { to: boolean; asChild?: boolean }) {
  const { setOpen } = useDialog();
  if (asChild && isValidElement<React.ComponentProps<"button">>(children)) {
    const own = children.props.onClick;
    return cloneElement(children, {
      onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
        own?.(e);
        if (!e.defaultPrevented) setOpen(to);
      },
    });
  }
  return (
    <button
      type="button"
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) setOpen(to);
      }}
      {...props}
    >
      {children}
    </button>
  );
}

export const DialogTrigger = (props: React.ComponentProps<"button"> & { asChild?: boolean }) => <Toggle to {...props} />;
export const DialogClose = (props: React.ComponentProps<"button"> & { asChild?: boolean }) => <Toggle to={false} {...props} />;

export function DialogContent({
  className,
  children,
  dismissible = true,
}: {
  className?: string;
  children: React.ReactNode;
  /** false: only its own buttons can close it (no Escape, no click outside) */
  dismissible?: boolean;
}) {
  const { open, setOpen, titleId, descriptionId } = useDialog();
  const ref = useRef<HTMLDialogElement>(null);
  const wanted = useRef(open);

  // before the browser paints, so it never shows empty
  useLayoutEffect(() => {
    const d = ref.current;
    wanted.current = open;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    // Escape asks to close it
    const cancel = (e: Event) => {
      e.preventDefault();
      if (dismissible) setOpen(false);
    };
    // the browser may close it anyway (pressing Escape twice): put it back if it should still be open
    const closed = () => {
      if (!wanted.current) return;
      if (dismissible) setOpen(false);
      else d.showModal();
    };
    // keep Escape from reaching anything behind it that also listens for it
    const key = (e: KeyboardEvent) => e.key === "Escape" && e.stopPropagation();
    d.addEventListener("cancel", cancel);
    d.addEventListener("close", closed);
    d.addEventListener("keydown", key);
    return () => {
      d.removeEventListener("cancel", cancel);
      d.removeEventListener("close", closed);
      d.removeEventListener("keydown", key);
    };
  }, [dismissible, setOpen]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      // a click on the dialog itself, not its contents, is a click on the dimmed page around it
      onClick={(e) => dismissible && e.target === e.currentTarget && setOpen(false)}
      className={cn(
        "m-auto w-[calc(100%-2rem)] max-w-lg overflow-visible rounded-2xl border border-border bg-background p-0 text-foreground shadow-xl backdrop:bg-black/50",
        className,
      )}
    >
      {open && <div className="p-6">{children}</div>}
    </dialog>
  );
}

export const DialogHeader = ({ className, ...props }: React.ComponentProps<"div">) => <div className={cn("flex flex-col gap-2 text-left", className)} {...props} />;

export const DialogFooter = ({ className, ...props }: React.ComponentProps<"div">) => (
  <div className={cn("mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)} {...props} />
);

export function DialogTitle({ className, ...props }: React.ComponentProps<"h2">) {
  const { titleId } = useDialog();
  return <h2 id={titleId} className={cn("text-lg leading-snug font-semibold tracking-tight", className)} {...props} />;
}

export function DialogDescription({ className, ...props }: React.ComponentProps<"p">) {
  const { descriptionId } = useDialog();
  return <p id={descriptionId} className={cn("text-sm leading-6 text-muted-foreground", className)} {...props} />;
}
