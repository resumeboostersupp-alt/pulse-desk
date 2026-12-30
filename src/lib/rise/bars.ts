// rise1 with src23 part 1 (2026-12-30): THE ONE READER of the stored 15-year Marketstack history. Tests, studies and
// pages that want more than a close ask here, so they all get the same share basis and the same refused days. Pure.
//
// BASIS, stated once:
//   c, o, h, l   on today's share basis: the traded price divided by every later split. Dividends are left in the price
//                (this is not a total return).
//   v            shares on today's basis, so c x v is the dollars that changed hands that day.
//   traded       the close as it stood that day (c times every later split). A price floor ("$5 or more then") needs this one.
// SPLITS. Marketstack's split figures failed their comparison with Yahoo (research/marketstack-accuracy.md), so they are
// never given out as facts. They are used one way only, the way the checked closes use them: the site's registered steps,
// in order (catalysts5/export.server.ts msSeries: splitAdjusted, cleanAdjusted, repairSplits, screenSeries). What those
// steps cannot settle is not guessed: it is named in `doubts`, and a caller leaves out a window that holds one.
// FIELDS. Closes passed their check. Open, high, low and volume each have their own, registered before it was run
// (2026-12-30-rise1-bar-fields-against-yahoo): a field that has not passed comes back null unless the caller names it in
// `unchecked`, which nothing registered may do.
import type { Pack } from "../marketstack.ts";
import { msSeries } from "../catalysts5/export.server.ts";
import { isSession } from "../nyse-calendar.ts";

export const READER_VERSION = 1;
export type Field = "open" | "high" | "low" | "volume";
export type FieldState = "passed" | "failed" | "not checked";
/**
 * The registered check's answer for each field. Changed only from its results. Volume failed on 2026-12-30: 4.58% of
 * days apart (line 5%), but 44 of 300 listings had over a tenth of their days apart (line 30); research/rise/round1.md.
 * Open, high and low passed the same day: 0.30%, 0.23% and 0.22% of about 542,000 days apart (line 2%), no listing over a
 * tenth; research/rise/round3-fields.json.
 */
export const FIELD_CHECK: Readonly<Record<Field, FieldState>> = { open: "passed", high: "passed", low: "passed", volume: "failed" };

/** Why a stored day is not in the series at all. */
export type Refused = { from: string; to: string; sessions: number; why: "not a trading day" | "another listing's prices" | "placeholder close" | "step onto no volume" | "before a change of share basis" };
/** Why a figure of a kept day is empty, or what about a kept day a caller must not lean on. */
export type DoubtKind = "split-size step" | "step without trading" | "hole";
export type Doubt = { day: string; kind: DoubtKind; ratio?: number; sessions?: number };

export const LIMITS = {
  /** A stored split this many sessions either side of a step may be its cause. */
  splitWindow: 2,
  /** A step matches a split's size within 5% (split-repair.ts REPAIR_MATCH), for splits of 1.1 or more. */
  splitMatch: 0.05, splitLeast: 1.1,
  /** A one-day step this big needs trading behind it. */
  step: 1.6, busier: 2, usualDays: 20,
  /** Sessions missing in a row that make a hole. */
  hole: 10,
  /** A high or low further than this from the day's own open and close is a bad print. */
  spike: 3,
} as const;

export type Bars = {
  v: number; symbol: string;
  d: string[]; c: number[]; traded: number[];
  o: Array<number | null>; h: Array<number | null>; l: Array<number | null>; vol: Array<number | null>;
  refused: Refused[]; doubts: Doubt[];
  /** Days a field was there and was not taken, by field: high under the close, low over it, a bad print, no volume. */
  dropped: Record<Field, number>;
  fields: Record<Field, FieldState>;
};
export type Input = { d: string[]; o?: Array<number | null>; h?: Array<number | null>; l?: Array<number | null>; c: number[]; vol: Array<number | null>; sf: number[] };

const dayOf = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
const big = (r: number) => Math.max(r, 1 / r);
const median = (a: number[]) => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** The split factors in force after each day (the product of every later one). */
export function laterSplits(sf: readonly number[]): number[] {
  const out = new Array<number>(sf.length);
  let f = 1;
  for (let i = sf.length - 1; i >= 0; i--) { out[i] = f; if (Number.isFinite(sf[i]) && sf[i] > 0 && sf[i] !== 1) f *= sf[i]; }
  return out;
}

