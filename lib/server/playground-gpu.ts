// What the Playground shows of today's GPU time: minutes left of the time everyone shares
// (lib/server/gpu-budget.ts keeps a reserve back), minutes left of the person's own daily share
// (lib/server/gpu-share.ts), when it fills up again, and about how many minutes each kind of thing
// books, so the page can say what there's still room for. The server checks again before starting
// anything.

import { COST, visitorsLeft } from "./gpu-budget";
import { SHARE_SECONDS, shareLeft } from "./gpu-share";
import { qualityReady } from "./odyssey";

export type GpuLeft = {
  /** minutes this person can still use today: the shared time left, or their own share if that's less */
  minutes: number;
  /** minutes left today of the time everyone shares */
  shared: number;
  /** their own daily share: minutes left, of how many; null for admins, who have none */
  share: { left: number; of: number } | null;
  back: string;
  /** minutes each kind books; "either" books a video's worth. twoK is null while 2K is switched off. */
  needs: { image: number; video: number; twoK: number | null };
} | null;

/** Today's GPU time for `person` (the signed-in person; without one, just the shared time). */
export async function gpuLeft(person?: { id: string; isAdmin: boolean }): Promise<GpuLeft> {
  const [left, mine] = await Promise.all([visitorsLeft(), person ? shareLeft(person.id, person.isAdmin) : null]);
  if (!left) return null;
  const min = (seconds: number) => Math.ceil(seconds / 60);
  const share = mine === null ? null : { left: Math.floor(mine / 60), of: Math.round(SHARE_SECONDS / 60) };
  return {
    minutes: share ? Math.min(left.minutes, share.left) : left.minutes,
    shared: left.minutes,
    share,
    back: left.back,
    needs: { image: min(COST.proImage), video: min(COST.proVideo), twoK: qualityReady() ? min(COST.upscale) : null },
  };
}
