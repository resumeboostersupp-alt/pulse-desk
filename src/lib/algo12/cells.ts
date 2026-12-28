// algo12: the arithmetic of the judges due 2027-03-01 to 04-07, pure. Each function is one frozen register entry's own test;
// how its words are read is written in research/algo12/audit.md section 1. Rows in, a cell out: no database, no clock.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { studentUpper } from "../algo1/scan.ts";
import { bhOfFirst } from "../algo7/looks.ts";
import { dayRead, onceCell, rd, type DayValue, type OnceCell } from "../algo11/cells.ts";
import { legFee } from "../bets-strategy.ts";
import { clustered } from "../bp2/scoreboard.ts";
import { rangeBounds, sdayChance } from "../bp4/settlement-day.ts";
import { normCdf } from "../bp7/sequential.ts";
import { mulberry32 } from "../breakout-stats.ts";
import { rangeChances } from "../weather-forward.ts";

type Num = number | null;
const mean = (xs: readonly number[]): Num => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export const hold = (p: number) => Math.min(0.99, Math.max(0.01, p));
export const logLoss = (p: number, y: 0 | 1) => -Math.log(y ? hold(p) : 1 - hold(p));
/** Mean, t by day and counts of a reading that carries no verdict. */
export const brief = (xs: readonly DayValue[]) => { const c = dayRead(xs); return { units: c.rows, days: c.days, mean: rd(c.mean), t: rd(c.t, 3) }; };
/** One plain word as an entry's own verdict. */
export const word = (cell: OnceCell, verdict: string): OnceCell => ({ ...cell, own: { verdict } });

/** Items of one date dealt so that none keeps its own; null when fewer than two. */
export function derange(n: number, rnd: () => number): number[] | null {
  if (n < 2) return null;
  for (;;) {
    const p = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
    if (p.every((x, i) => x !== i)) return p;
  }
}
export const PLACEBO = { draws: 200, share: 0.07, t: 2 } as const;
export type Placebo = { dates: number; draws: number; share: Array<Num>; above: Array<Num>; void: boolean };
/** Share of draws, in each half of the dates, whose t is beyond 2 on either side; void when either half's is above 7%. */
export function placebo(dates: ReadonlyArray<{ day: string; n: number }>, valueOf: (date: number, order: readonly number[]) => number[], seed: number): Placebo {
  const use = dates.map((d, i) => ({ ...d, i })).filter((d) => d.n >= 2).sort((a, b) => (a.day < b.day ? -1 : 1));
  const cut = Math.floor(use.length / 2), parts = [use.slice(0, cut), use.slice(cut)], rnd = mulberry32(seed), beyond = [0, 0], above = [0, 0];
  if (cut < 2) return { dates: use.length, draws: 0, share: [null, null], above: [null, null], void: false };
  for (let k = 0; k < PLACEBO.draws; k++) parts.forEach((part, h) => {
    const t = clustered(new Map(part.map((d) => [d.day, valueOf(d.i, derange(d.n, rnd)!)])))?.t ?? null;
    if (t != null && Math.abs(t) > PLACEBO.t) { beyond[h]++; if (t > 0) above[h]++; }
  });
  const share = beyond.map((x) => x / PLACEBO.draws);
  return { dates: use.length, draws: PLACEBO.draws, share, above: above.map((x) => x / PLACEBO.draws), void: share.some((s) => s > PLACEBO.share) };
}
const byDate = <T extends { day: string }>(units: readonly T[]) => { const m = new Map<string, T[]>(); for (const u of units) m.set(u.day, [...(m.get(u.day) ?? []), u]); return [...m].sort(([a], [b]) => (a < b ? -1 : 1)); };

