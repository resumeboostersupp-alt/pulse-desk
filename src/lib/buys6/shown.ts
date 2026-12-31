// buys6 (owner yes 2026-12-28; register 2026-12-28-buys6-strict-buy-shown): the ONE place that decides whether a page
// calls a US stock a BUY. The stored answer (one kv value, written at the end of each Screener lap: shown.server.ts)
// holds the session's strict-v1 names (buys1/strict.ts, frozen) and, for every other stock the indicator rule reads BUY,
// the first condition it misses. Every page, list, count, download, note and tool answer passes a stock's code through
// shownCode, so two pages cannot disagree about one stock on one session. Display only: no record reads this file.
// Funds, preferreds, warrants, coins, futures, currencies and indexes keep the indicator rule's own code.
// Pure and small: pages load it.
import { REASON_WORDS, signalRank, type MissCode, type Reading, type VerdictCode } from "../signals/asset-signal.ts";
import { screenerSymbol } from "../signals/wide-cells.ts";
import { nextSession } from "../nyse-calendar.ts";

export const SHOWN_ID = "2026-12-28-buys6-strict-buy-shown";
export const STRICT_DAYS_KEY = "buys6-strict-days";
/** Sessions kept: a list built on the session before still reads its own session's answer. */
export const KEEP_DAYS = 4;
export const NOT_CHECKED: MissCode = -21;

/** SPY's stored close and the average of its last 200, on one share basis. */
export type SpyLine = { close: number; avg: number };
export type StrictDay = {
  day: string; at: string;
  /** SPY above its own 200-session average. False: no stock is a BUY. */
  up: boolean;
  /** e2e15: the two figures behind `up`, SPY's close and its 200-session average; absent on answers stored before it. */
  spy?: SpyLine;
  /** The likely-laggard list applied, or null before the first one is in force. */
  laggard: string | null;
  names: Array<[symbol: string, name: string, close: number]>;
  /** Stocks and ADRs the indicator rule reads BUY and the stricter rule does not, each with the first condition missed. */
  missed: Record<string, MissCode>;
  /** BUYs that are no stock or ADR (funds, preferreds, warrants): the indicator rule's own reading stands. */
  other: string[];
  /** buys9: some of the session's stocks are still to be checked. Absent once both halves of the session are read. */
  open?: true;
  /** buys9: BUYs of the session before that the older rule no longer reads BUY at this close, each with its own code. */
  gone?: Record<string, VerdictCode>;
};
export type StrictDays = StrictDay[];

export const isMiss = (code: number | null | undefined): code is MissCode => code != null && code <= -11 && code >= -24;
export const isStockKind = (kind: string | null | undefined): boolean => kind == null || kind === "stock" || kind === "adr";
export const strictOn = (days: StrictDays | null | undefined, day: string | null | undefined): StrictDay | null => (day && days?.find((d) => d.day === day)) || null;

const namesOf = new WeakMap<StrictDay, Set<string>>();
function nameSet(d: StrictDay): Set<string> {
  let s = namesOf.get(d);
  if (!s) namesOf.set(d, (s = new Set(d.names.map((x) => x[0]))));
  return s;
}

/** The newest session whose answer is finished (days are kept newest first). */
export const finishedDay = (days: StrictDays | null | undefined): StrictDay | null => days?.find((d) => !d.open) ?? null;

/**
 * buys9: a stock's word and the session it is for. One stock has one word at a time, whatever close a page is on: the
 * newest session that has settled it, at or after the page's own. While a session is still being checked, a stock it has
 * not settled keeps the word of the finished session just before, with THAT session's day, unless its own reading at the
 * new close already says no. A page draws `day` beside the word whenever it is not the day of the price it shows.
 * `code` null: the page's row has no reading of its own (yet).
 */
