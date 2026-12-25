// sig13: who the trust-band rule (register 2026-12-25-sig13-blank-check-trust-band) removes on a session, worked out
// from the session's Screener rows with each record's own filters. Pure; the store read is in check.server.ts.
import { blankCheckName, inTrustBand } from "../sig12/hand.ts";
import { trustBandListing } from "./trust-band.ts";

export type TrustRow = { symbol: string; name: string; close: number | null; verdict: number | null; kind: string; inScan: boolean; liquidity: string | null; outside: boolean; ret20: number | null };

export type TrustRemoved = {
  day: string | null;
  /** Rows of the session (stocks and ADRs) the rule marks, any verdict. */
  marked: number;
  markedByVerdict: { buy: number; notBuy: number; noReading: number };
  /** The marked BUYs: [symbol, name, close, outside the registered data, liquidity]. */
  markedBuys: Array<[string, string, number | null, boolean, string | null]>;
  /** What each record written now would leave out, by its own filters. */
  wouldLeaveOut: { opportunities: string[]; bestRanked: string[]; bestPool: string[]; wideForward: string[] };
  /** BUYs in the band with a 20-session move within 2% whose name the rule does not mark: kept, never left out. */
  unnamedFlatKept: Array<[string, string, number | null]>;
};

const isBuy = (v: number | null) => v === 1 || v === 2;
const sorted = (xs: Iterable<string>) => [...xs].sort();

export function trustRemoved(day: string | null, all: readonly TrustRow[], keep = 80): TrustRemoved {
  const rows = all.filter((r) => r.kind === "stock" || r.kind === "adr");
  const marked = rows.filter((r) => trustBandListing(r));
  const buys = marked.filter((r) => isBuy(r.verdict));
  return {
    day,
    marked: marked.length,
    markedByVerdict: { buy: buys.length, notBuy: marked.filter((r) => r.verdict != null && !isBuy(r.verdict)).length, noReading: marked.filter((r) => r.verdict == null).length },
    markedBuys: buys.slice(0, keep).map((r) => [r.symbol, r.name, r.close, r.outside, r.liquidity]),
    wouldLeaveOut: {
      // Opportunities: the session's BUYs read inside the registered data (screener-opps.server.ts writeOpps).
      opportunities: sorted(buys.filter((r) => !r.outside).map((r) => r.symbol)),
      // Best buys: every BUY of the session is ranked (outside ones as tier c); the pool holds the tradable ones.
      bestRanked: sorted(buys.map((r) => r.symbol)),
      bestPool: sorted(buys.filter((r) => r.liquidity === "liquid").map((r) => r.symbol)),
      // Wide forward: every reading outside the $1B+ scan inside the registered data, any verdict.
      wideForward: sorted(marked.filter((r) => !r.inScan && r.verdict != null && !r.outside).map((r) => r.symbol)),
    },
    unnamedFlatKept: rows
      .filter((r) => isBuy(r.verdict) && inTrustBand(r.close) && typeof r.ret20 === "number" && Math.abs(r.ret20) <= 0.02 && !blankCheckName(r.name))
      .slice(0, keep)
      .map((r) => [r.symbol, r.name, r.close]),
  };
}
