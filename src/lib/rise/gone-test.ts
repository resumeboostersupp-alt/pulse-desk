// rise2-d (2026-12-30-rise2-gone-companies-price-test): twenty US companies that were bought, went bankrupt or were taken off
// for a low price, written down with their last day before Marketstack was asked, and how its answer is judged. Pure.
// Run on 2026-12-30: 1 of 20 full, 3 answered, so not a source for gone companies (research/rise/round2-gone-test.json).
import { isSession, nextSession, previousSession, sessionsBetween, addDays } from "../nyse-calendar.ts";

export type Why = "bought" | "bankrupt" | "low price";
export type Gone = {
  symbol: string; name: string; /** Words of the name an answer must carry. */ is: RegExp; why: Why;
  /** The last session on its exchange, from the press releases and notices found by a web search on 2026-12-30. */ last: string;
  /** First day asked for: the start of our price history, or later so that no day of 2023 or 2024 is read. */ from: string;
  /** Cash a share the buyer paid, where it was all cash. */ paid?: number;
  /** SEC company number, where the search showed it. */ cik?: string;
  /** Who used the ticker afterwards. */ later?: string;
};
export const HISTORY_FROM = "2011-12-27";
const g = (symbol: string, name: string, is: RegExp, why: Why, last: string, more: Partial<Gone> = {}): Gone => ({ symbol, name, is, why, last, from: HISTORY_FROM, ...more });
export const GONE: readonly Gone[] = [
  g("MMI", "Motorola Mobility", /motorola/i, "bought", "2012-05-21", { paid: 40, later: "Marcus & Millichap" }),
  g("HNZ", "H. J. Heinz", /heinz/i, "bought", "2013-06-07", { paid: 72.5, cik: "46640" }),
  g("FRX", "Forest Laboratories", /forest lab/i, "bought", "2014-06-30", { cik: "38074", later: "a blank-check company, then none" }),
  g("SIAL", "Sigma-Aldrich", /sigma/i, "bought", "2015-11-17", { paid: 140, cik: "90185" }),
  g("LNKD", "LinkedIn", /linkedin/i, "bought", "2016-12-07", { paid: 196 }),
  g("CELG", "Celgene", /celgene/i, "bought", "2019-11-20"),
  g("XLNX", "Xilinx", /xilinx/i, "bought", "2022-02-11"),
  g("SKX", "Skechers", /skechers/i, "bought", "2025-09-11", { from: "2025-01-02", paid: 63, cik: "1065837" }),
  g("EK", "Eastman Kodak", /kodak/i, "bankrupt", "2012-01-18", { cik: "31235" }),
  g("RSH", "RadioShack", /radio ?shack|rs legacy/i, "bankrupt", "2015-02-02", { cik: "96289" }),
  g("SUNE", "SunEdison", /sun ?edison/i, "bankrupt", "2016-04-20"),
  g("SHLD", "Sears Holdings", /sears/i, "bankrupt", "2018-10-23", { cik: "1310067", later: "a defence fund" }),
  g("JCP", "J. C. Penney", /penney/i, "bankrupt", "2020-05-15", { cik: "1166126" }),
  g("HTZ", "Hertz (old shares)", /hertz/i, "bankrupt", "2020-10-29", { cik: "1657853", later: "Hertz's new shares" }),
  g("NKLA", "Nikola", /nikola/i, "bankrupt", "2025-02-25", { from: "2025-01-02", cik: "1731289" }),
  g("GMXR", "GMX Resources", /gmx/i, "bankrupt", "2013-04-01", { cik: "1127342" }),
  g("KWK", "Quicksilver Resources", /quicksilver/i, "low price", "2015-01-08", { cik: "1060990" }),
  g("MHR", "Magnum Hunter Resources", /magnum/i, "low price", "2015-11-10", { cik: "1335190" }),
  g("RGSE", "Real Goods Solar", /real goods|rgs/i, "low price", "2019-02-14", { cik: "1425565", later: "the same shares, over the counter" }),
  g("WFT", "Weatherford (old shares)", /weatherford/i, "low price", "2019-05-10"),
];
/** Never more than this, whatever is asked, over every run together. */
export const MOST_REQUESTS = 80;
/** Days on which New York was shut that the calendar's yearly rules do not know. */
const SHUT: ReadonlySet<string> = new Set(["2012-10-29", "2012-10-30", "2018-12-05", "2025-01-09"]);
export const sessions = (from: string, to: string): number => {
  if (from > to) return 0;
  const a = isSession(from) ? from : nextSession(from), z = isSession(to) ? to : previousSession(to);
  return a > z ? 0 : sessionsBetween(a, z) + 1 - [...SHUT].filter((d) => d >= a && d <= z && isSession(d)).length;
};
/** The window asked for: up to 30 days after the last day, so a ticker that lives on shows itself. */
export const windowOf = (x: Pick<Gone, "from" | "last">): { from: string; to: string } => ({ from: x.from, to: addDays(x.last, 30) });

