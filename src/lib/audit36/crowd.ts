// audit36: five chances written beside an exchange's price, pure: the weekly gas chance against its own table without the
// wholesale change, two monthly rain chances and two yearly temperature chances against the price. Each is judged once, as
// its frozen entry says; CROWD holds the entries' numbers and crowd.test.ts holds CROWD to the register's words.
// The second program of each figure is at the foot of the file (crowdAgain).
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { studentUpper } from "../algo1/scan.ts";
import { dayRead, type OnceCell } from "../algo11/cells.ts";
import { r6 } from "./sums.ts";

export type CrowdRule = {
  id: string; group: "Economy" | "Climate"; /** the detail field judged, and what it is judged against: another field, or the price */ said: string; base: string | null;
  /** rows of one day, or of one question, move together */ by: "day" | "question"; lastOnly: boolean; moreDaysThan?: number;
  rows: number; clusters: number; t: number; halves: boolean; on: string; before: string;
};
const may = { rows: 60, clusters: 8, t: 2, halves: true, on: "2027-06-30", before: "2027-06-29", by: "day", lastOnly: true } as const;
const march = { group: "Climate", base: null, rows: 60, clusters: 3, t: 2, halves: false, on: "2029-03-31", before: "2029-03-01", by: "question", lastOnly: false } as const;
export const CROWD: readonly CrowdRule[] = [
  { ...may, id: "2026-12-24-weak4-gas-rbob-forward", group: "Economy", said: "oursGas", base: "baseGas", rows: 100, clusters: 15 },
  { ...may, id: "2026-12-24-weak4-rain-month-forward", group: "Climate", said: "oursRain", base: null },
  { ...may, id: "2026-12-24-weak7-rain-month-normals-forward", group: "Climate", said: "oursRain2", base: null, moreDaysThan: 7 },
  { ...march, id: "2026-12-26-models9-gtemp-ytd-forward", said: "oursGtemp" },
  { ...march, id: "2026-12-27-models10-gtemp-rule-line-forward", said: "oursGtemp2" },
];

/** A graded row before its due time. `d`: the numbers of its detail; `value`: the figure it settled on, where the exchange gave one. */
export type CrowdRow = { q: string; made: string; due: string; graded: string; price: number | null; d: Record<string, number | null>; y: 0 | 1; value: number | null };
type Unit = { q: string; cluster: string; said: number; base: number; y: 0 | 1; row: CrowdRow };
const chance = (v: number | null | undefined): v is number => v != null && v >= 0 && v <= 1;
/** The rows with the judged chance, before the last day; only the last of a question where the entry says so. */
export function spoken(rule: CrowdRule, rows: readonly CrowdRow[]): CrowdRow[] {
  const mine = rows.filter((r) => r.made < r.due && chance(r.d[rule.said]) && (rule.by === "day" ? r.due : r.graded) < `${rule.before}T00:00:00.000Z` && (rule.moreDaysThan == null || (r.d.rainDaysLeft ?? -1) > rule.moreDaysThan));
  if (!rule.lastOnly) return mine;
  const last = new Map<string, CrowdRow>();
  for (const r of mine) if (!last.has(r.q) || last.get(r.q)!.made < r.made) last.set(r.q, r);
  return [...last.values()];
}
export const unitsOf = (rule: CrowdRule, rows: readonly CrowdRow[]): Unit[] => spoken(rule, rows).flatMap((row) => {
  const said = row.d[rule.said], base = rule.base ? row.d[rule.base] : row.price;
  return chance(said) && chance(base) ? [{ q: row.q, cluster: rule.by === "day" ? row.due.slice(0, 10) : row.q, said, base, y: row.y, row }] : [];
});
export type Read = { rows: number; clusters: number; mean: number | null; t: number | null; halves: (number | null)[] };
const miss = (p: number, y: number) => (p - y) ** 2;
export function crowdRead(units: ReadonlyArray<Pick<Unit, "cluster" | "said" | "base" | "y">>): Read {
  const c = dayRead(units.map((u) => ({ day: u.cluster, d: miss(u.base, u.y) - miss(u.said, u.y) })));
  return { rows: c.rows, clusters: c.days, mean: c.mean, t: c.t, halves: c.halves };
}
export function crowdCell(rule: CrowdRule, c: Read): OnceCell {
  const enough = c.rows >= rule.rows && c.clusters >= rule.clusters, both = c.halves.every((h) => h != null && h > 0);
  return {
    rows: c.rows, dueDays: c.clusters, meanD: r6(c.mean), t: r6(c.t, 3), z: null, halves: c.halves.map((h) => r6(h)), p: c.t == null ? null : studentUpper(c.t, c.clusters - 1),
    enough, barsOk: enough && c.mean! > 0 && c.t != null && c.t >= rule.t && (!rule.halves || both),
  };
}

