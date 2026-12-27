// buys1 (accurate BUY ratings, round 1 of 10): the pure parts of scripts/buys1.mjs. Registers
// 2026-12-27-buys1-signal-buy-why, -formula-attack and -strict-buy-history fix every number here; they were written and
// pushed before this file. No I/O, nothing tuned after a run.
import { bh6, mulberry, nw6, pUpper } from "../ratings6/study.ts";

export const IDS_B1 = {
  why: "2026-12-27-buys1-signal-buy-why",
  attack: "2026-12-27-buys1-formula-attack",
  strict: "2026-12-27-buys1-strict-buy-history",
} as const;

export const B1 = {
  h: 20, lag: 3, minSide: 5, minDates: 40, tMin: 2, alpha: 0.05,
  discoveryTo: "2019-12-31", confirmFrom: "2020-04-01", c1To: "2024-01-31",
  liquid: { close: 5, dv: 2e7 }, calmVol: 0.35, nearHigh: 0.05,
  strictMinDiscovery: 60, strictMinConfirm: 100, placeboPaths: 500, placeboSeed: 20261229, placeboVoid: 0.1,
  attack: { draws: 2000, drawSeed: 20261227, drawBar: 0.05, boot: 10_000, bootSeed: 20261228, bootBlock: 8, bootBar: 0.0228, clip: 0.5, regimeMin: 8, beforeDay: "2024-02-15" },
} as const;

/** One stock on one decision date: only facts known at that close, then its net results (NaN when it has none). */
export type Row = {
  q: number; close: number; dv: number; vol: number; volBand: 0 | 1 | 2;
  /** close over the 50-day, 50-day over the 200-day, MACD above signal, RSI 40 to 70, stronger than SPY over 3 months. */
  c: readonly [boolean, boolean, boolean, boolean, boolean];
  buy: boolean; strong: boolean; fromHigh: number | null;
  /** 0 the lowest tenth of the 120-session chance (likely laggard), 2 the top fifth, 1 the rest, null no chance. */
  lag: 0 | 1 | 2 | null;
  sector: string | null;
  net: Readonly<Record<number, number>>;
};
export type Market = { above200: boolean; up63: boolean; vol20: boolean };
export type DateRows = { day: string; m: number; market: Market; rows: readonly Row[] };

export const CONDITION_NAMES = ["close over its 50-day average", "50-day over the 200-day average", "MACD above its signal", "RSI 40 to 70", "stronger than SPY over 3 months"] as const;
/** The site's 11 named sectors (today's label; "Other" and "Miscellaneous" are not cells). */
export const SECTOR_NAMES = ["Basic Materials", "Consumer Discretionary", "Consumer Staples", "Energy", "Finance", "Health Care", "Industrials", "Real Estate", "Technology", "Telecommunications", "Utilities"] as const;

/** A cell compares side A with side B on each date; `when` keeps the dates it reads. */
export type Cell = { id: string; group: "bucket" | "condition"; label: string; a: (r: Row) => boolean; b: (r: Row) => boolean; when?: (m: Market) => boolean };

const bucket = (id: string, label: string, is: (r: Row) => boolean): Cell => ({ id, group: "bucket", label, a: (r) => r.buy && is(r), b: is });
const any = () => true;

