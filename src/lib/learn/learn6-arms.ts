// learn6: one export per register entry, read from the run's results file (learn6-results.ts, copied from the Actions
// artifact unchanged), for the test ledger and Sources > Research. No figure is typed here.
import { IDS } from "./learn6.ts";
import { learn6Results } from "./learn6-results.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const r = learn6Results as Record<string, any> | null;
export const learn6Screened: Record<string, any> | null = r ? { registerId: IDS.screened, screen: r.screen, data: r.data, ...r.screened } : null;
export const learn6Challenger: Record<string, any> | null = r ? { registerId: IDS.challenger, ...r.challenger, promotion: r.promotion } : null;
