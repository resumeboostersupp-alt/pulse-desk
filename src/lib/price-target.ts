// The 12-month price target and range for one stock (register 2026-12-02-price-target-12m), and analysts' average
// target beside it. Pure: no network, no database. The range is computed exactly as the history test computed it
// (scripts/price-target-lib.mjs), from the last finished month-end close and the stock's own monthly swing.
import { edges, groupOf, swingOf, yearScale, SWING_MONTHS, HORIZON } from "../../scripts/price-target-lib.mjs";
import { priceTargetResults } from "./price-target-results.ts";

export type MonthBar = { month: string; close: number };
export type AnalystTarget = { mean: number; low: number | null; high: number | null; buy: number; hold: number; sell: number; readAt: string };
export type OwnTarget = {
  /** The month-end the range was set at, and its dividend-adjusted close. */
  setAt: string;
  setClose: number;
  /** The month-end the range is for. */
  forMonth: string;
  target: number;
  r50: [number, number];
  r80: [number, number];
  /** 0 calm, 1 middle, 2 wild: the stock's swing against other stocks'. */
  group: 0 | 1 | 2;
  /** The stock's monthly swing as a share (0.08 = 8%). */
  swing: number;
};
export type Live = { zq: readonly (readonly number[])[]; cuts: readonly number[] };

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** Yahoo's monthly chart answer as finished month-end closes (dividend-adjusted), oldest first. Months from `currentMonth` on are left out. */
export function parseYahooMonthly(json: unknown, currentMonth: string): MonthBar[] {
  const r = (json as { chart?: { result?: Array<{ timestamp?: unknown; indicators?: { adjclose?: Array<{ adjclose?: unknown }>; quote?: Array<{ close?: unknown }> } }> } })?.chart?.result?.[0];
  const ts = Array.isArray(r?.timestamp) ? (r.timestamp as unknown[]) : [];
  const adj = r?.indicators?.adjclose?.[0]?.adjclose;
  const raw = r?.indicators?.quote?.[0]?.close;
  const closes = Array.isArray(adj) ? adj : Array.isArray(raw) ? raw : [];
  const byMonth = new Map<string, number>();
  ts.forEach((t, i) => {
    const sec = num(t), c = num(closes[i]);
    if (sec == null || c == null || c <= 0) return;
    // A monthly bar is stamped in its first days; a few days' slack keeps a bar stamped late on the last day of the month before in its own month.
    const month = new Date((sec + 3 * 86400) * 1000).toISOString().slice(0, 7);
    if (month < currentMonth) byMonth.set(month, c);
  });
  return [...byMonth.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([month, close]) => ({ month, close }));
}

/** Nasdaq's analyst target page. Null when it has no target. */
export function parseNasdaqTarget(json: unknown, readAt: string): AnalystTarget | null {
  const o = (json as { data?: { consensusOverview?: Record<string, unknown> } })?.data?.consensusOverview;
  const mean = num(o?.priceTarget);
  if (!o || mean == null || mean <= 0) return null;
  const pos = (x: unknown) => { const v = num(x); return v != null && v > 0 ? v : null; };
  const count = (x: unknown) => { const v = num(x); return v != null && v >= 0 ? Math.round(v) : 0; };
  return { mean, low: pos(o.lowPriceTarget), high: pos(o.highPriceTarget), buy: count(o.buy), hold: count(o.hold), sell: count(o.sell), readAt };
}

const nextYear = (month: string) => `${Number(month.slice(0, 4)) + HORIZON / 12}${month.slice(4)}`;
const before = (month: string) => { const [y, m] = month.split("-").map(Number); return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7); };

/** The site's own target and ranges from finished month-end closes. Null unless the last 37 months are all there, one after another. */
export function ownTarget(bars: MonthBar[], live: Live = priceTargetResults.live): OwnTarget | null {
  const last = bars.slice(-(SWING_MONTHS + 1));
  if (last.length !== SWING_MONTHS + 1) return null;
  for (let i = 1; i < last.length; i++) if (before(last[i].month) !== last[i - 1].month) return null;
  const s = swingOf(last.map((b) => b.close));
  if (s == null) return null;
  const group = groupOf(s, live.cuts as number[]);
  const set = last[last.length - 1];
  const e = edges(set.close, s, live.zq[group] as number[]);
  if (e.some((x) => !Number.isFinite(x) || x <= 0)) return null;
  return { setAt: set.month, setClose: set.close, forMonth: nextYear(set.month), target: e[2], r50: [e[1], e[3]], r80: [e[0], e[4]], group, swing: s };
}

export const money = (x: number) => `$${x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)}`;
const pc = (x: number) => `${Math.round(Math.abs(x) * 100)}%`;
export const monthWords = (month: string) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const GROUP_WORDS = ["calmer than most stocks", "about as jumpy as most stocks", "jumpier than most stocks"] as const;

/** The reasons behind the target, in plain words, most important first. */
export function reasons(own: OwnTarget, analyst: AnalystTarget | null, price: number | null): string[] {
  const R = priceTargetResults;
  const up = own.target / own.setClose - 1;
  const out: string[] = [];
  out.push(`The middle: stocks that are ${GROUP_WORDS[own.group]} ended a year about ${pc(up)} ${up >= 0 ? "higher" : "lower"} at the middle of past outcomes, once scaled to this stock's swing. This says nothing about this company in particular; it is what such stocks have done.`);
  out.push(`The width: this stock's price has moved about ${pc(own.swing)} in a typical month over the last three years (about ${pc(yearScale(own.swing))} over a year), which makes it ${GROUP_WORDS[own.group]}. A jumpier stock gets a wider range.`);
  if (price != null && price > 0) {
    const where = price < own.r80[0] ? "already below the low end of the wider range" : price > own.r80[1] ? "already above the high end of the wider range" : price < own.r50[0] ? "in the lower part of the wider range" : price > own.r50[1] ? "in the upper part of the wider range" : "inside the narrower range";
    const gap = own.target / price - 1;
    out.push(`Today's price of ${money(price)} is ${where}. The target is ${pc(gap)} ${gap >= 0 ? "above" : "below"} it.`);
  }
  if (analyst) {
    const n = analyst.buy + analyst.hold + analyst.sell;
    const inside = analyst.mean >= own.r80[0] && analyst.mean <= own.r80[1];
    out.push(`Analysts' average target of ${money(analyst.mean)} is ${inside ? "inside" : analyst.mean > own.r80[1] ? "above" : "below"} this site's wider range${n ? `; of ${n} analysts, ${analyst.buy} say buy, ${analyst.hold} hold and ${analyst.sell} sell` : ""}. Analysts' targets are theirs, not tested here.`);
  }
  out.push(`How accurate: on history the target missed the price a year later by ${pc(R.miss.median)} at the median, and by more than ${pc(R.miss.p75)} one time in four. The ranges held about as often as they say on average, but not every year: for ranges set in ${R.worstYear.year}, the wider range held only ${pc(R.worstYear.in80)} of the time.`);
  return out;
}

export const TARGET_CAVEATS = [
  "Tested on US stocks worth $1 billion or more today. Companies that failed are missing from that history, so every range leans high, and a company that fails ends below its range. For a smaller company or a fund the range is untested.",
  "The same for everyone who opens this page. It knows nothing about your taxes, your other holdings or what you can afford to lose. Not advice, and the site places no trades.",
];