export function cellsOf(sectors: readonly string[] = SECTOR_NAMES): Cell[] {
  const out: Cell[] = [bucket("all", "every BUY", any)];
  const dv: Array<[string, string, number, number]> = [["dv-0", "under $5M traded a day", 0, 5e6], ["dv-1", "$5M to $20M a day", 5e6, 2e7], ["dv-2", "$20M to $100M a day", 2e7, 1e8], ["dv-3", "$100M or more a day", 1e8, Infinity]];
  for (const [id, l, lo, hi] of dv) out.push(bucket(id, l, (r) => r.dv >= lo && r.dv < hi));
  const px: Array<[string, string, number, number]> = [["price-0", "under $5 a share", 0, 5], ["price-1", "$5 to $20 a share", 5, 20], ["price-2", "$20 or more a share", 20, Infinity]];
  for (const [id, l, lo, hi] of px) out.push(bucket(id, l, (r) => r.close >= lo && r.close < hi));
  (["the calmest third", "the middle third by volatility", "the most volatile third"] as const).forEach((l, i) => out.push(bucket(`vol-${i}`, l, (r) => r.volBand === i)));
  const hi: Array<[string, string, number, number]> = [["high-0", "within 3% of the 52-week high", 0, 0.03], ["high-1", "3% to 10% below the high", 0.03, 0.1], ["high-2", "10% to 25% below the high", 0.1, 0.25], ["high-3", "25% or more below the high", 0.25, Infinity]];
  for (const [id, l, lo, h] of hi) out.push(bucket(id, l, (r) => r.fromHigh != null && -r.fromHigh >= lo && -r.fromHigh < h));
  const mk: Array<[string, string, (m: Market) => boolean]> = [
    ["spy-above", "SPY above its 200-day average", (m) => m.above200], ["spy-below", "SPY below its 200-day average", (m) => !m.above200],
    ["spy-up", "SPY up over 63 sessions", (m) => m.up63], ["spy-down", "SPY down over 63 sessions", (m) => !m.up63],
    ["spy-calm", "SPY volatility under 20% a year", (m) => !m.vol20], ["spy-wild", "SPY volatility 20% a year or more", (m) => m.vol20]];
  for (const [id, l, when] of mk) out.push({ ...bucket(id, l, any), when });
  out.push({ id: "strong", group: "bucket", label: "strong BUYs, against any stock", a: (r) => r.buy && r.strong, b: any });
  out.push({ id: "weak", group: "bucket", label: "the other BUYs, against any stock", a: (r) => r.buy && !r.strong, b: any });
  (["likely laggards", "neither end of the 120-session chance", "the top fifth of the 120-session chance"] as const).forEach((l, i) => out.push(bucket(`lag-${i}`, l, (r) => r.lag === i)));
  for (const s of sectors) out.push(bucket(`sector-${s}`, s, (r) => r.sector === s));
  CONDITION_NAMES.forEach((l, k) => {
    out.push({ id: `adds-${k}`, group: "condition", label: `${l}: added to the other four`, a: (r) => r.buy, b: (r) => !r.c[k] && r.c.every((x, j) => j === k || x) });
    out.push({ id: `alone-${k}`, group: "condition", label: `${l}: on its own`, a: (r) => r.c[k], b: (r) => !r.c[k] });
  });
  return out;
}

export type Period = { from: string; to: string };
export type CellStat = { dates: number; names: number; gap: number | null; t: number | null; p: number | null; net: number | null; hit: number | null; baseHit: number | null };

const r6 = (x: number | null | undefined): number | null => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
/** Newey-West lag for h-session windows on dates 5 sessions apart. */
export const lagFor = (h: number): number => Math.max(1, Math.ceil(h / 5) - 1);
export const twoSided = (t: number | null): number | null => (t == null ? null : Math.min(1, 2 * pUpper(Math.abs(t))));

/** One cell in one period at one horizon. Hit: beat SPY after costs; base hit weighted by side A's names per date. */
export function cellStat(dates: readonly DateRows[], cell: Cell, h: number, per: Period, minSide: number = B1.minSide): CellStat {
  const gaps: number[] = [], nets: number[] = [];
  let names = 0, hits = 0, based = 0;
  for (const d of dates) {
    if (d.day < per.from || d.day > per.to || (cell.when && !cell.when(d.market))) continue;
    let an = 0, as = 0, ah = 0, bn = 0, bs = 0, bh = 0;
    for (const r of d.rows) {
      const v = r.net[h];
      if (!Number.isFinite(v)) continue;
      if (cell.a(r)) { an++; as += v; if (v > 0) ah++; }
      if (cell.b(r)) { bn++; bs += v; if (v > 0) bh++; }
    }
    if (an < minSide || bn < minSide) continue;
    gaps.push(as / an - bs / bn); nets.push(as / an);
    names += an; hits += ah; based += (bh / bn) * an;
  }
  const g = nw6(gaps, lagFor(h));
  return { dates: gaps.length, names, gap: r6(g.mean), t: r6(g.t), p: twoSided(g.t), net: r6(nw6(nets, lagFor(h)).mean), hit: names ? r6(hits / names) : null, baseHit: names ? r6(based / names) : null };
}

