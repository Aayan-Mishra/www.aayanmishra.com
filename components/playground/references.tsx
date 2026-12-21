"use client";

// Reference pictures (lib/playground-references.ts): picking them from the device, by paste or drag and drop,
// from the Library, or from the ones a project keeps (./projects.tsx), and showing which are in the prompt bar. A picture from the device is redrawn
// here first, at the size Odyssey Pro reads one, so it's quick to send and what's hidden in the file, such as
// where a photo was taken, never leaves the device.

import { Check, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MAX_REFERENCES, REFERENCE_LONGEST, REFERENCE_MAX_BYTES, REFERENCE_SIDE } from "@/lib/playground-references";
import type { Character, KeptReference, Project } from "@/lib/playground-projects";
import type { LibraryItem } from "@/lib/server/library";
import { cn } from "@/lib/utils";

/** One picture to base what's made on: a file from the device, the id of one in the Library, or the id of one
 *  a project keeps. */
export type Reference = { key: string; src: string } & ({ file: Blob } | { item: string } | { kept: string });

/** what people are asked to stick to, wherever pictures are added */
export const RIGHTS = "Only use pictures you're allowed to, and people who've said yes. No under-18s or public figures.";

export const fromLibrary = (item: LibraryItem): Reference => ({ key: item.id, src: item.src, item: item.id });

/** The references a project keeps, ready to use. One that's a Library picture is the same as picking it from
 *  the Library. */
export const keptIn = (project: Project | undefined, items: LibraryItem[]): { kept: KeptReference; reference: Reference }[] =>
  (project?.references ?? []).flatMap((kept) => {
    if (!kept.item) return [{ kept, reference: { key: kept.id, src: kept.src, kept: kept.id } }];
    const item = items.find((i) => i.id === kept.item);
    return item ? [{ kept, reference: fromLibrary(item) }] : [];
  });

/** The picture that shows one of a project's characters, if they have one. */
export const faceOf = (project: Project, { picture }: Character, items: LibraryItem[]): string | undefined => {
  const kept = picture && project.pictures?.find((k) => k.id === picture);
  return kept ? (kept.item ? items.find((i) => i.id === kept.item)?.src : kept.src) : undefined;
};

/** A picture file as it's sent: the right way up, on white if it's see-through, no bigger than Odyssey Pro
 *  reads one, as a JPEG. Throws if the browser can't open it. */
export async function fromDevice(file: File): Promise<Reference> {
  const picture = await createImageBitmap(file, { imageOrientation: "from-image" });
  const { width: w, height: h } = picture;
  // the middle of one that's very long or very tall
  const cw = Math.min(w, h * REFERENCE_LONGEST);
  const ch = Math.min(h, w * REFERENCE_LONGEST);
  const scale = Math.min(1, REFERENCE_SIDE / Math.min(cw, ch));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(cw * scale);
  canvas.height = Math.round(ch * scale);
  const ink = canvas.getContext("2d");
  if (!ink) throw new Error("no canvas");
  ink.fillStyle = "#fff";
  ink.fillRect(0, 0, canvas.width, canvas.height);
  ink.imageSmoothingQuality = "high";
  ink.drawImage(picture, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, canvas.width, canvas.height);
  picture.close();
  for (const quality of [0.92, 0.85, 0.75, 0.6, 0.4]) {
    const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
    if (jpeg && jpeg.size <= REFERENCE_MAX_BYTES) return { key: crypto.randomUUID(), src: URL.createObjectURL(jpeg), file: jpeg };
  }
  throw new Error("too big");
}

/** The pictures among some files (dropped or pasted). */
export const picturesIn = (files: FileList | null | undefined) => [...(files ?? [])].filter((f) => f.type.startsWith("image/"));

/** The references that are on, above the prompt, numbered when there's more than one, so the prompt can say
 *  "picture 2". */
