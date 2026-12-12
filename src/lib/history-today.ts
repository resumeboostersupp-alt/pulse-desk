// "History says" on Today (insights round, stage B): the market-history cells that PASSED their registered test
// (round history-study-2026-12-07), said only on the days they are true. The readings are the frozen ones of
// history-signals.ts (the forward entry 2026-12-07-history-signals-forward); every figure is read from
// history-results.ts. Passed on history only: the forward record is filling in, and no model, order or size uses them.
// Pure: no network, no database; the caller hands in the clock and, when it has them, SPY's daily closes.
import { historyResults } from "./history-results.ts";
import { historyPct, type HistoryCell, type HistoryEntry } from "./history-study.ts";
import { historyFlags, isPreHoliday } from "./history-signals.ts";
import { addDays, isSession, lastClosedSession, newYorkNow, nextSession, CLOSE_MINUTE } from "./nyse-calendar.ts";

export const HISTORY_FORWARD_ID = "2026-12-07-history-signals-forward";

export type HistoryLine = { id: string; registerId: string; title: string; text: string; caveat: string };
export type HistoryToday = {
  /** The session the calendar reading is about: today while it has not closed, else the next one. */
  session: string;
  lines: HistoryLine[];
  /** Whether the two price readings could be worked out (they need over five years of SPY closes). */
  priceRead: boolean;
};

const cell = (key: "extremes" | "seasonality", id: string): { c: HistoryCell; registerId: string } | null => {
  const e = historyResults[key] as unknown as HistoryEntry & { registerId: string };
  const c = e.cells.find((x) => x.id === id && x.verdict === "passed");
  return c ? { c, registerId: e.registerId } : null;
};

/** "+0.27% before 2006, +0.13% since (t 2.0 since, two standard errors on its own)", from the cell's own figures. */
export function cellFigures(c: HistoryCell): string {
  const t = c.heldOut.t;
  const own = t != null && Math.abs(t) >= 1.96 ? "two standard errors on its own" : "short of two standard errors on its own";
  return `${historyPct(c.discover.d, 2)} before 2006, ${historyPct(c.heldOut.d, 2)} since (t ${t?.toFixed(1) ?? "–"} since: ${own})`;
}

const CAVEAT = "Passed on history only, before costs. The forward record is filling in; no model, buying window, order or size uses it.";
const longDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** The session a calendar reading is about at `nowMs`: today's while it has not closed, else the next. */
export function sessionInView(nowMs: number): string {
  const ny = newYorkNow(nowMs);
  return isSession(ny.day) && ny.minute < CLOSE_MINUTE ? ny.day : nextSession(ny.day);
}

/** The weekday closure that makes `session` a pre-holiday session, or null. */
export function holidayAfter(session: string): string | null {
  const next = nextSession(session);
  for (let d = addDays(session, 1); d < next; d = addDays(d, 1)) {
    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (wd >= 1 && wd <= 5) return d;
  }
  return null;
}

/**
 * `spyBars`: SPY's daily bars as the page holds them (time in ms, close), oldest first; null when it has none. A bar
 * of a session that has not closed is left out, so the price readings are at the last finished close. The page's
 * closes are split-adjusted, not dividend-adjusted as the test's were: over 5 and 20 sessions the difference is a
 * fraction of a percent, and the line says "among", not a figure.
 */
export function historyToday(nowMs: number, spyBars: ReadonlyArray<{ t: number; c: number }> | null): HistoryToday {
  const lastClosed = lastClosedSession(nowMs);
  const spyCloses = spyBars ? spyBars.filter((b) => Number.isFinite(b.c) && b.c > 0 && newYorkNow(b.t).day <= lastClosed).map((b) => b.c) : null;
  const session = sessionInView(nowMs);
  const today = newYorkNow(nowMs).day;
  const lines: HistoryLine[] = [];
  const pre = cell("seasonality", "S1");
  if (pre && isPreHoliday(session)) {
    const closed = holidayAfter(session);
    lines.push({
      id: "S1",
      registerId: pre.registerId,
      title: `${session === today ? "Today" : longDay(session)} is the session before a market holiday${closed ? ` (closed ${longDay(closed)})` : ""}`,
      text: `On US stocks since 1926 that session averaged more than other sessions: ${cellFigures(pre.c)}. It beat T-bills ${Math.round((pre.c.heldOut.hitFlagged ?? 0) * 100)} times in 100 since 2006 against ${Math.round((pre.c.heldOut.hitOther ?? 0) * 100)} for other sessions.`,
      caveat: `A small average for one session, smaller since 2006. ${CAVEAT}`,
    });
  }
  const flags = spyCloses && spyCloses.length ? historyFlags(spyCloses) : { worstWeek: null, bestMonth: null };
  const w = cell("extremes", "W5-5");
  if (w && flags.worstWeek === true) {
    lines.push({ id: "W5-5", registerId: w.registerId, title: "SPY's last 5 sessions are among its worst in ten years (bottom 2 in 100)", text: `On US stocks since 1926, the 5 sessions after such a week beat other sessions' next 5 on average: ${cellFigures(w.c)}.`, caveat: `An average over few episodes; it did not hold on its own since 2006. ${CAVEAT}` });
  }
  const b5 = cell("extremes", "B20-5");
  const b20 = cell("extremes", "B20-20");
  if (flags.bestMonth === true && (b5 || b20)) {
    const parts = [b5 ? `the next 5 sessions ${cellFigures(b5.c)}` : null, b20 ? `the next 20 sessions ${cellFigures(b20.c)}` : null].filter(Boolean).join("; ");
    lines.push({ id: "B20", registerId: (b5 ?? b20)!.registerId, title: "SPY's last 20 sessions are among its best in ten years (top 2 in 100)", text: `On US stocks since 1926 the rise tended to carry on, against other sessions: ${parts}.`, caveat: `An average over few episodes. ${CAVEAT}` });
  }
  return { session, lines, priceRead: flags.worstWeek != null && flags.bestMonth != null };
}