// ---------------------------------------------------------------- 03-01: the settlement day (bp4)
type Strike = { type: string | null; floor: number | null; cap: number | null };
export type SdayRange = { ticker: string; said: number; ref: number; crowd: Num; loose: boolean; strike: Strike; y: 0 | 1 | null };
export type SdayUnit = { station: string; day: string; hour: number; obsHigh: number; centre: number; spread: number; ranges: SdayRange[] };
const labelled = (u: SdayUnit) => u.ranges.length > 0 && u.ranges.every((r) => r.y != null);
/** A station-day counts when every written range has its answer and exactly one is yes. */
export const sdayWhole = (u: SdayUnit) => labelled(u) && u.ranges.filter((r) => r.y === 1).length === 1;
const sdayGain = (u: SdayUnit, said: (r: SdayRange) => number) => u.ranges.reduce((a, r) => a + logLoss(r.ref, r.y!) - logLoss(said(r), r.y!), 0);
const SDAY = { rows: 200, days: 30, t: 2, seed: 20261226 } as const;
export function sdayCell(all: readonly SdayUnit[]): { cell: OnceCell; placebo: Placebo } {
  const units = all.filter((u) => u.hour === 13 && sdayWhole(u));
  const cell = onceCell(units.map((u) => ({ day: u.day, d: sdayGain(u, (r) => r.said) })), SDAY);
  const dates = byDate(units);
  const swapped = placebo(dates.map(([day, us]) => ({ day, n: us.length })), (i, order) => dates[i][1].map((u, k) => sdayGain(u, (r) => sdayChance(r.strike, dates[i][1][order[k]].obsHigh, u.centre, u.spread) ?? r.said)), SDAY.seed);
  return { cell: cell.enough && swapped.void ? word(cell, "VOID") : cell, placebo: swapped };
}
export function sdayAlso(all: readonly SdayUnit[], swapped: Placebo) {
  const whole = all.filter(sdayWhole), main = whole.filter((u) => u.hour === 13);
  const read = (us: readonly SdayUnit[]) => {
    const priced = us.map((u) => ({ ...u, ranges: u.ranges.filter((r) => !r.loose && r.crowd != null) })).filter((u) => u.ranges.length);
    return {
      againstTheCard: brief(us.map((u) => ({ day: u.day, d: sdayGain(u, (r) => r.said) }))),
      againstThePrice: brief(priced.map((u) => ({ day: u.day, d: u.ranges.reduce((a, r) => a + logLoss(r.crowd!, r.y!) - logLoss(r.said, r.y!), 0) }))),
      brier: rd(mean(us.flatMap((u) => u.ranges.map((r) => (r.said - r.y!) ** 2)))), cardBrier: rd(mean(us.flatMap((u) => u.ranges.map((r) => (r.ref - r.y!) ** 2)))),
    };
  };
  const inside = (u: SdayUnit) => { const b = rangeBounds(u.ranges.find((r) => r.y === 1)!.strike); return b != null && u.obsHigh >= b.lo && u.obsHigh < b.hi; };
  return {
    note: "no verdict but the 13:00 write's; above 0 = the observed high helped", placebo: swapped,
    byHour: Object.fromEntries([13, 14, 15, 16].map((h) => [h, read(whole.filter((u) => u.hour === h))])),
    byStation: Object.fromEntries([...new Set(main.map((u) => u.station))].sort().map((s) => [s, read(main.filter((u) => u.station === s))])),
    alreadyInSettledRange: rd(mean(main.map((u) => (inside(u) ? 1 : 0))), 3),
    leftOut: { aRangeWithoutItsAnswer: all.filter((u) => u.hour === 13 && !labelled(u)).length, notExactlyOneYes: all.filter((u) => u.hour === 13 && labelled(u) && !sdayWhole(u)).length },
  };
}

