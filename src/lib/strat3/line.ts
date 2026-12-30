// strat3: WHAT HOLDING A CURRENCY EARNED, interest included, worked out from daily rates and month-end policy rates. The formula and the
// bars: research/strat3/line-rules.md. A second program written from that page alone (research/strat3/second/line.py) must agree. Pure.
import { dayNumber } from "../strat2/line.ts";
import { pairStat } from "../strat2/check.ts";

export const SEVEN = ["EUR", "JPY", "GBP", "CHF", "CAD", "AUD", "NZD"] as const;
export type Currency = (typeof SEVEN)[number];
export type Priced = Currency | "SEK";
export const EIGHT: readonly Priced[] = [...SEVEN, "SEK"];
export const COUNTRY: Record<Priced, string> = { EUR: "Euro", JPY: "Japan", GBP: "United Kingdom", CHF: "Switzerland", CAD: "Canada", AUD: "Australia", NZD: "New Zealand", SEK: "Sweden" };
export const AREA: Record<Priced | "USD", string> = { USD: "US", EUR: "XM", JPY: "JP", GBP: "GB", CHF: "CH", CAD: "CA", AUD: "AU", NZD: "NZ", SEK: "SE" };
/** The dollar index's published weights. */
export const BASKET: Partial<Record<Priced, number>> = { EUR: 0.576, JPY: 0.136, GBP: 0.119, CAD: 0.091, SEK: 0.042, CHF: 0.036 };
export const FIRST = "1999-01-04", LAST = "2026-12-01", FEE = 0.75;

export type Rates = (c: Priced | "USD", month: string) => number;
export type Prices = { days: string[]; price: Record<Priced, number[]> };
/** H.10's file: units for one dollar, turned into dollars for one unit; a day counts when all eight have a rate. */
export function parseRates(text: string): Prices {
  const by = Object.fromEntries(EIGHT.map((c) => [c, new Map<string, number>()])) as Record<Priced, Map<string, number>>, of = new Map(EIGHT.map((c) => [COUNTRY[c], c]));
  for (const l of text.trim().split(/\r?\n/).slice(1)) { const [d, country, x] = l.split(","), c = of.get(country); if (c && Number(x) > 0 && d >= FIRST && d <= LAST) by[c].set(d, 1 / Number(x)); }
  const days = [...by.EUR.keys()].filter((d) => EIGHT.every((c) => by[c].has(d))).sort();
  return { days, price: Object.fromEntries(EIGHT.map((c) => [c, days.map((d) => by[c].get(d) as number)])) as Record<Priced, number[]> };
}
/** The BIS's month-end policy rates; a month without a figure takes the last one before it. */
export function parsePolicy(text: string): Rates {
  const by = new Map<string, Array<[string, number]>>(), kept = new Map<string, number>();
  for (const l of text.trim().split(/\r?\n/).slice(1)) { const [, area, month, x] = l.split(","); if (x === "" || !Number.isFinite(Number(x))) continue; let a = by.get(area); if (!a) by.set(area, (a = [])); a.push([month, Number(x)]); }
  for (const a of by.values()) a.sort((x, y) => (x[0] < y[0] ? -1 : 1));
  return (c, month) => {
    const key = `${c}${month}`, had = kept.get(key); if (had !== undefined) return had;
    const v = (by.get(AREA[c]) ?? []).filter((x) => x[0] <= month).at(-1); if (!v) throw new Error(`no policy rate for ${c} by ${month}`);
    kept.set(key, v[1]); return v[1];
  };
}
export const monthBefore = (day: string): string => { const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7)); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };
/** The gain over dollars kept at the US policy rate, from one price to the next. */
export function gainOver(r: Rates, c: Priced, from: string, to: string, p: number, q: number): number {
  const d = dayNumber(to) - dayNumber(from), m = monthBefore(to);
  return ((q / p) * (1 + (r(c, m) * d) / 36500)) / (1 + (r("USD", m) * d) / 36500) - 1;
}
export type Gains = Record<Priced, Array<number | null>>;
export function gainsOf(p: Prices, r: Rates): Gains {
  return Object.fromEntries(EIGHT.map((c) => [c, p.days.map((d, i) => (i && d >= "1999-02" ? gainOver(r, c, p.days[i - 1], d, p.price[c][i - 1], p.price[c][i]) : null))])) as Gains;
}