export type Row = { day: string; close: number };
export type Facts = { rows: readonly Row[]; total: number; first: string | null; name: string | null; exchange: string | null; currency: string | null; status: number | null };
export type Verdict = {
  symbol: string; company: string; why: Why; answered: boolean; status: number | null; name: string | null; nameFits: boolean | null; exchange: string | null; currency: string | null;
  firstDay: string | null; lastDay: string | null; expectedLast: string; /** Sessions from the expected last day to the last row of this company: below 0 is early, above 0 late. Rows more than five sessions late are counted in `after`. */ lastOff: number | null;
  after: number; days: number; daysExpected: number | null; missingRecent: number | null; lastWeeks: boolean; endPrice: string | null; full: boolean;
};
const off = (a: string, b: string): number => (a === b ? 0 : a < b ? sessions(a, b) - 1 : -(sessions(b, a) - 1));
/** Reads one answer. No price leaves: the end is said in words. */
export function judge(x: Gone, f: Facts): Verdict {
  const rows = [...f.rows].filter((r) => r.close > 0).sort((p, q) => (p.day < q.day ? -1 : 1)), days = [...new Set(rows.map((r) => r.day))];
  const own = days.filter((d) => off(x.last, d) <= 5), lastDay = own[own.length - 1] ?? null, after = days.length - own.length;
  const base = { symbol: x.symbol, company: x.name, why: x.why, answered: rows.length > 0, status: f.status, name: f.name, nameFits: f.name ? x.is.test(f.name) : null, exchange: f.exchange, currency: f.currency, expectedLast: x.last, after };
  if (!lastDay) return { ...base, firstDay: f.first, lastDay: null, lastOff: null, days: 0, daysExpected: null, missingRecent: null, lastWeeks: false, endPrice: null, full: false };
  const lastOff = off(x.last, lastDay), first = f.first ?? own[0], total = f.total - after, expected = sessions(first, lastDay);
  const missingRecent = Math.max(0, sessions(own[0], lastDay) - own.length);
  const tail = new Set(own), weeks: string[] = [];
  for (let d = isSession(x.last) ? x.last : previousSession(x.last); weeks.length < 20 && d >= x.from; d = previousSession(d)) if (!SHUT.has(d)) weeks.push(d);
  const there = weeks.filter((d) => tail.has(d)).length, lastWeeks = weeks.length > 0 && there >= weeks.length - 1;
  const at = (d: string) => rows.find((r) => r.day === d)?.close ?? null, end = at(lastDay), before = at(own[Math.max(0, own.length - 121)]);
  let endPrice: string | null = null;
  if (end != null && x.paid) endPrice = Math.abs(end / x.paid - 1) <= 0.02 ? "ends within 2% of the price paid" : "does not end at the price paid";
  else if (end != null && before != null && x.why !== "bought") endPrice = end < before / 2 ? "the fall is there: less than half its price of 120 sessions before" : "no fall by half in the last 120 sessions held";
  return { ...base, firstDay: first, lastDay, lastOff, days: total, daysExpected: expected, missingRecent, lastWeeks, endPrice, full: Math.abs(lastOff) <= 1 && lastWeeks && total >= expected * 0.99 && total <= expected * 1.01 && off(x.from, first) <= 5 && base.nameFits !== false && (!x.paid || /within/.test(endPrice ?? "")) };
}
export function summary(v: readonly Verdict[]) {
  const n = (t: (x: Verdict) => boolean) => v.filter(t).length;
  return { asked: v.length, answered: n((x) => x.answered), full: n((x) => x.full), lastWeeksThere: n((x) => x.lastWeeks), otherCompany: n((x) => x.nameFits === false), noName: n((x) => x.answered && x.name == null), byWhy: Object.fromEntries((["bought", "bankrupt", "low price"] as const).map((w) => [w, [n((x) => x.why === w && x.full), n((x) => x.why === w)]])) };
}
