// earn8: what a company's own reported figures show over 5 to 9 quarter-ends (register 2026-12-31-earn8-number-trends, first
// written before one company was drawn, mended once on the 56 units to work on, then sealed before the one judging). Pure: no price, no store, no clock. A kind reaches a page only when it
// passed on real company-quarters kept apart (numbers-results.ts).
import { REVENUE_EVIDENCE_TAGS } from "../sig19/revenue.ts";
import { HISTORY_KEYS, type HistoryRow } from "../filings/history.ts";
import type { FigureRow } from "./figures.ts";
import type { MoreRow } from "./figures-more.ts";
import { daysBetween, openYear } from "./rule.ts";

export const NUMBERS_VERSION = 1;
export const RULE = Object.freeze({
  apart: [75, 105] as const, back: 0.5, jump: 0.3,
  // the share of the year's change one step may make, by figure (mended on the 56 units to work on; research/earn/round8.md)
  lone: { sales: 0.85, margin: 0.8, profit: 0.65, cash: 0.75, shares: 0.75, plant: 0.8 } as const,
  corrected: 0.01, leastSales: 10_000_000, cap: 1,
  growth: 0.05, margin: 0.02, sharesMore: 0.05, sharesFewer: 0.02, step: [0.7, 1.45] as const,
  months: 12, monthsFewer: 3, against: 0.1, leastPart: 0.02, plant: 0.2, leastPlant: 0.01, partOfSales: 0.02,
});
/** Figures a year apart against each other: four steps back, and four more for growth. */
const YEAR = 4;

export const KINDS = ["first-profit", "first-loss", "cash-turned", "cash-low", "sales-faster", "sales-slower", "gross-better", "gross-worse", "operating-better", "operating-worse", "due-under", "due-over", "goods-down", "goods-up", "owed-down", "owed-up", "shares-fewer", "shares-more", "plant-more", "plant-less"] as const;
export type Kind = (typeof KINDS)[number];
/** Which side of the ledger a kind stands on. Plant spending is neither. */
export const SIDE: Readonly<Record<Kind, "good" | "bad" | "plain">> = {
  "first-profit": "good", "first-loss": "bad", "cash-turned": "good", "cash-low": "bad", "sales-faster": "good", "sales-slower": "bad", "gross-better": "good", "gross-worse": "bad",
  "operating-better": "good", "operating-worse": "bad", "due-under": "good", "due-over": "bad", "goods-down": "good", "goods-up": "bad", "owed-down": "good", "owed-up": "bad", "shares-fewer": "good", "shares-more": "bad", "plant-more": "plain", "plant-less": "plain",
};
/** Judged on the first lot; the others wait for figures no store held (part two of the entry). */
export const JUDGED_NOW: readonly Kind[] = ["first-profit", "first-loss", "cash-turned", "cash-low", "sales-faster", "sales-slower", "gross-better", "gross-worse", "shares-fewer", "shares-more"];

/** A figure and the day it was first filed. */
type Fig = readonly [value: number, day: string];
export const LEVELS = ["ni", "cfo", "gm", "om", "rev", "shares", "equity", "months", "goods", "owed", "due", "held", "plant"] as const;
export type Level = (typeof LEVELS)[number];
export type Q = { end: string; sales: Record<string, Fig> } & Partial<Record<Level, Fig>> & {
  /** The day a later paper first gave sales, net profit or book value of this quarter-end more than 1% differently. */
  corrected?: string;
};
/** One measure stored with a report (filing_features). */
export type MonthsRow = { filed: string; end: string | null; months: number | null };