export type Chart = ReadonlyArray<readonly [day: string, value: number]>;
const mean = (x: readonly number[]) => x.reduce((a, b) => a + b, 0) / x.length, rms = (x: readonly number[]) => Math.sqrt(mean(x.map((z) => z * z)));
export type Levels = { days: readonly string[]; spot: number[]; held: number[] };
/** The basket's price and what holding dollars against it earned, both from 1. */
export function basketOf(p: Prices, g: Gains): Levels {
  let s = 1, h = 1; const spot: number[] = [], held: number[] = [], w = Object.entries(BASKET) as Array<[Priced, number]>;
  p.days.forEach((_, i) => { if (i) for (const [c, k] of w) { s *= (p.price[c][i] / p.price[c][i - 1]) ** -k; h *= (1 + (g[c][i] ?? 0)) ** -k; } spot.push(s); held.push(h); });
  return { days: p.days, spot, held };
}
type Both = { month: string; i: number; v: number };
/** The last day of each month that a chart and the published days share. */
function shared(days: readonly string[], chart: Chart): Both[] { const at = new Map(days.map((d, i) => [d, i])); return chart.flatMap(([d, v]) => (at.has(d) ? [{ month: d.slice(0, 7), i: at.get(d) as number, v }] : [])).filter((x, k, a) => a[k + 1]?.month !== x.month); }
export type Pair = { month: string; line: number; other: number };
export function monthly(days: readonly string[], level: readonly number[], chart: Chart, from: string, to: string): Pair[] {
  const s = shared(days, chart); return s.slice(1).flatMap((x, k) => (x.month >= from && x.month <= to ? [{ month: x.month, line: level[x.i] / level[s[k].i] - 1, other: x.v / s[k].v - 1 }] : []));
}
const stat = (p: readonly Pair[]) => pairStat(p.map((x) => x.line), p.map((x) => x.other)), gap = (p: readonly Pair[], fee = 0) => 1200 * mean(p.map((x) => x.other - x.line)) + fee;
export type Simple = { months: number; corr: number; gap: number };
export type Check = {
  fund: Simple & { corrHalves: number[]; slope: number; slopeHalves: number[] }; interest: { years: number; corr: number; slope: number; rms: number; rmsWithout: number };
  index: Simple; yahoo: Record<Currency, Simple>; rates: Partial<Record<Currency, number>>;
};
export type Beside = { fund: Chart; index: Chart; yahoo: Record<Currency, Chart>; cash: readonly number[]; market: (c: Currency | "USD", year: number) => number | null };
export function checkOf(p: Prices, r: Rates, x: Beside): Check {
  const b = basketOf(p, gainsOf(p, r)), line = b.held.map((h, i) => h * x.cash[i]), simple = (q: Pair[]): Simple => ({ months: q.length, corr: stat(q).corr, gap: gap(q) });
  const f = monthly(p.days, line, x.fund, "2007-04", "2026-10"), h = [f.filter((z) => z.month <= "2016-12"), f.filter((z) => z.month > "2016-12")].map(stat), w = stat(f);
  const ends = shared(p.days, x.fund).filter((z) => z.month.endsWith("-12") && z.month >= "2007" && z.month < "2026"), ln = (a: readonly number[], i: number, j: number) => Math.log(a[j] / a[i]);
  const years = ends.slice(1).map((e, k) => { const o = ends[k], s = ln(b.spot, o.i, e.i); return { real: Math.log(e.v / o.v) + FEE / 100 - s - ln(x.cash, o.i, e.i), said: ln(b.held, o.i, e.i) - s }; }), y = pairStat(years.map((z) => z.said), years.map((z) => z.real));
  const rates = Object.fromEntries(SEVEN.flatMap((c) => {
    const at = Array.from({ length: 8 }, (_, k) => 1999 + k).flatMap((yr) => { const m = x.market(c, yr), us = x.market("USD", yr); if (m === null || us === null) return []; const own = mean(Array.from({ length: 12 }, (_, k) => { const mo = `${yr}-${String(k + 1).padStart(2, "0")}`; return r(c, mo) - r("USD", mo); })); return [own - (m - us)]; });
    return at.length ? [[c, mean(at)]] : [];
  }));
  return {
    fund: { ...simple(f), gap: gap(f, FEE), corrHalves: h.map((z) => z.corr), slope: w.slope, slopeHalves: h.map((z) => z.slope) },
    interest: { years: years.length, corr: y.corr, slope: y.slope, rms: rms(years.map((z) => z.real - z.said)), rmsWithout: rms(years.map((z) => z.real)) },
    index: simple(monthly(p.days, b.spot, x.index, "1999-02", "2026-10")),
    yahoo: Object.fromEntries(SEVEN.map((c) => [c, simple(monthly(p.days, p.price[c], x.yahoo[c], "2007-01", "2026-10"))])) as Check["yahoo"], rates,
  };
}
/** Every bar of the page, in its numbers. */
export function barsOf(c: Check): Array<{ point: number; what: string; ok: boolean }> {
  const f = c.fund, i = c.interest;
  return [
    { point: 1, what: "the fund by month", ok: f.corr >= 0.95 && f.corrHalves.every((x) => x >= 0.93) && [f.slope, ...f.slopeHalves].every((s) => s >= 0.85 && s <= 1.15) },
    { point: 2, what: "the fund's yearly gap", ok: Math.abs(f.gap) <= 0.75 },
    { point: 3, what: "the interest by year", ok: i.corr >= 0.8 && i.slope >= 0.7 && i.slope <= 1.3 && i.rms <= i.rmsWithout / 2 },
    { point: 4, what: "the dollar index", ok: c.index.corr >= 0.97 && Math.abs(c.index.gap) <= 0.25 },
    ...SEVEN.map((s) => ({ point: 5, what: `${s} prices`, ok: c.yahoo[s].corr >= 0.97 && Math.abs(c.yahoo[s].gap) <= 0.25 })),
    ...Object.entries(c.rates).map(([s, x]) => ({ point: 6, what: `${s} rates before the fund`, ok: Math.abs(x as number) <= 0.75 })),
  ];
}
