// When a written swing row may be graded (graderfix, 2026-12-09). Pure. Used by both swing graders
// (swing.server.ts gradeSwing, swing2.server.ts gradeSwing2).
//
// THE FAULT THIS REPLACES. A session's record was closed as soon as ANY one of its rows could be graded; every row
// whose window had no stored close yet (a short scan, a missing SPY day) was then counted "no close" for good. The loss
// was not random: a row that hit its stop or target early can never be the one that is missing a late close, so the
// rows that ran their whole window dropped out and the early exits stayed.
//
// THE RULE NOW. Each row is in one of four states, and a session closes only when no row is waiting:
//   graded   the registered trade, from stored closes (the price basis is unchanged: screen_days as stored).
//   wait     it cannot be graded YET: its own day, a close of its window or SPY's close for its entry or exit day is
//            not stored, or its closes hold a split-sized one-day jump the "price adjustments" step has not checked.
//   held     its trade (the record's day through the exit day) spans a recorded split. The stored closes on the two
//            sides are on different share bases, so the registered grade would be wrong by the split's size. Whether
//            such rows are graded on adjusted closes is an owner decision (math3 decision 4); until then the row is
//            named in the outcome with this reason and is not graded.
//   none     it can never be graded, with the reason: no usable ATR on the record, no entry close, or (only after the
//            give-up day) the window or SPY never arrived.
// After GIVE_UP_DAYS calendar days from the record's day every row still waiting is settled with its reason, so a
// delisted name cannot hold a session open for ever.
import { SUSPECT_DOWN, SUSPECT_UP } from "./price-adjustments.ts";
import { tradeAt, type Trade } from "./swing-rules.ts";

/** Calendar days after the record's day before a row still waiting is settled as ungradeable (was 60 for an all-missing session). */
export const GIVE_UP_DAYS = 60;
export const HELD_SPLIT = "held: split in window";
export const HELD_UNCHECKED = "held: a split-sized jump in window was never checked";

/** What is on file about a stock's share basis over a record's days. */
export type SplitFacts = {
  /** price_adjustments.effective days (the first day on the new basis). */
  effective: readonly string[];
  /** closes_daily.adj_factor by day, where that table has the stock. */
  factor: ReadonlyMap<string, number>;
  /** Days whose jump from the stored close before was checked and found to be a real move ("no split"). */
  realMove: ReadonlySet<string>;
};
export const NO_SPLIT_FACTS: SplitFacts = { effective: [], factor: new Map(), realMove: new Set() };

export type RowVerdict = { state: "graded"; trade: Trade; spyIn: number; spyOut: number } | { state: "wait" | "held" | "none"; why: string };

/** Whether a split is on record between `from` (exclusive: the record's day, where ATR and the trigger were read) and `to` (inclusive). */
export function splitBetween(facts: SplitFacts, from: string, to: string): boolean {
  if (facts.effective.some((e) => e > from && e <= to)) return true;
  let lo = Infinity;
  let hi = -Infinity;
  for (const [day, f] of facts.factor) {
    if (day < from || day > to || !(f > 0)) continue;
    lo = Math.min(lo, f);
    hi = Math.max(hi, f);
  }
  return hi > 0 && lo > 0 && Number.isFinite(lo) && hi / lo > 1 + 1e-9;
}

/**
 * One row's state. `days`/`closes` are the stock's stored closes from the record's day on (index 0 must be that day);
 * `pastGiveUp` settles every wait.
 */
export function judgeRow(a: { recDay: string; days: readonly string[]; closes: readonly number[]; atr: number; hold: number | undefined; spy: ReadonlyMap<string, number>; facts?: SplitFacts; pastGiveUp: boolean }): RowVerdict {
  const facts = a.facts ?? NO_SPLIT_FACTS;
  const settle = (waitWhy: string, endState: "held" | "none", endWhy: string): RowVerdict => (a.pastGiveUp ? { state: endState, why: endWhy } : { state: "wait", why: waitWhy });
  if (!a.hold) return { state: "none", why: "no window for its family" };
  if (!(a.atr > 0)) return { state: "none", why: "no usable ATR on the record" };
  if (!a.days.length || a.days[0] !== a.recDay) return settle("its own day's close is not stored", "none", "no stored close on its own day");
  const covered = a.closes.length - 1 >= a.hold + 1;
  if (a.closes.length > 1 && !(a.closes[1] > 0)) return { state: "none", why: "no entry close" };
  const tr = tradeAt(a.days, a.closes, 0, a.atr, a.hold);
  if (!tr) {
    if (covered) return { state: "none", why: "no entry close" };
    // Not covered: at the give-up day, say why if a split is the likely reason the name stopped; else the plain reason.
    const last = a.days[a.days.length - 1];
    if (a.pastGiveUp && splitBetween(facts, a.recDay, last)) return { state: "held", why: HELD_SPLIT };
    return settle("its window has not ended in the stored closes", "none", "its window was never covered by stored closes");
  }
  if (splitBetween(facts, a.recDay, tr.exitDay)) return { state: "held", why: HELD_SPLIT };
  const xi = a.days.indexOf(tr.exitDay);
  for (let k = 1; k <= xi; k++) {
    const jump = a.closes[k] / a.closes[k - 1];
    if ((jump >= SUSPECT_UP || jump <= SUSPECT_DOWN) && !facts.realMove.has(a.days[k])) return settle("a split-sized jump in its window is not checked yet", "held", HELD_UNCHECKED);
  }
  const spyIn = a.spy.get(tr.entryDay);
  const spyOut = a.spy.get(tr.exitDay);
  if (!(typeof spyIn === "number" && spyIn > 0) || !(typeof spyOut === "number" && spyOut > 0)) return settle("SPY's close for its entry or exit day is not stored", "none", "no SPY close for its entry or exit day");
  return { state: "graded", trade: tr, spyIn, spyOut };
}

/** A row left ungraded when its session closed: [symbol, tag (family, or top-20 flag), reason]. */
export type Ungraded = [string, string | number, string];

/** The grader's note part for rows not graded, grouped by reason. */
export function ungradedNote(rows: readonly Ungraded[]): string {
  if (!rows.length) return "";
  const by = new Map<string, number>();
  for (const r of rows) by.set(r[2], (by.get(r[2]) ?? 0) + 1);
  return `; not graded: ${[...by].map(([why, n]) => `${n} ${why}`).join(", ")}`;
}
