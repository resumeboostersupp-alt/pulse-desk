// learn1 stage 2: each challenger's run out of the combined results file (src/lib/learn/wl-challenger-results.ts,
// kept unchanged from the Actions artifact), one export per register entry, so the test ledger reads each by its id.
import { wlChallengers } from "./wl-challenger-results.ts";

const runOf = (arm: string) => (wlChallengers && !wlChallengers.smoke ? (wlChallengers.runs?.[arm] ?? null) : null);
export const wlChallengerA1: Record<string, any> | null = runOf("a1");
export const wlChallengerA2: Record<string, any> | null = runOf("a2");
export const wlPromotion: Array<{ h: number; promoted: string | null; why: string }> = wlChallengers?.promotion ?? [];