/**
 * What a kept series still leaves open: a step the size of a split stored within two sessions, a big step with no more
 * trading than usual, a hole. `splitDays` are the stored splits (day and factor), also those on days not kept.
 */
export function doubtsOf(d: readonly string[], c: readonly number[], vol: ReadonlyArray<number | null>, splits: ReadonlyArray<{ day: string; factor: number }>, sessionNo: (day: string) => number): Doubt[] {
  const out: Doubt[] = [];
  const real = splits.filter((s) => s.factor > 0 && big(s.factor) >= LIMITS.splitLeast).map((s) => ({ n: sessionNo(s.day), F: big(s.factor) }));
  const nos = d.map(sessionNo);
  for (let i = 1; i < d.length; i++) {
    const gap = nos[i] - nos[i - 1] - 1;
    if (gap >= LIMITS.hole) out.push({ day: d[i], kind: "hole", sessions: gap });
    const r = c[i] / c[i - 1], R = big(r);
    if (R >= LIMITS.splitLeast * (1 - LIMITS.splitMatch) && real.some((s) => Math.abs(s.n - nos[i]) <= LIMITS.splitWindow && Math.abs(R / s.F - 1) <= LIMITS.splitMatch)) out.push({ day: d[i], kind: "split-size step", ratio: r });
    if (R >= LIMITS.step) {
      const before: number[] = [];
      for (let j = i - 1; j >= Math.max(0, i - LIMITS.usualDays); j--) { const x = vol[j]; if (x != null && x > 0) before.push(x * c[j]); }
      const now = vol[i];
      if (now == null || !(now > 0) || !before.length || now * c[i] < LIMITS.busier * median(before)) out.push({ day: d[i], kind: "step without trading", ratio: r });
    }
  }
  return out;
}

const sessionMemo = new Map<string, boolean>();
/** Days the exchange was shut that no yearly rule gives: Hurricane Sandy, and two days of mourning. */
const SHUT: ReadonlySet<string> = new Set(["2012-10-29", "2012-10-30", "2018-12-05", "2025-01-09"]);
const trading = (day: string) => { let x = sessionMemo.get(day); if (x === undefined) { x = isSession(day) && !SHUT.has(day); sessionMemo.set(day, x); } return x; };
/** Trading days counted from the first of 2005: the difference of two is the sessions between them. */
let numbers: Map<string, number> | null = null;
export function sessionNumber(day: string): number {
  if (!numbers) {
    numbers = new Map();
    let n = 0;
    for (let t = Date.UTC(2005, 0, 1); t < Date.UTC(2041, 0, 1); t += 86_400_000) { const s = new Date(t).toISOString().slice(0, 10); if (trading(s)) n++; numbers.set(s, n); }
  }
  return numbers.get(day) ?? Number.NaN;
}

