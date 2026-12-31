// earn6: what the "Company documents" page and the line on a stock page say, put together from each company's quarters. Pure.
// Only readings whose turns turn back less often than chance are listed (register 2026-12-30-earn6-industry-rule-stricter);
// no quarter known in 2023 or 2024 is listed. Facts with their papers; no score, no call.
import { ACROSS, acrossAt, addDays, newestQuarter, quarterEnd, sinceWhen, stepsOf, type Row, type Step } from "./across.ts";
import { MOVE, seriesOf, type Quarter, type Reading } from "./readings.ts";
import { TURN, daysBetween, judgeable, openYear, runsOf, turnAt, type Way } from "./rule.ts";

export const LISTED = ["sales", "margin", "shares"] as const satisfies readonly Reading[];
export type Listed = (typeof LISTED)[number];
export type Company = { cik: string; symbol: string; name: string | null; industry: string | null; quarters: Quarter[] };
export type PageTurn = { s: string; name: string | null; cik: string; key: Listed; way: Way; from: number; to: number; before: number; low: string; end: string; filed: string; lowFiled: string; url: string | null; lowUrl: string | null };
export type PageIndustry = { key: Listed; industry: string; way: Way; quarter: string; since: string; up: number; down: number; filed: number; expected: number; rest: number; names: string[] };
export type TrendsPage = { v: 1; asOf: string; builtAt: string; companies: number; read: Record<Listed, number>; reported: Record<Listed, number>; quarter: Record<Listed, string | null>; turns: PageTurn[]; industries: PageIndustry[] };
/** One stock: its newest quarter, the day that was filed, the readings known there, and which of them turned. */
export type StockTrend = { end: string; filed: string; x: Partial<Record<Listed, number>>; t: Array<{ key: Listed; way: Way; from: number; to: number; low: string }> };

const rd = (x: number) => Number(x.toFixed(4));
export function assemble(cos: readonly Company[], asOf: string, builtAt: string): { page: TrendsPage; stocks: Record<string, StockTrend> } {
  const page: TrendsPage = { v: 1, asOf, builtAt, companies: cos.length, read: { sales: 0, margin: 0, shares: 0 }, reported: { sales: 0, margin: 0, shares: 0 }, quarter: { sales: null, margin: null, shares: null }, turns: [], industries: [] }, stocks: Record<string, StockTrend> = {};
  for (const key of LISTED) {
    const steps: Step[] = [];
    for (const c of cos) {
      const runs = runsOf(seriesOf(key, c.quarters)), last = runs.at(-1), p = last?.at(-1), newest = c.quarters.at(-1)?.end;
      if (!last || !p) continue;
      page.read[key]++;
      steps.push(...stepsOf(c.symbol, c.industry, runs, MOVE[key]));
      if (p.end !== newest || daysBetween(p.day, asOf) > TURN.freshDays || p.day > asOf || !openYear(p.day)) continue;
      const mine = (stocks[c.symbol] ??= { end: p.end, filed: p.day, x: {}, t: [] });
      if (p.day > mine.filed) mine.filed = p.day;
      if (!judgeable(last, last.length - 1)) continue;
      page.reported[key]++; mine.x[key] = rd(p.x);
      const u = turnAt(last, last.length - 1, MOVE[key]);
      if (!u) continue;
      mine.t.push({ key, way: u.way, from: rd(u.from), to: rd(u.to), low: u.low });
      page.turns.push({ s: c.symbol, name: c.name, cik: c.cik, key, way: u.way, from: rd(u.from), to: rd(u.to), before: rd(u.before), low: u.low, end: u.end, filed: p.day, lowFiled: last[last.length - 3].day, url: null, lowUrl: null });
    }
    const q = newestQuarter(steps, asOf);
    page.quarter[key] = q;
    if (!q) continue;
    const seen = new Map<string, Row[]>(), at = (quarter: string) => { if (!seen.has(quarter)) { const day = addDays(quarterEnd(quarter), ACROSS.asOf); seen.set(quarter, acrossAt(steps, quarter, quarter === q || day > asOf ? asOf : day)); } return seen.get(quarter)!; };
    for (const r of at(q)) if (r.way) page.industries.push({ key, industry: r.industry, way: r.way, quarter: q, since: sinceWhen((x) => at(x).find((o) => o.industry === r.industry) ?? null, q, r.way, (x) => openYear(addDays(quarterEnd(x), ACROSS.asOf)) && Number(x.slice(0, 4)) >= 2024), up: r.up, down: r.down, filed: r.filed, expected: r.expected, rest: rd(r.rest), names: steps.filter((s) => s.quarter === q && s.industry === r.industry && s.way === (r.way === "up" ? 1 : -1) && s.dayOfThree <= asOf).map((s) => s.id).sort().slice(0, 80) });
  }
  page.turns.sort((a, b) => (a.filed < b.filed ? 1 : a.filed > b.filed ? -1 : a.s < b.s ? -1 : 1));
  page.industries.sort((a, b) => Math.abs(b.up - b.down) / b.filed - Math.abs(a.up - a.down) / a.filed);
  return { page, stocks };
}

