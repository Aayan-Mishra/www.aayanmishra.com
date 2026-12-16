// What the Playground shows of today's shared GPU time: minutes left for visitors (lib/server/gpu-budget.ts
// keeps a reserve back), when it fills up again, and about how many minutes each kind of thing books, so
// the page can say what there's still room for. The server checks again before starting anything.

import { COST, visitorsLeft } from "./gpu-budget";
import { qualityReady } from "./odyssey";

export type GpuLeft = {
  minutes: number;
  back: string;
  /** minutes each kind books; "either" books a video's worth. twoK is null while 2K is switched off. */
  needs: { image: number; video: number; twoK: number | null };
} | null;

export async function gpuLeft(): Promise<GpuLeft> {
  const left = await visitorsLeft();
  if (!left) return null;
  const min = (seconds: number) => Math.ceil(seconds / 60);
  return { ...left, needs: { image: min(COST.proImage), video: min(COST.proVideo), twoK: qualityReady() ? min(COST.upscale) : null } };
}