export type CellVerdict = "helps" | "hurts" | "no evidence" | "too few";
export function cellVerdict(group: Cell["group"], d: CellStat, c: CellStat, c1: CellStat, c2: CellStat, bh: number | null, minDates: number = B1.minDates): CellVerdict {
  if (d.dates < minDates || c.dates < minDates) return "too few";
  const side = (s: 1 | -1) =>
    s * (d.gap ?? 0) > 0 && s * (d.t ?? 0) >= B1.tMin && s * (c.gap ?? 0) > 0 && s * (c.t ?? 0) >= B1.tMin &&
    s * (c1.gap ?? 0) > 0 && s * (c2.gap ?? 0) > 0 && bh != null && bh <= B1.alpha;
  if (side(1) && (group === "condition" || (c.net ?? 0) > 0)) return "helps";
  return side(-1) ? "hurts" : "no evidence";
}

/** This round's adjusted p values beside every other cell of the register. */
export function adjusted(others: readonly number[], mine: ReadonlyArray<number | null>): { m: number; adj: number[] } {
  const all = [...others, ...mine.map((p) => (p != null && Number.isFinite(p) ? p : 1))];
  return { m: all.length, adj: bh6(all).slice(others.length) };
}

// ------------------------------------------------------------------ the stricter BUY
export const SWITCHES = ["STRONG", "CALM", "MARKET", "HIGH"] as const;
export type Switch = (typeof SWITCHES)[number];
export type Candidate = { id: string; on: readonly Switch[] };
export const CANDIDATES: readonly Candidate[] = Array.from({ length: 16 }, (_, k) => {
  const on = SWITCHES.filter((_, b) => (k >> b) & 1);
  return { id: on.length ? on.join("+") : "BASE", on };
}).sort((a, b) => a.on.length - b.on.length);

export const tradableRow = (r: Pick<Row, "close" | "dv">): boolean => r.close >= B1.liquid.close && r.dv >= B1.liquid.dv;
export function meets(r: Row, m: Market, on: readonly Switch[]): boolean {
  if (!r.buy || !tradableRow(r) || r.lag == null || r.lag === 0) return false;
  return on.every((s) => (s === "STRONG" ? r.strong : s === "CALM" ? r.vol <= B1.calmVol : s === "MARKET" ? m.above200 : r.fromHigh != null && r.fromHigh >= -B1.nearHigh));
}

export type StrictStat = { dates: number; noCall: number; names: number; perDay: { mean: number | null; median: number | null; none: number | null }; spy: { mean: number | null; t: number | null; p: number | null }; any: { mean: number | null; t: number | null; p: number | null }; hit: number | null; baseHit: number | null };
/** One rule in one period: against SPY after costs, and against any equally tradable stock on the same dates. */
export function strictStat(dates: readonly DateRows[], is: (r: Row, m: Market) => boolean, h: number, per: Period): StrictStat {
  const net: number[] = [], gap: number[] = [], per1: number[] = [];
  let names = 0, hits = 0, based = 0;
  for (const d of dates) {
    if (d.day < per.from || d.day > per.to) continue;
    let an = 0, as = 0, ah = 0, bn = 0, bs = 0, bh = 0;
    for (const r of d.rows) {
      const v = r.net[h];
      if (!Number.isFinite(v) || r.lag == null || !tradableRow(r)) continue;
      bn++; bs += v; if (v > 0) bh++;
      if (is(r, d.market)) { an++; as += v; if (v > 0) ah++; }
    }
    if (!bn) continue;
    per1.push(an);
    if (!an) continue;
    net.push(as / an); gap.push(as / an - bs / bn);
    names += an; hits += ah; based += (bh / bn) * an;
  }
  const a = nw6(net, lagFor(h)), b = nw6(gap, lagFor(h)), s = [...per1].sort((x, y) => x - y);
  const one = (t: number | null) => (t == null ? null : pUpper(t));
  return {
    dates: net.length, noCall: per1.length - net.length, names,
    perDay: { mean: per1.length ? r6(names / per1.length) : null, median: s.length ? s[s.length >> 1] : null, none: per1.length ? r6(1 - net.length / per1.length) : null },
    spy: { mean: r6(a.mean), t: r6(a.t), p: one(a.t) }, any: { mean: r6(b.mean), t: r6(b.t), p: one(b.t) },
    hit: names ? r6(hits / names) : null, baseHit: names ? r6(based / names) : null,
  };
}