// ---------------------------------------------------------------- words
export const pct = (x: number): string => `${x < -0.0005 ? "−" : ""}${Math.abs(100 * x).toFixed(Math.abs(x) < 0.0995 ? 1 : 0)}%`;
/** A figure as it is shown: growth and margin are read up to 100% only, so one at the end of the scale says so. */
export const figure = (key: Listed, x: number): string => (key !== "shares" && x >= 1 ? "100% or more" : key === "margin" && x <= -1 ? "−100% or less" : pct(x));
export const NAMES: Readonly<Record<Listed, string>> = { sales: "Sales growth", margin: "Profit margin", shares: "Share count" };
export const EXPLAIN: Readonly<Record<Listed, string>> = { sales: "sales of the last twelve months against the twelve months before", margin: "profit out of each dollar sold, over twelve months", shares: "number of shares against a year earlier; more shares make each one a smaller part of the company" };
export const TURN_WORDS: Readonly<Record<Listed, Readonly<Record<Way, string>>>> = {
  sales: { up: "Sales growth turned up", down: "Sales growth turned down" },
  margin: { up: "Profit margin turned up", down: "Profit margin turned down" },
  shares: { up: "Growth of the share count turned up", down: "Growth of the share count turned down" },
};
export const INDUSTRY_WORDS: Readonly<Record<Listed, Readonly<Record<Way, string>>>> = {
  sales: { up: "sales growth is rising", down: "sales growth is falling" },
  margin: { up: "profit margins are rising", down: "profit margins are falling" },
  shares: { up: "growth of the share count is rising", down: "growth of the share count is falling" },
};
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthOf = (day: string): string => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
/** "2026Q3" -> "July to September 2026". */
export const quarterWords = (q: string): string => { const a = 3 * (Number(q[5]) - 1); return `${MONTHS[a]} to ${MONTHS[a + 2]} ${q.slice(0, 4)}`; };
/** The one line on a stock page. */
export function stockLine(t: StockTrend | null): string {
  if (!t || !Object.keys(t.x).length) return "Not enough of its reports are read, or none is recent enough, to say whether its figures are turning.";
  const said = t.t.map((u) => `${TURN_WORDS[u.key][u.way]}: from ${figure(u.key, u.from)}${u.key === "margin" ? "" : " a year"} at the end of ${monthOf(u.low)} to ${figure(u.key, u.to)} at the end of ${monthOf(t.end)}`);
  const quiet = LISTED.filter((k) => t.x[k] != null && !t.t.some((u) => u.key === k)).map((k) => NAMES[k].toLowerCase());
  return said.length ? `${said.join(". ")}.` : `No new turn in ${quiet.join(quiet.length > 2 ? ", " : " or ").replace(/, ([^,]*)$/, " or $1")}.`;
}
