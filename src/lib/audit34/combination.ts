// audit34, the first program: the two readings kept beside the outside view's history (2026-12-12-bet-outside-view-history).
//   2026-12-22-outside3-combination               one figure from the outside view and the base rate, against the price
//   2026-12-22-outside2-view-history-age-split    V1 of the history told apart by the age of its newest source
// Written from the entries' words, with the pieces the entries name (ladder.ts, view-grade.ts, bet-value.ts). combination-b.ts
// was written apart from it and the two must agree before anything is kept. Pure: no store, no clock.
//
// Where the words left a choice (written before any figure could be seen; research/audit34/audit.md, section 1):
//   halves      the median day of ALL of the history's V1 events; the days up to and with it are the earlier half
//   best rung   a tie goes to the outside view
//   no earlier half with both figures: no weight, so nothing is scored and every p is 1
//   fee         Polymarket: the dearer of the rate stored with the mark and the 5% used where none is stored
//   family      a bet with no stored category gets a base rate from its series only
import { bhAdjust, clustered, rateOf, buildBaseRates, registerFamily, upperTail, type BaseRates, type LadderMark } from "../outside1/ladder.ts";
import { viewUnits, type GradeMark, type GradeResult } from "../bet-outside/view-grade.ts";
import type { CrowdRow, RefRow } from "../bet-outside/view-history.ts";
import { feePerShare } from "../bet-value.ts";
import { outside2Ps, type FamilyInputs } from "../outside3/family.ts";

export const COMBINATION_ID = "2026-12-22-outside3-combination";
export const AGE_SPLIT_ID = "2026-12-22-outside2-view-history-age-split";
export const BARS = Object.freeze({ units: 300, events: 50, trades: 150, tradeEvents: 30, margin: 0.001, q: 0.05 });
export const AGE_GROUPS = ["at most 6 hours", "over 6 to 72 hours", "over 72 hours", "age not stored"] as const;
export type AgeGroup = (typeof AGE_GROUPS)[number];

export type Inputs = {
  marks: readonly GradeMark[];
  refs: readonly RefRow[];
  crowds: readonly CrowdRow[];
  results: ReadonlyMap<string, GradeResult>;
  /** Every settled bet at its last mark a day or more before its close (bet-value.server.ts RECORD_SQL). */
  settled: readonly LadderMark[];
  /** "venue|id" -> the exchange's category. */
  categories: ReadonlyMap<string, string>;
  marksBy: string;
  settledBy: string;
};
export type Unit = { event: string; day: string; venue: string; market: number; bid: number; ask: number; feeRate: number | null; a: number; c: number | null; age: AgeGroup; y: 0 | 1 };

export const ageGroup = (h: number | null): AgeGroup => (h == null ? "age not stored" : h <= 6 ? "at most 6 hours" : h <= 72 ? "over 6 to 72 hours" : "over 72 hours");

/** Hours from the newest same-question source to the time its own row was written; null when no source says its time. */
function newestAge(m: GradeMark, x: Inputs, rowsOf: Map<string, Array<{ source: string; at: string; asOf: string }>>): number | null {
  const names = new Set(m.sources.map((s) => s.source));
  let best: { asOf: number; hours: number } | null = null;
  for (const r of rowsOf.get(`${m.venue}|${m.outcomeId}|${m.day}`) ?? []) {
    const asOf = Date.parse(r.asOf), at = Date.parse(r.at);
    if (!names.has(r.source) || !Number.isFinite(asOf) || !Number.isFinite(at)) continue;
    const hours = Math.max(0, (at - asOf) / 3600_000);
    if (!best || asOf > best.asOf || (asOf === best.asOf && hours > best.hours)) best = { asOf, hours };
  }
  return best ? best.hours : null;
}