export type Word = { code: VerdictCode | null; day: string | null };
export function wordOf(x: { symbol: string; day: string | null; code: VerdictCode | null; kind?: string | null }, days: StrictDays | null | undefined): Word {
  const own: Word = { code: x.code, day: x.day };
  if (!isStockKind(x.kind)) return own;
  const s = screenerSymbol(x.symbol);
  for (const d of days ?? []) {
    if (!x.day || d.day < x.day) break;
    if (nameSet(d).has(s)) return { code: 2, day: d.day };
    const c = d.missed[s] ?? d.gone?.[s];
    if (c != null) return { code: c, day: d.day };
    if (x.kind == null && d.other.includes(s)) return own;
  }
  if (x.code != null && x.code !== 1 && x.code !== 2) return own;
  // A weak uptrend never meets the rule, so it needs no stored answer.
  if (x.code === 1) return { code: -12, day: x.day };
  const f = finishedDay(days);
  if (f && x.day && f.day < x.day && nameSet(f).has(s) && nextSession(f.day) === x.day) return { code: 2, day: f.day };
  return x.code == null ? own : { code: NOT_CHECKED, day: x.day };
}
/** The code alone. A stock or ADR reads BUY only when a stored answer names it; other kinds pass through. */
export const shownCode = (x: { symbol: string; day: string | null; code: VerdictCode; kind?: string | null }, days: StrictDays | null | undefined): VerdictCode => wordOf(x, days).code ?? x.code;
/** What one session's own stored answer said, for a page that compares two sessions; NOT_CHECKED when it is not kept. */
export function codeOn(symbol: string, day: string, days: StrictDays | null | undefined): VerdictCode {
  const d = strictOn(days, day), s = screenerSymbol(symbol);
  if (!d) return NOT_CHECKED;
  return nameSet(d).has(s) ? 2 : d.missed[s] ?? d.gone?.[s] ?? NOT_CHECKED;
}

/** buys9: the session a list is drawn on: the newest closed one once its answer is finished, else the finished one before it. */
export function listDay(days: StrictDays | null | undefined, last: string): string {
  const f = finishedDay(days);
  return f && f.day < last && nextSession(f.day) === last ? f.day : last;
}
/** Every stock whose word is BUY now, seen from a page on `day`: name, close and session, newest session first. */
export function shownNames(days: StrictDays | null | undefined, day: string | null): Array<{ symbol: string; name: string; close: number; day: string }> {
  const out = new Map<string, { symbol: string; name: string; close: number; day: string }>();
  const from = day && listDay(days, day);
  for (const d of days ?? []) {
    if (!from || d.day < from) break;
    for (const [symbol, name, close] of d.names) {
      const w = wordOf({ symbol, day: d.day, code: 2 }, days);
      if (w.code === 2 && w.day === d.day && !out.has(symbol)) out.set(symbol, { symbol, name, close, day: d.day });
    }
  }
  return [...out.values()];
}

/** The reading behind a code: a missed BUY is drawn as Watch (the uptrend is there, the stricter rule is not met). */
export const shownReading = (code: VerdictCode): Reading => (code > 0 ? "buy" : code === -1 ? "sell" : code === -6 || code === -7 ? "none" : "watch");
/** A missed BUY ranks with the watched stocks, never among the BUYs. */
export const shownRankOf = (rank: number, code: VerdictCode, before: VerdictCode | null): number =>
  code === before ? rank : code === 2 ? Math.max(rank, 5) : signalRank(shownReading(code), Math.max(-0.99, Math.min(0.99, rank - Math.trunc(rank)))) ?? 0;

/** Why a 52-week high could not be read: too few closes, this session's close not stored, a split inside the year, a close that is no price. */
export type NoHigh = -19 | -22 | -23 | -24;
const MISSES: readonly MissCode[] = [-11, -12, -13, -14, -15, -16, -17, -18, -19, -20];
export type Checks = { up: boolean; strong: boolean; close: number; dvBasis: string | null; dollarVol: number | null; laggard: boolean; trust: boolean; otherClass: boolean; high: boolean | null; noHigh?: NoHigh; min: { close: number; dv: number } };
/** Every condition missed, in the registered order. */
export function allMisses(c: Checks): MissCode[] {
  const fails = [!c.up, !c.strong, !(c.close >= c.min.close), c.dvBasis !== "usual" || c.dollarVol == null, (c.dollarVol ?? 0) < c.min.dv, c.laggard, c.trust, c.otherClass, c.high == null, c.high === false];
  // e2e15: the 52-week high could not be read: `noHigh` says which of the reasons it was (same place in the order).
  return MISSES.filter((_, i) => fails[i]).map((m) => (m === -19 ? c.noHigh ?? m : m));
}
/** The first condition missed, in the registered order; null when every one holds. */
export const firstMiss = (c: Checks): MissCode | null => allMisses(c)[0] ?? null;

// ------------------------------------------------------------------------------------------------ words

/** "Not a BUY: more than 5% below its 52-week high." */
export const missLine = (code: MissCode): string => `Not a BUY: ${REASON_WORDS[code]}.`;