const at = (k: (typeof HISTORY_KEYS)[number]) => HISTORY_KEYS.indexOf(k);
const [NI, CFO, REV, SHARES, EQUITY, GROSS, ACC, GROWTH] = (["ttm_ni", "ttm_cfo", "ttm_rev", "shares_out", "equity", "gross_prof", "accruals", "asset_growth"] as const).map(at);
/** Gross margin out of the stored ratios: accruals = (profit - cash) / mean assets, and growth ties the mean to the assets now. */
export function grossMargin(v: ReadonlyArray<number | null>): number | null {
  const [ni, cfo, rev, , , gross, acc, growth] = [NI, CFO, REV, SHARES, EQUITY, GROSS, ACC, GROWTH].map((i) => v[i] ?? null);
  if (ni == null || cfo == null || rev == null || gross == null || acc == null || growth == null || Math.abs(acc) < 1e-4 || growth <= -1 || rev < RULE.leastSales) return null;
  const assets = (((2 * (ni - cfo)) / acc) * (1 + growth)) / (2 + growth), m = (gross * assets) / rev;
  return assets > 0 && m >= -1 && m <= 1 ? m : null;
}
const differs = (a: number, b: number) => Math.abs(a - b) > RULE.corrected * Math.max(1, Math.abs(a));

/** Every quarter-end of one company with each figure as first filed; the store named first stands where two hold one. */
export function quartersOf(history: readonly HistoryRow[], months: readonly MonthsRow[] = [], kept: readonly FigureRow[] = [], more: readonly MoreRow[] = []): Q[] {
  const by = new Map<string, Q>(), of = (end: string) => { let q = by.get(end); if (!q) by.set(end, (q = { end, sales: {} })); return q; };
  const put = (q: Q, k: Level, v: number | null | undefined, day: string) => { if (v != null && Number.isFinite(v) && !q[k]) q[k] = [v, day]; };
  for (const [day, end, , v, sales] of [...history].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const q = of(end);
    for (const [k, i] of [["ni", NI], ["equity", EQUITY], ["rev", REV]] as const) { const x = v[i]; if (x != null && q[k] && differs(q[k]![0], x)) q.corrected ??= day; }
    for (const [tag, x] of Object.entries(sales ?? {})) { if (q.sales[tag] && differs(q.sales[tag][0], x)) q.corrected ??= day; q.sales[tag] ??= [x, day]; }
    put(q, "ni", v[NI], day); put(q, "cfo", v[CFO], day); put(q, "rev", v[REV], day); put(q, "shares", v[SHARES], day); put(q, "equity", v[EQUITY], day); put(q, "gm", grossMargin(v), day);
  }
  for (const m of [...months].sort((a, b) => (a.filed < b.filed ? -1 : 1))) if (m.end) put(of(m.end), "months", m.months, m.filed);
  for (const [day, end, sales, v] of kept) {
    const q = of(end), none = !Object.keys(q.sales).length;
    if (none) for (const [tag, x] of Object.entries(sales)) q.sales[tag] = [x, day];
    put(q, "ni", v[0], day); put(q, "plant", v[1], day); put(q, "goods", v[2], day); put(q, "owed", v[3], day); put(q, "due", v[4], day); put(q, "held", v[5], day); put(q, "months", v[6], day);
  }
  for (const [day, end, v] of more) { const q = of(end); put(q, "cfo", v[0], day); put(q, "rev", v[1], day); put(q, "gm", v[2], day); put(q, "om", v[3], day); put(q, "shares", v[4], day); put(q, "equity", v[5], day); }
  return [...by.values()].sort((a, b) => (a.end < b.end ? -1 : 1));
}

/** How many quarter-ends up to t follow each other without a gap. */
export function unbroken(qs: readonly Q[], t: number): number {
  let n = 1;
  for (; t - n >= 0; n++) { const d = daysBetween(qs[t - n].end, qs[t - n + 1].end); if (d < RULE.apart[0] || d > RULE.apart[1]) break; }
  return n;
}
/** A figure of a trend: the quarter-end, the value (null: there was none, as months of cash of a company that burned none), the day filed. */
export type Mark = { end: string; x: number | null; day: string };
/** `more`: a second figure a line needs to be read (cash held beside debt due, for one). */
export type Found = { kind: Kind; from: Mark; to: Mark; more?: { from: number | null; to: number } };
export type Caught = "jump" | "lone" | "corrected" | "split";
export type Read = { found: Found[]; caught: Partial<Record<Kind, Caught>>; readable: Kind[] };

