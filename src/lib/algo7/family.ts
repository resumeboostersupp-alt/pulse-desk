// algo7: family-v1, the one correction for the overlapping Weather shadows (register
// 2026-12-28-algo7-weather-family-one-count), pure: no database, no clock. It gives a family verdict beside each entry's
// own and changes none. Each member's days come as [due day, sum of d, rows], d = (ours - y)^2 - (challenger - y)^2 on
// the rows where every member speaks.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { boundaries, normInv, tToZ } from "../bp7/sequential.ts";
import { weatherFamily as F } from "./params.ts";

/** One common row: its due day and every member's d (the primary first). */
export type FamilyRow = { day: string; d: readonly number[] };
export type FamilyLook = { date: string; rows: FamilyRow[] };
type Settings = { level: { primary: number; others: number; whole: number }; plannedRows: number; minRows: number; flips: number; seed: number };
export type MemberRead = { version: string; rows: number; meanD: number; z: number | null; p: number | null; bound: number; confirmed: boolean; correlationWithPrimary: number | null; primaryMinusMember: { meanD: number; t: number | null } | null };
export type FamilyRead = { date: string; rows: number; dueDays: number; look: boolean; members: MemberRead[]; confirmedSoFar: string[]; said: string };

/** A small seeded generator (mulberry32), so a look gives the same answer on every run. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Days = { sums: number[][]; counts: number[]; n: number };
function byDay(rows: readonly FamilyRow[], k: number): Days & { days: string[] } {
  const days = [...new Set(rows.map((r) => r.day))].sort();
  const at = new Map(days.map((d, i) => [d, i]));
  const sums = Array.from({ length: k }, () => new Array<number>(days.length).fill(0));
  const counts = new Array<number>(days.length).fill(0);
  for (const r of rows) {
    const i = at.get(r.day)!;
    counts[i] += 1;
    for (let j = 0; j < k; j++) sums[j][i] += r.d[j];
  }
  return { days, sums, counts, n: rows.length };
}

/** t of the mean of d, clustered by day (CR1, as bp2's clustered), from the day sums. */
export function dayT(sums: readonly number[], counts: readonly number[], n: number): number | null {
  const G = sums.length;
  if (G < 2 || !n) return null;
  let total = 0;
  for (const s of sums) total += s;
  const m = total / n;
  let v = 0;
  for (let i = 0; i < G; i++) v += (sums[i] - m * counts[i]) ** 2;
  const se = Math.sqrt((G / (G - 1)) * v) / n;
  return se > 0 ? m / se : null;
}

/**
 * Step-down p of each member by whole-day sign flips: the share of flips in which the largest t among the members still
 * open is at least its own. Members that move together share their luck, so the correction is no harsher than needed.
 */
export function stepDown(sums: readonly number[][], counts: readonly number[], n: number, flips: number, seed: number): number[] {
  const own = sums.map((s) => dayT(s, counts, n) ?? -Infinity);
  const order = own.map((_, i) => i).sort((a, b) => own[b] - own[a]);
  const hits = own.map(() => 0);
  const rnd = seeded(seed);
  const sign = new Array<number>(counts.length).fill(1);
  const flipped = new Array<number>(counts.length).fill(0);
  for (let f = 0; f < flips; f++) {
    for (let i = 0; i < sign.length; i++) sign[i] = rnd() < 0.5 ? -1 : 1;
    let top = -Infinity;
    for (let q = order.length - 1; q >= 0; q--) {
      const j = order[q];
      for (let i = 0; i < sign.length; i++) flipped[i] = sign[i] * sums[j][i];
      top = Math.max(top, dayT(flipped, counts, n) ?? -Infinity);
      if (top >= own[j]) hits[j] += 1;
    }
  }
  const p = own.map(() => 1);
  let before = 0;
  for (const j of order) {
    before = Math.max(before, (hits[j] + 1) / (flips + 1));
    p[j] = before;
  }
  return p;
}

function correlation(a: readonly number[], b: readonly number[]): number | null {
  const n = a.length;
  const [ma, mb] = [a, b].map((x) => x.reduce((s, v) => s + v, 0) / n);
  let [ab, aa, bb] = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : null;
}

