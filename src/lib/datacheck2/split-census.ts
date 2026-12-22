// datacheck2 item 8 (integrator 2026-12-22 22:00Z: pipeline7's splits step counts 436 Marketstack splits "not in
// Yahoo's split list (a spin-off or distribution, not a split)", several of them look like reverse splits: AAOG 0.02 on
// 12-09, AAOX 0.063 on 12-02, ACOG 0.04). Pure: each listed split judged by the stock's own stored closes on the day,
// corpus-first (a sample drawn by hash, at least 300).
//
// Two things the label hides, both read from the code: Yahoo's split list is read from dividend_profiles, a row only a
// dividend payer has, so for a stock that pays nothing the list is empty and every split it has is called "not in
// Yahoo's list"; and a reverse split is not a spin-off (a spin-off's ratio is near 1: J 1.01, MOD 1.086, WDC 1.323).
//
// Labels, from the stock's own closes (`site`: what the site's readers take, close * adj_factor or the Screener pack)
// and Marketstack's as-traded closes (`ms`) on the last session before the listed day and the sessions from it:
//   shown-as-move   the site's closes jump by the split's size across the day and the new level holds for the next
//                   sessions: a real split the site's figures read as a price move (returns, the 52-week range, ratings)
//   already-new     no jump in the site's closes, and Marketstack's as-traded closes jump by the split's size: a real
//                   split, and the site's closes are already on the new basis (Yahoo's prices are adjusted for it)
//   not-a-split     no jump of its size in either store: a distribution, a spin-off, or a wrong row in Marketstack's list
//   no-step         no jump in the site's closes and no as-traded close to tell which: either the site's series is
//                   already on the new basis (Yahoo re-read the history after the split) or it is not a split; the
//                   site's figures read no false move either way
//   unclear         too few closes around the day, or a jump that is neither clearly the split nor clearly none
import { jumpSays } from "../pipeline7/splits.ts";

export const SAMPLE_MIN = 300;
/** Sessions after the listed day whose median close must stay at the new level for a step to hold. */
export const HOLD_SESSIONS = 5;
/** A held level is within this (in logs) of the first close after the day. */
export const HOLD_TOLERANCE = 0.3;

export type Close = { day: string; close: number };
export type Label = "shown-as-move" | "already-new" | "not-a-split" | "no-step" | "unclear";
export type Judged = { label: Label; why: string; jump: number | null; msJump: number | null; held: boolean | null };

/** FNV-1a over "symbol|day": the sample's order, fixed by the rows alone (no clock, no random). */
export function hashKey(symbol: string, day: string): number {
  let h = 0x811c9dc5;
  for (const ch of `${symbol}|${day}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** The first `n` rows by hash (all of them when there are fewer). */
export function sampleByHash<T extends { symbol: string; day: string }>(rows: readonly T[], n = SAMPLE_MIN): T[] {
  return [...rows].sort((a, b) => hashKey(a.symbol, a.day) - hashKey(b.symbol, b.day) || (a.symbol < b.symbol ? -1 : 1)).slice(0, n);
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** The step across `day` in a day-sorted series: the last close before it, the first on or after it, and whether that level holds. */
export function stepAcross(rows: readonly Close[], day: string): { jump: number; held: boolean | null } | null {
  const good = rows.filter((r) => r.close > 0);
  const k = good.findIndex((r) => r.day >= day);
  if (k <= 0) return null;
  const before = good[k - 1].close;
  const after = good.slice(k, k + 1 + HOLD_SESSIONS);
  const jump = after[0].close / before;
  if (after.length < 3) return { jump, held: null };
  const held = Math.abs(Math.log(median(after.slice(1).map((r) => r.close)) / after[0].close)) <= HOLD_TOLERANCE;
  return { jump, held };
}

/** One listed split (`ratio`: new shares per old, 0.02 for a 1-for-50) judged by the two stores' closes around its day. */
export function judgeSplit(ratio: number, day: string, site: readonly Close[], ms: readonly Close[]): Judged {
  const s = stepAcross(site, day);
  const m = stepAcross(ms, day);
  const jump = s?.jump ?? null;
  const msJump = m?.jump ?? null;
  const held = s?.held ?? null;
  const siteSays = s ? jumpSays(s.jump, ratio) : null;
  const msSays = m ? jumpSays(m.jump, ratio) : null;
  if (siteSays === "old" && held) return { label: "shown-as-move", why: `the site's closes jump ${s!.jump.toFixed(3)}x across it (the split is ${(1 / ratio).toFixed(3)}x) and hold`, jump, msJump, held };
  if (siteSays === "new" && msSays === "old") return { label: "already-new", why: `no jump in the site's closes (${s!.jump.toFixed(3)}x); Marketstack's as-traded closes jump ${m!.jump.toFixed(3)}x`, jump, msJump, held };
  if (siteSays === "new" && msSays === "new") return { label: "not-a-split", why: `no jump of the split's size in the site's closes (${s!.jump.toFixed(3)}x) nor in Marketstack's as-traded closes (${m!.jump.toFixed(3)}x)`, jump, msJump, held };
  if (siteSays === "new") return { label: "no-step", why: `no jump in the site's closes (${s!.jump.toFixed(3)}x) and no as-traded close to tell a re-based series from no split`, jump, msJump, held };
  if (!s) return { label: "unclear", why: "the site holds no close on one side of the day", jump, msJump, held };
  if (siteSays === "old") return { label: "unclear", why: `the site's closes jump ${s.jump.toFixed(3)}x across it but the level does not hold`, jump, msJump, held };
  return { label: "unclear", why: `a jump of ${s.jump.toFixed(3)}x is neither clearly the split nor clearly none`, jump, msJump, held };
}
