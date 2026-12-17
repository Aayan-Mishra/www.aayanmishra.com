// The frame for /privacy, /terms and /testing-policy: the blog's layout, the title, when it was last
// changed, the text (content/legal/), and links to the others.

import Link from "next/link";
import { BlogLayout } from "@/components/blog/blog-layout";
import { BlurFade } from "@/components/ui/primitives";
import { formatDate } from "@/lib/blog-date";
import { getLegal, type LegalName } from "@/lib/legal";

const DOCS: { name: LegalName; label: string }[] = [
  { name: "privacy", label: "Privacy Policy" },
  { name: "terms", label: "Terms of Service" },
  { name: "testing-policy", label: "Testing Policy" },
];

export function LegalPage({ name, label }: { name: LegalName; label: string }) {
  const doc = getLegal(name);
  const others = DOCS.filter((d) => d.name !== name);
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
        {others.map((d, i) => (
          <span key={d.name}>
            {i > 0 && " and the "}
            <Link href={`/${d.name}`} className="text-foreground underline underline-offset-4 hover:text-muted-foreground">
              {d.label}
            </Link>
          </span>
        ))}
        .
      </p>
    </BlogLayout>
  );
}