// ---------------------------------------------------------------- 03-31: a voice moved by its own recent miss (models2)
export type VoiceRow = { station: string; day: string; kind: string; ranges: Array<{ label: string; lo: number; hi: number }>; center: number; spread: number; pick: string | null; shifted: { chances: number[]; pick: string | null }; settled: string | null; crowdPick: string | null };
const VOICE = { rows: 300, days: 30, t: 2 } as const;
const settledAt = (r: VoiceRow) => r.ranges.findIndex((x) => x.label === r.settled);
const voiceUse = (r: VoiceRow) => settledAt(r) >= 0 && r.shifted.chances.length === r.ranges.length;
const miss = (ps: readonly number[], at: number) => ps.reduce((a, p, i) => a + (p - (i === at ? 1 : 0)) ** 2, 0);
const voiceGain = (r: VoiceRow) => miss(rangeChances(r.ranges, r.center, r.spread), settledAt(r)) - miss(r.shifted.chances, settledAt(r));
export const voiceCell = (rows: readonly VoiceRow[]): OnceCell => onceCell(rows.filter(voiceUse).map((r) => ({ day: r.day, d: voiceGain(r) })), VOICE);
export function voiceAlso(rows: readonly VoiceRow[]) {
  const use = rows.filter(voiceUse), hits = use.filter((r) => r.crowdPick != null);
  const read = (xs: readonly VoiceRow[]) => brief(xs.map((r) => ({ day: r.day, d: voiceGain(r) })));
  const share = (of: (r: VoiceRow) => string | null) => rd(mean(hits.map((r) => (of(r) === r.settled ? 1 : 0))), 3);
  return {
    note: "no verdict; above 0 = the moved voice missed by less",
    hitsOnTheSameDays: { days: hits.length, shifted: share((r) => r.shifted.pick), unshifted: share((r) => r.pick), crowd: share((r) => r.crowdPick) },
    logLossSaved: brief(use.map((r) => ({ day: r.day, d: logLoss(rangeChances(r.ranges, r.center, r.spread)[settledAt(r)], 1) - logLoss(r.shifted.chances[settledAt(r)], 1) }))),
    byStation: Object.fromEntries([...new Set(use.map((r) => r.station))].sort().map((s) => [s, read(use.filter((r) => r.station === s))])),
    lowsApart: { highs: read(use.filter((r) => r.kind !== "low")), lows: read(use.filter((r) => r.kind === "low")) },
    leftOut: rows.length - use.length,
  };
}