export const LAGGARD_PENDING = "The laggard check starts in January 2027.";
/** What the word means and how the rule did, in one line. The figures are buys1's stored run and buys11's stored reading of every session, always both (buys12/one-number.test.ts compares them); how sure each is comes from buys1's t and buys13's stored swing (buys13/sure.test.ts). */
export const RULE_LINE = "Stock calls use a stricter rule: a strong uptrend within 5% of the 52-week high, $5 or more, $20M or more a day, and SPY above its 200-day average.";
export const PAST_LINE = "On past dates it lost less than the old rule and still trailed SPY after costs over 20 sessions: by 0.26% in its test, or 0.19% on prices as they really traded (both too small to tell from chance), and by 0.48%, give or take 0.5%, over every session since December 2012.";
/** The hover line beside a stock's BUY word: what the word rests on, in place of the older rule's record. */
export const strictEvidence = (phrase: string): string => `${phrase}. ${PAST_LINE} Its own forward test starts in January 2027 (2026-12-27-buys1-strict-buy-forward).`;
export const OTHERS_LINE = "Funds, coins, futures and currencies keep the older rule.";

/** "0.43% above its 200-day average of 684.16" */
export function spyGap(x: SpyLine): string {
  const p = (x.close / x.avg - 1) * 100, a = Math.abs(p), avg = `its 200-day average of ${x.avg.toFixed(2)}`;
  // audit31: level is level whatever the rounding (buys1/strict.ts LEVEL, here in percent).
  return a < 1e-7 ? `level with ${avg}` : `${a < 0.005 ? "less than 0.01" : a.toFixed(2)}% ${p > 0 ? "above" : "below"} ${avg}`;
}

/**
 * e2e15: why a page's stock BUYs are what they are, in one sentence that differs by cause: SPY not above its average (no
 * stock is a BUY), the close not checked yet, the check still running, checked and no stock met the rule, or BUYs exist
 * (then: how far SPY is above the line). Null without a session. Every surface that can list a stock BUY draws this.
 */
export type StockState = { state: "spy-below" | "unchecked" | "checking" | "none" | "some"; line: string };
export function stockState(days: StrictDays | null | undefined, day: string | null): StockState | null {
  if (!day) return null;
  // As wordOf: the newest answer at or after the page's session decides, so a page on an older close says the same.
  const newest = days?.[0], on = newest && newest.day > day ? newest.day : day;
  const d = strictOn(days, on), before = listDay(days, on);
  if (d && !d.up) return { state: "spy-below", line: d.spy ? `No stock is a BUY at the ${on} close, because SPY closed at ${d.spy.close.toFixed(2)}, ${spyGap(d.spy)}.` : `No stock is a BUY at the ${on} close: SPY is not above its 200-day average.` };
  if (before !== on) return { state: "checking", line: `The ${on} close is still being checked. Until then each stock shows its answer from the ${before} close, with that date beside it. A stock that already fails is not called a BUY.` };
  if (!d) return { state: "unchecked", line: `The ${on} close has not been checked against the stricter rule yet, so no stock is called a BUY on it.` };
  if (d.open) return { state: "checking", line: `The ${on} close is still being checked. A stock is called a BUY on it only once its own check is done.` };
  if (!shownNames(days, day).length) return { state: "none", line: `No stock met the stricter rule at the ${on} close.` };
  return { state: "some", line: spyLine(d) };
}
/** "SPY closed at 687.10 on 2026-12-24, 0.43% above its 200-day average of 684.16. When SPY closes at or below that average, no stock is a BUY." */
const spyLine = (d: StrictDay): string => (d.spy && d.up ? `SPY closed at ${d.spy.close.toFixed(2)} on ${d.day}, ${spyGap(d.spy)}. When SPY closes at or below that average, no stock is a BUY.` : "");

/** The state of a session's answer beside a list, or null when there is nothing to say beyond the list itself. */
export function stateLine(days: StrictDays | null | undefined, day: string | null): string | null {
  const s = stockState(days, day);
  if (!s || (s.state !== "none" && s.state !== "some")) return s?.line ?? null;
  const d = (days ?? [])[0]!;
  return [spyLine(d), d.laggard ? "" : LAGGARD_PENDING].filter(Boolean).join(" ") || null;
}
/** The whole note a list carries once. */
export const strictNote = (days: StrictDays | null | undefined, day: string | null): string => [stateLine(days, day), RULE_LINE, PAST_LINE].filter(Boolean).join(" ");
/** The plain empty state of a list of stock BUYs. */
export function emptyLine(days: StrictDays | null | undefined, day: string | null): string {
  const s = stockState(days, day);
  if (!s) return "No stock is a BUY.";
  // The session has BUYs, but none of them is on this list.
  return s.state === "some" ? `No stock on this list is a BUY at the ${days![0].day} close.` : s.line;
}
/** The words of a list its "Buys only" filter leaves empty, in the browser. `note`: why there are no readings, once known. */
export function noBuysHere(read: { stock: StockState | null; note: string | null }): string {
  if (!read.stock) return read.note ?? "The stock readings are still loading.";
  return read.stock.state === "some" ? "No stock on this list is a BUY at this close." : read.stock.line;
}
