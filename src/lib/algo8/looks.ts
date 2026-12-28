// algo8: from stored rows to a look for the Weather shadows (wx-joint-v1, wx-width-v1, wx-models-v1; first 2027-03-31),
// the family count over them, and props-shape-v1 (first 2027-02-17). Pure. How the entries are read is set by register
// 2026-12-28-algo8-shadow-looks-reading-rule: a contract's FIRST row, kept only if it carries every number the cell needs.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { clustered } from "../bp2/scoreboard.ts";
import { tToZ } from "../bp7/sequential.ts";
import type { FamilyLook, FamilyRow } from "../algo7/family.ts";
import type { Cell } from "../algo7/looks.ts";
import { shadowLooks as L } from "./params.ts";

/** One graded contract: what the challenger is compared with, what it said, and what happened. */
export type Unit = { due: string; base: number; said: number; y: 0 | 1 };

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const r = (x: number, k = 5) => Math.round(x * 10 ** k) / 10 ** k;
export const gain = (base: number, said: number, y: number) => (base - y) ** 2 - (said - y) ** 2;

/** Mean gain, t by due UTC day (CR1), z with G - 1 df, both halves of the due days; `also` is any further bar of the entry. */
export function firstRowCell(units: readonly Unit[], minRows: number, also = true): Cell {
  const byDay = new Map<string, number[]>();
  for (const u of units) {
    const day = u.due.slice(0, 10);
    byDay.set(day, [...(byDay.get(day) ?? []), gain(u.base, u.said, u.y)]);
  }
  const days = [...byDay.keys()].sort();
  const cut = Math.floor(days.length / 2);
  const c = clustered(byDay);
  const halves = [days.slice(0, cut), days.slice(cut)].map((ds) => ds.flatMap((d) => byDay.get(d)!)).map((xs) => (xs.length ? mean(xs) : null));
  const z = c?.t != null && days.length >= L.minDays ? tToZ(c.t, days.length) : null;
  return { rows: units.length, dueDays: days.length, meanD: units.length ? r(mean([...byDay.values()].flat())) : null, t: c?.t == null ? null : r(c.t, 3), z: z == null ? null : r(z, 4), halves: halves.map((h) => (h == null ? null : r(h))), barsOk: also && units.length >= minRows && days.length >= L.minDays && halves.every((h) => h != null && h > 0) };
}

export type Split = { of: string; n: number; gain: number | null };
/** Mean gain by group: printed beside a look, no verdict. */
export function splits<T extends { y: 0 | 1 }>(rows: readonly T[], of: (x: T) => string | null, base: (x: T) => number | null, said: (x: T) => number | null): Split[] {
  const g = new Map<string, number[]>();
  for (const x of rows) {
    const [k, b, s] = [of(x), base(x), said(x)];
    if (k != null && b != null && s != null) g.set(k, [...(g.get(k) ?? []), gain(b, s, x.y)]);
  }
  return [...g].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => ({ of: k, n: v.length, gain: r(mean(v)) }));
}

/** The family's kept look: per due day the rows and each member's sum of d. Nothing else is needed to work it out again. */
export type FamilyDays = { date: string; days: Array<[day: string, n: number, sums: number[]]> };
export function familyDays(date: string, rows: readonly FamilyRow[]): FamilyDays {
  const g = new Map<string, [string, number, number[]]>();
  for (const x of rows) {
    const e = g.get(x.day) ?? [x.day, 0, x.d.map(() => 0)];
    e[1] += 1;
    x.d.forEach((v, i) => (e[2][i] += v));
    g.set(x.day, e);
  }
  return { date, days: [...g.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1)) };
}
/** Back to what readFamily takes. Its figures use day sums and counts only, so a day's rows may each carry the day's mean. */
export const familyLook = (k: FamilyDays): FamilyLook => ({ date: k.date, rows: k.days.flatMap(([day, n, sums]) => Array.from({ length: n }, () => ({ day, d: sums.map((s) => s / n) }))) });

/** Graded units expected on `date` at the pace since the first due day; null under three due days. */
export function paceTo(graded: number, firstDue: string | null, today: string, date: string): number | null {
  if (!firstDue || !graded) return null;
  const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;
  const run = days(firstDue, today) + 1;
  return run < 3 ? null : Math.round(graded + (graded / run) * Math.max(0, days(today, date)));
}