export function ReferenceStrip({ references, onRemove }: { references: Reference[]; onRemove: (r: Reference) => void }) {
  const many = references.length > 1;
  return (
    <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-muted p-2">
      <ul aria-label="Reference pictures" className="flex gap-2">
        {references.map((r, i) => (
          <li key={r.key} className="relative">
            <img src={r.src} alt={`Reference picture${many ? ` ${i + 1}` : ""}`} className="size-14 rounded-xl bg-background object-cover" />
            {many && (
              <span aria-hidden className="absolute bottom-1 left-1 flex size-4 items-center justify-center rounded-full bg-black/65 font-mono text-[10px] text-white">
                {i + 1}
              </span>
            )}
            <button
              type="button"
              aria-label={`Remove reference picture${many ? ` ${i + 1}` : ""}`}
              title="Remove"
              onClick={() => onRemove(r)}
              className="absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full border border-border bg-background text-muted-foreground transition-colors hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          </li>
        ))}
      </ul>
      <p className="min-w-52 flex-1 text-xs leading-4">
        <span className="block">{many ? "Say what to do with each, like “the dog from picture 1, painted like picture 2”." : "Say what to do with it, like “this mug on a beach” or “make it night”."}</span>
        <span className="mt-0.5 block text-muted-foreground">{RIGHTS}</span>
      </p>
    </div>
  );
}

/** Small copies of the references something was made from, beside its request in Create. */
export function ReferenceThumbs({ references }: { references: Reference[] }) {
  return (
    <ul aria-label="Reference pictures" className="mt-2 flex gap-1.5">
      {references.map((r, i) => (
        <li key={r.key}>
          <img src={r.src} alt={`Reference picture ${i + 1}`} className="size-10 rounded-lg bg-muted object-cover" />
        </li>
      ))}
    </ul>
  );
}

type Picker = {
  title: string;
  /** what they're picked for, if not as references */
  note?: string;
  /** what there is to pick from, and what each one is */
  choices: { reference: Reference; label: string }[];
  room: number;
  onPick: (picked: Reference[]) => void;
};

/** Picks pictures from the Library or a project, up to as many as there's room for. */
export function LibraryPicker({ open, onCancel, ...rest }: Picker & { open: boolean; onCancel: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="sm:max-w-2xl">{open && <Picking {...rest} />}</DialogContent>
    </Dialog>
  );
}

function Picking({ title, note, choices, room, onPick }: Picker) {
  const [picked, setPicked] = useState<string[]>([]);
  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{note ? note : room === 1 ? "Pick a picture to use as a reference." : `Pick up to ${room} pictures to use as references.`}</DialogDescription>
      </DialogHeader>
      <ul className="-mx-1 mt-4 grid max-h-[50vh] grid-cols-3 gap-2 overflow-y-auto p-1 sm:grid-cols-4">
        {choices.map(({ reference: { key, src }, label }) => {
          const on = picked.includes(key);
          return (
            <li key={key}>
              <button
                type="button"
                aria-pressed={on}
                aria-label={label}
                title={label}
                disabled={!on && picked.length >= room && room > 1}
                onClick={() => setPicked(on ? picked.filter((p) => p !== key) : room === 1 ? [key] : [...picked, key])}
                className={cn(
                  "relative block aspect-square w-full overflow-hidden rounded-xl bg-muted transition-opacity disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground",
                  on && "outline-2 outline-offset-2 outline-foreground",
                )}
              >
                <img src={src} alt="" loading="lazy" className="size-full object-cover" />
                {on && (
                  <span className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-foreground text-background">
                    <Check className="size-3" />
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline">Cancel</Button>
        </DialogClose>
        <Button disabled={!picked.length} onClick={() => onPick(picked.map((key) => choices.find((c) => c.reference.key === key)!.reference))}>
          {picked.length > 1 ? `Use ${picked.length} pictures` : "Use picture"}
        </Button>
      </DialogFooter>
    </>
  );
}

/** How many more can be added. */
export const roomFor = (references: Reference[]) => MAX_REFERENCES - references.length;

/** Lets go of a picture from the device that was taken off before it was used. */
export const forget = (r: Reference) => "file" in r && URL.revokeObjectURL(r.src);