/** One unit per event of the history's V1, with the base rate from bets that closed before the mark's UTC day. */
export function unitsOf(x: Inputs): Unit[] {
  const { brier, outcome } = viewUnits(x.marks, x.results, { version: 1, marksBy: x.marksBy, settledBy: x.settledBy });
  const rowsOf = new Map<string, Array<{ source: string; at: string; asOf: string }>>();
  const put = (k: string, r: { source: string; at: string; asOf: string }) => {
    const l = rowsOf.get(k);
    if (l) l.push(r);
    else rowsOf.set(k, [r]);
  };
  for (const r of x.refs) put(`${r.venue}|${r.id}|${r.day}`, { source: r.family, at: r.at, asOf: r.sourceAsOf });
  for (const r of x.crowds) put(`${r.venue}|${r.id}|${r.day}`, { source: r.source, at: r.at, asOf: r.sourceAsOf });
  const tables = new Map<string, BaseRates>();
  const tableOn = (day: string) => {
    let t = tables.get(day);
    if (!t) {
      const cut = Date.parse(`${day}T00:00:00Z`);
      tables.set(day, (t = buildBaseRates(x.settled.filter((s) => Date.parse(s.closesAt) < cut), `${day}T00:00:00Z`)));
    }
    return t;
  };
  return brier.map((m) => {
    const category = x.categories.get(`${m.venue}|${m.outcomeId}`);
    const r = rateOf(tableOn(m.day), m.venue, m.outcomeId, category ?? "", m.price);
    const c = r && r.chance != null && (category || r.level === "series") ? r.chance : null;
    return { event: `${m.venue}|${m.eventId}`, day: m.day, venue: m.venue, market: m.price!, bid: m.bid!, ask: m.ask!, feeRate: m.feeRate, a: m.chance!, c, age: ageGroup(newestAge(m, x, rowsOf)), y: outcome(m)! };
  });
}

const medianDay = (days: readonly string[]) => [...days].sort()[Math.floor((days.length - 1) / 2)] ?? "";
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const sq = (p: number, y: number) => (p - y) ** 2;
type Both = Unit & { c: number };
const both = (us: readonly Unit[]) => us.filter((u): u is Both => u.c != null);

export type Halves = { splitDay: string; earlier: Unit[]; later: Unit[] };
export function halvesOf(units: readonly Unit[]): Halves {
  const splitDay = medianDay(units.map((u) => u.day));
  return { splitDay, earlier: units.filter((u) => u.day <= splitDay), later: units.filter((u) => u.day > splitDay) };
}

/** Counts only: nothing here depends on how a bet ended except that it has ended. */
export function countsOf(units: readonly Unit[]) {
  const h = halvesOf(units);
  return {
    events: units.length, splitDay: h.splitDay || null, earlier: h.earlier.length, later: h.later.length, earlierWithBoth: both(h.earlier).length, laterWithBoth: both(h.later).length,
    byAge: Object.fromEntries(AGE_GROUPS.map((g) => [g, units.filter((u) => u.age === g).length])) as Record<AgeGroup, number>,
  };
}

export type Weight = { w: number; units: number; brierView: number; brierBase: number; best: "outside view" | "base rate"; splitDay: string };
/** From the earlier half alone. Kept before the later half is scored. */
export function weightOf(units: readonly Unit[]): Weight | null {
  const h = halvesOf(units), us = both(h.earlier);
  if (!us.length) return null;
  const Ba = mean(us.map((u) => sq(u.a, u.y)))!, Bc = mean(us.map((u) => sq(u.c, u.y)))!;
  // A rung that was never wrong at all takes the whole weight; two of them share it.
  const w = Ba === 0 && Bc === 0 ? 0.5 : Ba === 0 ? 1 : Bc === 0 ? 0 : 1 / Ba / (1 / Ba + 1 / Bc);
  return { w, units: us.length, brierView: Ba, brierBase: Bc, best: Ba <= Bc ? "outside view" : "base rate", splitDay: h.splitDay };
}

export type Cell = { id: "C1" | "C2" | "C3"; n: number; events: number; mean: number | null; se: number | null; subHalves: [number | null, number | null]; p: number | null; pMatch: number | null; adjusted: number; adjustedMatch: number | null; verdict: string };
export type Scored = { weight: Weight | null; cells: Cell[]; familySize: number; brier: { market: number; combined: number; best: number } | null; ages: Array<{ group: AgeGroup; events: number; mean: number | null; se: number | null }> };

function raw(xs: ReadonlyArray<{ v: number; q: string; day: string }>) {
  const s = clustered(xs), cut = medianDay(xs.map((x) => x.day));
  const at = (shift: number) => (s.mean != null && s.se != null && s.se > 0 ? upperTail((s.mean + shift) / s.se) : null);
  return { n: s.n, events: s.groups, mean: s.mean, se: s.se, subHalves: [mean(xs.filter((x) => x.day <= cut).map((x) => x.v)), mean(xs.filter((x) => x.day > cut).map((x) => x.v))] as [number | null, number | null], p: at(0), pMatch: at(BARS.margin) };
}

