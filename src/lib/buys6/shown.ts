// buys6 (owner yes 2026-12-28; register 2026-12-28-buys6-strict-buy-shown): the ONE place that decides whether a page
// calls a US stock a BUY. The stored answer (one kv value, written at the end of each Screener lap: shown.server.ts)
// holds the session's strict-v1 names (buys1/strict.ts, frozen) and, for every other stock the indicator rule reads BUY,
// the first condition it misses. Every page, list, count, download, note and tool answer passes a stock's code through
// shownCode, so two pages cannot disagree about one stock on one session. Display only: no record reads this file.
// Funds, preferreds, warrants, coins, futures, currencies and indexes keep the indicator rule's own code.
// Pure and small: pages load it.
import { REASON_WORDS, signalRank, type MissCode, type Reading, type VerdictCode } from "../signals/asset-signal.ts";
import { screenerSymbol } from "../signals/wide-cells.ts";

export const SHOWN_ID = "2026-12-28-buys6-strict-buy-shown";
export const STRICT_DAYS_KEY = "buys6-strict-days";
/** Sessions kept: a list built on the session before still reads its own session's answer. */
export const KEEP_DAYS = 4;
export const NOT_CHECKED: MissCode = -21;

export type StrictDay = {
  day: string; at: string;
  /** SPY above its own 200-session average. False: no stock is a BUY. */
  up: boolean;
  /** The likely-laggard list applied, or null before the first one is in force. */
  laggard: string | null;
  names: Array<[symbol: string, name: string, close: number]>;
  /** Stocks and ADRs the indicator rule reads BUY and the stricter rule does not, each with the first condition missed. */
  missed: Record<string, MissCode>;
  /** BUYs that are no stock or ADR (funds, preferreds, warrants): the indicator rule's own reading stands. */
  other: string[];
};
export type StrictDays = StrictDay[];

export const isMiss = (code: number | null | undefined): code is MissCode => code != null && code <= -11 && code >= -21;
export const isStockKind = (kind: string | null | undefined): boolean => kind == null || kind === "stock" || kind === "adr";
export const strictOn = (days: StrictDays | null | undefined, day: string | null | undefined): StrictDay | null => (day && days?.find((d) => d.day === day)) || null;

const namesOf = new WeakMap<StrictDay, Set<string>>();
function nameSet(d: StrictDay): Set<string> {
  let s = namesOf.get(d);
  if (!s) namesOf.set(d, (s = new Set(d.names.map((x) => x[0]))));
  return s;
}

/**
 * The code a page shows for a US listing at a session's close. A stock or ADR is a BUY only when the session's stored
 * answer names it; one the indicator rule reads BUY reads the condition it misses, or "not checked yet" when no answer
 * holds its session. A listing of another kind, and a code that is no BUY to begin with, pass through.
 */
export function shownCode(x: { symbol: string; day: string | null; code: VerdictCode; kind?: string | null }, days: StrictDays | null | undefined): VerdictCode {
  if (!isStockKind(x.kind)) return x.code;
  const s = screenerSymbol(x.symbol), d = strictOn(days, x.day);
  if (d && x.kind == null && d.other.includes(s)) return x.code;
  if (d && nameSet(d).has(s)) return 2;
  if (x.code !== 1 && x.code !== 2) return x.code;
  return d?.missed[s] ?? NOT_CHECKED;
}

/** A buy reading whose shown word is NOT A BUY is drawn as Watch: the uptrend is there, the stricter rule is not met. */
export const shownReading = (reading: Reading, code: VerdictCode): Reading => (isMiss(code) && reading === "buy" ? "watch" : code === 2 ? "buy" : reading);
/** A missed BUY ranks with the watched stocks, never among the BUYs. */
export const shownRankOf = (rank: number, code: VerdictCode, before: VerdictCode): number =>
  code === before ? rank : code === 2 ? Math.max(rank, 5) : signalRank("watch", Math.max(-0.99, Math.min(0.99, rank - Math.trunc(rank)))) ?? 0;

const MISSES: readonly MissCode[] = [-11, -12, -13, -14, -15, -16, -17, -18, -19, -20];
export type Checks = { up: boolean; strong: boolean; close: number; dvBasis: string | null; dollarVol: number | null; laggard: boolean; trust: boolean; otherClass: boolean; high: boolean | null; min: { close: number; dv: number } };
/** The first condition missed, in the registered order; null when every one holds. */
export function firstMiss(c: Checks): MissCode | null {
  const fails = [!c.up, !c.strong, !(c.close >= c.min.close), c.dvBasis !== "usual" || c.dollarVol == null, (c.dollarVol ?? 0) < c.min.dv, c.laggard, c.trust, c.otherClass, c.high == null, c.high === false];
  const i = fails.indexOf(true);
  return i < 0 ? null : MISSES[i];
}

// ------------------------------------------------------------------------------------------------ words

/** "Not a BUY: more than 5% below its 52-week high." */
export const missLine = (code: MissCode): string => `Not a BUY: ${REASON_WORDS[code]}.`;

export const LAGGARD_PENDING = "The laggard check starts in January 2027.";
/** What the word means and how the rule did, in one line. The figures are buys1's stored run (shown.test.ts compares them). */
export const RULE_LINE = "Stock calls use a stricter rule: a strong uptrend within 5% of the 52-week high, $5 or more, $20M or more a day, and SPY above its 200-day average.";
export const PAST_LINE = "On past dates it lost less than the old rule and still trailed SPY after costs (by 0.26% over 20 sessions).";
/** The hover line beside a stock's BUY word: what the word rests on, in place of the older rule's record. */
export const strictEvidence = (phrase: string): string => `${phrase}. ${PAST_LINE} Its own forward test starts in January 2027 (2026-12-27-buys1-strict-buy-forward).`;
export const OTHERS_LINE = "Funds, coins, futures and currencies keep the older rule.";

/** The state of a session's answer in one sentence, or null when there is nothing to say beyond the list itself. */
export function stateLine(days: StrictDays | null | undefined, day: string | null): string | null {
  if (!day) return null;
  const d = strictOn(days, day);
  if (!d) return `The ${day} close has not been checked against the stricter rule yet, so no stock is called a BUY on it.`;
  if (!d.up) return `No stock is a BUY at the ${day} close: SPY is not above its 200-day average.`;
  return d.laggard ? null : LAGGARD_PENDING;
}
/** The whole note a list carries once. */
export const strictNote = (days: StrictDays | null | undefined, day: string | null): string => [stateLine(days, day), RULE_LINE, PAST_LINE].filter(Boolean).join(" ");
/** The plain empty state of a list of stock BUYs. */
export function emptyLine(days: StrictDays | null | undefined, day: string | null): string {
  const d = strictOn(days, day);
  if (!d || !d.up) return stateLine(days, day) ?? "No stock is a BUY.";
  return `No stock met the stricter rule at the ${day} close.`;
}
