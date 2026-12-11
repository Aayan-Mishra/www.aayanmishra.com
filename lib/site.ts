// The site's public address, used for link previews, the sitemap and robots.txt.
// Set NEXT_PUBLIC_SITE_URL to override it (e.g. for a staging domain).
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.aayanmishra.com").replace(/\/+$/, "");
