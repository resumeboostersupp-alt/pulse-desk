// sig22: the BUY rule the coin, commodity and currency pages show, followed on past prices. Pure: no file, no network.
// Register 2026-12-30-sig22-pages-buy-{coins,commodities,currencies}-history. The rule itself is the pages' own code
// (signals/asset-signal.ts), read at every close from the two years of closes before it, as a page reads its chart.
//
// A reading made on a close is shown after it, so a reader is in or out from the NEXT close, and earns from there to the
// close after that. All names of a day make one figure: names of one day move together and are never separate cases.
import { factsOf, indicatorRule, RULE, type DayBar, type MarketKind } from "../signals/asset-signal.ts";
import { nw } from "../learn/learn2.ts";
import { normCdf } from "../multiple-testing.ts";

export const IDS = {
  coins: "2026-12-30-sig22-pages-buy-coins-history",
  commodities: "2026-12-30-sig22-pages-buy-commodities-history",
  currencies: "2026-12-30-sig22-pages-buy-currencies-history",
} as const;
export type Market = keyof typeof IDS;
export const MARKETS = Object.keys(IDS) as Market[];

export const SET = {
  end: "2026-12-01", chartDays: 730, lag: 10, draws: 1000, seed: 20261230, controlShare: 0.95, shiftRows: 21,
  /** Days used only to build the average share of money in, before comparison C begins. */
  settle: 250, minDays: 1000, minEntriesPerHalf: 40,
  /** The calmer versions: conditions that must fail before leaving; daily swings allowed under the 50-day average. */
  failsToLeave: 2, band: { swings: 2, over: 60 },
  coins: { kind: "crypto" as MarketKind, year: 365, minNames: 8, badMove: 1 },
  commodities: { kind: "futures" as MarketKind, year: 252, minNames: 4, badMove: 0.25 },
  currencies: { kind: "fx" as MarketKind, year: 260, minNames: 7, badMove: 0.05 },
} as const;

/** shown: the pages' rule. two: in the same way, out only when two of the five fail. weekly: read once a week. band: out only when well under the 50-day average. */
export const RULES = ["shown", "two", "weekly", "band"] as const;
export type RuleId = (typeof RULES)[number];

/** One name: the closes its page reads, and the closes a reader pays (the same ones, or a fund that holds the future). */
export type Name = { id: string; rd: string[]; rc: number[]; td: string[]; tc: number[]; cost: number };
/** `cash`: value of money kept in bills, by day. Empty: the price change is already the gain over cash. */
export type World = { market: Market; names: Name[]; spy: DayBar[]; cash: { d: string[]; v: number[] } };

const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
const back = (d: string, n: number) => new Date(ms(d) - n * 86_400_000).toISOString().slice(0, 10);
/** Index of the last day at or before `day` (strictly before with `strict`), or -1. */
export function lastAt(days: readonly string[], day: string, strict = false): number {
  let lo = 0, hi = days.length - 1, got = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (days[m] < day || (!strict && days[m] === day)) { got = m; lo = m + 1; } else hi = m - 1; }
  return got;
}

/** A close more than `bad` away from the one before, more than three quarters of it gone by the next close, is a faulty print: no gain is taken from it. */
export function withoutFaults(d: readonly string[], c: readonly number[], bad: number): { d: string[]; c: number[]; out: string[] } {
  const keep: number[] = [], out: string[] = [];
  for (let i = 0; i < c.length; i++) {
    const p = keep.length ? c[keep[keep.length - 1]] : null, m = p ? c[i] / p - 1 : 0;
    if (p && i + 1 < c.length && Math.abs(m) > bad && Math.abs(c[i + 1] / p - 1) < Math.abs(m) / 4) out.push(d[i]);
    else keep.push(i);
  }
  return { d: keep.map((i) => d[i]), c: keep.map((i) => c[i]), out };
}

/** The five conditions at one close: over the 50-day, 50 over 200, MACD over its signal, RSI in its band, ahead of SPY over 91 days. */
export type Five = { ok: [boolean, boolean, boolean, boolean, boolean]; buy: boolean; under: boolean } | null;

