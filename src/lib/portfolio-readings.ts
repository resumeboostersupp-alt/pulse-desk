// The nine funds' readings, worked out from their daily bars. Pure arithmetic: no network and no clock.
// portfolio.functions.ts reads the bars and the time and calls readingsFrom.
import { aboveTenMonth, dailySwing, nextExitLevel, PORTFOLIO_ASSETS, portfolioSwing, RULES, tenMonthLine, weightsFor, type RuleId } from "./portfolio.ts";
import { addDays, lastSessionOfMonth } from "./nyse-calendar.ts";

/** Whether the close at `end` is above the 200-session average, and whether it is the lowest close of the last ten sessions. */
function dipOf(closes: number[], end: number): { above: boolean; low: boolean } | null {
  if (end < 199) return null;
  let sum = 0;
  for (let i = end - 199; i <= end; i++) sum += closes[i];
  let low = true;
  for (let k = 1; k < 10; k++) if (closes[end - k] <= closes[end]) low = false;
  return { above: closes[end] > sum / 200, low };
}

export type FundState = { symbol: string; name: string; price: number; yearlySwing: number | null; up: boolean | null; /** Its ten-month average at the last finished month-end: the line it must close above to be held. */ line: number | null; /** The level its next month-end close must beat to stay held: the average of the nine finished month-end closes before it. */ exit: number | null; /** The day of that next check. */ checkOn: string; /** The tested entry day: above its 200-session average and closing at the lowest of its last ten sessions. null when there is too little history. */ dip: { above: boolean; low: boolean } | null; /** The last finished month-end at which the rule's reading changed, and which way. null when it never changed in the loaded history. Display only. */ switched?: { day: string; to: "in" | "out" } | null };

/** The level a held fund's next month-end close must beat: the exit level, else its ten-month line. */
export const fundLevel = (fund: Pick<FundState, "exit" | "line">): number | null => fund.exit ?? fund.line;

/**
 * How far a price sits above (+) or below (−) a fund's level, as a fraction: the one formula the Today, Model
 * portfolio and action cards use, at the live price when there is one (fresh1), else the last close. Null without a
 * positive level and price.
 */
export function roomToLevel(price: number | null | undefined, level: number | null | undefined): number | null {
  if (price == null || !(price > 0) || level == null || !(level > 0)) return null;
  const r = price / level - 1;
  return Number.isFinite(r) ? r : null;
}

/** The last month-end at which the ten-month reading flipped, from the month-end closes and their days. */
export function lastSwitch(monthCloses: number[], monthDays: string[]): { day: string; to: "in" | "out" } | null {
  let prev: boolean | null = null;
  let found: { day: string; to: "in" | "out" } | null = null;
  for (let j = 0; j < monthCloses.length; j++) {
    const up = aboveTenMonth(monthCloses.slice(0, j + 1));
    if (up == null) continue;
    if (prev != null && up !== prev) found = { day: monthDays[j], to: up ? "in" : "out" };
    prev = up;
  }
  return found;
}
export type PortfolioNow = {
  asOf: string;
  /** The average move of the nine funds over the latest session, for a benchmark of always holding them all. */
  dayMove: number | null;
  /** The same average move for each of the last 60 sessions, oldest first, so a benchmark can be compounded over sessions it missed. */
  dayMoves: Array<{ day: string; move: number }>;
  /** Dividends and fund payouts over the last 60 sessions: dollars per share, dated by the ex-date. Worked out from the gap between the dividend-adjusted and the plain closes. */
  distributions: Array<{ symbol: string; day: string; perShare: number }>;
  funds: FundState[];
  /** For each rule: its weights now and the yearly swing those weights imply from the last 60 sessions. */
  rules: Array<{ id: RuleId; weights: Record<string, number>; cash: number; yearlySwing: number | null }>;
};

/** One fund's daily bars: the dividend-adjusted close and the plain close, by day. */
export type FundBars = { adj: Map<string, number>; raw: Map<string, number> };

/** A fresh read is kept this long. */
export const KEEP_MS = 60 * 60 * 1000;
/** A read that is behind the last closed session is asked again after this long, so a mark is never made on an older session's prices for a whole hour. */
export const BEHIND_RETRY_MS = 10 * 60 * 1000;

/** Whether a read made at `at` whose newest session is `asOf` may still be used at `nowMs`, when `closed` is the newest closed session. */
export function keepRead(at: number, asOf: string, nowMs: number, closed: string): boolean {
  const age = nowMs - at;
  return age >= 0 && age < KEEP_MS && (asOf >= closed || age < BEHIND_RETRY_MS);
}

