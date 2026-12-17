// What the Playground shows of today's GPU time (components/playground/shell.tsx). Everyone sees how much of
// their own daily share is used and left (lib/server/gpu-share.ts), when it fills up again, and about how
// many minutes each kind of thing books, so the page can say what there's still room for. Only admins are
// sent the rest: the reserve kept for them, which they use first, and the time everyone shares
// (lib/server/gpu-budget.ts). The server checks again before starting anything.

import { allowanceLeft, backIn, COST, RESERVE_SECONDS } from "./gpu-budget";
import { SHARE_SECONDS, shareLeft } from "./gpu-share";
import { qualityReady } from "./odyssey";

export type GpuLeft = {
  /** minutes this person can still use today: for most people, their own share, or less on a day the time
   *  everyone shares runs low; for admins, all that's left */
  minutes: number;
  /** their own daily share: minutes left, of how many; null for admins, who have none (or if it can't be
   *  read) */
  share: { left: number; of: number } | null;
  /** admins only, and never sent to anyone else: the reserve kept for them, which what they make comes out
   *  of first, and the time everyone shares (the reserve held back; `of` is null if Hugging Face doesn't
   *  say), each in minutes left, of how many */
  admin: { reserve: { left: number; of: number }; everyone: { left: number; of: number | null } } | null;
  back: string;
  /** milliseconds until it fills up again, when known */
  resetsIn: number | null;
  /** minutes each kind books; "either" books a video's worth. twoK is null while 2K is switched off. */
  needs: { image: number; video: number; twoK: number | null };
} | null;

/** Today's GPU time for `person`, the signed-in person. */
export async function gpuLeft(person: { id: string; isAdmin: boolean }): Promise<GpuLeft> {
  const [allowance, mine] = await Promise.all([allowanceLeft(), shareLeft(person.id, person.isAdmin)]);
  if (!allowance) return null;
  const min = (seconds: number) => Math.ceil(seconds / 60);
  const left = Math.max(0, allowance.left);
  // what everyone shares: all that's left but the part of the reserve the admins haven't used
  const shared = Math.floor(Math.max(0, left - allowance.reserve) / 60);
  const ofShare = Math.round(SHARE_SECONDS / 60);
  const about = {
    back: await backIn(),
    resetsIn: allowance.resetsAt ? Math.max(0, allowance.resetsAt - Date.now()) : null,
    needs: { image: min(COST.proImage), video: min(COST.proVideo), twoK: qualityReady() ? min(COST.upscale) : null },
  };
  if (person.isAdmin)
    return {
      ...about,
      minutes: Math.floor(left / 60),
      share: null,
      admin: {
        reserve: { left: Math.floor(allowance.reserve / 60), of: Math.round(RESERVE_SECONDS / 60) },
        everyone: { left: shared, of: allowance.total ? Math.round(Math.max(0, allowance.total - RESERVE_SECONDS) / 60) : null },
      },
    };
  const share = mine === null ? null : { left: Math.floor(mine / 60), of: ofShare };
  // never more than a share, even if theirs can't be read, so it says nothing of how much everyone has
  return { ...about, minutes: Math.min(shared, share ? share.left : ofShare), share, admin: null };
}
