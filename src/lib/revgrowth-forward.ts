// The forward record of the growth cards' revenue-continuation estimates (register 2026-12-08-revgrowth-forward).
// Pure: what a row holds when it is written, how it is graded when the next quarter is on file, and the tally the
// registered rule judges. The writer and grader are in revgrowth-forward.server.ts.
//
// A row is written once per company and reported quarter, the first time the stored figures show that quarter AND a
// scored model exists (no model, no row: nothing is back-filled). It is graded by the same rule as the history labels
// (revgrowth.ts outcomeOf): next quarter above its year-ago quarter, with the year-ago figure as stored when graded.
import { neweyWestT } from "./harness.ts";
import { chain, daysApart, estimate, outcomeOf, CONSECUTIVE, type Q, type RevClass, type RevgrowthModel } from "./revgrowth.ts";

export const FORWARD_KIND = "revgrowth-est";
export const FORWARD_ID = "2026-12-08-revgrowth-forward";
/** A company with no newer quarter this long after the next quarter's end is marked "no report". */
export const GIVE_UP_DAYS = 200;
export const MIN_GRADED = 400;
export const MIN_MONTHS = 4;
/** The registered last judging day (2026-12-08-revgrowth-forward: "or on 2027-12-31, TOO FEW TO TELL if short"). */
export const JUDGE_BY = "2027-12-31";

/**
 * The last grading day the judgement reads: the first day on which MIN_GRADED rows over MIN_MONTHS months (months
 * counted from rows with both baselines, as the judgement counts them) had been graded, else the deadline. Pure.
 */
export function judgeCut(rows: ReadonlyArray<{ day: string; month: string | null }>, deadline: string): string {
  const sorted = rows.filter((r) => r.day <= deadline).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const months = new Set<string>();
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i].month) months.add(sorted[i].month as string);
    const lastOfDay = i + 1 === sorted.length || sorted[i + 1].day !== sorted[i].day;
    if (lastOfDay && i + 1 >= MIN_GRADED && months.size >= MIN_MONTHS) return sorted[i].day;
  }
  return deadline;
}

export type ForwardDetail = {
  /** The quarters the estimate used, oldest first (rounded quarters at the middle of their range). */
  quarters: Array<[end: string, val: number]>;
  cls: RevClass;
  growthNow: number | null;
  pGrow: number | null;
  pPace: number | null;
  pYear: number | null;
  next: [number, number, number] | null;
  model: string | null;
  /** The baselines the registered rule compares against, as the history file gave them when the row was written. */
  base: number | null;
  persist: number | null;
  /** When the row was written (rows from 2026-12-09; older rows use the table's own made_at). */
  writtenAt?: string;
};
type Scored = { grew: 0 | 1; nextGrowth: number; keptPace: 0 | 1 | null; nextEnd: string; gradedOn: string };
export type ForwardOutcome =
  | Scored
  | { noReport: true; gradedOn: string }
  /** The next quarter is on file but has no usable year-ago quarter by the give-up day: closed, not judged. */
  | { noYearAgo: true; nextEnd: string; gradedOn: string }
  /**
   * The next quarter was already filed when the estimate was written (or its filing day cannot be shown to be
   * later): the outcome was public first, so the row is not a forward test. Kept with what happened, never judged.
   */
  | { notForward: true; why: string; filed: string | null; seen: Omit<Scored, "gradedOn">; gradedOn: string };

/** How old the kept SEC copy may be for the writer to trust "no newer quarter is on file" (its re-read is weekly). */
export const SEC_FRESH_DAYS = 8;

/**
 * Whether a row may be written now (graderfix 2026-12-09). The card's own figures stopped arriving on 2026-12-08
 * (their source refused the site), while outcomes are read from SEC filings: a row written from the stopped copy
 * could have its answer already on file. A row is written only when a kept SEC copy of the company, read within
 * SEC_FRESH_DAYS, holds no quarter later than the card's newest. A company the SEC holds no quarterly revenue for
 * (a foreign filer, or not on its list) is written as before: its next quarter can only arrive through the card's
 * own figures, which is forward by the writer's rule. With no copy, a failed read or an old one, the row waits.
 */
