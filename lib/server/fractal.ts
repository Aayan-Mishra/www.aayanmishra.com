// Folds proteins with FRACTAL, Aayan's protein structure predictor, through its Hugging Face ZeroGPU
// Space (spaces/fractal/app.py). The structure goes only to the browser; Bloom reads a summary.

import { FRACTAL } from "../ai-config";
import { callSpace, type GradioFailure } from "./gradio";

/** FRACTAL's example proteins (from its model card and repository), so Bloom never has to write a
 *  sequence from memory. The same list as EXAMPLES in spaces/fractal/app.py. */
export const PROTEINS = [
  {
    id: "ubiquitin",
    name: "Ubiquitin",
    sequence: "MQIFVKTLTGKTITLEVEPSDTIENVKAKIQDKEGIPPDQQRLIFAGKQLEDGRTLSDYNIQKESTLHLVLRLRGG",
  },
  { id: "insulin", name: "Insulin", sequence: "MALWMRLLPLLALLALWGPDPAAAFVNQHLCGSHLVEALYLVCGERGFFYTPKT" },
  {
    id: "myoglobin",
    name: "Myoglobin",
    sequence:
      "GLSDGEWQLVLNVWGKVEADIPGHGQEVLIRLFKGHPETLEKFDKFKHLKSEDEMKASEDLKKHGATVLTALGGILKKKGHHEAEIKPLAQSHATKHKIPVKYLEFISECIIQVLQSKHPGDFGADAQGAMNKALELFRKDMAAKYKEFGFQG",
  },
  {
    id: "t4-lysozyme",
    name: "T4 lysozyme",
    sequence:
      "MNIFEMLRIDEGLRLKIYKDTEGYYTIGIGHLLTKSPSLNAAKSELDKAIGRNTNGVITKDEAEKLFNQDVDAAVRGILRNAKLKPVYDSLDAVRRAALINMVFQMGETGVAGFTNSLRMLQQKRWDEAAVNLAKSRWYNQTPNRAKRVITTFRTGTWDAYKNL",
  },
] as const;

const MIN_LEN = 10;
const MAX_LEN = 400;
const AMINO_ACIDS = /^[ACDEFGHIKLMNPQRSTVWY]+$/;

export type FoldArgs = { sequence: string; name?: string } | { problem: string; name?: string };

/** What a fold_protein step sends the browser. */
export type FoldedProtein =
  | {
      model: string;
      name?: string;
      sequence: string;
      length: number;
      pdb: string;
      /** the Cα trace as it folds, each a flat [x, y, z, x, y, z, …] in Å */
      frames: number[][];
      /** contact probabilities, one byte (0–255) per cell, base64 */
      contacts: { size: number; data: string };
      longRangeContacts: number;
      steps: number;
      seconds: number;
    }
  | { error: string };

type Failure = GradioFailure | "bad_request" | "limited";

export const fractalReady = () => !!process.env.FRACTAL_SPACE_URL;

/** Letters only, upper case: how sequences are compared and sent. FASTA header lines are dropped. */
const letters = (text: string) =>
  text
    .split("\n")
    .filter((line) => !line.trimStart().startsWith(">"))
    .join("")
    .replace(/[^A-Za-z]/g, "")
    .toUpperCase();

/**
 * The tool's arguments, checked: one of the examples, or a sequence the visitor actually pasted in
 * `visitorText` (their latest message), so a sequence Bloom wrote from memory is never folded.
 */
export function foldArgs(args: Record<string, unknown>, visitorText: string): FoldArgs {
  const name = typeof args.name === "string" && args.name.trim() ? args.name.trim().slice(0, 60) : undefined;
  const wanted = typeof args.example === "string" ? args.example.toLowerCase().replace(/[\s_]+/g, "-") : "";
  const example = PROTEINS.find((p) => p.id === wanted || p.name.toLowerCase() === wanted.replace(/-/g, " "));
  if (example) return { sequence: example.sequence, name: example.name };

  const sequence = typeof args.sequence === "string" ? letters(args.sequence) : "";
  if (!sequence)
    return { problem: `No sequence was given. Use one of the examples (${PROTEINS.map((p) => p.id).join(", ")}) or a sequence the visitor pastes.`, name };
  // Too short to be a protein: most likely a name or an ID (like P02768), not a sequence.
  if (sequence.length < MIN_LEN)
    return {
      problem: `That isn't a protein sequence: FRACTAL needs the one-letter amino-acid codes themselves, at least ${MIN_LEN} of them, not a name or an ID. Ask the visitor to paste the sequence, or offer an example.`,
      name,
    };
  if (!letters(visitorText).includes(sequence))
    return {
      problem:
        "That sequence isn't in the visitor's message. Only fold a sequence the visitor pasted, copied exactly, or one of the examples; never write one from memory. Ask them to paste the sequence (e.g. from UniProt).",
      name,
    };
  if (!AMINO_ACIDS.test(sequence)) {
    const bad = [...new Set(sequence.replace(/[ACDEFGHIKLMNPQRSTVWY]/g, ""))].slice(0, 6).join(", ");
    return { problem: `The sequence has letters that aren't standard amino acids (${bad}), so FRACTAL can't fold it.`, name };
  }
  if (sequence.length > MAX_LEN) return { problem: `The sequence is ${sequence.length} residues; this site folds up to ${MAX_LEN}.`, name };
  return { sequence, name };
}

