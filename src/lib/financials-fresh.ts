// Is the quarter a page shows the newest one the company has reported? (owner 2026-12-06, found on the live Explosive
// tab: Build-A-Bear "Earnings reported 2026-12-03" beside figures for the "Quarter to 2026-08-01, 125 days old".)
// Pure. The rule:
// - The last reported earnings date per company comes from the catalysts reader (Nasdaq's earnings-date page, with the
//   fiscal quarter it covers) and the Explosive board's earnings calendar (date only); catalysts.server.ts keeps it in
//   kv "earnings-reported".
// - The shown quarter is OLDER than the reported one when the report names a fiscal quarter at least two months after
//   the shown quarter's end (52-53 week years put the same quarter a month either side), or, with no fiscal quarter
//   named, when the report came more than REPORT_LAG_DAYS after the shown quarter ended (a quarter's own report comes
//   well inside that).
// - Until the newer quarter is read, every page labels the figures in amber with STALE_NOTE, and the company-figures
//   readers ask for that company again once a day (their usual pace and host rules) for up to CHASE_DAYS after the report.

import { newYorkNow } from "./nyse-calendar.ts";

export type Reported = { date: string; fq: string | null };
/** Symbol to [date, fiscal quarter or ""], the compact stored shape of kv "earnings-reported". */
export type ReportedMap = Record<string, [string, string]>;

/** A report later than this many days after a quarter ended is for a later quarter. */
export const REPORT_LAG_DAYS = 95;
/** The readers chase a newer quarter for this many days after the report, then go back to their weekly pace. */
export const CHASE_DAYS = 30;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86400000);
const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** "Oct 2026", "Oct/2026" or "October 2026" to a month count (year * 12 + month index); null otherwise. */
export function fqMonths(fq: string | null | undefined): number | null {
  const m = typeof fq === "string" ? fq.trim().match(/^([A-Za-z]{3})[a-z]*[\s/-]+(\d{4})$/) : null;
  if (!m) return null;
  const i = MONTHS.indexOf(m[1].toLowerCase());
  return i < 0 ? null : Number(m[2]) * 12 + i;
}
const dayMonths = (day: string): number => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;

/**
 * The reported date when the company has reported a quarter newer than `quarterEnd` on or before `today`; else null.
 */
export function newerReported(quarterEnd: string | null | undefined, rep: Reported | null | undefined, today: string): string | null {
  if (!isDay(quarterEnd) || !rep || !isDay(rep.date) || rep.date > today || rep.date <= quarterEnd) return null;
  const fq = fqMonths(rep.fq);
  if (fq != null) return fq - dayMonths(quarterEnd) >= 2 ? rep.date : null;
  return daysBetween(quarterEnd, rep.date) > REPORT_LAG_DAYS ? rep.date : null;
}

/** The amber label shown beside figures that a newer report has overtaken. */
export const staleNote = (date: string): string => `Newer quarter reported ${date}, not yet in our source`;

/**
 * Whether a report dated `date` is out at this moment, by the New York clock: on an earlier New York day; on the day
 * itself once the session has opened for a report before the open (or with no timing given), and from 16:00 for a
 * report after the close. Until formulas1 (2026-12-21) the catalysts reader compared the UTC date, so after 19:00 New
 * York (20:00 in summer) the next day's reports already counted as out.
 */
export function reportIsOut(date: string, timing: string | null | undefined, nowMs: number): boolean {
  const ny = newYorkNow(nowMs);
  if (date < ny.day) return true;
  if (date > ny.day) return false;
  return timing === "after the close" ? ny.minute >= 16 * 60 : true;
}

/**
 * True when a reader should ask for the company again now: a newer quarter was reported, it is not in the stored
 * figures, the report was within CHASE_DAYS, and the last read was before the report or more than a day ago.
 */
export function chaseDue(quarterEnd: string | null | undefined, readAt: string | null | undefined, rep: Reported | null | undefined, nowMs: number): boolean {
  // The New York day (formulas1): the UTC date runs five hours ahead in the evening.
  const today = newYorkNow(nowMs).day;
  const date = newerReported(quarterEnd, rep, today);
  if (!date || daysBetween(date, today) > CHASE_DAYS) return false;
  const t = readAt ? Date.parse(readAt) : NaN;
  if (!Number.isFinite(t)) return true;
  return new Date(t).toISOString().slice(0, 10) < date || nowMs - t > 86400_000;
}

/** One entry of the stored map, or null. */
export function reportedOf(map: ReportedMap | null | undefined, symbol: string): Reported | null {
  const v = map?.[symbol];
  return Array.isArray(v) && isDay(v[0]) ? { date: v[0], fq: typeof v[1] === "string" && v[1] ? v[1] : null } : null;
}

/** Adds a report to the map when it is newer than what is kept (never a future date). Returns true on a change. */
export function noteReported(map: ReportedMap, symbol: string, date: string | null | undefined, fq: string | null | undefined, today: string): boolean {
  if (!isDay(date) || date > today) return false;
  const cur = map[symbol];
  if (cur && cur[0] > date) return false;
  if (cur && cur[0] === date && (cur[1] || !fq)) return false;
  map[symbol] = [date, fq ?? (cur && cur[0] === date ? cur[1] : "")];
  return true;
}

/** How many companies show a quarter older than their last report: the daily health count. */
export function countStale(rows: Iterable<{ symbol: string; quarterEnd: string | null }>, map: ReportedMap | null | undefined, today: string): { stale: number; checked: number; symbols: string[]; filingDue: number } {
  let checked = 0;
  let filingDue = 0;
  const symbols: string[] = [];
  for (const r of rows) {
    const rep = reportedOf(map, r.symbol);
    if (!rep || !isDay(r.quarterEnd)) continue;
    checked++;
    const date = newerReported(r.quarterEnd, rep, today);
    if (!date) continue;
    symbols.push(r.symbol);
    if (daysBetween(date, today) <= FILING_LAG_DAYS) filingDue++;
  }
  return { stale: symbols.length, checked, symbols: symbols.sort(), filingDue };
}

/**
 * jobs1 (2026-12-20): the quarterly report (10-Q) reaches the SEC up to 40 days after the earnings release for the
 * largest filers, 45 for the rest; the site's figures come from that filing since Nasdaq refused the site (2026-12-08).
 * A company inside this many days of its release is waiting for its filing, not missed by a reader.
 */
export const FILING_LAG_DAYS = 45;
