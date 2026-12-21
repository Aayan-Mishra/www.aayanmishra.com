// What the Playground shows of today's GPU time (components/playground/shell.tsx). Everyone sees how much of
// their own daily share is used and left (lib/server/gpu-share.ts), when it fills up again, and about how
// many minutes each kind of thing books, so the page can say what there's still room for. Only admins are
// sent the rest: how much of admin time and of everyone's time is used, and by whom (lib/server/gpu-split.ts).
// The server checks again before starting anything.

import { allowanceLeft, backIn, COST, RESERVE_SECONDS } from "./gpu-budget";
import { SHARE_SECONDS, shareLeft } from "./gpu-share";
import { qualityReady } from "./odyssey";

export type GpuLeft = {
  /** minutes this person can still use today: for most people, their own share, or less on a day the time
   *  everyone shares runs low; for admins, all that's left */
  minutes: number;
  /** their own daily share: minutes used (to a tenth) and left (whole ones), of how many; null for admins, who
   *  have none (or if it can't be read) */
  share: { used: number; left: number; of: number } | null;
  /** admins only, and never sent to anyone else: admin time, which what they make comes out of first, and
   *  everyone's time. Each says how many minutes are used, of how many, and who used them, to a tenth of a minute;
   *  `used` and `of` are null if Hugging Face doesn't say how long the whole day is. */
  admin: {
    reserve: { used: number | null; left: number; of: number; outside: number };
    everyone: { used: number | null; left: number; of: number | null; people: number; admins: number; outside: number };
  } | null;
  back: string;
  /** milliseconds until it fills up again, when known */
  resetsIn: number | null;
  /** minutes each kind books; "either" books a video's worth. twoK is null while 2K is switched off. */
  needs: { image: number; video: number; twoK: number | null };
} | null;

const min = (seconds: number) => Math.ceil(seconds / 60);
const whole = (seconds: number) => Math.floor(seconds / 60);
const tenth = (seconds: number) => Math.round(seconds / 6) / 10;

/** Today's GPU time for `person`, the signed-in person, from a reading at most `maxAgeMs` old. */
export async function gpuLeft(person: { id: string; isAdmin: boolean }, maxAgeMs?: number): Promise<GpuLeft> {
  const allowance = await allowanceLeft(maxAgeMs);
  if (!allowance) return null;
  const mine = await shareLeft(person.id, person.isAdmin);
  const about = {
    back: await backIn(),
    resetsIn: allowance.resetsAt ? Math.max(0, allowance.resetsAt - Date.now()) : null,
    needs: { image: min(COST.proImage), video: min(COST.proVideo), twoK: qualityReady() ? min(COST.upscale) : null },
  };
  if (person.isAdmin) {
    const { used, total } = allowance;
    return {
      ...about,
      minutes: whole(allowance.left),
      share: null,
      admin: {
        reserve: { used: used && tenth(used.admin.all), left: whole(allowance.admin), of: tenth(RESERVE_SECONDS), outside: tenth(used?.admin.outside ?? 0) },
        everyone: {
          used: used && tenth(used.everyone.all),
          left: whole(allowance.everyone),
          of: total && tenth(Math.max(0, total - RESERVE_SECONDS)),
          people: tenth(used?.everyone.people ?? 0),
          admins: tenth(used?.everyone.admins ?? 0),
          outside: tenth(used?.everyone.outside ?? 0),
        },
      },
    };
  }
  const ofShare = Math.round(SHARE_SECONDS / 60);
  const share = mine === null ? null : { used: tenth(SHARE_SECONDS - mine), left: whole(mine), of: ofShare };
  // never more than a share, even if theirs can't be read, so it says nothing of how much everyone has
  return { ...about, minutes: Math.min(whole(allowance.everyone), share ? share.left : ofShare), share, admin: null };
}
