"use client";

// Shows what a model writes: Markdown, code with a copy button, tables, and maths in LaTeX, which the Atlas
// models use in most answers. Everything becomes React elements, never HTML from the model, so nothing it writes
// can run on the page. KaTeX, which only loads once there's maths to show, turns LaTeX into MathML with its
// unsafe commands off.

import { Check, Copy } from "lucide-react";
import { Marked, type Token, type Tokens } from "marked";
import { Fragment, memo, useEffect, useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type Maths = { type: "maths"; raw: string; tex: string; display: boolean };

const md = new Marked({
  gfm: true,
  breaks: true,
  extensions: [
    {
      name: "maths",
      level: "block",
      start: (src: string) => src.match(/(?:^|\n) {0,3}(?:\\\[|\$\$)/)?.index,
      tokenizer(src: string) {
        const m = /^ {0,3}(?:\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$)[ \t]*(?:\n|$)/.exec(src);
        return m ? { type: "maths", raw: m[0], tex: (m[1] ?? m[2]).trim(), display: true } : undefined;
      },
      renderer: () => "",
    },
    {
      name: "inlineMaths",
      level: "inline",
      start: (src: string) => src.match(/\\\(|\\\[|\$/)?.index,
      tokenizer(src: string) {
        const shown = /^(?:\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$)/.exec(src);
        if (shown) return { type: "maths", raw: shown[0], tex: (shown[1] ?? shown[2]).trim(), display: true };
        // a dollar sign is only maths when it hugs what's inside, so "$5 and $10" stays money
        const m = /^\\\(([\s\S]+?)\\\)/.exec(src) ?? /^\$(?![\s\d.,]+(?:\s|$))(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)/.exec(src);
        return m ? { type: "maths", raw: m[0], tex: m[1].trim(), display: false } : undefined;
      },
      renderer: () => "",
    },
  ],
});

type Katex = typeof import("katex").default;
let katex: Katex | null = null;

function Tex({ tex, display }: { tex: string; display: boolean }) {
  const [drawer, setDrawer] = useState(katex);
  useEffect(() => {
    if (drawer) return;
    let here = true;
    void import("katex").then((m) => {
      katex = m.default;
      if (here) setDrawer(katex);
    });
    return () => {
      here = false;
    };
  }, [drawer]);
  const html = useMemo(() => {
    if (!drawer) return null;
    try {
      return drawer.renderToString(tex, { displayMode: display, output: "mathml", throwOnError: false, strict: "ignore", trust: false, maxExpand: 200, errorColor: "#a1a1aa" });
    } catch {
      return null;
    }
  }, [drawer, tex, display]);
  if (!html) return <code className="font-mono text-[0.85em] text-muted-foreground">{tex}</code>;
  return <span className={cn("maths", display && "scroll-thin block overflow-x-auto overflow-y-hidden py-1")} dangerouslySetInnerHTML={{ __html: html }} />;
}

function Code({ code, lang }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-surface">
      <div className="flex items-center justify-between py-1.5 pr-1.5 pl-4 text-xs text-muted-foreground">
        <span className="font-mono">{lang || "text"}</span>
        <button
          type="button"
          onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true), () => {})}
          className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 transition-colors hover:bg-muted hover:text-foreground"
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="scroll-thin overflow-x-auto px-4 pb-4 font-mono text-[13px] leading-6">
        <code>{code}</code>
      </pre>
    </div>
  );
}

const inline = (tokens: Token[] | undefined): ReactNode => tokens?.map((t, i) => <Fragment key={i}>{one(t)}</Fragment>);
const plain = (t: Token) => ("text" in t && typeof t.text === "string" ? t.text : t.raw);

