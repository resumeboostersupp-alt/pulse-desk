// algo7: the way from stored rows to a recorded look, for the two sequential entries read first in January 2027 (bp9's
// late-news cell, 01-08, and bp8's props-role-q-v1, 01-13). Pure. No entry changes: units, statistic, dates, row targets
// and bars are the entries' own. What this adds is the path itself, so a fault shows on made-up rows and not on the day.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { clustered } from "../bp2/scoreboard.ts";
import { boundaries, designOf, fractionOf, judgeSequential, lookDue, sequentialP, tToZ, type Look, type SequentialDesign, type SequentialOutcome } from "../bp7/sequential.ts";
import { dueDayFloors, januaryLooks as J } from "./params.ts";

export type Cell = { rows: number; dueDays: number; meanD: number | null; t: number | null; z: number | null; halves: Array<number | null>; barsOk: boolean };
/** One graded contract of bp8's cell: the last crowd row before its due time, a Questionable teammate handed out. */
export type RoleUnit = { due: string; role: number; roleQ: number; y: 0 | 1 };

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const r = (x: number, k = 5) => Math.round(x * 10 ** k) / 10 ** k;

/** bp8's registered statistic: d = (oursRole - y)^2 - (oursRoleQ - y)^2, t by due UTC day, z with G - 1 df. */
export function roleQCell(all: readonly RoleUnit[], minRows: number): Cell {
  const units = all.filter((u) => Date.parse(u.due) < Date.parse(J.roleQDueBefore)).map((u) => ({ day: u.due.slice(0, 10), d: (u.role - u.y) ** 2 - (u.roleQ - u.y) ** 2 }));
  const byDay = new Map<string, number[]>();
  for (const u of units) byDay.set(u.day, [...(byDay.get(u.day) ?? []), u.d]);
  const days = [...byDay.keys()].sort();
  const c = clustered(byDay);
  const early = new Set(days.slice(0, Math.floor(days.length / 2)));
  const halves = [true, false].map((first) => units.filter((u) => early.has(u.day) === first).map((u) => u.d)).map((xs) => (xs.length ? r(mean(xs)) : null));
  const z = c?.t != null && days.length >= J.roleQMinDays ? tToZ(c.t, days.length) : null;
  return { rows: units.length, dueDays: days.length, meanD: units.length ? r(mean(units.map((u) => u.d))) : null, t: c?.t == null ? null : r(c.t, 3), z: z == null ? null : r(z, 4), halves, barsOk: units.length >= minRows && days.length >= J.roleQMinDays && halves.every((h) => h != null && h > 0) };
}

export type Gate = { checkpoint: number | null; date: string | null; target: number | null; open: boolean; why: string };
/** May a settlement be joined now? Only on or after the next unread checkpoint's date AND, but for the last, at its row target. */
export function gateOf(d: SequentialDesign, looksRead: number, graded: number, today: string): Gate {
  const k = lookDue(d, looksRead, today);
  const next = d.checkpoints[looksRead];
  if (k == null) return { checkpoint: null, date: next?.date ?? null, target: next?.rows ?? null, open: false, why: next ? `counts only until ${next.date}` : "every checkpoint has been read" };
  const target = k === d.checkpoints.length - 1 ? null : next.rows ?? null;
  if (target != null && graded < target) return { checkpoint: k, date: next.date, target, open: false, why: `the date has come but ${graded} graded units are short of ${target}: not a look yet, counts only` };
  return { checkpoint: k, date: next.date, target, open: true, why: "due: read once and kept" };
}

/** Benjamini-Hochberg adjusted p of the first of `ps`. */
export function bhOfFirst(ps: readonly number[]): number {
  const mine = ps[0], sorted = [...ps].sort((a, b) => a - b);
  let best = 1;
  for (let k = sorted.length - 1; k >= 0; k--) {
    best = Math.min(best, (sorted[k] * sorted.length) / (k + 1));
    if (sorted[k] === mine && (k === 0 || sorted[k - 1] < mine)) break;
  }
  return best;
}

export type Finished = { look: Look; boundary: number; stagewiseP: number | null; registerP: number | null; outcome: SequentialOutcome };
/**
 * The row to append to SEQUENTIAL_LOOKS. The whole-register step needs this look's own p among every other tried cell, and
 * the register's script only takes an entry AFTER its verdict, so the bar is worked out here first and enters otherBarsOk.
 * `others`: the p of every other cell of the whole-register family (scripts/m6-register-fdr.mjs), this entry left out.
 */
export function finishLook(entry: { id: string; registered?: unknown; sequential?: unknown }, prior: readonly Look[], read: { checkpoint: number; date: string; cell: Cell }, others: readonly number[], today: string): Finished {
  const d = designOf(entry);
  const { checkpoint, date, cell } = read;
  if (checkpoint !== prior.length) throw new Error(`checkpoint ${checkpoint} cannot follow ${prior.length} recorded looks`);
  const ts = [...prior.map((l, i) => fractionOf(d, i, l.rows)), fractionOf(d, checkpoint, cell.rows)];
  const boundsNow = boundaries(ts, d.alpha, d.spending).bounds;
  const p = cell.z == null ? null : sequentialP(ts, boundsNow, checkpoint, cell.z);
  const registerP = p == null ? null : bhOfFirst([p, ...others]);
  const look: Look = { checkpoint, date, rows: cell.rows, z: cell.z, otherBarsOk: cell.barsOk && registerP != null && registerP <= 0.05, ...(cell.dueDays < (dueDayFloors[entry.id] ?? 0) ? { tooFewDays: true as const } : {}) };
  return { look, boundary: boundsNow[checkpoint], stagewiseP: p, registerP, outcome: judgeSequential(d, [...prior, look], today) };
}
