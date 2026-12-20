// ux1 (owner 2026-12-14: "You need To clearly indicate if something is a buy or not"; brief: the BUY / NOT A BUY changes
// as chart markers and the rating history as a band). The indicator rule's verdict replayed on each past day, using only
// the closes up to and including that day (and SPY's closes at or before it), so no day sees a later price.
//
// What it is not: the board rules (Today's tested lists) are not replayed, so a past day's verdict is the indicator rule's
// alone; the page's Signal card may add a board rule today. The rule is not tested yet (register
// 2026-12-14-signals1-indicator-rule-forward); this history is a description of where it read BUY, not its record.
import { verdictWord } from "../rating-words.ts";
import { cardReading, cleanBars, factsOf, indicatorRule, verdictOf, type DayBar, type MarketKind, type Reading, type VerdictCode } from "./asset-signal.ts";

/** One replayed day. `code` null: fewer closes than the rule needs, or no SPY comparison that day. */
export type VerdictPoint = { day: string; code: VerdictCode | null; reading: Reading | null; reason: string };
/** The band's states: BUY, NOT A BUY on a sell reading, any other NOT A BUY, and not read. */
export type VerdictState = "buy" | "sell" | "not" | "none";
export type VerdictRun = { from: string; to: string; state: VerdictState; days: number };
export type VerdictChange = { day: string; to: "buy" | "not"; reason: string };
export type VerdictHistory = { points: VerdictPoint[]; runs: VerdictRun[]; changes: VerdictChange[] };

/** Closes kept behind each replayed day: the 200-day average, the year's high and low and the 3-month return fit inside. */
export const REPLAY_TAIL = 400;

export const stateOf = (p: Pick<VerdictPoint, "code" | "reading">): VerdictState => (p.code == null ? "none" : p.code > 0 ? "buy" : p.reading === "sell" ? "sell" : "not");

/**
 * The verdict on each day from `from` (YYYY-MM-DD, inclusive; default every day) to the last bar. Each day reads the
 * `REPLAY_TAIL` closes ending that day: the averages, RSI and MACD settle well inside it, and the rule's own 210-close
 * minimum is counted on every close up to that day.
 */
export function verdictHistory(input: readonly DayBar[], kind: MarketKind, bench: readonly DayBar[] = [], from?: string | null): VerdictHistory {
  const bars = cleanBars(input);
  const benchClean = cleanBars(bench);
  const points: VerdictPoint[] = [];
  for (let i = firstIndex(bars, from); i < bars.length; i++) points.push(verdictPointAt(bars, benchClean, kind, i));
  return historyOf(points);
}

/** The first bar index on or after `from` (0 without one). Bars must be cleaned (cleanBars). */
export function firstIndex(bars: readonly DayBar[], from?: string | null): number {
  if (!from) return 0;
  const i = bars.findIndex((b) => b.day >= from);
  return i < 0 ? bars.length : i;
}

/** The verdict on bar `i` of cleaned bars, from the `REPLAY_TAIL` closes ending there. The page replays in slices with it. */
export function verdictPointAt(bars: readonly DayBar[], benchClean: readonly DayBar[], kind: MarketKind, i: number): VerdictPoint {
  const tail = bars.slice(Math.max(0, i + 1 - REPLAY_TAIL), i + 1);
  const f = i >= 1 ? factsOf(tail, kind, benchClean) : null;
  const rule = f ? indicatorRule(f, i + 1) : null;
  if (!f || !rule) return { day: bars[i].day, code: null, reading: null, reason: "" };
  const v = verdictOf(cardReading(rule, []), rule, f);
  return { day: bars[i].day, code: v.code, reading: v.reading, reason: v.reason };
}

export const historyOf = (points: VerdictPoint[]): VerdictHistory => ({ points, runs: runsOf(points), changes: changesOf(points) });

/** Consecutive days in one state, oldest first. */
export function runsOf(points: readonly VerdictPoint[]): VerdictRun[] {
  const out: VerdictRun[] = [];
  for (const p of points) {
    const s = stateOf(p);
    const last = out[out.length - 1];
    if (last && last.state === s) {
      last.to = p.day;
      last.days++;
    } else out.push({ from: p.day, to: p.day, state: s, days: 1 });
  }
  return out;
}

/** Days the verdict turned from NOT A BUY to BUY or back (a day not read breaks no run and starts none). */
export function changesOf(points: readonly VerdictPoint[]): VerdictChange[] {
  const out: VerdictChange[] = [];
  let was: boolean | null = null;
  for (const p of points) {
    if (p.code == null) continue;
    const buy = p.code > 0;
    if (was != null && buy !== was) out.push({ day: p.day, to: buy ? "buy" : "not", reason: buy ? (p.code === 2 ? "strong" : "weak") : p.reason });
    was = buy;
  }
  return out;
}

/** "LEANS UP on 38 of 250 days (15%) · 6 changes": the band in one line (the word from rating-words.ts, tabs20); null when nothing was read. */
export function historyLine(h: VerdictHistory, word = verdictWord("stocks-indicator", true)): string | null {
  const read = h.points.filter((p) => p.code != null);
  if (!read.length) return null;
  const buy = read.filter((p) => (p.code ?? 0) > 0).length;
  const n = h.changes.length;
  return `${word} on ${buy.toLocaleString("en-US")} of ${read.length.toLocaleString("en-US")} days read (${Math.round((buy / read.length) * 100)}%) · ${n} change${n === 1 ? "" : "s"}`;
}