/** The page's own reading at every close, from its two years of chart. Null: the page does not read the rule there. */
export function readingsOf(n: Name, spy: readonly DayBar[], kind: MarketKind): Five[] {
  const spyDays = spy.map((b) => b.day);
  let from = 0;
  return n.rc.map((c, i) => {
    const day = n.rd[i], start = back(day, SET.chartDays);
    while (n.rd[from] < start) from++;
    if (i + 1 - from < RULE.minBars) return null;
    const bars = n.rd.slice(from, i + 1).map((d, k) => ({ day: d, close: n.rc[from + k] }));
    const s = lastAt(spyDays, day), f = factsOf(bars, kind, spy.slice(Math.max(0, s - 100), s + 1)), r = f ? indicatorRule(f, bars.length) : null;
    if (!f || !r || f.sma50 == null || f.sma200 == null || f.rsi == null || f.rel3m == null) return null;
    let v = 0, m = 0;
    const w = SET.band.over, ch: number[] = [];
    for (let k = i - w + 1; k <= i; k++) ch.push(n.rc[k] / n.rc[k - 1] - 1);
    m = ch.reduce((a, b) => a + b, 0) / w;
    v = Math.sqrt(ch.reduce((a, b) => a + (b - m) ** 2, 0) / w);
    return {
      ok: [c > f.sma50, f.sma50 > f.sma200, f.macdUp === true, f.rsi >= RULE.rsiBuy[0] && f.rsi <= RULE.rsiBuy[1], f.rel3m > 0],
      buy: r.reading === "buy",
      under: c < f.sma50 * (1 - SET.band.swings * v),
    };
  });
}

const week = (d: string) => Math.floor((ms(d) / 86_400_000 + 3) / 7); // weeks start on Monday
/** In or out after each close, by version. A close the page does not read is out. */
export function statesOf(days: readonly string[], five: readonly Five[]): Record<RuleId, boolean[]> {
  const o: Record<RuleId, boolean[]> = { shown: [], two: [], weekly: [], band: [] };
  let two = false, band = false, wk = false;
  five.forEach((f, i) => {
    const buy = f?.buy === true, fails = f ? f.ok.filter((x) => !x).length : 5;
    two = f ? (two ? fails < SET.failsToLeave : buy) : false;
    band = f ? (band ? !f.under : buy) : false;
    // The first close of a week decides for the whole week.
    if (!f) wk = false; else if (!i || week(days[i]) !== week(days[i - 1])) wk = buy;
    o.shown.push(buy); o.two.push(two); o.band.push(band); o.weekly.push(wk);
  });
  return o;
}

/** One name laid on the days a reader could trade it. x: the gain over cash of row j to j+1. can: the page reads the rule. */
type Laid = { day: string[]; x: number[]; can: boolean[]; p: Record<RuleId, number[]>; cost: number };
/** `wait` 1 is the study: in from the close after the reading. 0 pays the very close the reading was made on; -1 is a planted mistake. */
export function lay(n: Name, w: World, five: readonly Five[], wait = 1): Laid {
  const st = statesOf(n.rd, five), L: Laid = { day: [], x: [], can: [], p: { shown: [], two: [], weekly: [], band: [] }, cost: n.cost };
  const worth = (d: string) => { const i = lastAt(w.cash.d, d); return i < 0 ? null : w.cash.v[i]; };
  for (let j = 0; j + 1 < n.td.length; j++) {
    const i = wait === 1 ? lastAt(n.rd, n.td[j], true) : wait === 0 ? lastAt(n.rd, n.td[j]) : lastAt(n.rd, n.td[j + 1]);
    const a = worth(n.td[j]), b = worth(n.td[j + 1]), cash = a && b ? b / a - 1 : 0;
    L.day.push(n.td[j + 1]); L.x.push(n.tc[j + 1] / n.tc[j] - 1 - cash);
    // A reading more than ten days old is no reading.
    const can = i >= 0 && five[i] != null && ms(n.td[j]) - ms(n.rd[i]) <= 10 * 86_400_000;
    L.can.push(can);
    for (const r of RULES) L.p[r].push(i >= 0 && can && st[r][i] ? 1 : 0);
  }
  return L;
}

