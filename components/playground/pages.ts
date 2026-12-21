// The Studio's pages. Kept out of the "use client" files so the server can read the list too
// (app/playground/page.tsx opens the Studio at ?page=).

export type Page = "explore" | "create" | "projects" | "library" | "benchmark";

export const PAGE_IDS: readonly Page[] = ["explore", "create", "projects", "library", "benchmark"];

export const isPage = (p: unknown): p is Page => typeof p === "string" && (PAGE_IDS as readonly string[]).includes(p);
