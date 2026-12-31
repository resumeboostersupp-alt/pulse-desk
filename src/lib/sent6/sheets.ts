// sent6: what the sheets of a workbook hold, without one reading: names, how many months, and the words of their first
// rows. Pure. Whether a sheet is ever used is decided in a register entry first, so no number may leave the site here.
import type { SheetRows } from "../outside/activity-feeds.ts";

/** Months of past a survey line needs before it may speak: 24 earlier ones (sent5's rule) and the month itself. */
export const MONTHS_NEEDED = 25;
export type SheetOutline = { name: string; rows: number; columns: number; months: number; first: string | null; last: string | null; enough: boolean; head: string[][] };

const MONTH = /^(?:19|20)\d{2}(?:0[1-9]|1[0-2])$/;
const isNumber = (v: string) => v.trim() !== "" && Number.isFinite(Number(v));
/** A cell as it may be told: a month in the first column and words as they are, any other number as "#". */
const told = (col: string, v: string) => (isNumber(v) && !(col === "A" && MONTH.test(v)) ? "#" : v.trim().slice(0, 160));

export function outlineOf(name: string, all: SheetRows, headRows = 6, headCells = 14): SheetOutline {
  const rows = all.filter((r) => Object.values(r).some((v) => v.trim() !== ""));
  const months = rows.flatMap((r) => (r.A && MONTH.test(r.A) ? [r.A] : [])).sort();
  return {
    name, rows: rows.length, columns: Math.max(0, ...rows.map((r) => Object.keys(r).length)),
    months: new Set(months).size, first: months[0] ?? null, last: months.at(-1) ?? null, enough: new Set(months).size >= MONTHS_NEEDED,
    head: rows.slice(0, headRows).map((r) => Object.entries(r).slice(0, headCells).map(([c, v]) => told(c, v))),
  };
}