/** Payouts smaller than this share of the price are read as rounding in the adjusted closes, not a dividend. */
const PAYOUT_FLOOR = 0.0005;

/**
 * The readings from the nine funds' bars. `closed` is the newest session whose close has passed: a bar after it
 * is unfinished (or partial) and is left out.
 */
export function readingsFrom(bars: FundBars[], closed: string): PortfolioNow | null {
  const maps = bars.map((b) => b.adj);
  // Only days every fund traded, up to the last closed session.
  const days = [...maps[0].keys()].filter((d) => d <= closed && maps.every((m) => m.has(d))).sort();
  if (days.length < 230) return null;
  const closes = maps.map((m) => days.map((d) => m.get(d)!));
  const end = days.length - 1;
  const monthEnds: number[] = [];
  days.forEach((d, i) => {
    if (i === end || days[i + 1].slice(0, 7) !== d.slice(0, 7)) monthEnds.push(i);
  });
  // A rule reads the trend at the last finished month-end, the same as when it was scored. A month is finished once
  // its last session is in, even when the calendar month has days left (a month ending on a weekend or a holiday).
  const monthDone = days[end] >= lastSessionOfMonth(days[end]);
  const finished = monthDone ? monthEnds : monthEnds.slice(0, -1);
  // The next check is the last session of this month, or of next month when this one is already done.
  const checkOn = monthDone ? lastSessionOfMonth(addDays(`${days[end].slice(0, 7)}-01`, 32)) : lastSessionOfMonth(days[end]);
  const state = PORTFOLIO_ASSETS.map(([symbol], k) => ({ symbol, vol: dailySwing(closes[k], end, 60), up: aboveTenMonth(finished.map((e) => closes[k][e])) }));
  const window = PORTFOLIO_ASSETS.map((_, k) => Array.from({ length: 60 }, (_, d) => closes[k][end - 60 + d + 1] / closes[k][end - 60 + d] - 1));
  const moveAt = (i: number) => closes.reduce((sum, c) => sum + (c[i] / c[i - 1] - 1), 0) / closes.length;
  const dayMoves: PortfolioNow["dayMoves"] = [];
  for (let i = Math.max(1, end - 59); i <= end; i++) dayMoves.push({ day: days[i], move: moveAt(i) });
  const distributions: PortfolioNow["distributions"] = [];
  PORTFOLIO_ASSETS.forEach(([symbol], k) => {
    const raw = bars[k].raw;
    for (let i = Math.max(1, end - 59); i <= end; i++) {
      const r0 = raw.get(days[i - 1]);
      const r1 = raw.get(days[i]);
      if (r0 == null || r1 == null) continue;
      // Yahoo scales every close before an ex-date by (1 - payout / prior plain close), so the adjusted growth is
      // plain close / (prior plain close - payout), and payout = prior plain close - plain close / adjusted growth.
      const perShare = r0 - r1 * (closes[k][i - 1] / closes[k][i]);
      if (perShare > r0 * PAYOUT_FLOOR) distributions.push({ symbol, day: days[i], perShare });
    }
  });
  return {
    asOf: days[end],
    dayMove: moveAt(end),
    dayMoves,
    distributions,
    // The price an account is valued at is the plain close; at the newest bar it equals the adjusted close.
    funds: PORTFOLIO_ASSETS.map(([symbol, name], k) => ({ symbol, name, price: bars[k].raw.get(days[end]) ?? closes[k][end], yearlySwing: state[k].vol != null ? state[k].vol! * Math.sqrt(252) : null, up: state[k].up, line: tenMonthLine(finished.map((e) => closes[k][e])), exit: nextExitLevel(finished.map((e) => closes[k][e])), checkOn, dip: dipOf(closes[k], end), switched: lastSwitch(finished.map((e) => closes[k][e]), finished.map((e) => days[e])) })),
    rules: RULES.map((rule) => {
      const weights = weightsFor(rule.id, state);
      const swing = portfolioSwing(PORTFOLIO_ASSETS.map(([symbol]) => weights[symbol] ?? 0), window);
      return { id: rule.id, weights, cash: Math.max(0, 1 - Object.values(weights).reduce((a, b) => a + b, 0)), yearlySwing: swing != null ? swing * Math.sqrt(252) : null };
    }),
  };
}
