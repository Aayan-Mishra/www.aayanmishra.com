// Short-lived signed tickets that tie the steps of making something together, so app/api/odyssey only makes
// what Bloom wrote a prompt for in the chat, and app/playground/make only reports on jobs that person started.
// Without them, anyone could call that route directly to make any picture on this site's GPU allowance.

import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Derived from the site's own secrets, so every server instance agrees on it without another setting.
// With none set (a bare dev setup), a random key: tickets then only work on the instance that made them.
const fallback = randomBytes(32);
function key() {
  const secret = [process.env.GROQ_API_KEY, process.env.CLOUDFLARE_API_TOKEN, process.env.HF_TOKEN].filter(Boolean).join("\n");
  return secret ? createHash("sha256").update(`bloom-image-ticket\n${secret}`).digest() : fallback;
}

/** `value` scrambled with the site's own key: the same value always gives the same text, but it can't be
 *  turned back (rate limits count IP addresses and accounts this way, so they're never stored as they are). */
export const scramble = (value: string) => createHmac("sha256", key()).update(`scramble\n${value}`).digest("base64url").slice(0, 32);

const mac = (purpose: string, fields: string[], expires: number) =>
  createHmac("sha256", key()).update(JSON.stringify([purpose, expires, ...fields])).digest("base64url");

/** A ticket for `purpose` over `fields`, good for `ttlMs`. */
export function sign(purpose: string, fields: string[], ttlMs: number) {
  const expires = Date.now() + ttlMs;
  return `${expires}.${mac(purpose, fields, expires)}`;
}

/** True if `ticket` was made by sign() for the same purpose and fields, and hasn't expired. */
export function verify(ticket: unknown, purpose: string, fields: string[]) {
  if (typeof ticket !== "string") return false;
  const m = /^(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(ticket);
  if (!m || Number(m[1]) < Date.now()) return false;
  const want = Buffer.from(mac(purpose, fields, Number(m[1])));
  const got = Buffer.from(m[2]);
  return want.length === got.length && timingSafeEqual(want, got);
}
