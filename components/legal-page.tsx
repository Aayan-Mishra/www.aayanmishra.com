// The frame for /privacy and /terms: the blog's layout, the title, when it was last changed, the
// text (content/legal/), and a link to the other one.

import Link from "next/link";
import { BlogLayout } from "@/components/blog/blog-layout";
import { BlurFade } from "@/components/ui/primitives";
import { formatDate } from "@/lib/blog-date";
import { getLegal, type LegalName } from "@/lib/legal";

const OTHER: Record<LegalName, { href: string; label: string }> = {
  privacy: { href: "/terms", label: "Terms of Service" },
  terms: { href: "/privacy", label: "Privacy Policy" },
};

export function LegalPage({ name, label }: { name: LegalName; label: string }) {
  const doc = getLegal(name);
  const other = OTHER[name];
  return (
    <BlogLayout section={{ href: `/${name}`, label }}>
      <article>
        <BlurFade>
          <h1 className="text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">{doc.title}</h1>
          <p className="mt-3 text-sm text-subtle">
            Updated <time dateTime={doc.updated}>{formatDate(doc.updated)}</time>
          </p>
        </BlurFade>
        <BlurFade delay={0.08}>
          {/* written in Markdown in content/legal/, turned into HTML while building (lib/legal.ts) */}
          <div className="blog-prose mt-10" dangerouslySetInnerHTML={{ __html: doc.html }} />
        </BlurFade>
      </article>
      <p className="mt-16 border-t border-border pt-8 text-sm text-muted-foreground">
        See also the{" "}
        <Link href={other.href} className="text-foreground underline underline-offset-4 hover:text-muted-foreground">
          {other.label}
        </Link>
        .
      </p>
    </BlogLayout>
  );
}
