// The shape of the generated results.ts (scripts/buys12.mjs).
import type { Sure } from "./shrink.ts";
export type Cell = {
  entry: string; idea: string; kind: string; label: string; side: string; cmp: string;
  /** Sessions held, and the sessions `eff` covers when a list's result is stored by the week or month. */
  h: number; per: number;
  eff: number; se: number; t: number; stretches: number; cost: string; seen: string;
  /** Smallest true gain found four times in five; chance of finding half a point every 20 sessions. */
  finds: number; halfPoint: number;
  /** Pulled back for the number tried, the chance it is above zero, and the same with the centre held at zero. */
  shrunk: number; above: number; zeroShrunk: number; zeroAbove: number;
  adjusted: number; fails: string[];
};
export type Prior = { centre: number; spread2: number };
export type Side = { cells: number; ideas: number; fitted: Prior; zero: Prior; aboveZeroRaw: number; aboveZeroShrunk: number; medianFinds20: number; canFindHalfPoint: number; top: Cell[] };
export type Call = { id: string; call: string; net: number | null; t: number | null; stretches: number | null; held: number | null; from: string | null; to: string | null; first: string | null; firstKind: string | null; note: string | null; sure: Sure };
export type Buys12 = {
  league: { registerId: string; yearsToTell: { half: number; one: number }; entries: number; leftOut: number; ideas: number; cells: number; dropped: number; m: number; smallestAdjusted: number; againstSpy: Side; againstOthers: Side; survivors: Cell[]; rankingLeads: Cell[]; separateSurvivors: number; combinedCallFollows: boolean };
  calls: { registerId: string; rows: Call[] };
};