const feeOf = (u: Unit, price: number) => (u.venue === "kalshi" ? feePerShare("kalshi", price, null) : Math.max(feePerShare(u.venue, price, u.feeRate), feePerShare(u.venue, price, null)));
/** What the combined figure's trade returned a share, or null when the gap does not beat the fee and the spread. */
export function tradeOf(u: Unit, combined: number): number | null {
  const feeYes = feeOf(u, u.ask), no = 1 - u.bid, feeNo = feeOf(u, no);
  if (combined - u.ask > feeYes) return u.y - u.ask - feeYes;
  if (u.bid - combined > feeNo) return 1 - u.y - no - feeNo;
  return null;
}

/** Every other p value of the family, as the entry words it: each later entry but this round's counts once at p = 1. */
export function othersOf(x: FamilyInputs): number[] {
  const mine = x.entries.filter((e) => e.family === "outside3-2026-12-22").length;
  const o2 = outside2Ps(x.outside2);
  if (o2.length !== 32) throw new Error(`outside2 p values: ${o2.length}, expected 32`);
  return [...registerFamily(x.m6.m, x.m6.bhSurvivors.length, Math.max(0, x.entries.length - x.m6.registerEntries - mine)), ...x.outside1.flatMap((c) => [c.pMatch ?? 1, c.pBeat ?? 1]), ...o2, ...(x.scored ?? []).map((p) => p ?? 1)];
}

/** The age split: reported, never judged. */
export function agesOf(units: readonly Unit[]): Scored["ages"] {
  return AGE_GROUPS.map((group) => {
    const s = clustered(units.filter((u) => u.age === group).map((u) => ({ v: sq(u.market, u.y) - sq(u.a, u.y), q: u.event })));
    return { group, events: s.n, mean: s.mean, se: s.se };
  });
}

/** The later half, once, with the weight that was kept before. */
export function scoreA(units: readonly Unit[], weight: Weight | null, others: readonly number[]): Scored {
  const later = weight ? both(halvesOf(units).later) : [];
  const mix = (u: Both) => weight!.w * u.a + (1 - weight!.w) * u.c;
  const best = (u: Both) => (weight!.best === "outside view" ? u.a : u.c);
  const c1 = raw(later.map((u) => ({ v: sq(u.market, u.y) - sq(mix(u), u.y), q: u.event, day: u.day })));
  const c2 = raw(later.map((u) => ({ v: sq(best(u), u.y) - sq(mix(u), u.y), q: u.event, day: u.day })));
  const c3 = raw(later.flatMap((u) => { const r = tradeOf(u, mix(u)); return r == null ? [] : [{ v: r, q: u.event, day: u.day }]; }));
  const adj = bhAdjust([...others, c1.pMatch ?? 1, c1.p ?? 1, c2.p ?? 1, c3.p ?? 1]).slice(others.length);
  const enough = (c: typeof c1, n: number, e: number) => c.n >= n && c.events >= e;
  const [m1 = 1, b1 = 1, b2 = 1, b3 = 1] = adj;
  const after = (c: typeof c1) => c.subHalves[1] ?? -1;
  const v1 = !enough(c1, BARS.units, BARS.events) ? "too few to tell" : b1 <= BARS.q && after(c1) > 0 ? "beats the market" : m1 <= BARS.q && after(c1) > -BARS.margin ? "matches the market" : "does not match the market";
  const v2 = !enough(c2, BARS.units, BARS.events) ? "too few to tell" : b2 <= BARS.q && after(c2) > 0 ? "beats the best rung" : "does not beat the best rung";
  const v3 = !enough(c3, BARS.trades, BARS.tradeEvents) ? "too few to tell" : b3 <= BARS.q && (c3.subHalves[0] ?? -1) > 0 && after(c3) > 0 ? "edge found" : "no edge";
  return {
    weight, familySize: others.length + 4,
    cells: [{ id: "C1", ...c1, adjusted: b1, adjustedMatch: m1, verdict: v1 }, { id: "C2", ...c2, pMatch: null, adjusted: b2, adjustedMatch: null, verdict: v2 }, { id: "C3", ...c3, pMatch: null, adjusted: b3, adjustedMatch: null, verdict: v3 }],
    brier: later.length ? { market: mean(later.map((u) => sq(u.market, u.y)))!, combined: mean(later.map((u) => sq(mix(u), u.y)))!, best: mean(later.map((u) => sq(best(u), u.y)))! } : null,
    ages: agesOf(units),
  };
}
