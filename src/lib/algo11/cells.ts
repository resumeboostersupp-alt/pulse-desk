// algo11: from graded units to a look, pure. Three shapes: a cell for a sequential look (algo7's Cell), a cell for an
// entry that is judged once on a fixed day, and the closing-line cell. Then the verdict words of the once-judged ones.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { studentUpper } from "../algo1/scan.ts";
import type { Unit as ClvUnit } from "../algo3/clv.ts";
import { bhOfFirst, type Cell } from "../algo7/looks.ts";
import { clustered } from "../bp2/scoreboard.ts";
import { tToZ } from "../bp7/sequential.ts";

export type DayValue = { day: string; d: number };
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
export const rd = (x: number | null | undefined, k = 5) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** k) / 10 ** k);

/** Mean, t by due UTC day (CR1) and the mean of each half of the due days, unrounded. */
export function dayRead(xs: readonly DayValue[]) {
  const byDay = new Map<string, number[]>();
  for (const x of xs) { const v = byDay.get(x.day); if (v) v.push(x.d); else byDay.set(x.day, [x.d]); }
  const days = [...byDay.keys()].sort(), cut = Math.floor(days.length / 2);
  const halves = [days.slice(0, cut), days.slice(cut)].map((ds) => ds.flatMap((d) => byDay.get(d)!)).map((v) => (v.length ? mean(v) : null));
  return { rows: xs.length, days: days.length, mean: xs.length ? mean(xs.map((x) => x.d)) : null, t: clustered(byDay)?.t ?? null, halves };
}
const both = (halves: ReadonlyArray<number | null>) => halves.every((h) => h != null && h > 0);

/** A sequential look: z from the unrounded t with days - 1 degrees of freedom; `also` is any further bar of the entry. */
export function seqCell(xs: readonly DayValue[], minRows: number, minDays = 3, also = true): Cell {
  const c = dayRead(xs);
  return { rows: c.rows, dueDays: c.days, meanD: rd(c.mean), t: rd(c.t, 3), z: c.t == null || c.days < 3 ? null : rd(tToZ(c.t, c.days), 4), halves: c.halves.map((h) => rd(h)), barsOk: also && c.rows >= minRows && c.days >= minDays && both(c.halves) };
}

/** Closing line value: ties are no units (a cell whose two signs are both known, or it is left out). d = agree - 0.5. */
export function clvCell(units: readonly ClvUnit[], minRows: number, agreeBar: number): Cell & { agree: number | null; ties: number } {
  const live = units.filter((u) => u.agree != null);
  const share = live.length ? live.filter((u) => u.agree === 1).length / live.length : null;
  return { ...seqCell(live.map((u) => ({ day: u.day, d: u.agree! - 0.5 })), minRows, 3, share != null && share >= agreeBar - 1e-12), agree: rd(share, 3), ties: units.length - live.length };
}

/** `enough`: the entry's counts are met. `own`: the entry's own verdict words, where its rule is not a correction step. */
export type OnceCell = Cell & { p: number | null; enough: boolean; own?: Record<string, string>; /** algo21: the entry's own word when enough rows were read and it does not pass; DID NOT PASS without one */ otherwise?: string };
export function onceCell(xs: readonly DayValue[], bar: { rows: number; days: number; t: number }): OnceCell {
  const c = dayRead(xs), enough = c.rows >= bar.rows && c.days >= bar.days;
  return {
    rows: c.rows, dueDays: c.days, meanD: rd(c.mean, 6), t: rd(c.t, 3), z: null, halves: c.halves.map((h) => rd(h, 6)), p: c.t == null ? null : studentUpper(c.t, c.days - 1),
    enough, barsOk: enough && c.mean != null && c.mean > 0 && c.t != null && c.t >= bar.t && both(c.halves),
  };
}

export type OnceBar = "register" | "parts" | "own";
export type OnceVerdict = { verdict: string; adjustedP: number | null };
/** The verdict of an entry judged once. `others`: the p of every other cell its correction counts. */
export function finishOnce(cell: OnceCell, others: readonly number[]): OnceVerdict {
  if (cell.own) return { verdict: Object.entries(cell.own).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}: ${v}`).join("; "), adjustedP: null };
  if (!cell.enough) return { verdict: "TOO FEW TO TELL", adjustedP: null };
  const adjustedP = cell.p == null ? null : bhOfFirst([cell.p, ...others]);
  return { verdict: cell.barsOk && adjustedP != null && adjustedP <= 0.05 ? "PASSES" : (cell.otherwise ?? "DID NOT PASS"), adjustedP };
}
