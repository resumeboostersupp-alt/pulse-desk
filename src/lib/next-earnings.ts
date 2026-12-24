// tabs22 (Best buys): each BUY row says when the company next reports. A BUY two days before earnings carries a gap
// risk the call itself does not see; the row showed the call, its record and the move since, never the date. Built from
// the earnings dates the site already stores per company (kv catalysts:<SYMBOL>, written by the catalysts step from
// Nasdaq's per-stock date and its whole-market calendar), read for the page's rows in one query. No new source, no
// call or order changes. Pure.

import type { CompanyRecord } from "./catalysts.ts";

/** One company's next report as stored: the day, before the open (b) or after the close (a), and when it was read. */
export type NextEarnings = { date: string | null; timing: "b" | "a" | null; confirmed: boolean; readAt: string };

/** A stored record's date read for `today` (New York day). Null when the company's earnings were never read. */
export function nextEarningsOf(rec: Pick<CompanyRecord, "earnings" | "earningsAt"> | null | undefined, today: string): NextEarnings | null {
  if (!rec?.earningsAt) return null;
  const e = rec.earnings;
  const date = e?.date && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.date >= today ? e.date : null;
  return {
    date,
    timing: date ? (e?.timing === "before the open" ? "b" : e?.timing === "after the close" ? "a" : null) : null,
    confirmed: !!(date && e?.confirmed),
    readAt: rec.earningsAt,
  };
}

/** The catalysts step re-reads a company's date every 3 days (daily inside two weeks of it); past one cycle the date is called old (amber). */
export const EARNINGS_OLD_DAYS = 3;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);

/**
 * The row's words: "Earnings Thu Jan 29 after close, in 9 days", "Earnings: none on the calendar ahead (read Dec 18)",
 * "Earnings: not read for this company". `old` when the date was read more than EARNINGS_OLD_DAYS ago (shown amber).
 */
export function earningsLine(e: NextEarnings | null | undefined, today: string, now: number): { text: string; old: boolean; title: string } {
  if (!e) return { text: "Earnings: not read for this company", old: false, title: "The site holds no earnings date for this company." };
  const readMs = Date.parse(e.readAt);
  const ageDays = Number.isFinite(readMs) ? Math.floor((now - readMs) / 86_400_000) : null;
  const read = Number.isFinite(readMs) ? `${MONTHS[new Date(readMs).getUTCMonth()]} ${new Date(readMs).getUTCDate()}` : "an unknown day";
  const old = ageDays == null || ageDays > EARNINGS_OLD_DAYS;
  const title = `Stored earnings date, read ${read}${ageDays != null ? ` (${ageDays} day${ageDays === 1 ? "" : "s"} ago)` : ""}; the site's catalysts store (Alpha Vantage's earnings calendar since Nasdaq refused the site on 2026-12-08). Not advice.`;
  if (!e.date) return { text: `Earnings: none on the calendar ahead (read ${read})`, old, title };
  const d = new Date(dayMs(e.date));
  const days = Math.round((dayMs(e.date) - dayMs(today)) / 86_400_000);
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()];
  const when = days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
  const timing = e.timing === "b" ? " before open" : e.timing === "a" ? " after close" : "";
  return { text: `Earnings ${wd} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}${timing}, ${when}${e.confirmed ? "" : " (expected)"}`, old, title };
}

/**
 * tabs39: the chip's words. The live key shot (CCL on a phone) showed "Next earnings: none on the calendar ahead (read
 * Dec 18)" wrapping to two lines inside a round pill. The chip now says "none ahead" (the hover still names the store and the read day),
 * and its corners are rounded-2xl: one line still reads as a pill, while a line that must wrap (a long dated one on a
 * narrow phone) gets a box that follows its text instead of a stadium shape cutting through it.
 */
export function chipWords(text: string): string {
  return text.replace(/^Earnings:? /, "Next earnings: ").replace("none on the calendar ahead (read ", "none ahead (read ");
}

/**
 * tabs23: the same date in a table cell's few words: "Mar 10 · 9d", "today", "tomorrow" (a "~" before the day when
 * the date is expected, not confirmed), "none ahead", "not read". The full line (earningsLine) goes in its hover text.
 */
export function earningsShort(e: NextEarnings | null | undefined, today: string): string {
  if (!e) return "not read";
  if (!e.date) return "none ahead";
  const days = Math.round((dayMs(e.date) - dayMs(today)) / 86_400_000);
  if (days === 0) return `${e.confirmed ? "" : "~"}today`;
  if (days === 1) return `${e.confirmed ? "" : "~"}tomorrow`;
  const d = new Date(dayMs(e.date));
  return `${e.confirmed ? "" : "~"}${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()} · ${days}d`;
}

/** Inside this many days a report is close enough to colour the cell (gap risk the row's own reading does not see). */
export const EARNINGS_SOON_DAYS = 7;

/** Whether the next report falls inside EARNINGS_SOON_DAYS (today included). */
export function earningsSoon(e: NextEarnings | null | undefined, today: string): boolean {
  if (!e?.date) return false;
  const days = Math.round((dayMs(e.date) - dayMs(today)) / 86_400_000);
  return days >= 0 && days <= EARNINGS_SOON_DAYS;
}
