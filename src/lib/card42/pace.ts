// card42: how far a count is and whether it can be enough by its day. It is handed numbers of cases and days and nothing else: no
// price, no ending, no sum of money can reach it. Pure.
import type { Part, Season } from "./kinds.ts";

/** What is counted of one part: cases written down, the days they fall on, and the first day one was written. */
export type Count = { cases: number; days: number; first: string | null };
/** `since`: the day the switch was turned on; null while it is off. */
export type Pace =
  | { is: "off" } | { is: "due" } | { is: "none"; days: number } | { is: "early" }
  | { is: "enough"; by: string; aWeek: number } | { is: "short"; aWeek: number; likely: number } | { is: "cannot" };
/** Fewer finished days than this since the first case: too early to say. */
export const PACE_DAYS = 7;
/** This many days of season with nothing written is itself an answer: at that pace it will not be enough. */
export const SILENT_DAYS = 30;

const DAY = 86_400_000;
export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** How full a day is: 0 when no such bet exists on it. A stretch may run over the new year. */
export function weightOf(day: string, season: Season): number {
  const d = day.slice(5);
  let w = 0;
  for (const [from, to, x] of season) if (from <= to ? d >= from && d <= to : d >= from || d <= to) w = Math.max(w, x);
  return w;
}
/** Days of season from one day to another, both counted, each by how full it is. */
export function seasonDays(from: string, to: string, season: Season): number {
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) n += weightOf(d, season);
  return n;
}
const calendarDays = (from: string, to: string, season: Season): number => { let n = 0; for (let d = from; d <= to; d = addDays(d, 1)) if (weightOf(d, season) > 0) n++; return n; };

export function paceOf(p: Part, c: Count, season: Season, since: string | null, today: string): Pace {
  if (today >= p.on) return { is: "due" };
  if (c.cases >= p.units && c.days >= p.days) return { is: "enough", by: today, aWeek: 0 };
  if (calendarDays(today, p.by, season) < p.days - c.days || today > p.by) return { is: "cannot" };
  if (since == null) return { is: "off" };
  const start = c.first ?? since, gone = seasonDays(start, today, season);
  if (!c.cases || c.first == null) return gone > SILENT_DAYS ? { is: "short", aWeek: 0, likely: 0 } : { is: "none", days: Math.floor(gone) };
  if (seasonDays(start, addDays(today, -1), season) < PACE_DAYS) return { is: "early" };
  const cases = c.cases / gone, days = Math.min(1, c.days / gone);
  let n = c.cases, m = c.days;
  for (let d = addDays(today, 1); d <= p.by; d = addDays(d, 1)) {
    const w = weightOf(d, season);
    n += w * cases;
    m += w * days;
    if (n >= p.units - 1e-9 && m >= p.days - 1e-9) return { is: "enough", by: d, aWeek: cases * 7 };
  }
  return { is: "short", aWeek: cases * 7, likely: Math.floor(n) };
}
/** How many a week, in season, are needed from tomorrow on; null when no day is left. */
export function neededAWeek(p: Part, c: Count, season: Season, today: string): number | null {
  const left = seasonDays(addDays(today, 1), p.by, season);
  return left > 0 ? Math.max(0, Math.round((70 * (p.units - c.cases)) / left) / 10) : null;
}