export type Pooled = { days: string[]; gross: number[]; cost: number[]; hold: number[]; names: number[]; share: number; changes: number; entries: number[] };
/** All names of a day as one figure, each with the same share of the money. A name counts from the first day its page can read the rule. */
export function pool(laid: readonly Laid[], rule: RuleId, minNames: number, costTimes = 1): Pooled {
  const by = new Map<string, { g: number; c: number; h: number; n: number; e: number; p: number; t: number }>();
  for (const L of laid) {
    let on = false, was = 0;
    for (let j = 0; j < L.day.length; j++) {
      if (!on && !L.can[j]) continue;
      on = true;
      const p = L.p[rule][j], turn = Math.abs(p - was), a = by.get(L.day[j]) ?? { g: 0, c: 0, h: 0, n: 0, e: 0, p: 0, t: 0 };
      a.g += p * L.x[j]; a.c += (turn * L.cost * costTimes) / 2; a.h += L.x[j]; a.n++; a.p += p; a.t += turn; if (p > was) a.e++;
      by.set(L.day[j], a); was = p;
    }
  }
  const all = [...by.keys()].sort(), first = all.findIndex((d) => by.get(d)!.n >= minNames), days = first < 0 ? [] : all.slice(first).filter((d) => by.get(d)!.n >= minNames);
  const v = days.map((d) => by.get(d)!), cells = v.reduce((s, a) => s + a.n, 0);
  return { days, gross: v.map((a) => a.g / a.n), cost: v.map((a) => a.c / a.n), hold: v.map((a) => a.h / a.n), names: v.map((a) => a.n), share: v.reduce((s, a) => s + a.p, 0) / cells, changes: v.reduce((s, a) => s + a.t, 0) / cells, entries: v.map((a) => a.e) };
}
/** The average share of money in, over all name-days before each day: no later day is used. */
export function shareSoFar(laid: readonly Laid[], rule: RuleId, days: readonly string[]): number[] {
  const by = new Map<string, [number, number]>();
  for (const L of laid) { let on = false; L.day.forEach((d, j) => { if (!on && !L.can[j]) return; on = true; const a = by.get(d) ?? [0, 0]; a[0] += L.p[rule][j]; a[1]++; by.set(d, a); }); }
  let s = 0, k = 0;
  return days.map((d) => { const w = k ? s / k : 0, a = by.get(d)!; s += a[0]; k += a[1]; return w; });
}

export type Fig = { days: number; aYear: number; t: number; low: number; high: number };
export function fig(x: readonly number[], year: number): Fig {
  const r = nw(x, SET.lag), se = r.t ? Math.abs(r.mean / r.t) : NaN;
  return { days: x.length, aYear: r.mean * year, t: r.t, low: (r.mean - 1.96 * se) * year, high: (r.mean + 1.96 * se) * year };
}
export type Trio = { whole: Fig; early: Fig; late: Fig };
const trio = (x: readonly number[], days: readonly string[], cut: string, year: number): Trio => {
  const k = days.findIndex((d) => d >= cut);
  return { whole: fig(x, year), early: fig(x.slice(0, k), year), late: fig(x.slice(k), year) };
};

export type Cell = {
  market: Market; rule: RuleId; names: number; from: string; to: string; cut: string; share: number; changesAYear: number; entries: [number, number];
  /** Yearly points of all the money, after costs. cash: over keeping cash. hold: over holding every name all the time. days: over holding every name at the rule's own average share of money in so far. */
  cash: Trio; hold: Trio; daysPicked: Trio; costAYear: number; beforeCosts: Fig; holding: Trio;
  /** Money growing day by day, a year: following the rule, holding every name, keeping cash. */
  grows: { follow: number; hold: number; cash: number };
  beat: number; p: number; enough: boolean;
};

