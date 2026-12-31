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
/** What stands on the buttons, and what the figure under it is, in plain words (earn7: read back by a reader who had not seen the page). */
export const NAMES: Readonly<Record<Listed, string>> = { sales: "Sales", margin: "Profit", shares: "Number of shares" };
export const EXPLAIN: Readonly<Record<Listed, string>> = {
  sales: "Sales of the last 12 months, against the 12 months before",
  margin: "What was left as profit of every $100 of sales, over the last 12 months",
  shares: "How many more or fewer shares there are than a year before. With more shares, each one is a smaller part of the company",
};
const zero = (x: number) => Math.abs(x) < 0.0005;
/** What changed, in a few words: the direction now, seen from where the figure stood (a rise from -57% to -19% is still a fall in sales). */
export function turnHead(key: Listed, way: Way, from: number, to: number): string {
  const was = zero(from) ? 0 : Math.sign(from), is = zero(to) ? 0 : Math.sign(to), up = way === "up";
  if (key === "sales") return up ? (is < 0 ? "Sales are still falling, but more slowly" : was < 0 ? (is ? "Sales are growing after a fall" : "Sales have stopped falling") : "Sales are growing faster") : is > 0 ? "Sales are still growing, but more slowly" : was > 0 ? (is ? "Sales are falling after growing" : "Sales have stopped growing") : "Sales are falling faster";
  if (key === "margin") return up ? (is < 0 ? "Still a loss, but a smaller one" : was < 0 ? (is ? "A profit after a loss" : "No more loss") : "More of each sale is left as profit") : is > 0 ? "Still a profit, but a smaller part of each sale" : was > 0 ? (is ? "A loss after a profit" : "No more profit") : was === 0 && is < 0 ? "A loss after breaking even" : "A bigger loss on each sale";
  return up ? (is < 0 ? "The number of shares is falling more slowly" : was < 0 ? (is ? "The number of shares is growing after a fall" : "The number of shares has stopped falling") : "The number of shares is growing faster") : is > 0 ? "The number of shares is still growing, but more slowly" : was > 0 ? (is ? "The number of shares is falling after growing" : "The number of shares has stopped growing") : "The number of shares is falling faster";
}
/** The figure itself, in words. Growth and profit are read up to 100% only, so one at the end of the scale says so. */
export function figureWords(key: Listed, x: number): string {
  if (key === "margin") return zero(x) ? "nothing left of every $100 sold" : `${x >= 1 || x <= -1 ? "$100 or more" : `$${Math.abs(100 * x).toFixed(Math.abs(x) < 0.0995 ? 2 : 0)}`} ${x < 0 ? "lost on" : "left of"} every $100 sold`;
  const size = Math.abs(x), p = `${(100 * size).toFixed(size < 0.0995 ? 1 : 0)}%`;
  return zero(x) ? (key === "shares" ? "as many shares as a year before" : "the same as a year before") : key === "sales" ? `${x >= 1 ? "100% or more" : p} ${x < 0 ? "lower" : "higher"} than a year before` : `${p} ${x < 0 ? "fewer" : "more"} shares than a year before`;
}
/** Without the words the line above the list says already. */
export const shortWords = (key: Listed, x: number): string => figureWords(key, x).replace(/ than a year before$/, "").replace(/ sold$/, "");
/** "in the 12 months to March 2026"; a number of shares is of one day. */
export const spanWords = (key: Listed, end: string): string => `in ${key === "shares" ? "" : "the 12 months to "}${monthOf(end)}`;
/** Then and now in one line, for a stock page: "57% lower than a year before in the 12 months to March 2026, now 19% lower (to September 2026)". */
export const thenNow = (key: Listed, from: number, to: number, low: string, end: string): string => `${figureWords(key, from)} ${spanWords(key, low)}, now ${shortWords(key, to)} (${key === "shares" ? "" : "to "}${monthOf(end)})`;
/** Said of an industry: "... at 20 of 23 companies; the other way round at 2". */
export const INDUSTRY_WORDS: Readonly<Record<Listed, Readonly<Record<Way, string>>>> = {
  sales: { up: "sales are growing faster, or falling more slowly,", down: "sales are growing more slowly, or falling faster," },
  margin: { up: "profit on every $100 of sales got better, or the loss smaller,", down: "profit on every $100 of sales got worse, or the loss bigger," },
  shares: { up: "the number of shares is growing faster, or falling more slowly,", down: "the number of shares is growing more slowly, or falling faster," },
};
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthOf = (day: string): string => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
/** "2026Q3" -> "July to September 2026". */
export const quarterWords = (q: string): string => { const a = 3 * (Number(q[5]) - 1); return `${MONTHS[a]} to ${MONTHS[a + 2]} ${q.slice(0, 4)}`; };
/** The one line on a stock page. */
export function stockLine(t: StockTrend | null): string {
  if (!t || !Object.keys(t.x).length) return "Not enough of its reports are read, or none is recent enough, to say whether a trend just turned.";
  const said = t.t.map((u) => `${turnHead(u.key, u.way, u.from, u.to)}: ${thenNow(u.key, u.from, u.to, u.low, t.end)}`);
  const quiet = LISTED.filter((k) => t.x[k] != null && !t.t.some((u) => u.key === k)).map((k) => NAMES[k].toLowerCase());
  return said.length ? `${said.join(". ")}.` : `No trend just turned in ${quiet.join(", ").replace(/, ([^,]*)$/, " or $1")}.`;
}
