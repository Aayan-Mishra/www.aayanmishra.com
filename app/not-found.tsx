// Shown for any address that doesn't exist, including blog posts that aren't there. Bloom has its
// glasses on, looking around for the page.

import type { Metadata } from "next";
import Link from "next/link";
import { Mark } from "@/components/ui/mark";
import { profile } from "@/lib/portfolio";

export const metadata: Metadata = {
  title: `Page not found — ${profile.name}`,
  robots: { index: false },
};

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-24">
      <Mark state="thinking" className="mb-8 size-14 text-foreground" />
      <p className="font-mono text-xs text-subtle">404</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">This page doesn&apos;t exist</h1>
      <p className="mt-2 text-[15px] leading-6 text-muted-foreground">
        {profile.agent} looked everywhere, but it isn&apos;t here. The link may be old, or the address may have a typo.
      </p>
      <div className="mt-6 flex gap-4 text-sm font-medium">
        <Link href="/" className="underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground">
          Go to the home page
        </Link>
        <Link href="/blog" className="text-muted-foreground transition-colors hover:text-foreground">
          Read the blog
        </Link>
      </div>
    </main>
  );
}