/** What the step's label calls the protein: its name, or how long it is. */
export const proteinLabel = (a: FoldArgs) => a.name ?? ("sequence" in a ? `${a.sequence.length} residues` : "a protein");

async function fold(a: { sequence: string; name?: string }, signal: AbortSignal): Promise<Exclude<FoldedProtein, { error: string }> | { error: Failure; message?: string }> {
  const called = await callSpace(process.env.FRACTAL_SPACE_URL, "fold", [a.sequence, 0], { signal, timeoutMs: FRACTAL.timeoutMs, tag: "fractal" });
  if ("error" in called) return called;

  const out = called.output as Record<string, unknown> | undefined;
  if (!out || typeof out !== "object") return { error: "failed" };
  if (typeof out.error === "string") return { error: "bad_request", message: typeof out.message === "string" ? out.message : undefined };

  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const contacts = out.contacts as { size?: unknown; data?: unknown } | undefined;
  const frames = Array.isArray(out.frames) ? (out.frames as unknown[]).filter((f): f is number[] => Array.isArray(f) && f.length > 0) : [];
  const length = num(out.length);
  if (typeof out.pdb !== "string" || !length || !frames.length || frames.some((f) => f.length !== length * 3)) return { error: "failed" };
  return {
    model: typeof out.model === "string" ? out.model : "FRACTAL",
    ...(a.name && { name: a.name }),
    sequence: typeof out.sequence === "string" ? out.sequence : a.sequence,
    length,
    pdb: out.pdb,
    frames,
    contacts: { size: num(contacts?.size), data: typeof contacts?.data === "string" ? contacts.data : "" },
    longRangeContacts: num(out.longRangeContacts),
    steps: num(out.steps),
    seconds: num((out.seconds as Record<string, unknown> | undefined)?.total),
  };
}

const FAILURES: Record<Failure, string> = {
  not_connected: "FRACTAL isn't connected on this site yet, so nothing was folded.",
  bad_request: "FRACTAL couldn't fold that sequence.",
  quota: "FRACTAL is out of GPU time for today. Suggest trying again tomorrow.",
  busy: "FRACTAL is busy right now. Trying again in a minute usually works.",
  timeout: "FRACTAL took too long; it may have been starting up. Trying again in a minute usually works.",
  failed: "FRACTAL couldn't fold the protein just now.",
  limited: "The visitor you're talking to has folded several proteins in the last few minutes. Tell them they can fold more in a few minutes.",
};

/** Runs the tool: the step's result (with the structure, for the card), what the model reads, and the step's note. */
export async function foldProtein(a: FoldArgs, signal: AbortSignal, allowed: () => boolean) {
  if ("problem" in a) return { result: { error: "bad_request" } as FoldedProtein, forModel: { error: a.problem }, meta: "Couldn't fold it" };
  const out = allowed() ? await fold(a, signal) : ({ error: "limited" } as const);
  if ("error" in out) {
    const message = "message" in out && out.message ? ` (${out.message})` : "";
    return { result: { error: out.error } as FoldedProtein, forModel: { error: FAILURES[out.error] + message }, meta: "Couldn't fold it" };
  }
  return {
    result: out as FoldedProtein,
    forModel: {
      folded: true,
      model: out.model,
      protein: out.name ?? "the visitor's sequence",
      residues: out.length,
      longRangeContacts: out.longRangeContacts,
      note:
        "The visitor sees the predicted backbone in 3D and FRACTAL's contact map in a card. It's a research model that predicts the backbone only, without AlphaFold's accuracy, and it gives no confidence score.",
    },
    meta: out.seconds ? `${out.seconds.toFixed(1)}s` : "Done",
  };
}
