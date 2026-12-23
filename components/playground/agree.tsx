"use client";

// The first time someone opens Odyssey Playground once they're let in (and again whenever the policies
// change: lib/playground-policies.ts), they tick that they've read and accepted the Privacy Policy, the
// Terms of Service and the Testing Policy. It can't be closed until they have; they can sign out instead.
// The server records it (app/playground/actions.ts) and won't start anything for them before then
// (app/playground/make).

import { ScrollText } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { agree, signOut } from "@/app/playground/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { POLICIES } from "@/lib/playground-policies";

export function Agree({ onAgreed, name = "Odyssey Playground" }: { onAgreed: () => void; name?: string }) {
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState(false);
  const [saving, start] = useTransition();
  const formId = useId();
  const all = POLICIES.every((p) => ticked[p.field]);

  return (
    <Dialog open>
      <DialogContent dismissible={false} className="sm:max-w-md">
        <form
          id={formId}
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            start(async () => {
              setFailed(false);
              const { ok } = await agree(form);
              if (ok) onAgreed();
              else setFailed(true);
            });
          }}
        >
          <DialogHeader>
            <div className="flex flex-col gap-3">
              <div className="flex size-10 items-center justify-center rounded-full bg-muted">
                <ScrollText className="size-5" />
              </div>
              <div className="flex flex-col gap-2">
                <DialogTitle>Before you start</DialogTitle>
                <DialogDescription>
                  {name} is in beta. Read each of these, then tick it to confirm you&apos;ve read and accepted it.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <fieldset className="mt-5 flex flex-col gap-2">
            <legend className="sr-only">I have read and accepted</legend>
            {POLICIES.map((p) => (
              <label
                key={p.field}
                className="flex cursor-pointer items-center gap-3 rounded-xl border border-border px-3.5 py-3 text-sm transition-colors hover:bg-muted/60 has-checked:border-foreground/40"
              >
                <input
                  type="checkbox"
                  name={p.field}
                  checked={!!ticked[p.field]}
                  onChange={(e) => setTicked((t) => ({ ...t, [p.field]: e.target.checked }))}
                  className="size-4 shrink-0 cursor-pointer accent-foreground"
                />
                <span>
                  I have read and accepted the{" "}
                  <a href={p.href} target="_blank" rel="noopener" className="font-medium underline underline-offset-2 hover:text-muted-foreground">
                    {p.label}
                  </a>
                </span>
              </label>
            ))}
          </fieldset>

          {failed && (
            <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
              That couldn&apos;t be saved. Try again in a minute.
            </p>
          )}
        </form>

        <DialogFooter>
          <form action={signOut} className="contents">
            <Button type="submit" variant="outline">
              Sign out
            </Button>
          </form>
          <Button type="submit" form={formId} disabled={!all || saving}>
            {saving ? "Saving…" : "Continue"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
