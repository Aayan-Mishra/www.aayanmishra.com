"use client";

import { Fragment, type ReactNode } from "react";

/**
 * Tiny markdown renderer built for streaming.
 * Every word gets a stable index key, so as text grows only the *new* words mount
 * and play the `.word-in` animation. Works the same for fake and real token streams.
 */

type Inline = { text: string; bold?: boolean; code?: boolean; href?: string };
type Block = { kind: "p" | "ul" | "ol" | "h"; lines: Inline[][] } | { kind: "code"; code: string[] };

const INLINE = /\*\*(.+?)(?:\*\*|$)|`([^`]+)`?|\[([^\]]+)\]\(([^)\s]+)\)/g;

function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of src.matchAll(INLINE)) {
    if (m.index! > last) out.push({ text: src.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ text: m[1], bold: true });
    else if (m[2] !== undefined) out.push({ text: m[2], code: true });
    // only web, email and on-site links: anything else (e.g. "javascript:") stays plain text
    else if (/^(https?:\/\/|mailto:|\/(?!\/))/i.test(m[4])) out.push({ text: m[3], href: m[4] });
    else out.push({ text: m[3] });
    last = m.index! + m[0].length;
  }
  if (last < src.length) out.push({ text: src.slice(last) });
  return out;
}

function parse(text: string, streaming: boolean): Block[] {
  let src = text;
  if (streaming) {
    // hide half-written syntax at the tail: "**", "[label](htt"
    src = src.replace(/\*{1,2}$/, "").replace(/\[[^\]]*(\]\([^)]*)?$/, "");
    // ...and a code fence that's only partly typed ("`", "``", "```py")
    src = src.replace(/(^|\n)[ \t]*`{1,3}[\w+-]*$/, "$1");
  }
  const blocks: Block[] = [];
  // a ``` code block: lines go in as they are until the closing ``` (or the end, mid-stream)
  let fence: Extract<Block, { kind: "code" }> | null = null;
  for (const raw of src.split("\n")) {
    if (fence) {
      if (/^\s*```\s*$/.test(raw)) fence = null;
      else fence.code.push(raw);
      continue;
    }
    if (/^\s*```[\w+-]*\s*$/.test(raw)) {
      fence = { kind: "code", code: [] };
      blocks.push(fence);
      continue;
    }
    const line = raw.trimEnd();
    if (!line.trim()) {
      blocks.push({ kind: "p", lines: [] });
      continue;
    }
    const ul = line.match(/^\s*[-*]\s+(.*)$/);
    const ol = line.match(/^\s*\d+\.\s+(.*)$/);
    const h = line.match(/^#{1,4}\s+(.*)$/);
    const prev = blocks[blocks.length - 1];
    if (ul) {
      if (prev?.kind === "ul") prev.lines.push(parseInline(ul[1]));
      else blocks.push({ kind: "ul", lines: [parseInline(ul[1])] });
    } else if (ol) {
      if (prev?.kind === "ol") prev.lines.push(parseInline(ol[1]));
      else blocks.push({ kind: "ol", lines: [parseInline(ol[1])] });
    } else if (h) {
      blocks.push({ kind: "h", lines: [parseInline(h[1])] });
    } else {
      blocks.push({ kind: "p", lines: [parseInline(line)] });
    }
  }
  return blocks.filter((b) => (b.kind === "code" ? b.code.length > 0 : b.lines.length > 0));
}

export function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const blocks = parse(text, streaming);
  let n = 0;

  const words = (s: string): ReactNode[] =>
    s.split(/(\s+)/).map((w) => {
      if (!w) return null;
      if (/^\s+$/.test(w)) return w;
      const k = n++;
      return (
        <span key={k} className={streaming ? "word-in" : undefined}>
          {w}
        </span>
      );
    });

  const inline = (parts: Inline[]) =>
    parts.map((p, i) => {
      if (p.bold) return <strong key={i} className="font-semibold text-foreground">{words(p.text)}</strong>;
      if (p.code)
        return (
          <code key={i} className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[0.85em]">
            {words(p.text)}
          </code>
        );
      if (p.href)
        return (
          <a
            key={i}
            href={p.href}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-foreground underline decoration-border-strong underline-offset-4 transition-colors hover:decoration-foreground"
          >
            {words(p.text)}
          </a>
        );
      return <Fragment key={i}>{words(p.text)}</Fragment>;
    });

  return (
    <div className="space-y-3 text-[15px] leading-7 text-foreground/90">
      {blocks.map((b, i) => {
        if (b.kind === "code")
          return (
            <pre
              key={i}
              className="scroll-thin overflow-x-auto rounded-xl border border-border bg-surface px-4 py-3 font-mono text-[13px] leading-6 text-foreground"
            >
              <code>{b.code.join("\n")}</code>
            </pre>
          );
        if (b.kind === "ul" || b.kind === "ol") {
          const List = b.kind === "ul" ? "ul" : "ol";
          return (
            <List
              key={i}
              className={
                b.kind === "ul"
                  ? "space-y-1.5 pl-5 [&>li]:relative [&>li]:before:absolute [&>li]:before:top-[0.7em] [&>li]:before:-left-4 [&>li]:before:size-1.5 [&>li]:before:rounded-full [&>li]:before:bg-subtle"
                  : "list-decimal space-y-1.5 pl-5 marker:text-subtle"
              }
            >
              {b.lines.map((l, j) => (
                <li key={j}>{inline(l)}</li>
              ))}
            </List>
          );
        }
        if (b.kind === "h")
          return (
            <h3 key={i} className="pt-1 text-base font-semibold text-foreground">
              {inline(b.lines[0])}
            </h3>
          );
        return <p key={i}>{inline(b.lines[0])}</p>;
      })}
    </div>
  );
}