/** Marked leaves character codes in plain text as they were written. */
const CODES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": "\u00a0", "&amp;": "&" };
const read = (s: string) => s.replace(/&(?:lt|gt|quot|#39|nbsp|amp);/g, (c) => CODES[c]);

function one(t: Token): ReactNode {
  switch (t.type) {
    case "maths":
      return <Tex tex={(t as Maths).tex} display={(t as Maths).display} />;
    case "strong":
      return <strong className="font-semibold text-foreground">{inline(t.tokens)}</strong>;
    case "em":
      return <em>{inline(t.tokens)}</em>;
    case "del":
      return <del>{inline(t.tokens)}</del>;
    case "codespan":
      return <code className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[0.85em]">{plain(t)}</code>;
    case "br":
      return <br />;
    case "link": {
      const { href, tokens } = t as Tokens.Link;
      // only web and email links; anything else (javascript: and the like) stays plain text
      if (!/^(https?:\/\/|mailto:)/i.test(href)) return inline(tokens);
      return (
        <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="font-medium underline decoration-border-strong underline-offset-4 hover:decoration-foreground">
          {inline(tokens)}
        </a>
      );
    }
    // a picture would be fetched from wherever the model says, so only its description is shown
    case "image":
      return plain(t);
    case "text":
    case "escape":
      return "tokens" in t && t.tokens ? inline(t.tokens) : read(plain(t));
    default:
      return t.raw;
  }
}

const HEADING = ["text-xl", "text-lg", "text-base", "text-base", "text-[15px]", "text-[15px]"];

function block(t: Token): ReactNode {
  switch (t.type) {
    case "space":
    case "def":
    case "checkbox": // drawn by the list it's in
      return null;
    case "heading": {
      const { depth, tokens } = t as Tokens.Heading;
      return (
        <p role="heading" aria-level={Math.min(6, depth + 1)} className={cn("pt-2 font-semibold tracking-tight text-foreground", HEADING[depth - 1])}>
          {inline(tokens)}
        </p>
      );
    }
    case "paragraph":
      return <p>{inline(t.tokens)}</p>;
    case "code":
      return <Code code={plain(t)} lang={(t as Tokens.Code).lang?.split(/\s/)[0]} />;
    case "blockquote":
      return <blockquote className="space-y-3 border-l-2 border-border-strong pl-4 text-muted-foreground">{blocks(t.tokens ?? [])}</blockquote>;
    case "hr":
      return <hr className="border-border" />;
    case "list": {
      const { ordered, start, items, loose } = t as Tokens.List;
      const List = ordered ? "ol" : "ul";
      return (
        <List start={ordered && start !== "" ? start : undefined} className={cn("pl-6 marker:text-subtle", ordered ? "list-decimal" : "list-disc", loose ? "space-y-3" : "space-y-1.5")}>
          {items.map((item, i) => (
            <li key={i} className="space-y-2 pl-1">
              {item.task && <input type="checkbox" checked={!!item.checked} readOnly tabIndex={-1} className="mr-2 accent-foreground" />}
              {blocks(item.tokens)}
            </li>
          ))}
        </List>
      );
    }
    case "table": {
      const { header, rows, align } = t as Tokens.Table;
      const side = (i: number) => ({ textAlign: align[i] ?? undefined });
      return (
        <div className="scroll-thin overflow-x-auto rounded-2xl border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-left">
              <tr>
                {header.map((c, i) => (
                  <th key={i} style={side(i)} className="px-4 py-2.5 font-medium">
                    {inline(c.tokens)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-t border-border">
                  {r.map((c, j) => (
                    <td key={j} style={side(j)} className="px-4 py-2.5 align-top">
                      {inline(c.tokens)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    default:
      return one(t);
  }
}

const blocks = (tokens: Token[]) => tokens.map((t, i) => <Fragment key={i}>{block(t)}</Fragment>);

/** One block, drawn again only when its own text changes, so a long reply stays smooth as it grows. */
const Block = memo(function Block({ token }: { token: Token }) {
  return block(token);
}, (a, b) => a.token.raw === b.token.raw && a.token.type === b.token.type);

/** Hides what's half-written at the end of a reply that's still coming: open maths, and a lone "**". */
function tidyEnd(s: string) {
  for (const [open, close] of [["\\[", "\\]"], ["\\(", "\\)"]]) {
    const at = s.lastIndexOf(open);
    if (at >= 0 && s.indexOf(close, at) < 0) s = s.slice(0, at);
  }
  return s.replace(/(?:\*{1,2}|\\)$/, "");
}

export function Markdown({ text, streaming, className }: { text: string; streaming?: boolean; className?: string }) {
  const tokens = useMemo(() => md.lexer(streaming ? tidyEnd(text) : text), [text, streaming]);
  return (
    <div className={cn("space-y-4 text-[15px] leading-7 break-words", className)}>
      {tokens.map((t, i) => (t.type === "space" ? null : <Block key={i} token={t} />))}
    </div>
  );
}
