// bp9: the late-news cell (register 2026-12-27-bp9-props-late-news-worth-forward). How much our Brier gap to the price
// grows between the row our score uses (a contract's first crowd row) and the game-day inactives write of the same
// contract. Our own chance reads no news, so the growth is what the price learned in between. Pure: no database, no
// clock. The mean squared price move beside it is the growth a fair price would imply, and needs no settlement.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { clustered } from "../bp2/scoreboard.ts";
import { tToZ } from "../bp7/sequential.ts";
import { bp9Params } from "./params.ts";

const P = bp9Params.lateNews;

/** One contract: its first crowd row (F) and its inactives row (L), and the settlement when it may be read. */
export type LatePair = {
  ticker: string;
  due: string;
  firstAt: string;
  lateAt: string;
  oursF: number | null;
  priceF: number | null;
  oursL: number | null;
  priceL: number | null;
  /** 1 yes, 0 no; null when void, ungraded or not read (before a checkpoint). */
  y: 0 | 1 | null;
};

const open01 = (p: number | null): p is number => p != null && Number.isFinite(p) && p > 0 && p < 1;
const chance = (p: number | null): p is number => p != null && Number.isFinite(p) && p >= 0 && p <= 1;

/** Whether a pair is a unit of the entry, or why not (the settlement is not looked at). */
export function unitWhy(u: LatePair): string | null {
  if (!(Date.parse(u.lateAt) >= Date.parse(P.from))) return "inactives row before the entry's start";
  if (!(Date.parse(u.due) < Date.parse(P.dueBefore))) return "due after the entry's end";
  if (!(Date.parse(u.lateAt) - Date.parse(u.firstAt) >= P.minGapMs)) return "first row under 6 hours before the inactives row";
  if (!chance(u.oursF) || !chance(u.oursL)) return "no own chance at one of the writes";
  if (!open01(u.priceF) || !open01(u.priceL)) return "no price at one of the writes";
  return null;
}

const r = (x: number, k = 5) => Math.round(x * 10 ** k) / 10 ** k;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** What can be said without any settlement: the units, why the others are not, and the price's and our move. */
export function lateCounts(pairs: readonly LatePair[]) {
  const left: Record<string, number> = {};
  const units: LatePair[] = [];
  for (const u of pairs) {
    const why = unitWhy(u);
    if (why) left[why] = (left[why] ?? 0) + 1;
    else units.push(u);
  }
  const moves = units.map((u) => u.priceL! - u.priceF!);
  return {
    units: units.length,
    dueDays: new Set(units.map((u) => u.due.slice(0, 10))).size,
    leftOut: left,
    worthIfPriceFair: moves.length ? r(mean(moves.map((m) => m * m))) : null,
    priceMoved5c: moves.filter((m) => Math.abs(m) >= 0.05 - 1e-9).length,
    oursMoved1c: units.filter((u) => Math.abs(u.oursL! - u.oursF!) >= 0.01 - 1e-9).length,
  };
}

/** Per unit: the gap at the inactives write less the gap at the first row. */
export const lateD = (u: { oursF: number; priceF: number; oursL: number; priceL: number; y: 0 | 1 }): number =>
  ((u.oursL - u.y) ** 2 - (u.priceL - u.y) ** 2) - ((u.oursF - u.y) ** 2 - (u.priceF - u.y) ** 2);

/** The registered statistic on graded units (the caller reads settlements only when a checkpoint is due). */
export function lateCell(pairs: readonly LatePair[]) {
  const units = pairs.filter((u) => unitWhy(u) == null && u.y != null).map((u) => ({ day: u.due.slice(0, 10), d: lateD(u as Parameters<typeof lateD>[0]) }));
  const days = [...new Set(units.map((u) => u.day))].sort();
  const byDay = new Map<string, number[]>();
  for (const u of units) byDay.set(u.day, [...(byDay.get(u.day) ?? []), u.d]);
  const c = clustered(byDay);
  const half = days.slice(0, Math.floor(days.length / 2));
  const at = (first: boolean) => units.filter((u) => half.includes(u.day) === first).map((u) => u.d);
  const halves = [at(true), at(false)].map((xs) => (xs.length ? r(mean(xs)) : null));
  const z = c && c.t != null && days.length >= P.minDueDays ? tToZ(c.t, days.length) : null;
  const m = units.length ? mean(units.map((u) => u.d)) : null;
  return {
    rows: units.length,
    dueDays: days.length,
    meanD: m == null ? null : r(m),
    t: c?.t == null ? null : r(c.t, 3),
    z: z == null ? null : r(z, 4),
    halves,
    /** The entry's own other bars, all but the whole-register correction (the judge round adds that). */
    barsOk: units.length >= P.minUnits && days.length >= P.minDueDays && halves.every((h) => h != null && h > 0),
    binding: m != null && m >= P.binding,
  };
}
