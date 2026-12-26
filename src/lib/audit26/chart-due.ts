// audit26 (register 2026-12-26-audit26-squeeze-under10-chart-for-session, procedural amendment of the squeeze records):
// when the Under $10 context step reads a stock's Yahoo chart again, and when a session's squeeze records may be
// written. Pure. Before: a chart was read again 20 hours after its last read at any hour, so at the records' write
// (about two hours after the close) about half the Under $10 rows were a session behind and left out, and the rows
// read during the session were scored on an unfinished bar (12 stored v1 records: 1,051 of 2,122 rows left out).
import { sessionCloseMs } from "../nyse-calendar.ts";

/** The context step's own settle rule: a session's bars are final 20 minutes after its NYSE close. */
export const SETTLE_MINUTES = 20;
/** The latest a session's records wait for the charts: its close plus 6 hours. */
export const WAIT_LIMIT_MS = 6 * 3600_000;

/** When session `day` settled (close + 20 minutes), or null for a day that is not a session. */
export function settledAt(day: string): number | null {
  const close = sessionCloseMs(day);
  return close == null ? null : close + SETTLE_MINUTES * 60_000;
}

/** A tracked stock's chart is due when it has none, or when its last read came before the newest settled session settled. */
export function chartDue(chart: { at?: number | null } | null | undefined, marketLast: string): boolean {
  if (!chart || !Number.isFinite(chart.at)) return true;
  const settled = settledAt(marketLast);
  return settled != null && (chart.at as number) < settled;
}

/** What the context step reports after each run: the tracked charts still due for the newest settled session. */
export type ChartsFor = { session: string; due: number; tracked: number; at: number };

/**
 * Whether the records of session `day` may be written now: the context step has reported, for `day` (or a later
 * session), no tracked chart left to read; or `day`'s close was at least 6 hours ago. `due` is what the step last
 * reported for `day` (null when it has not reported for it yet).
 */
export function recordsReady(cf: ChartsFor | null | undefined, day: string, nowMs: number): { ready: boolean; due: number | null; why: string } {
  const close = sessionCloseMs(day);
  const due = cf && cf.session === day ? cf.due : null;
  if (cf && cf.session > day) return { ready: true, due: 0, why: "the context step has moved on to a later session" };
  if (due === 0) return { ready: true, due, why: "every tracked Under $10 chart was read after the session settled" };
  if (close != null && nowMs >= close + WAIT_LIMIT_MS) return { ready: true, due, why: "6 hours after the close" };
  return { ready: false, due, why: due == null ? "the context step has not run since the session settled" : `${due} Under $10 chart${due === 1 ? "" : "s"} still to read after the close` };
}