/** One stored history as every user should read it. `unchecked`: fields wanted although their check has not passed. */
export function checkedBars(symbol: string, p: Input, unchecked: readonly Field[] = []): Bars {
  // Weekend and holiday rows go first: they would be read as a session by every step after.
  const ok = p.d.map((day, i) => p.c[i] > 0 && trading(day.slice(0, 10)) ? i : -1).filter((i) => i >= 0);
  const q = { d: ok.map((i) => p.d[i].slice(0, 10)), c: ok.map((i) => Number(p.c[i])), vol: ok.map((i) => p.vol[i] ?? null), sf: ok.map((i) => Number(p.sf[i]) || 1) };
  // A split dated on a day that is no session moves to the next one kept, so it is not lost with its row.
  const at = new Map(ok.map((i, k) => [i, k]));
  p.d.forEach((_, i) => { const f = Number(p.sf[i]); if (at.has(i) || !(f > 0) || f === 1) return; const k = ok.findIndex((x) => x > i); if (k >= 0) q.sf[k] *= f; });
  const s = msSeries(q);
  const idx = new Map(q.d.map((d, i) => [d, i]));
  const later = laterSplits(q.sf);
  const out: Bars = { v: READER_VERSION, symbol, d: [], c: [], traded: [], o: [], h: [], l: [], vol: [], refused: [], doubts: [], dropped: { open: 0, high: 0, low: 0, volume: 0 }, fields: { ...FIELD_CHECK } };
  const give = (f: Field) => FIELD_CHECK[f] === "passed" || unchecked.includes(f);
  const kept = new Set<number>();
  s.d.forEach((n, j) => {
    const day = dayOf(n), i = idx.get(day) as number, src = ok[i], c = s.c[j], k = c / q.c[i];
    kept.add(i);
    const num = (a: Array<number | null> | undefined) => { const x = a?.[src]; return x != null && x > 0 ? x * k : null; };
    let o = num(p.o), h = num(p.h), l = num(p.l), v = s.v?.[j] ?? null;
    if (v != null && !(v > 0)) { v = null; out.dropped.volume++; }
    const slack = 1 + 1e-4;
    // The day's high cannot be under its close, nor its low over it; a print three times away from the close and the
    // close before is no price. Such a figure is left empty, never moved to fit.
    const near = (x: number) => { const a = big(x / c), b = j > 0 ? big(x / s.c[j - 1]) : a; return Math.min(a, b) < LIMITS.spike; };
    if (h != null && (h * slack < c || !near(h))) { h = null; out.dropped.high++; }
    if (l != null && (l > c * slack || !near(l))) { l = null; out.dropped.low++; }
    if (o != null && (!near(o) || (h != null && o > h * slack) || (l != null && o * slack < l))) { o = null; out.dropped.open++; }
    out.d.push(day); out.c.push(c); out.traded.push(Number((c * later[i]).toPrecision(7)));
    out.o.push(give("open") ? o : null); out.h.push(give("high") ? h : null); out.l.push(give("low") ? l : null); out.vol.push(give("volume") ? v : null);
  });
  // Refused days, each run with its reason.
  const cut = (s.sc ?? []).filter((x) => x.kind === "share-basis step").map((x) => x.day).sort().at(-1) ?? null;
  const why = (day: string): Refused["why"] => {
    const hit = (s.sc ?? []).find((x) => (x.kind === "placeholder close" || x.kind === "step onto no volume") && x.day <= day && day <= x.until);
    return hit ? (hit.kind as Refused["why"]) : cut && day < cut ? "before a change of share basis" : "another listing's prices";
  };
  const add = (day: string, w: Refused["why"], joined: boolean) => { const last = out.refused.at(-1); if (joined && last && last.why === w) { last.to = day; last.sessions++; } else out.refused.push({ from: day, to: day, sessions: 1, why: w }); };
  let before = -2;
  q.d.forEach((day, i) => { if (kept.has(i)) return; add(day, why(day), before === i - 1); before = i; });
  p.d.forEach((day, i) => { if (!at.has(i)) out.refused.push({ from: day.slice(0, 10), to: day.slice(0, 10), sessions: 1, why: p.c[i] > 0 ? "not a trading day" : "placeholder close" }); });
  out.refused.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  out.doubts = doubtsOf(out.d, out.c, s.v ?? out.d.map(() => null), q.sf.map((f, i) => ({ day: q.d[i], factor: f })).filter((x) => x.factor !== 1), sessionNumber);
  return out;
}
export const fromPack = (p: Pack, unchecked: readonly Field[] = []): Bars => checkedBars(p.symbol, p, unchecked);

/**
 * The same reader for a series of the live export (body version 4), which went through msSeries already and carries no
 * open, high or low: closes, traded closes, volume and doubts. `sf` is the stored factor of each kept day.
 */
export function fromExport(x: { s: string; d: number[]; c: number[]; v: Array<number | null> | null; sf: number[] | null }): Pick<Bars, "symbol" | "d" | "c" | "traded" | "vol" | "doubts"> {
  const keep = x.d.map((n, i) => ({ day: dayOf(n), i })).filter((r) => trading(r.day));
  const sf = x.sf ?? x.d.map(() => 1), later = laterSplits(sf);
  const d = keep.map((r) => r.day), c = keep.map((r) => x.c[r.i]), vol = keep.map((r) => { const v = x.v?.[r.i]; return v != null && v > 0 ? v : null; });
  const splits = x.d.map((n, i) => ({ day: dayOf(n), factor: sf[i] })).filter((s) => s.factor !== 1);
  return { symbol: x.s, d, c, traded: keep.map((r) => Number((x.c[r.i] * later[r.i]).toPrecision(7))), vol, doubts: doubtsOf(d, c, vol, splits, sessionNumber) };
}

/** May this window be used? Null, or the first doubt inside it or within two sessions of either end. */
export function windowDoubt(b: Pick<Bars, "doubts">, from: string, to: string): DoubtKind | null {
  const a = sessionNumber(from) - LIMITS.splitWindow, z = sessionNumber(to) + LIMITS.splitWindow;
  for (const x of b.doubts) {
    const n = sessionNumber(x.day);
    if (n >= a && n <= z) return x.kind;
  }
  return null;
}
