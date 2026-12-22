// bets12 item 5: the same question on Kalshi and Polymarket. Pairs are made by bets.ts matchKey (every word of the
// question and the outcome equal once filler words, accents and order are set aside; games left out). This file judges
// a stored pair for the hand check: which pairs could be two different bets that happen to use the same words. Pure.
import { periodYear } from "./bets.ts";

export type PairRow = {
  kalshi: string;
  polymarket: string;
  key: string;
  kEvent: string;
  kOutcome: string;
  pEvent: string;
  pOutcome: string;
  kCloses: string | null;
  pCloses: string | null;
  kPrice: number | null;
  pPrice: number | null;
  /** How many stored open rows of each exchange share the key: more than one is not one pair. */
  kSame: number;
  pSame: number;
};

/** Close dates further apart than this may be the same words for a different deadline. */
export const CLOSE_GAP_DAYS = 3;
/** Prices further apart than this on the same question are worth a second look (a wrong pair, or a real gap). */
export const PRICE_GAP = 0.2;

// datacheck1: "periods differ" is the flag that marks a wrong pair (the same words over another year: bets.ts periodYear);
// "closes apart" alone is mostly Kalshi's close, which is the latest date its rules allow, not the question's own date
// (the French election, the Nobel prize and the NHL award pairs of the 50-pair hand check are one question each).
export type PairFlag = "several on one side" | "closes apart" | "prices apart" | "periods differ";

/** Why a pair needs a look; empty when nothing stands out. Never says the pair is wrong: that is the hand check's call. */
export function pairFlags(r: PairRow): PairFlag[] {
  const out: PairFlag[] = [];
  if (r.kSame > 1 || r.pSame > 1) out.push("several on one side");
  const k = r.kCloses ? Date.parse(r.kCloses) : NaN;
  const p = r.pCloses ? Date.parse(r.pCloses) : NaN;
  if (Number.isFinite(k) && Number.isFinite(p) && Math.abs(k - p) > CLOSE_GAP_DAYS * 86400_000) out.push("closes apart");
  if (r.kPrice != null && r.pPrice != null && Math.abs(r.kPrice - r.pPrice) > PRICE_GAP) out.push("prices apart");
  // Judged only when a side's words name its period; two closes alone are "closes apart" above.
  if (periodYear(r.kEvent, null) || periodYear(r.pEvent, null)) {
    const kp = periodYear(r.kEvent, r.kCloses);
    const pp = periodYear(r.pEvent, r.pCloses);
    if (kp && pp && kp !== pp) out.push("periods differ");
  }
  return out;
}

export type PairSummary = { pairs: number; keys: number; flagged: Record<PairFlag, number>; clean: number };

export function pairSummary(rows: PairRow[]): PairSummary {
  const flagged: Record<PairFlag, number> = { "several on one side": 0, "closes apart": 0, "prices apart": 0, "periods differ": 0 };
  let clean = 0;
  for (const r of rows) {
    const f = pairFlags(r);
    for (const x of f) flagged[x] += 1;
    if (!f.length) clean += 1;
  }
  return { pairs: rows.length, keys: new Set(rows.map((r) => r.key)).size, flagged, clean };
}
