// The forward records of tone v2 and attention acceleration (register 2026-12-07-headline-tone-v2-forward and
// 2026-12-07-attention-accel-forward). Pure: the writer and grader are in src/lib/sentiment-v2.server.ts.
// One record a session D (estimates kind 'sentiment-v2-day'), written once after D's headline window shut and before
// the entry close; graded once 20 sessions after entry. Any change to a number here is a new register entry.
import { accelOf, ACCEL_ID, type Accel } from "./attention-accel.ts";
import { TONE_V2_ID, TONE_V2_MIN, toneV2 } from "./headline-tone-v2.ts";
import { newsLean } from "./cheap-growth.ts";
import { mulberry32 } from "./breakout-stats.ts";
import { nextSession } from "./nyse-calendar.ts";
import { n24Of, type MediaRecord } from "./sentiment.ts";

export const V2_KIND = "sentiment-v2-day";
export const V2_RULE = Object.freeze({
  firstDay: "2026-12-08",
  horizon: 20,
  accelHorizon: 5,
  /** The record must be written before this UTC minute of the first session after D (the entry close). */
  writeByUtcMinute: 21 * 60,
  toneMinStocks: 30,
  accelMinFlagged: 3,
  accelMinStocks: 30,
  toneLags: 20,
  accelLags: 5,
  passT: 2,
  decideAt: 120,
  endDay: "2027-12-31",
  draws: 200,
  toneSeed: 20261208,
  accelSeed: 20261210,
  voidShare: 0.1,
  splitFactor: 2,
});

/** One stock in a record: [symbol, v2 mean tone, v1 net, distinct headlines, accel z or null, trend5 or null, accelerating 0/1]. */
export type V2Entry = [string, number | null, number, number, number | null, number | null, 0 | 1];
export type V2Day = { day: string; writtenAt: string; entries: V2Entry[]; skipped?: string };
export type V2Outcome = { entry: string; exit5: string; exit20: string; r5: Record<string, number>; r20: Record<string, number>; dropped: number; gradedAt: string };

/** A stock's entry from its stored read, or null when it does not count (fewer than 3 distinct headlines). */
export function v2Entry(symbol: string, rec: MediaRecord): V2Entry | null {
  const t = toneV2(rec.items, rec.readAt);
  if (t.count < TONE_V2_MIN) return null;
  const a: Accel = accelOf(rec.seen, rec.readAt.slice(0, 10), n24Of(rec.items, rec.readAt));
  return [symbol, t.mean, newsLean(rec.items, rec.readAt).net, t.count, a.z, a.trend5, a.label === "accelerating" ? 1 : 0];
}

/** The latest moment a record for D may be written: the entry session's close (21:00 UTC). */
export function writeBy(day: string): number {
  return Date.parse(`${nextSession(day)}T00:00:00Z`) + V2_RULE.writeByUtcMinute * 60_000;
}

export function sessionsAfter(day: string, n: number): string {
  let d = day;
  for (let i = 0; i < n; i++) d = nextSession(d);
  return d;
}

export function v2Dates(day: string): { entry: string; exit5: string; exit20: string } {
  const entry = nextSession(day);
  return { entry, exit5: sessionsAfter(entry, V2_RULE.accelHorizon), exit20: sessionsAfter(entry, V2_RULE.horizon) };
}

function ret(closes: ReadonlyArray<[string, number]>, a: string, b: string): number | null {
  const x = closes.find((c) => c[0] === a), y = closes.find((c) => c[0] === b);
  if (!x || !y || !(x[1] > 0) || !(y[1] > 0)) return null;
  const inside = closes.filter((c) => c[0] >= a && c[0] <= b);
  for (let i = 1; i < inside.length; i++) {
    const q = inside[i][1] / inside[i - 1][1];
    if (!(q > 0) || q > V2_RULE.splitFactor || q < 1 / V2_RULE.splitFactor) return null;
  }
  return y[1] / x[1] - 1;
}

export function gradeV2(rec: V2Day, closes: ReadonlyMap<string, ReadonlyArray<[string, number]>>, gradedAt: string): V2Outcome {
  const { entry, exit5, exit20 } = v2Dates(rec.day);
  const r5: Record<string, number> = {}, r20: Record<string, number> = {};
  let dropped = 0;
  for (const e of rec.entries) {
    const c = closes.get(e[0]) ?? [];
    const a = ret(c, entry, exit5), b = ret(c, entry, exit20);
    if (a == null && b == null) dropped++;
    if (a != null) r5[e[0]] = a;
    if (b != null) r20[e[0]] = b;
  }
  return { entry, exit5, exit20, r5, r20, dropped, gradedAt };
}

const avg = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Tone: mean r20 of the top third by v2 tone minus the bottom third (ties by symbol); null when too few. */
export function toneSpread(rec: V2Day, out: V2Outcome, by: "v2" | "v1" = "v2", tones?: readonly number[]): number | null {
  const rows = rec.entries.filter((e) => typeof out.r20[e[0]] === "number" && e[1] != null).map((e, i) => ({ s: e[0], tone: tones ? tones[i] : by === "v2" ? (e[1] as number) : e[2], r: out.r20[e[0]] }));
  if (rows.length < V2_RULE.toneMinStocks) return null;
  rows.sort((a, b) => a.tone - b.tone || (a.s < b.s ? -1 : 1));
  const k = Math.floor(rows.length / 3);
  return avg(rows.slice(-k).map((x) => x.r))! - avg(rows.slice(0, k).map((x) => x.r))!;
}

