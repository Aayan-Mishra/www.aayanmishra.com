// Checks shared by the API routes that spend this site's AI and GPU allowances.

/** Only this site's own pages may use these routes: a browser always says which page a request came
 *  from (Origin), so another website can't spend this site's allowances through its visitors. */
export function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (origin) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  // no Origin header: allow only if the browser marks it as coming from this site, or it's
  // not a browser at all (curl and the like can't be stopped this way; the rate limits cover them)
  const site = req.headers.get("sec-fetch-site");
  return !site || site === "same-origin";
}

/** Who's asking, for the rate limits in lib/server/guard.ts. */
export const visitorOf = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";

/** The visitor's country (ISO 3166-1 alpha-2), from the header Vercel adds to every request.
 *  Empty when there isn't one, as in local development. */
export const countryOf = (req: Request) => (req.headers.get("x-vercel-ip-country") ?? "").trim().toUpperCase();
