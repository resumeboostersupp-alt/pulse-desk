// learn3: each register entry's part of the results files (src/lib/learn/learn3-results.ts, kept unchanged from the
// Actions artifact; src/lib/learn/learn3-assets-results.ts, from the local research cache), one export per entry, so the
// test ledger reads each by its id.
import { learn3Results } from "./learn3-results.ts";
import { learn3Assets } from "./learn3-assets-results.ts";
import { learn3Repair as repairRun } from "./learn3-repair-results.ts";
import { learn3C } from "./learn3-c-results.ts";

const ok = learn3Results && !learn3Results.smoke ? learn3Results : null;
export const learn3Rerun: Record<string, any> | null = ok?.rerun ?? null;
export const learn3Where: Record<string, any> | null = ok?.where ?? null;
export const learn3AssetTrend: Record<string, any> | null = learn3Assets ?? null;
/** learn3 stage B: the split repair step proved on the deployed export (not a register entry). */
export const learn3Repair: Record<string, any> | null = repairRun && !repairRun.smoke ? repairRun : null;
/** learn3 stage C: the indicator workbench's coverage report and the two registered tests that read it. */
const c = learn3C && !learn3C.tests?.smoke ? learn3C : null;
export const learn3Workbench: Record<string, any> | null = c ? { runId: c.runId, ...c.workbench } : null;
export const learn3EventFamily: Record<string, any> | null = c ? { runId: c.runId, ...c.tests.family } : null;
export const learn3Combined: Record<string, any> | null = c ? { runId: c.runId, ...c.tests.combined } : null;