/** The registered choice: the highest smaller t on the discovery period; ties to fewer switches, then list order. */
export function chooseStrict(rows: ReadonlyArray<{ c: Candidate; s: StrictStat }>, minDates: number = B1.strictMinDiscovery): Candidate | null {
  let best: { c: Candidate; v: number } | null = null;
  for (const { c, s } of rows) {
    if (s.dates < minDates || s.spy.t == null || s.any.t == null) continue;
    const v = Math.min(s.spy.t, s.any.t);
    if (!best || v > best.v + 1e-12 || (Math.abs(v - best.v) <= 1e-12 && c.on.length < best.c.on.length)) best = { c, v };
  }
  return best?.c ?? null;
}

export function strictVerdict(c: StrictStat, c1: StrictStat, c2: StrictStat, bh: number | null, placebo: number | null, minDates: number = B1.strictMinConfirm): { verdict: "passed" | "did not pass" | "too few to tell" | "void"; why: string } {
  if (c.dates < minDates) return { verdict: "too few to tell", why: `${c.dates} dates with a name, ${minDates} needed` };
  if (placebo != null && placebo >= B1.placeboVoid && (c.spy.mean ?? 0) > 0 && (c.spy.t ?? 0) >= B1.tMin && (c.any.t ?? 0) >= B1.tMin) return { verdict: "void", why: "random tradable stocks did as well" };
  const no: string[] = [];
  if (!((c.spy.mean ?? 0) > 0 && (c.spy.t ?? 0) >= B1.tMin)) no.push("not clear of SPY after costs");
  if (!((c.any.mean ?? 0) > 0 && (c.any.t ?? 0) >= B1.tMin)) no.push("not clear of any equally tradable stock");
  if (!((c1.any.mean ?? 0) > 0 && (c2.any.mean ?? 0) > 0)) no.push("ahead of any stock in only one half, or neither");
  if (!(bh != null && bh <= B1.alpha)) no.push("not clear of chance over the whole register");
  return no.length ? { verdict: "did not pass", why: no.join("; ") } : { verdict: "passed", why: "ahead of SPY and of any equally tradable stock after costs" };
}

/** Share of seeded draws of as many equally tradable names per date whose mean net reaches the rule's. */
export function strictPlacebo(dates: readonly DateRows[], is: (r: Row, m: Market) => boolean, h: number, per: Period, paths: number = B1.placeboPaths): number | null {
  const sets: Array<{ n: number; pool: number[] }> = [];
  const real: number[] = [];
  for (const d of dates) {
    if (d.day < per.from || d.day > per.to) continue;
    const pool: number[] = [];
    let n = 0, s = 0;
    for (const r of d.rows) {
      const v = r.net[h];
      if (!Number.isFinite(v) || r.lag == null || !tradableRow(r)) continue;
      pool.push(v);
      if (is(r, d.market)) { n++; s += v; }
    }
    if (n) { sets.push({ n, pool }); real.push(s / n); }
  }
  if (!real.length) return null;
  const target = real.reduce((a, b) => a + b, 0) / real.length;
  const R = mulberry(B1.placeboSeed);
  let reach = 0;
  for (let p = 0; p < paths; p++) {
    let tot = 0;
    for (const { n, pool } of sets) {
      let s = 0;
      for (let i = 0; i < n; i++) { const j = i + Math.floor(R() * (pool.length - i)); [pool[i], pool[j]] = [pool[j], pool[i]]; s += pool[i]; }
      tot += s / n;
    }
    if (tot / sets.length >= target) reach++;
  }
  return reach / paths;
}

// ------------------------------------------------------------------ the attack on the formula
export type Check = { id: string; value: number | null; mean: number | null; broke: boolean; note: string };
export const weakStat = (x: { mean: number | null; t: number | null }): boolean => !(x.mean != null && x.mean > 0 && x.t != null && x.t >= B1.tMin);

/** The share of failed companies losing `loss` that would bring a mean to zero. */
export const breakEvenShare = (mean: number | null, loss = 0.6): number | null => (mean == null || mean <= 0 ? null : mean / (mean + loss));
