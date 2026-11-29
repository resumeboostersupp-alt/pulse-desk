// Pure arithmetic on feed data. No network calls live here, so every function can be tested offline.
import type { BoardRow } from "./market.functions.ts";

export type Fact = { start?: string; end?: string; val?: number; form?: string; fp?: string; filed?: string };
export type Quarter = { end: string; val: number; form: string };

export const REVENUE_TAGS = [
  "RevenueFromContractWithCustomerExcludingAssessedTax",
  "Revenues",
  "RevenueFromContractWithCustomerIncludingAssessedTax",
  "SalesRevenueNet",
];

export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/**
 * Three-month revenue figures, oldest first. A filing also reports the
 * year-to-date total for the same end date, so every fact is kept or dropped
 * by the length of its period. The fourth quarter is never filed on its own:
 * it is the full year minus the first nine months.
 */
export function quarterlyRevenue(facts: Fact[]): Quarter[] {
  const newest = new Map<string, Fact>();
  for (const row of facts) {
    if (!row.start || !row.end || row.val == null || !row.form) continue;
    if (row.form !== "10-Q" && row.form !== "10-K") continue;
    const key = `${row.start}|${row.end}`;
    const seen = newest.get(key);
    if (!seen || (row.filed ?? "") > (seen.filed ?? "")) newest.set(key, row);
  }
  const quarters = new Map<string, Quarter>();
  const rows = [...newest.values()];
  for (const row of rows) {
    const span = daysBetween(row.start!, row.end!);
    if (span >= 80 && span <= 100) quarters.set(row.end!, { end: row.end!, val: row.val!, form: row.form! });
  }
  for (const year of rows) {
    const span = daysBetween(year.start!, year.end!);
    if (span < 350 || span > 380 || quarters.has(year.end!)) continue;
    const nine = rows.find((row) => row.start === year.start && daysBetween(row.start!, row.end!) >= 260 && daysBetween(row.start!, row.end!) <= 285);
    if (nine) quarters.set(year.end!, { end: year.end!, val: year.val! - nine.val!, form: year.form! });
  }
  return [...quarters.values()].sort((a, b) => a.end.localeCompare(b.end));
}

export const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Sorts KXHIGHCHI-26NOV30, KXCPIYOY-26DEC and KXGTEMP-27 by date. Plain text order puts December before November. */
export function eventKey(id: string): number {
  const tail = id.split("-").slice(1).join("-");
  const year4 = tail.match(/^(\d{4})$/);
  if (year4) return (Number(year4[1]) - 2000) * 10000;
  const match = tail.match(/^(\d{2})([A-Z]{3})?(\d{2})?/i);
  if (!match) return Number.MAX_SAFE_INTEGER;
  const month = match[2] ? MONTHS.indexOf(match[2].toUpperCase()) + 1 : 0;
  return Number(match[1]) * 10000 + month * 100 + (match[3] ? Number(match[3]) : 0);
}

/** Four rows around the part of the book that is still in play. */
export function pickRows(rows: BoardRow[]): BoardRow[] {
  const numbered = rows
    .map((row) => ({ row, strike: Number((row.label.match(/-?\d+(?:\.\d+)?/) ?? [])[0]) }))
    .filter((item) => Number.isFinite(item.strike))
    .sort((a, b) => a.strike - b.strike);
  if (numbered.length < 2) return [...rows].sort((a, b) => Math.abs(a.crowd - 0.5) - Math.abs(b.crowd - 0.5)).slice(0, 4);
  const crowds = numbered.map((item) => item.row.crowd);
  const falling = crowds.every((c, i) => i === 0 || c <= crowds[i - 1] + 0.02);
  const rising = crowds.every((c, i) => i === 0 || c >= crowds[i - 1] - 0.02);
  let centre: number;
  if ((falling || rising) && Math.abs(crowds[0] - crowds[crowds.length - 1]) > 0.2) {
    // "Above X" ladders: the interesting rung is where the price crosses 50%.
    centre = numbered.findIndex((item) => (falling ? item.row.crowd < 0.5 : item.row.crowd >= 0.5));
    if (centre < 0) centre = numbered.length - 1;
  } else {
    // Range buckets: the interesting bucket is the crowd's favorite.
    centre = crowds.indexOf(Math.max(...crowds));
  }
  const start = Math.max(0, Math.min(centre - 1, numbered.length - 4));
  return numbered.slice(start, start + 4).map((item) => item.row);
}