export function mayWrite(slot: string, sec: { readAt: string; status: string; newestEnd: string | null } | null | undefined, today: string): { ok: true } | { ok: false; why: "next quarter already filed" | "no fresh SEC copy to check against" } {
  if (!sec || sec.status === "error") return { ok: false, why: "no fresh SEC copy to check against" };
  if (!sec.newestEnd) return { ok: true };
  if (daysApart(slot, sec.newestEnd) > 10) return { ok: false, why: "next quarter already filed" };
  if (daysApart(sec.readAt.slice(0, 10), today) > SEC_FRESH_DAYS) return { ok: false, why: "no fresh SEC copy to check against" };
  return { ok: true };
}

/**
 * Whether a graded row was a forward one: null when it was, else why not. `fromCard` is true when the next quarter is
 * in the card's own figures (then the card did not show it when the row was written: that is the writer's rule).
 * Otherwise the SEC copy must show the quarter's filing day, and that day must be after the day the row was written.
 */
export function notForwardWhy(nextEnd: string, writtenDay: string, fromCard: boolean, sec: { filedEnd: string | null; filed: string | null } | null | undefined): { why: string; filed: string | null } | null {
  if (fromCard) return null;
  // The quarter had not ended when the row was written: it cannot have been filed.
  if (writtenDay <= nextEnd) return null;
  const known = sec?.filed && sec.filedEnd && Math.abs(daysApart(sec.filedEnd, nextEnd)) <= 10 ? sec.filed : null;
  if (known) return known > writtenDay ? null : { why: "the next quarter was filed on or before the day the estimate was written", filed: known };
  // A later period is the newest on file: this quarter was filed no later than that one.
  if (sec?.filed && sec.filedEnd && sec.filedEnd > nextEnd && sec.filed <= writtenDay) return { why: "the next quarter was filed on or before the day the estimate was written", filed: null };
  return { why: "the next quarter's filing day is not on file, so it cannot be shown to be after the estimate", filed: null };
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The row to write for a company, or null when there is nothing to record (no scored model, or no quarters). */
export function forwardRow(quarters: readonly Q[], model: RevgrowthModel | null, baselines: { baseSmall: number | null; growingSmall: number | null; shrinkingSmall: number | null } | null): { slot: string; dueAt: string; detail: ForwardDetail } | null {
  if (!model) return null;
  const qs = [...quarters].sort((a, b) => (a.end < b.end ? -1 : 1));
  const last = qs[qs.length - 1];
  if (!last) return null;
  const e = estimate(qs, model);
  if (e.cls === "too-few" || e.cls === "no-revenue") return null;
  const persist = e.growthNow == null ? null : e.growthNow > 0 ? baselines?.growingSmall ?? null : baselines?.shrinkingSmall ?? null;
  return {
    slot: last.end,
    // Graded as soon as the next quarter is stored; "due" is the day it is given up on, so a normal wait is never "overdue".
    dueAt: `${addDays(last.end, 92 + GIVE_UP_DAYS)}T00:00:00.000Z`,
    detail: { quarters: qs.slice(-12).map((q) => [q.end, q.val]), cls: e.cls, growthNow: e.growthNow, pGrow: e.pGrow, pPace: e.pPace, pYear: e.pYear, next: e.next, model: model.version, base: baselines?.baseSmall ?? null, persist },
  };
}

/** Grades a row against the quarters stored now. Null while the next quarter is not on file and the wait is not over. */
export function gradeForward(slot: string, detail: ForwardDetail, now: readonly Q[], today: string): Scored | { noReport: true; gradedOn: string } | { noYearAgo: true; nextEnd: string; gradedOn: string } | null {
  const next = now.find((q) => { const g = daysApart(slot, q.end); return g >= CONSECUTIVE[0] && g <= CONSECUTIVE[1]; });
  const over = daysApart(slot, today) > 92 + GIVE_UP_DAYS;
  if (!next) return over ? { noReport: true, gradedOn: today } : null;
  const yearAgo = now.find((q) => { const g = daysApart(q.end, next.end); return g >= 345 && g <= 385; }) ?? detail.quarters.map(([end, val]) => ({ end, val })).find((q) => { const g = daysApart(q.end, next.end); return g >= 345 && g <= 385; });
  // No year-ago quarter (or one growth cannot be read from): wait for it, but not for ever (it used to stay open and
  // be re-read on every pass).
  const giveUp = over ? ({ noYearAgo: true, nextEnd: next.end, gradedOn: today } as const) : null;
  if (!yearAgo) return giveUp;
  const R = chain(detail.quarters.map(([end, val]) => ({ end, val })));
  const o = outcomeOf(R, Math.max(0, next.val), Math.max(0, yearAgo.val));
  if (!o) return giveUp;
  return { grew: o.grew, nextGrowth: o.nextGrowth, keptPace: o.keptPace, nextEnd: next.end, gradedOn: today };
}

export type ForwardTally = {
  written: number;
  graded: number;
  noReport: number;
  /** Rows closed as not forward (the answer was on file first) and with no year-ago quarter: kept, never judged. */
  notForward?: number;
  noYearAgo?: number;
  /** Of graded rows with a chance: the chance was on the right side of 50%. */
  rightSide: number | null;
  brier: number | null;
  brierBase: number | null;
  brierPersist: number | null;
  months: number;
  verdict: "NOT YET" | "PASS" | "NO BETTER THAN THE BASE RATE" | "TOO FEW TO TELL";
  words: string;
};

/** The registered judgement: 400 graded rows over 4 months, Brier gain over both baselines with a month-cluster t of 2, three calibration groups within 6 points. */
export function forwardTally(rows: ReadonlyArray<{ detail: ForwardDetail; outcome: ForwardOutcome | null }>, today: string = new Date().toISOString().slice(0, 10)): ForwardTally {
  const allGraded = rows.filter((r): r is { detail: ForwardDetail; outcome: Extract<ForwardOutcome, { grew: 0 | 1 }> } => !!r.outcome && "grew" in r.outcome && r.detail.cls === "ok" && r.detail.pGrow != null);
  // dataaudit9 G4: "Judged once at those counts or on 2027-12-31". The judgement uses only the rows graded up to the day
  // the counts were first reached (or up to the deadline), so rows graded later cannot move a verdict already reached.
  const cut = judgeCut(allGraded.map((r) => ({ day: r.outcome.gradedOn, month: r.detail.base != null && r.detail.persist != null ? r.outcome.gradedOn.slice(0, 7) : null })), JUDGE_BY);
  const graded = allGraded.filter((r) => r.outcome.gradedOn <= cut);
  const tooFew = today >= JUDGE_BY;
  const noReport = rows.filter((r) => r.outcome && "noReport" in r.outcome).length;
  const notForward = rows.filter((r) => r.outcome && "notForward" in r.outcome).length;
  const noYearAgo = rows.filter((r) => r.outcome && "noYearAgo" in r.outcome).length;
  const n = graded.length;
  const mean = (f: (r: (typeof graded)[number]) => number) => (n ? graded.reduce((a, r) => a + f(r), 0) / n : null);
  const brier = mean((r) => ((r.detail.pGrow as number) - r.outcome.grew) ** 2);
  const withBase = graded.filter((r) => r.detail.base != null && r.detail.persist != null);
  const byMonth = new Map<string, number[][]>();
  for (const r of withBase) {
    const m = r.outcome.gradedOn.slice(0, 7);
    const y = r.outcome.grew;
    const bm = ((r.detail.pGrow as number) - y) ** 2;
    (byMonth.get(m) ?? byMonth.set(m, []).get(m)!).push([((r.detail.base as number) - y) ** 2 - bm, ((r.detail.persist as number) - y) ** 2 - bm]);
  }
  const months = [...byMonth.keys()].sort();
  const series = (j: number) => months.map((m) => { const xs = byMonth.get(m)!; return xs.reduce((a, x) => a + x[j], 0) / xs.length; });
  const tBase = neweyWestT(series(0), 1);
  const tPers = neweyWestT(series(1), 1);
  let calibrated = n >= 3;
  if (n >= 3) {
    const sorted = [...graded].sort((a, b) => (a.detail.pGrow as number) - (b.detail.pGrow as number));
    for (let g = 0; g < 3; g++) {
      const part = sorted.slice(Math.floor((g * n) / 3), Math.floor(((g + 1) * n) / 3));
      if (!part.length) continue;
      const p = part.reduce((a, r) => a + (r.detail.pGrow as number), 0) / part.length;
      const y = part.reduce((a, r) => a + r.outcome.grew, 0) / part.length;
      if (Math.abs(p - y) > 0.06) calibrated = false;
    }
  }
  const ready = n >= MIN_GRADED && months.length >= MIN_MONTHS;
  const pass = ready && tBase.mean > 0 && (tBase.t ?? 0) >= 2 && tPers.mean > 0 && (tPers.t ?? 0) >= 2 && calibrated;
  const right = n ? graded.filter((r) => ((r.detail.pGrow as number) >= 0.5) === (r.outcome.grew === 1)).length / n : null;
  const verdict: ForwardTally["verdict"] = !ready ? (tooFew ? "TOO FEW TO TELL" : "NOT YET") : pass ? "PASS" : "NO BETTER THAN THE BASE RATE";
  const words = n === 0
    ? `Live record: ${rows.length.toLocaleString("en-US")} estimate${rows.length === 1 ? "" : "s"} written, none graded yet (each is graded at the company's next report).`
    : `Live record: ${n.toLocaleString("en-US")} graded at the next report, the chance on the right side of 50% in ${Math.round((right as number) * 100)}%${verdict === "NOT YET" ? ` (judged at ${MIN_GRADED} graded over ${MIN_MONTHS} months)` : verdict === "PASS" ? "; passed its forward rule" : verdict === "TOO FEW TO TELL" ? `; too few to tell by ${JUDGE_BY}` : "; no better than the base rate"}.`;
  return { written: rows.length, graded: n, noReport, notForward, noYearAgo, rightSide: right, brier, brierBase: withBase.length ? withBase.reduce((a, r) => a + ((r.detail.base as number) - r.outcome.grew) ** 2, 0) / withBase.length : null, brierPersist: withBase.length ? withBase.reduce((a, r) => a + ((r.detail.persist as number) - r.outcome.grew) ** 2, 0) / withBase.length : null, months: months.length, verdict, words };
}

type RangedQuarter = { end: string; revenue: { lo: number; hi: number } | null };
/**
 * The card's stored quarters with the SEC-filed ones (feeds round 4, kv "sec-fundamentals:<SYMBOL>") folded in, for
 * GRADING only: a quarter on both (ends within 10 days) keeps the exact figure; a quarter only the SEC copy has (the
 * next report, once Nasdaq's figures stopped arriving) is added. The estimate itself is always written from the
 * card's own figures, as registered.
 */
export function mergeQuarters<T extends RangedQuarter>(card: readonly T[], sec: readonly T[] | null | undefined): T[] {
  const out: T[] = card.filter((q) => q && typeof q.end === "string").map((q) => ({ ...q }));
  const exact = (q: RangedQuarter) => !!q.revenue && q.revenue.lo === q.revenue.hi;
  for (const q of sec ?? []) {
    if (!q || typeof q.end !== "string" || !q.revenue) continue;
    const i = out.findIndex((x) => Math.abs(daysApart(x.end, q.end)) <= 10);
    if (i < 0) out.push({ ...q });
    else if (!exact(out[i]) && exact(q)) out[i] = { ...q, end: out[i].end };
  }
  return out.sort((a, b) => (a.end < b.end ? -1 : 1));
}
