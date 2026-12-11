// The frame around the blog pages: a slim bar with his name (back to the main site), a link to
// all posts and the theme toggle, then a single readable column.

import Link from "next/link";
import { profile } from "@/lib/portfolio";
import { ThemeToggle } from "../ui/primitives";

export function BlogLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-20 border-b border-border/60 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-2xl items-center gap-3 px-5">
          <Link href="/" className="group flex min-w-0 items-center gap-2.5" aria-label={`${profile.name}: back to the main site`}>
            <img src={profile.avatar} alt="" className="size-7 rounded-full object-cover ring-1 ring-border" />
            <span className="truncate text-sm font-medium transition-colors group-hover:text-muted-foreground">{profile.name}</span>
          </Link>
          <span className="text-subtle" aria-hidden="true">
            /
          </span>
          <Link href="/blog" className="text-sm text-muted-foreground transition-colors hover:text-foreground">
            Blog
          </Link>
          <ThemeToggle className="ml-auto" />
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-5 pt-12 pb-24 sm:pt-16">{children}</main>
    </div>
  );
}
