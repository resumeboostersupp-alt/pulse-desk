// algo14 (register 2026-12-28-algo14-weather-morning-bulletin-copy): which kept copy of NOAA's blend bulletin gives the
// morning Weather row the station's median for the day. A 13 UTC bulletin, the one the board keeps from 14:30 UTC, begins
// with tomorrow's low; the 07 UTC one still begins with today's high. The newest cycle that gives the day wins, and
// every copy passes bp5's own guards (nbmChallenger). For wx-morning rows only. Pure. Not advice.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { nbmChallenger, type NbmCity, type NbmDay, type NbmKept, type NbmResult } from "../bp5/nbm-centre.ts";

export const morningNbmParams = {
  registerId: "2026-12-28-algo14-weather-morning-bulletin-copy",
  /** Where the board copy of the read before is set aside when a new one is about to be read. */
  priorKey: "bp5-nbm-prior",
} as const;

export type NbmFrom = "board" | "research" | "read before";
export type NbmCopy = { from: NbmFrom; kept: NbmKept };
export type MorningNbm = NbmResult & { from: NbmFrom | null };

/** The first copy is the board's own: its reason is the one a silent row stores. Two copies of one cycle: the earlier in the list. */
export function morningNbm(city: NbmCity, day: NbmDay, copies: readonly NbmCopy[], writeAt: number): MorningNbm {
  let best: MorningNbm | null = null;
  let at = -Infinity;
  for (const c of copies) {
    const r = nbmChallenger(city, day, c.kept, writeAt);
    const cycle = r.rows.size ? Date.parse([...r.rows.values()][0].nbmCycle) : NaN;
    if (cycle > at) [best, at] = [{ ...r, from: c.from }, cycle];
  }
  if (best) return best;
  return { rows: new Map(), why: copies.length ? nbmChallenger(city, day, copies[0].kept, writeAt).why : "no bulletin kept", from: null };
}