/** The heading that holds sales at all nine quarter-ends, the largest at the newest. */
export function heading(qs: readonly Q[], t: number, back: number): string | null {
  let best: string | null = null;
  for (const tag of Object.keys(qs[t].sales).filter((k) => REVENUE_EVIDENCE_TAGS.includes(k)).sort()) {
    if (Array.from({ length: back + 1 }, (_, i) => qs[t - i].sales[tag]).every(Boolean) && (best == null || qs[t].sales[tag][0] > qs[t].sales[best][0])) best = tag;
  }
  return best;
}

type Line = Array<Mark & { x: number }>; // oldest first; the last is t
const steps = (l: Line) => l.slice(1).map((p, i) => p.x - l[i].x);
/** Over the last four steps the figure went the way s: at least two of them did, and at most half of the change was given back since its best. */
const steady = (l: Line, s: number) => { const y = l.slice(-5).map((p) => s * p.x), all = y[YEAR] - y[0]; return y.length === YEAR + 1 && all > 0 && y.slice(1).filter((x, i) => x > y[i]).length >= 2 && Math.max(...y) - y[YEAR] <= RULE.back * all; };
/** One step makes more than its allowed share of the change over the year. */
const lone = (l: Line, s: number, most: number) => { const d = steps(l.slice(-5)).map((x) => s * x), sum = d.reduce((a, b) => a + b, 0); return Math.max(...d) > most * sum; };