// ---------------------------------------------------------------- 03-31: does the lean match the next move (media5)
export type LeanRow = { day: string; lean: 1 | -1 | 0; /** the same at a bar of 40 */ lean40?: 1 | -1 | 0; move: Num; price?: number; venue?: string; feeRate?: Num };
export const LEAN = { days: 60, rows: 500, over: 0.03, p: 0.01, q: 0.1 } as const;
const chooseUp = (n: number, k: number) => { // P(at least k of n) at one half
  let term = 0.5 ** n, sum = 0;
  for (let i = 0; i <= n; i++) { if (i >= k) sum += term; term = (term * (n - i)) / (i + 1); }
  return Math.min(1, sum);
};
const binomialUpper = (ps: readonly number[], hits: number) => { // rows each with its own chance: the exact tail, or the normal curve over many rows
  if (ps.length > 1000) { const m = ps.reduce((a, b) => a + b, 0), v = ps.reduce((a, p) => a + p * (1 - p), 0); return v > 0 ? 1 - normCdf((hits - 0.5 - m) / Math.sqrt(v)) : 1; }
  let at = [1];
  for (const p of ps) { const next = new Array<number>(at.length + 1).fill(0); at.forEach((q, i) => { next[i] += q * (1 - p); next[i + 1] += q * p; }); at = next; }
  return Math.min(1, at.slice(hits).reduce((a, b) => a + b, 0));
};
export function leanRead(all: readonly LeanRow[], leanOf: (r: LeanRow) => number = (r) => r.lean) {
  const moved = all.filter((r) => r.move != null && r.move !== 0), up = mean(moved.map((r) => (r.move! > 0 ? 1 : 0)));
  const said = moved.filter((r) => leanOf(r) !== 0), chance = (r: LeanRow) => (leanOf(r) > 0 ? up! : 1 - up!), hit = (r: LeanRow) => (Math.sign(r.move!) === leanOf(r) ? 1 : 0);
  const days = byDate(said), more = days.map(([, rs]) => Math.sign(rd(mean(rs.map(hit))! - mean(rs.map(chance))!, 12)!));
  const wins = more.filter((x) => x > 0).length, draws = more.filter((x) => x !== 0).length, hits = said.reduce((a, r) => a + hit(r), 0);
  return { allRows: moved.length, baseUp: rd(up), rows: said.length, days: days.length, hitRate: said.length ? hits / said.length : null, expected: mean(said.map(chance)), p: draws ? chooseUp(draws, wins) : null, pOverRows: said.length ? binomialUpper(said.map(chance), hits) : null, values: said.map((r) => ({ day: r.day, d: hit(r) - chance(r) })) };
}
export type LeanCells = Record<string, readonly LeanRow[]>;
/** The six cells, each with its own word: its own bar, and Benjamini-Hochberg over the six (a cell not scored counts as 1). */
export function leanCell(cells: LeanCells): { cell: OnceCell; read: Record<string, unknown> } {
  const names = Object.keys(cells), reads = names.map((n) => leanRead(cells[n]));
  const enough = reads.map((r) => r.days >= LEAN.days && r.rows >= LEAN.rows), ps = reads.map((r, i) => (enough[i] && r.p != null ? r.p : 1));
  const adjusted = ps.map((p, i) => bhOfFirst([p, ...ps.filter((_, j) => j !== i)]));
  const own = Object.fromEntries(names.map((n, i) => {
    const r = reads[i];
    return [n, !enough[i] ? "TOO FEW TO TELL" : r.hitRate! >= r.expected! + LEAN.over - 1e-12 && r.p != null && r.p <= LEAN.p && adjusted[i] <= LEAN.q ? "PASSES" : "DID NOT PASS"];
  }));
  const all = dayRead(reads.flatMap((r) => r.values));
  const cell: OnceCell = { rows: all.rows, dueDays: all.days, meanD: rd(all.mean, 6), t: rd(all.t, 3), z: null, halves: all.halves.map((h) => rd(h, 6)), p: null, enough: enough.some(Boolean), barsOk: Object.values(own).includes("PASSES"), own };
  const plain = (r: ReturnType<typeof leanRead>) => ({ allRows: r.allRows, baseUp: r.baseUp, rows: r.rows, days: r.days, hitRate: rd(r.hitRate, 4), expected: rd(r.expected, 4), p: r.p, pOverRows: r.pOverRows });
  return {
    cell,
    read: Object.fromEntries(names.map((n, i) => {
      const bets = cells[n].filter((r) => r.lean !== 0 && r.move != null && r.move !== 0 && r.price != null && r.venue != null);
      return [n, { ...plain(reads[i]), adjustedP: adjusted[i], ...(cells[n].some((r) => r.lean40 != null) ? { atForty: plain(leanRead(cells[n], (r) => r.lean40 ?? 0)) } : {}), ...(bets.length ? { moveAfterFee: brief(bets.map((r) => ({ day: r.day, d: r.lean * r.move! - legFee(r.venue!, r.lean > 0 ? r.price! : 1 - r.price!, r.feeRate, 1) }))) } : {}) }];
    })),
  };
}
/** The last day before a stop: `gap` or more expected days in a row without a record. Null when there was none. */
export function stoppedAfter(have: ReadonlySet<string>, expected: readonly string[], gap: number): { lastBefore: string | null; from: string; days: number } | null {
  let run = 0, last: string | null = null;
  for (const d of expected) {
    if (have.has(d)) { run = 0; last = d; continue; }
    if (++run >= gap) { const i = expected.indexOf(d); return { lastBefore: last, from: expected[i - run + 1], days: run }; }
  }
  return null;
}

