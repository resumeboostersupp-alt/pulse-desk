// learn2: each register entry's part of the combined results file (src/lib/learn/learn2-results.ts, kept unchanged
// from the Actions artifact), one export per entry, so the test ledger reads each by its id.
import { learn2Results } from "./learn2-results.ts";

const ok = learn2Results && !learn2Results.smoke ? learn2Results : null;
export const learn2Rerun: Record<string, any> | null = ok?.rerun ?? null;
export const learn2TradeLess: Record<string, any> | null = ok?.tradeLess ?? null;