/** What the nine quarter-ends up to t show. `day`: only corrections filed by then are known (default: the newest filing day used). */
export function readAt(qs: readonly Q[], t: number): Read {
  const out: Read = { found: [], caught: {}, readable: [] }, long = unbroken(qs, t);
  const lineOf = (k: Level, n: number): Line | null => { if (long < n) return null; const l = Array.from({ length: n }, (_, i) => { const q = qs[t - n + 1 + i], f = q[k]; return f ? { end: q.end, x: f[0], day: f[1] } : null; }); return l.every(Boolean) ? (l as Line) : null; };
  const add = (kind: Kind, l: Line, back = YEAR, more?: Found["more"]) => out.found.push({ kind, from: l[l.length - 1 - back], to: l[l.length - 1], ...(more ? { more } : {}) });
  const can = (...k: Kind[]) => out.readable.push(...k);
  const known = (ls: ReadonlyArray<Line | null>) => ls.flatMap((l) => l ?? []).reduce((d, p) => (p.day > d ? p.day : d), "");
  const correctedBy = (day: string) => qs.slice(Math.max(0, t - 2 * YEAR), t + 1).some((q) => q.corrected && q.corrected <= day);

  // sales over twelve months, one heading
  const tag = long >= 2 * YEAR + 1 ? heading(qs, t, 2 * YEAR) : null;
  const sales: Line | null = tag ? Array.from({ length: 2 * YEAR + 1 }, (_, i) => { const q = qs[t - 2 * YEAR + i]; return { end: q.end, x: q.sales[tag][0], day: q.sales[tag][1] }; }) : null;
  const enough = sales != null && sales.slice(0, YEAR + 1).every((p) => p.x >= RULE.leastSales);
  const growth: Line | null = enough ? sales!.slice(YEAR).map((p, i) => ({ ...p, x: Math.min(RULE.cap, p.x / sales![i].x - 1) })) : null;
  // the quarter alone against the same quarter a year before, one quarter after the other: a merger or one large order shows as a jump
  const jumped = (() => {
    if (!sales || !enough) return false;
    const r = steps(sales).map((d, i) => (i >= YEAR - 1 ? d / (sales[i - YEAR + 1].x / 4) : null));
    return [4, 5, 6, 7].some((i) => r[i] != null && r[i - 1] != null && Math.abs(r[i]! - r[i - 1]!) > RULE.jump);
  })();
  if (growth) {
    can("sales-faster", "sales-slower");
    const a = growth[0].x, b = growth[YEAR].x, kind: Kind | null = b > 0 && b - a >= RULE.growth && steady(growth, 1) ? "sales-faster" : a > 0 && a - b >= RULE.growth && steady(growth, -1) ? "sales-slower" : null;
    if (kind) { if (correctedBy(known([sales]))) out.caught[kind] = "corrected"; else if (lone(growth, b > a ? 1 : -1, RULE.lone.sales)) out.caught[kind] = "lone"; else add(kind, growth); }
  }

  // what is left of each sale: gross, then from the business itself
  for (const [k, up, down] of [["gm", "gross-better", "gross-worse"], ["om", "operating-better", "operating-worse"]] as const) {
    const m = lineOf(k, YEAR + 1), whole = m && Array.from({ length: YEAR + 1 }, (_, i) => qs[t - i]).every((q) => { const s = Object.values(q.sales).map((f) => f[0]); return q.rev != null && q.rev[0] >= RULE.leastSales && (!s.length || Math.max(...s) <= q.rev[0] * (1 + RULE.partOfSales)); });
    if (!m || !whole) continue;
    can(up, down);
    const d = m[YEAR].x - m[0].x, kind: Kind | null = d >= RULE.margin && steady(m, 1) ? up : d <= -RULE.margin && steady(m, -1) ? down : null;
    if (kind) { if (correctedBy(known([m]))) out.caught[kind] = "corrected"; else if (lone(m, d > 0 ? 1 : -1, RULE.lone.margin)) out.caught[kind] = "lone"; else add(kind, m); }
  }

  // above zero after a year below it, and the other way round: the crossing is at t or one quarter-end before
  const crossed = (l: Line | null, s: number): boolean => { if (!l) return false; const x = l.map((p) => s * p.x), under = (from: number) => x.slice(from, from + YEAR).every((v) => v <= 0); return x[5] > 0 && ((x[4] > 0 && under(0)) || (x[4] <= 0 && under(1))); };
  const ni = lineOf("ni", YEAR + 2), cash = lineOf("cfo", YEAR + 2);
  if (ni) {
    can("first-profit", "first-loss");
    for (const [kind, s] of [["first-profit", 1], ["first-loss", -1]] as const) {
      if (!crossed(ni, s)) continue;
      const along = cash != null && (s > 0 ? cash[5].x > 0 || (2 / 3) * cash[1].x <= cash[5].x : !(cash[5].x > 0 && cash[5].x >= 0.8 * cash[1].x));
      if (correctedBy(known([ni]))) out.caught[kind] = "corrected"; else if (lone(ni, s, RULE.lone.profit) && !along) out.caught[kind] = "lone"; else add(kind, ni);
    }
  }
  if (cash) {
    can("cash-turned", "cash-low");
    if (crossed(cash, 1)) { if (lone(cash, 1, RULE.lone.cash)) out.caught["cash-turned"] = "lone"; else add("cash-turned", cash); }
    const now = qs[t].months, then = qs[t - YEAR].months, burnt = cash[1].x < 0;
    if (cash.slice(2).every((p) => p.x < 0) && now && now[0] < RULE.months && (burnt ? then != null && now[0] <= then[0] - RULE.monthsFewer : true)) out.found.push({ kind: "cash-low", from: { end: cash[1].end, x: burnt ? then![0] : null, day: burnt ? then![1] : cash[1].day }, to: { end: cash[5].end, x: now[0], day: now[1] } });
  }

  const n = lineOf("shares", YEAR + 1);
  if (n && n.every((p) => p.x > 0)) {
    can("shares-fewer", "shares-more");
    const r = n[YEAR].x / n[0].x - 1, kind: Kind | null = r >= RULE.sharesMore && steady(n, 1) ? "shares-more" : r <= -RULE.sharesFewer && steady(n, -1) ? "shares-fewer" : null;
    const split = n.slice(1).some((p, i) => p.x / n[i].x > RULE.step[1] || p.x / n[i].x < RULE.step[0]);
    if (kind) { if (split) out.caught[kind] = "split"; else if (lone(n, r > 0 ? 1 : -1, RULE.lone.shares)) out.caught[kind] = "lone"; else add(kind, n); }
  }

  // ---- part two of the entry: figures kept since 2026-12-31
  const share = (k: "goods" | "owed", i: number): number | null => { const a = qs[t - i]?.[k], b = qs[t - i - YEAR]?.[k], s = tag ? [qs[t - i]?.sales[tag], qs[t - i - YEAR]?.sales[tag]] : null; return a && b && s?.[0] && s[1] && s[1][0] >= RULE.leastSales && b[0] >= RULE.leastPart * s[1][0] ? a[0] / b[0] - s[0][0] / s[1][0] : null; };
  for (const [k, up, down] of [["goods", "goods-up", "goods-down"], ["owed", "owed-up", "owed-down"]] as const) {
    const [d0, d1, d4] = long >= 2 * YEAR + 1 ? [share(k, 0), share(k, 1), share(k, YEAR)] : [null, null, null];
    if (d0 == null || d1 == null || d4 == null || !growth) continue;
    can(up, down);
    const kind: Kind | null = d0 >= RULE.against && d1 >= RULE.against && d4 < RULE.against ? up : d0 <= -RULE.against && d1 <= -RULE.against && d4 > -RULE.against && growth[YEAR].x > 0 ? down : null;
    if (!kind) continue;
    const a = qs[t - YEAR][k]!, b = qs[t][k]!;
    if (correctedBy(b[1])) out.caught[kind] = "corrected"; else if (jumped) out.caught[kind] = "jump"; else out.found.push({ kind, from: { end: qs[t - YEAR].end, x: a[0], day: a[1] }, to: { end: qs[t].end, x: b[0], day: b[1] }, more: { from: null, to: growth[YEAR].x } });
  }
  const over = (i: number) => { const d = qs[t - i]?.due, h = qs[t - i]?.held; return d && h && h[0] > 0 ? d[0] > h[0] : null; }, o = long >= YEAR + 1 ? [over(0), over(1), over(YEAR)] : [null];
  if (o.every((x) => x != null)) {
    can("due-under", "due-over");
    if (o[0] === o[1] && o[1] !== o[2]) { const a = qs[t - YEAR], b = qs[t]; out.found.push({ kind: o[0] ? "due-over" : "due-under", from: { end: a.end, x: a.due![0], day: a.due![1] }, to: { end: b.end, x: b.due![0], day: b.due![1] }, more: { from: a.held![0], to: b.held![0] } }); }
  }
  const plant = lineOf("plant", YEAR + 1);
  if (plant && sales && plant[0].x >= RULE.leastPlant * sales[YEAR].x) {
    can("plant-more", "plant-less");
    const r = plant[YEAR].x / plant[0].x - 1, kind: Kind | null = r >= RULE.plant && steady(plant, 1) ? "plant-more" : r <= -RULE.plant && steady(plant, -1) ? "plant-less" : null;
    if (kind) { if (lone(plant, r > 0 ? 1 : -1, RULE.lone.plant)) out.caught[kind] = "lone"; else add(kind, plant); }
  }
  return out;
}

/** The newest filing day among the nine quarter-ends up to t; null when they are not all there or no net profit is known at one. */
export function knownDay(qs: readonly Q[], t: number): string | null {
  if (unbroken(qs, t) < 2 * YEAR + 1) return null;
  let day = "";
  for (let i = t - 2 * YEAR; i <= t; i++) { if (!qs[i].ni) return null; if (qs[i].ni![1] > day) day = qs[i].ni![1]; }
  return openYear(day) ? day : null;
}

/** Companies whose figures mean something else: a bank's sales, a fund's cash, a shell's everything. By the industry on the site's lists. */
const APART = /\bbank|insur|\bfinanc|invest|\btrusts?\b|blank check|savings inst|^real estate|corporate leasing/i;
export const leftOut = (industry: string | null | undefined): boolean => !industry?.trim() || APART.test(industry);
