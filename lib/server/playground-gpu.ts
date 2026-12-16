// What the Playground shows of today's GPU time (components/playground/shell.tsx): how much of the time
// everyone shares is used and left (lib/server/gpu-budget.ts keeps a reserve back, which admins may use),
// how much of the person's own daily share (lib/server/gpu-share.ts), when it all fills up again, and
// about how many minutes each kind of thing books, so the page can say what there's still room for. The
// server checks again before starting anything.

import { allowanceLeft, backIn, COST, RESERVE_SECONDS } from "./gpu-budget";
import { SHARE_SECONDS, shareLeft } from "./gpu-share";
import { qualityReady } from "./odyssey";

export type GpuLeft = {
  /** minutes this person can still use today: the shared time left, or their own share if that's less;
   *  for admins, all that's left, the reserve included */
  minutes: number;
  /** minutes left today of the time everyone shares (the reserve held back) */
  shared: number;
  /** how many minutes everyone shares in a whole day (the allowance less the reserve); null if Hugging
   *  Face doesn't say */
  pool: number | null;
  /** their own daily share: minutes left, of how many; null for admins, who have none */
  share: { left: number; of: number } | null;
  /** admins only: the minutes kept back from everyone else, which they may use: left, of how many */
  reserve: { left: number; of: number } | null;
  back: string;
  /** milliseconds until it fills up again, when known */
  resetsIn: number | null;
  /** minutes each kind books; "either" books a video's worth. twoK is null while 2K is switched off. */
  needs: { image: number; video: number; twoK: number | null };
} | null;

/** Today's GPU time for `person` (the signed-in person; without one, just the shared time). */
export async function gpuLeft(person?: { id: string; isAdmin: boolean }): Promise<GpuLeft> {
  const [allowance, mine] = await Promise.all([allowanceLeft(), person ? shareLeft(person.id, person.isAdmin) : null]);
  if (!allowance) return null;
  const admin = person?.isAdmin === true;
  const min = (seconds: number) => Math.ceil(seconds / 60);
  const left = Math.max(0, allowance.left);
  const shared = Math.floor(Math.max(0, left - RESERVE_SECONDS) / 60);
  const share = mine === null ? null : { left: Math.floor(mine / 60), of: Math.round(SHARE_SECONDS / 60) };
  return {
    minutes: admin ? Math.floor(left / 60) : share ? Math.min(shared, share.left) : shared,
    shared,
    pool: allowance.total ? Math.round(Math.max(0, allowance.total - RESERVE_SECONDS) / 60) : null,
    share,
    reserve: admin ? { left: Math.floor(Math.min(left, RESERVE_SECONDS) / 60), of: Math.round(RESERVE_SECONDS / 60) } : null,
    back: await backIn(),
    resetsIn: allowance.resetsAt ? Math.max(0, allowance.resetsAt - Date.now()) : null,
    needs: { image: min(COST.proImage), video: min(COST.proVideo), twoK: qualityReady() ? min(COST.upscale) : null },
  };
}