/** The last boundary of a run of looks (kept, since every look asks for the ones before it again). */
const kept = new Map<string, number>();
function lastBound(ts: number[], level: number): number {
  const key = `${level}|${ts.join(",")}`;
  if (!kept.has(key)) kept.set(key, boundaries(ts, level, "obf").bounds[ts.length - 1]);
  return kept.get(key)!;
}
const r = (x: number, k = 6) => Math.round(x * 10 ** k) / 10 ** k;
const VERSIONS = [F.primary.version, ...F.others.map((o) => o.version)] as string[];

/** The family's readings at the looks held so far, in date order. `last` marks the final date's look. */
export function readFamily(looks: readonly FamilyLook[], versions: readonly string[] = VERSIONS, s: Settings = F, lastDate: string = F.looks[F.looks.length - 1]): FamilyRead[] {
  const out: FamilyRead[] = [];
  const confirmed = new Set<string>();
  const ts: number[] = [];
  let primaryAt = -1;
  for (const L of looks) {
    const k = versions.length;
    const { days, sums, counts, n } = byDay(L.rows, k);
    const final = L.date >= lastDate;
    if (n < s.minRows) {
      out.push({ date: L.date, rows: n, dueDays: days.length, look: false, members: [], confirmedSoFar: [...confirmed], said: final ? (confirmed.size ? `confirmed: ${[...confirmed].join(", ")}` : "no Weather version of ours confirmed (too few common rows)") : `no family look yet: ${n} common rows of ${s.minRows}` });
      continue;
    }
    const t = final ? 1 : Math.min(1 - 1e-6, n / s.plannedRows);
    if (ts.length && t <= ts[ts.length - 1]) throw new Error(`the family look of ${L.date} holds no more rows than the one before`);
    ts.push(t);
    const half = Math.floor(days.length / 2);
    const halvesUp = (j: number) => [sums[j].slice(0, half), sums[j].slice(half)].every((x) => x.reduce((a, b) => a + b, 0) > 0);
    const z = sums.map((x) => { const v = dayT(x, counts, n); return v == null ? null : tToZ(v, days.length); });
    const mean = sums.map((x) => x.reduce((a, b) => a + b, 0) / n);
    const primaryBound = lastBound(ts, s.level.primary);
    if (primaryAt < 0 && z[0] != null && z[0] >= primaryBound && halvesUp(0)) {
      primaryAt = ts.length - 1;
      confirmed.add(versions[0]);
    }
    const p = stepDown(sums.slice(1), counts, n, s.flips, s.seed);
    const othersBound = lastBound(ts, primaryAt >= 0 ? s.level.whole : s.level.others);
    const members: MemberRead[] = versions.map((version, j) => {
      const own = j === 0 ? null : p[j - 1];
      if (own != null && normInv(1 - own) >= othersBound && halvesUp(j)) confirmed.add(version);
      const diff = sums[0].map((v, i) => v - sums[j][i]);
      const dt = j === 0 ? null : dayT(diff, counts, n);
      const c = j === 0 ? null : correlation(sums[0].map((v, i) => v / counts[i]), sums[j].map((v, i) => v / counts[i]));
      return { version, rows: n, meanD: r(mean[j]), z: z[j] == null ? null : r(z[j]!, 3), p: own == null ? null : r(own, 5), bound: r(j === 0 ? primaryBound : othersBound, 3), confirmed: confirmed.has(version), correlationWithPrimary: c == null ? null : r(c, 3), primaryMinusMember: j === 0 ? null : { meanD: r(mean[0] - mean[j]), t: dt == null ? null : r(dt, 2) } };
    });
    // One finding, whatever the number that passed: named after the confirmed member with the largest mean gain.
    const best = members.filter((m) => m.confirmed).sort((a, b) => b.meanD - a.meanD)[0];
    out.push({ date: L.date, rows: n, dueDays: days.length, look: true, members, confirmedSoFar: [...confirmed], said: best ? `one finding: ${best.version}${confirmed.size > 1 ? ` (${confirmed.size} overlapping versions confirmed, counted once)` : ""}` : final ? "no Weather version of ours confirmed" : "nothing confirmed yet" });
  }
  return out;
}

/** What may be said of a member that passed its own entry. */
export const memberWord = (read: FamilyRead | undefined, version: string, passedOwn: boolean): string | null =>
  !passedOwn ? null : read?.confirmedSoFar.includes(version) ? "passed, and confirmed in the family" : "passed alone, not confirmed in the family";