// ---------------------------------------------------------------- 03-31: a further forecast blended in (sources4)
export type ExtraDay = { station: string; day: string; corrected: number; provider: number; high: number };
export const EXTRA = { weight: 0.25, rows: 600, half: 300, t: 2, family: 6, q: 0.1, seed: 20261208 } as const;
const extraGain = (x: ExtraDay, provider = x.provider) => (x.corrected - x.high) ** 2 - ((1 - EXTRA.weight) * x.corrected + EXTRA.weight * provider - x.high) ** 2;
export function extraCell(days: readonly ExtraDay[]): { cell: OnceCell; read: Record<string, unknown> } {
  const dates = byDate(days), cut = Math.floor(dates.length / 2);
  const halves = [dates.slice(0, cut), dates.slice(cut)].map((ds) => ds.flatMap(([, xs]) => xs)).map((xs) => dayRead(xs.map((x) => ({ day: x.day, d: extraGain(x) }))));
  const all = dayRead(days.map((x) => ({ day: x.day, d: extraGain(x) })));
  const enough = halves.every((h) => h.rows >= EXTRA.half);
  const one = all.t == null ? null : studentUpper(Math.abs(all.t), all.days - 1), p = one == null ? null : Math.min(1, 2 * one);
  const level = new Map([...new Set(days.map((x) => x.station))].map((s) => [s, mean(days.filter((x) => x.station === s).map((x) => x.provider))!]));
  const swapped = placebo(dates.map(([day, xs]) => ({ day, n: xs.length })), (i, order) => dates[i][1].map((x, k) => { const other = dates[i][1][order[k]]; return extraGain(x, other.provider - level.get(other.station)! + level.get(x.station)!); }), EXTRA.seed);
  const adjusted = p == null ? null : bhOfFirst([p, ...new Array<number>(EXTRA.family - 1).fill(1)]);
  const own = halves.every((h) => h.mean != null && h.mean > 0 && h.t != null && h.t >= EXTRA.t);
  const cell: OnceCell = { rows: all.rows, dueDays: all.days, meanD: rd(all.mean, 6), t: rd(all.t, 3), z: null, halves: halves.map((h) => rd(h.mean, 6)), p, enough, barsOk: enough && own };
  const said = !enough ? "TOO FEW TO TELL" : swapped.void ? "VOID" : own && adjusted != null && adjusted <= EXTRA.q ? "PASSES" : "DID NOT PASS";
  return { cell: word(cell, said), read: { adjustedP: adjusted, halvesT: halves.map((h) => rd(h.t, 3)), placebo: swapped } };
}

// ---------------------------------------------------------------- 04-07: the station correction on its new input
export type CorrectionRow = { title: string; station: string; day: string; ours: number; raw: number; y: 0 | 1 | null; /** null: the row does not say which days its correction used */ anyNcei: boolean | null; anyAcis: boolean | null };
const CORRECTION = { rows: 300, days: 45, t: 2 } as const;
/** One value a station-day: the mean over its contracts. */
function correctionUnits(rows: readonly CorrectionRow[], of: (r: CorrectionRow) => number) {
  const by = new Map<string, CorrectionRow[]>();
  for (const r of rows) if (r.y != null) by.set(r.title, [...(by.get(r.title) ?? []), r]);
  return [...by.values()].map((xs) => ({ day: xs[0].day, d: mean(xs.map(of))!, one: xs[0], ncei: xs[0].anyNcei, acis: xs[0].anyAcis }));
}
const lossSaved = (r: CorrectionRow) => logLoss(r.raw, r.y!) - logLoss(r.ours, r.y!);
export function correctionCell(rows: readonly CorrectionRow[]): OnceCell {
  const cell = onceCell(correctionUnits(rows, lossSaved), CORRECTION), c = dayRead(correctionUnits(rows, lossSaved));
  const [m, t] = [c.mean ?? 0, c.t ?? 0];
  return word(cell, m < 0 && t <= -CORRECTION.t ? "FAILS" : !cell.enough ? "TOO FEW TO TELL" : m > 0 && t >= CORRECTION.t ? "PASSES" : "NO DIFFERENCE");
}
export function correctionAlso(rows: readonly CorrectionRow[]) {
  const units = correctionUnits(rows, lossSaved), pick = (keep: (u: (typeof units)[number]) => boolean) => brief(units.filter(keep));
  return {
    note: "no verdict; above 0 = the correction helped",
    brierSaved: brief(correctionUnits(rows, (r) => (hold(r.raw) - r.y!) ** 2 - (hold(r.ours) - r.y!) ** 2)),
    unitsThatNameTheirDays: units.filter((u) => u.ncei != null).length, shareWithAnyNceiDay: rd(mean(units.flatMap((u) => (u.ncei == null ? [] : [u.ncei ? 1 : 0]))), 3),
    withAnNceiDay: pick((u) => u.ncei === true), withoutOne: pick((u) => u.ncei === false), withAnAcisDay: pick((u) => u.acis === true), withoutAnAcisDay: pick((u) => u.acis === false),
    meanMoveOfAChance: rd(mean(correctionUnits(rows, (r) => Math.abs(r.ours - r.raw)).map((u) => u.d))),
    byStation: Object.fromEntries([...new Set(units.map((u) => u.one.station))].sort().map((s) => [s, pick((u) => u.one.station === s)])),
  };
}