export function mulberry(seed: number): () => number { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Share of random controls the rule beats before costs: its own days in and out, moved along each name's own days by one random number. */
function beatOf(laid: readonly Laid[], rule: RuleId, days: readonly string[], names: readonly number[], seed: number, draws: number): number {
  const at = new Map(days.map((d, i) => [d, i])), rows = laid.map((L) => { const f = L.can.indexOf(true), o: Array<[number, number]> = []; if (f >= 0) for (let j = f; j < L.day.length; j++) { const k = at.get(L.day[j]); if (k != null) o.push([L.p[rule][j], L.x[j] / names[k]]); } return o; }).filter((o) => o.length > 2 * SET.shiftRows + 1);
  const own = rows.reduce((s, o) => s + o.reduce((a, [p, x]) => a + p * x, 0), 0), u = mulberry(seed);
  let beaten = 0;
  for (let k = 0; k < draws; k++) {
    const f = u();
    let s = 0;
    for (const o of rows) { const by = SET.shiftRows + Math.floor(f * (o.length - 2 * SET.shiftRows)); for (let j = 0; j < o.length; j++) if (o[(j + by) % o.length][0]) s += o[j][1]; }
    if (own > s) beaten++;
  }
  return draws ? beaten / draws : NaN;
}

export function scoreRule(w: World, laid: readonly Laid[], rule: RuleId, seed: number, draws: number = SET.draws, costTimes = 1): Cell {
  const S = SET[w.market], q = pool(laid, rule, S.minNames, costTimes), so = shareSoFar(laid, rule, q.days), cut = q.days[Math.floor(q.days.length / 2)];
  const net = q.gross.map((g, i) => g - q.cost[i]), hold = net.map((x, i) => x - q.hold[i]);
  const cDays = q.days.slice(SET.settle), c = net.map((x, i) => x - so[i] * q.hold[i]).slice(SET.settle);
  const cashOf = q.days.map((d, i) => { const at = (x: string) => { const k = lastAt(w.cash.d, x); return k < 0 ? null : w.cash.v[k]; }, a = i ? at(q.days[i - 1]) : null, b = at(d); return a && b ? b / a - 1 : 0; });
  const grow = (x: readonly number[]) => Math.exp((x.reduce((s, r) => s + Math.log(Math.max(1e-6, 1 + r)), 0) / x.length) * S.year) - 1;
  const cash = trio(net, q.days, cut, S.year), daysPicked = trio(c, cDays, cut, S.year), k = q.days.indexOf(cut), sum = (x: readonly number[]) => x.reduce((a, b) => a + b, 0);
  const entries: [number, number] = [sum(q.entries.slice(0, k)), sum(q.entries.slice(k))];
  return {
    market: w.market, rule, names: laid.filter((L) => L.can.includes(true)).length, from: q.days[0], to: q.days[q.days.length - 1], cut, share: q.share, changesAYear: q.changes * S.year, entries,
    cash, hold: trio(hold, q.days, cut, S.year), daysPicked, costAYear: (sum(q.cost) / q.days.length) * S.year, beforeCosts: fig(q.gross, S.year), holding: trio(q.hold, q.days, cut, S.year),
    grows: { follow: grow(net.map((x, i) => x + cashOf[i])), hold: grow(q.hold.map((x, i) => x + cashOf[i])), cash: grow(cashOf) },
    beat: beatOf(laid, rule, q.days, q.names, seed, draws), p: Math.max(1 - normCdf(cash.whole.t), 1 - normCdf(daysPicked.whole.t)),
    enough: q.days.length >= SET.minDays && Math.min(...entries) >= SET.minEntriesPerHalf,
  };
}
export function layAll(w: World, wait = 1, five = w.names.map((n) => readingsOf(n, w.spy, SET[w.market].kind))): Laid[] { return w.names.map((n, i) => lay(n, w, five[i], wait)); }

export type CellVerdict = "passed" | "did not pass" | "too few to tell";
/** The registered bar. The gap to holding everything is reported and never a condition: on made-up prices it mostly said which way the market went on the days out. `adjusted`: the p after the correction over the twelve cells and the whole register. */
export function judge(c: Cell, adjusted: number): { verdict: CellVerdict; why: string } {
  if (!c.enough || !Number.isFinite(c.p)) return { verdict: "too few to tell", why: `${c.cash.whole.days} days, ${c.entries.join(" and ")} entries in the halves` };
  const no: string[] = [];
  if (!(c.cash.whole.aYear > 0)) no.push("behind cash after costs"); else if (!(c.cash.whole.t >= 2)) no.push("not 2 standard errors above cash");
  if (!(c.daysPicked.whole.t >= 2)) no.push("its days in were not clearly better than its days out");
  if (![c.cash.early, c.cash.late, c.daysPicked.early, c.daysPicked.late].every((f) => f.aYear > 0)) no.push("not ahead in both halves");
  if (!(c.beat >= SET.controlShare)) no.push("does not beat 95 in 100 random controls");
  if (!(adjusted <= 0.05)) no.push("does not survive the correction over the whole register");
  return no.length ? { verdict: "did not pass", why: no.join("; ") } : { verdict: "passed", why: "cleared every bar" };
}
