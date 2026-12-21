// learn8: one export per register entry, read from the runs' results (learn8-results.ts, copied from the Actions
// artifacts unchanged), for the test ledger, Sources > Research, the Best buys note and the rating's "i". No figure is
// typed here.
import { learn8EdgeRun, learn8Ratings } from "./learn8-results.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const r = learn8Ratings as Record<string, any> | null;
export const learn8Ties: Record<string, any> | null = r?.ties ?? null;
export const learn8Bases: Record<string, any> | null = r?.bases ?? null;
export const learn8Edges: Record<string, any> | null = learn8EdgeRun as Record<string, any> | null;

/** The date-matched share of all stocks that went a rating's way (the model's bands), or null when not computed. */
export function baseFor(rating: string, h: number, bases: Record<string, any> | null = learn8Bases): number | null {
  const x = ((bases?.ratings ?? []) as Array<{ rating: string; h: number; base: number | null }>).find((c) => c.rating === `model ${rating}` && c.h === h);
  return x?.base ?? null;
}