// ---------------------------------------------------------------- printed beside the verdict, none of its own
const logMiss = (p: number, y: number) => -Math.log(Math.min(0.99, Math.max(0.01, y ? p : 1 - p)));
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
/** Three equal bands of the chance: what was said and what happened. */
const bands = (us: readonly Unit[], of: (u: Unit) => number) => [0, 1, 2].map((b) => { const xs = us.filter((u) => Math.min(2, Math.floor(of(u) * 3)) === b); return { from: r6(b / 3, 2), to: r6((b + 1) / 3, 2), rows: xs.length, said: r6(mean(xs.map(of)), 4), happened: r6(mean(xs.map((u) => u.y)), 4) }; });
const beside = (us: readonly Unit[]) => ({ rows: us.length, miss: r6(mean(us.map((u) => miss(u.said, u.y)))), baseMiss: r6(mean(us.map((u) => miss(u.base, u.y)))), logLoss: r6(mean(us.map((u) => logMiss(u.said, u.y)))), baseLogLoss: r6(mean(us.map((u) => logMiss(u.base, u.y)))), bands: bands(us, (u) => u.said), baseBands: bands(us, (u) => u.base) });
const short = (c: Read) => ({ rows: c.rows, clusters: c.clusters, mean: r6(c.mean), t: r6(c.t, 3) });
export function crowdAlso(rule: CrowdRule, rows: readonly CrowdRow[]): Record<string, unknown> {
  const us = unitsOf(rule, rows), out: Record<string, unknown> = { note: "a mean above 0: the chance judged missed by less. Nothing here carries a verdict", noBase: spoken(rule, rows).length - us.length, main: beside(us) };
  if (rule.said === "oursGas") {
    const against = unitsOf({ ...rule, base: null }, rows), centres = us.flatMap((u) => (u.row.d.gasCentre != null && u.row.value != null ? [{ day: u.cluster, by: Math.abs(u.row.d.gasCentre - u.row.value) }] : []));
    // A week's rungs share one centre: one miss a day.
    const days = [...new Map(centres.map((c) => [c.day, c.by])).values()];
    out.againstThePrice = { ...short(crowdRead(against)), ...beside(against) };
    out.centreMiss = { weeks: days.length, meanDollars: r6(mean(days), 4) };
  }
  if (rule.moreDaysThan != null) { const all = unitsOf({ ...rule, moreDaysThan: undefined }, rows); out.everyRow = { ...short(crowdRead(all)), ...beside(all) }; }
  if (rule.by === "question") {
    out.lastRowOfEach = short(crowdRead(unitsOf({ ...rule, lastOnly: true }, rows)));
    out.estimateMiss = "the store keeps the year's estimate with each row (gtempYtd) but not NASA's first print of the year: read that by hand from the kept monthly table on the day";
  }
  if (rule.said === "oursGtemp2") out.againstTheFirstVersion = short(crowdRead(unitsOf({ ...rule, base: "oursGtemp" }, rows)));
  return out;
}

// ---------------------------------------------------------------- the second program
/** From sums by cluster: (b - y)^2 - (s - y)^2 = (b - s)(b + s - 2y), and the cluster-robust t from each cluster's own excess. */
export function crowdAgain(rule: CrowdRule, rows: readonly CrowdRow[]): Read {
  const field = (r: CrowdRow, f: string | null) => (f == null ? r.price : (r.d[f] ?? null)), ends = Date.parse(rule.before), seen = new Set<string>(), by = new Map<string, { n: number; s: number }>();
  for (const r of [...rows].sort((a, b) => Date.parse(b.made) - Date.parse(a.made))) {
    const s = field(r, rule.said), b = field(r, rule.base), at = Date.parse(rule.by === "day" ? r.due : r.graded);
    if (s == null || s < 0 || s > 1 || at >= ends || Date.parse(r.made) >= Date.parse(r.due)) continue;
    if (rule.moreDaysThan != null && !((r.d.rainDaysLeft ?? 0) > rule.moreDaysThan)) continue;
    if (rule.lastOnly) { if (seen.has(r.q)) continue; seen.add(r.q); }
    if (b == null || b < 0 || b > 1) continue;
    const k = rule.by === "day" ? new Date(r.due).toISOString().slice(0, 10) : r.q, g = by.get(k) ?? { n: 0, s: 0 };
    g.n++; g.s += (b - s) * (b + s - 2 * r.y);
    by.set(k, g);
  }
  const keys = [...by.keys()].sort(), sum = (ks: readonly string[]) => ks.reduce((a, k) => ({ n: a.n + by.get(k)!.n, s: a.s + by.get(k)!.s }), { n: 0, s: 0 }), all = sum(keys), G = keys.length, m = all.n ? all.s / all.n : null;
  const spread = m == null ? 0 : keys.reduce((a, k) => a + (by.get(k)!.s - by.get(k)!.n * m) ** 2, 0), cut = G >> 1, half = (x: { n: number; s: number }) => (x.n ? x.s / x.n : null);
  return { rows: all.n, clusters: G, mean: m, t: G < 2 || !(spread > 1e-24) ? null : all.s / Math.sqrt((spread * G) / (G - 1)), halves: [half(sum(keys.slice(0, cut))), half(sum(keys.slice(cut)))] };
}
