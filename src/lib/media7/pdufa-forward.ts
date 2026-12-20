// The PDUFA run-up forward record (media7, register 2026-12-20-media7-pdufa-runup-forward). Pure: the fixed rules for
// which dated FDA decisions are logged, the cost, the graded return, and the judgement. No database, no clock.
//
// A row is written the first time the Catalysts calendar holds a PDUFA date that a company stated in its own release
// (media7/news-dates.ts pdufaOf). It is held from the close of the first session AFTER the day it was logged (so a
// release after the close is never traded at a close it came after) to the close of the last session BEFORE the
// decision date, against SPY over the same closes, less a fixed round-trip cost by price. Nothing here is advice: the
// record only says, once judged, whether such stocks drifted up into their dates more than costs.

export const PDUFA_FORWARD_ID = "2026-12-20-media7-pdufa-runup-forward";
export const PDUFA_FORWARD_KIND = "m7-pdufa";
export const PDUFA_FORWARD_VERSION = 1;
/** A date is logged only when it is at least this many calendar days after the log day. */
export const MIN_DAYS_AHEAD = 7;
/** And at most this many (a date further out is logged when it comes inside the window). */
export const MAX_DAYS_AHEAD = 180;
/** A graded hold must span at least this many sessions from entry to exit. */
export const MIN_HOLD_SESSIONS = 3;
/** The judgement: at this many graded events in cell A, or on the end day, whichever first. */
export const JUDGE_AT = 60;
export const JUDGE_END = "2027-12-31";
export const TOO_FEW = 30;

/** Round-trip cost, as a log return: 1% at an entry close of $5 or more, 2% under $5. */
export const costOf = (entryClose: number): number => (entryClose >= 5 ? 0.01 : 0.02);

const dayMs = (d: string) => Date.parse(`${d}T12:00:00Z`);
export const daysAhead = (from: string, to: string): number => Math.round((dayMs(to) - dayMs(from)) / 86_400_000);

/** Whether a PDUFA date seen on `logDay` is logged: far enough ahead to be held, near enough to be a current date. */
export const loggable = (logDay: string, date: string): boolean => {
  const d = daysAhead(logDay, date);
  return d >= MIN_DAYS_AHEAD && d <= MAX_DAYS_AHEAD;
};

export type Closes = { entry: number | null; exit: number | null; spyEntry: number | null; spyExit: number | null };
export type Graded = { net: number; gross: number; spy: number; cost: number; entryClose: number } | { ungraded: string };

/** The net excess log return of one hold, or why it cannot be graded. */
export function gradeHold(c: Closes, holdSessions: number): Graded {
  if (holdSessions < MIN_HOLD_SESSIONS) return { ungraded: "the decision date came too soon after the row" };
  if (!(c.entry && c.exit && c.entry >= 1)) return { ungraded: c.entry && c.entry < 1 ? "entry close under $1" : "no stored close at entry or exit" };
  if (!(c.spyEntry && c.spyExit)) return { ungraded: "no stored SPY close at entry or exit" };
  const gross = Math.log(c.exit / c.entry);
  const spy = Math.log(c.spyExit / c.spyEntry);
  const cost = costOf(c.entry);
  return { net: gross - spy - cost, gross, spy, cost, entryClose: c.entry };
}

/** One-sided p for mean > 0 from the t statistic, by the normal tail (n of 30 or more is judged; below that it is too few). */
function upperP(t: number): number {
  const z = t / Math.SQRT2;
  // erfc by Abramowitz-Stegun 7.1.26, enough for a p-value line.
  const s = Math.abs(z);
  const k = 1 / (1 + 0.3275911 * s);
  const e = k * (0.254829592 + k * (-0.284496736 + k * (1.421413741 + k * (-1.453152027 + k * 1.061405429)))) * Math.exp(-s * s);
  const erfc = z >= 0 ? e : 2 - e;
  return erfc / 2;
}

export type Cell = { n: number; mean: number | null; t: number | null; p: number | null; positive: number };
export function cellOf(nets: readonly number[]): Cell {
  const n = nets.length;
  if (!n) return { n, mean: null, t: null, p: null, positive: 0 };
  const mean = nets.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(nets.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  const t = n > 1 && sd > 0 ? mean / (sd / Math.sqrt(n)) : null;
  return { n, mean, t, p: t == null ? null : upperP(t), positive: nets.filter((x) => x > 0).length };
}

export type Judgement = { state: "running" | "passed" | "failed" | "too few"; a: Cell; b: Cell; holmA: number | null; holmB: number | null; text: string };

/**
 * Cell A: every graded event. Cell B (pre-named): entry close under $10. Holm across the two. Passes when cell A has
 * at least JUDGE_AT graded events at judgement, a mean above zero, and a Holm-adjusted p under 0.05.
 */
export function judge(events: ReadonlyArray<{ net: number; entryClose: number }>, today: string): Judgement {
  const a = cellOf(events.map((e) => e.net));
  const b = cellOf(events.filter((e) => e.entryClose < 10).map((e) => e.net));
  const ps = [a.p, b.p];
  let holmA: number | null = null, holmB: number | null = null;
  if (a.p != null && b.p != null) {
    const [lo, hi] = a.p <= b.p ? [0, 1] : [1, 0];
    const adj = [0, 0];
    adj[lo] = Math.min(1, 2 * ps[lo]!);
    adj[hi] = Math.min(1, Math.max(adj[lo], ps[hi]!));
    [holmA, holmB] = adj;
  } else if (a.p != null) holmA = Math.min(1, 2 * a.p);
  const due = a.n >= JUDGE_AT || today >= JUDGE_END;
  const pct = (x: number | null) => (x == null ? "-" : `${(100 * x).toFixed(1)}%`);
  const line = `${a.n} graded; mean net excess ${pct(a.mean)} (${a.positive} above zero); under $10: ${b.n}, ${pct(b.mean)}`;
  if (!due) return { state: "running", a, b, holmA, holmB, text: `Running: ${line}. Judged once at ${JUDGE_AT} graded or on ${JUDGE_END}.` };
  if (a.n < TOO_FEW) return { state: "too few", a, b, holmA, holmB, text: `Too few to tell: ${line}.` };
  const pass = (a.mean ?? 0) > 0 && holmA != null && holmA < 0.05;
  return { state: pass ? "passed" : "failed", a, b, holmA, holmB, text: `${pass ? "Passed" : "Failed"}: ${line}; Holm p ${holmA?.toFixed(3) ?? "-"}.` };
}