/** Attention: mean |r5| of accelerating stocks minus mean |r5| of all scored stocks (z defined); null when too few. */
export function accelGap(rec: V2Day, out: V2Outcome, flags?: readonly (0 | 1)[]): number | null {
  const rows = rec.entries.filter((e) => e[4] != null && typeof out.r5[e[0]] === "number").map((e, i) => ({ f: flags ? flags[i] : e[6], r: Math.abs(out.r5[e[0]]) }));
  const hit = rows.filter((x) => x.f === 1);
  if (rows.length < V2_RULE.accelMinStocks || hit.length < V2_RULE.accelMinFlagged) return null;
  return avg(hit.map((x) => x.r))! - avg(rows.map((x) => x.r))!;
}

export function nwT(xs: readonly number[], lags: number): { mean: number | null; t: number | null } {
  const n = xs.length;
  if (n < 2) return { mean: n ? xs[0] : null, t: null };
  const m = xs.reduce((a, b) => a + b, 0) / n;
  const d = xs.map((x) => x - m);
  const g = (k: number) => {
    let s = 0;
    for (let i = k; i < n; i++) s += d[i] * d[i - k];
    return s / n;
  };
  let v = g(0);
  for (let k = 1; k <= Math.min(lags, n - 1); k++) v += 2 * (1 - k / (lags + 1)) * g(k);
  return { mean: m, t: v > 0 ? m / Math.sqrt(v / n) : null };
}

export function passes(series: readonly number[], lags: number): boolean {
  const { mean, t } = nwT(series, lags);
  const h = Math.floor(series.length / 2);
  const a = avg(series.slice(0, h)), b = avg(series.slice(h));
  return mean != null && mean > 0 && t != null && t >= V2_RULE.passT && (a ?? 0) > 0 && (b ?? 0) > 0;
}

export type V2Tally = { registerId: string; status: "collecting" | "PASS" | "NO EDGE" | "TOO FEW TO TELL" | "VOID"; written: number; missed: number; graded: number; counted: number; mean: number | null; t: number | null; secondary: number | null; placeboShare: number | null; note: string };

/** Both tallies from every written record (oldest first) with its outcome once graded. */
export function v2Tallies(days: ReadonlyArray<{ rec: V2Day; out: V2Outcome | null }>, today: string): { tone: V2Tally; accel: V2Tally } {
  const R = V2_RULE;
  const graded = days.filter((d) => d.out && !d.rec.skipped);
  const one = (id: string, series: Array<{ d: (typeof graded)[number]; v: number }>, lags: number, secondary: number | null, placebo: () => number): V2Tally => {
    const xs = series.map((s) => s.v);
    const { mean, t } = nwT(xs, lags);
    const base: V2Tally = { registerId: id, status: "collecting", written: days.length, missed: days.filter((d) => d.rec.skipped).length, graded: graded.length, counted: xs.length, mean, t, secondary, placeboShare: null, note: `Collecting: ${xs.length} of ${R.decideAt} counted sessions; judged once at ${R.decideAt} or on ${R.endDay}.` };
    if (xs.length < R.decideAt && today < R.endDay) return base;
    if (xs.length < R.decideAt) return { ...base, status: "TOO FEW TO TELL", note: `Judged on ${R.endDay} with ${xs.length} counted sessions: too few to tell.` };
    const share = placebo();
    if (share > R.voidShare) return { ...base, status: "VOID", placeboShare: share, note: `Void: ${Math.round(share * 100)}% of shuffled draws passed.` };
    const ok = passes(xs, lags);
    return { ...base, status: ok ? "PASS" : "NO EDGE", placeboShare: share, note: ok ? "Passed forward." : "No edge by the rule written in advance." };
  };
  const toneSeries = graded.map((d) => ({ d, v: toneSpread(d.rec, d.out!) })).filter((x): x is { d: (typeof graded)[number]; v: number } => x.v != null);
  const v1 = graded.map((d) => toneSpread(d.rec, d.out!, "v1")).filter((x): x is number => x != null);
  const accelSeries = graded.map((d) => ({ d, v: accelGap(d.rec, d.out!) })).filter((x): x is { d: (typeof graded)[number]; v: number } => x.v != null);
  const shuffle = <T,>(xs: T[], rng: () => number) => {
    const a = [...xs];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const tone = one(TONE_V2_ID, toneSeries, R.toneLags, avg(v1), () => {
    const rng = mulberry32(R.toneSeed);
    let n = 0;
    for (let k = 0; k < R.draws; k++) {
      const s = toneSeries.map(({ d }) => {
        const rows = d.rec.entries.filter((e) => typeof d.out!.r20[e[0]] === "number" && e[1] != null);
        return toneSpread({ ...d.rec, entries: rows }, d.out!, "v2", shuffle(rows.map((e) => e[1] as number), rng));
      }).filter((x): x is number => x != null);
      if (passes(s, R.toneLags)) n++;
    }
    return n / R.draws;
  });
  const accel = one(ACCEL_ID, accelSeries, R.accelLags, null, () => {
    const rng = mulberry32(R.accelSeed);
    let n = 0;
    for (let k = 0; k < R.draws; k++) {
      const s = accelSeries.map(({ d }) => {
        const rows = d.rec.entries.filter((e) => e[4] != null && typeof d.out!.r5[e[0]] === "number");
        return accelGap({ ...d.rec, entries: rows }, d.out!, shuffle(rows.map((e) => e[6]), rng));
      }).filter((x): x is number => x != null);
      if (passes(s, R.accelLags)) n++;
    }
    return n / R.draws;
  });
  return { tone, accel };
}
