// bp12 (beat the price, round 12 of 40; register 2026-12-28-bp12-nbm-denver-philadelphia-input): Denver's and
// Philadelphia's bulletin blocks for nbm-centre-v1 on src7's more-stations rows. bp5's copy asks for its frozen seven
// stations, which leave these two out; the research reader (sources round 4) has kept both from the same NOAA bulletin
// since 2026-12-09. So the rows read that copy, with its own read time, and no request is added. Every other station
// keeps bp5's copy and never falls back. Pure. Not advice.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { keptNbm, type NbmKept } from "../bp5/nbm-centre.ts";

export const bp12Params = {
  registerId: "2026-12-28-bp12-nbm-denver-philadelphia-input",
  /** The stations read from the research copy; frozen. */
  stations: ["KDEN", "KPHL"] as readonly string[],
  /** The research reader's kept copy (sources4.server.ts loadNbp, every 6 hours). */
  key: "feed:s4-nbm-nbp",
} as const;

/** The research copy's blocks of the two stations, with that copy's own read time. */
export function researchKept(value: unknown): NbmKept {
  const kept = keptNbm(value);
  if (kept.off) return { rows: [], readAt: null, off: "no research bulletin kept" };
  return { rows: kept.rows.filter((r) => bp12Params.stations.includes(r.id)), readAt: kept.readAt, off: null };
}

/**
 * The copy one station's rows read. While bp5's switch is off (`on` false) both copies are silent with bp5's own reason,
 * so the record starts and stops as one.
 */
export function copyFor(station: string, board: NbmKept, research: NbmKept | null, on: boolean): NbmKept {
  return research && on && bp12Params.stations.includes(station) ? research : board;
}
