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
};
export type ForwardOutcome = { grew: 0 | 1; nextGrowth: number; keptPace: 0 | 1 | null; nextEnd: string; gradedOn: string } | { noReport: true; gradedOn: string };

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
export function gradeForward(slot: string, detail: ForwardDetail, now: readonly Q[], today: string): ForwardOutcome | null {
  const next = now.find((q) => { const g = daysApart(slot, q.end); return g >= CONSECUTIVE[0] && g <= CONSECUTIVE[1]; });
  if (!next) return daysApart(slot, today) > 92 + GIVE_UP_DAYS ? { noReport: true, gradedOn: today } : null;
  const yearAgo = now.find((q) => { const g = daysApart(q.end, next.end); return g >= 345 && g <= 385; }) ?? detail.quarters.map(([end, val]) => ({ end, val })).find((q) => { const g = daysApart(q.end, next.end); return g >= 345 && g <= 385; });
  if (!yearAgo) return null;
  const R = chain(detail.quarters.map(([end, val]) => ({ end, val })));
  const o = outcomeOf(R, Math.max(0, next.val), Math.max(0, yearAgo.val));
  if (!o) return null;
  return { grew: o.grew, nextGrowth: o.nextGrowth, keptPace: o.keptPace, nextEnd: next.end, gradedOn: today };
}

export type ForwardTally = {
  written: number;
  graded: number;
  noReport: number;
  /** Of graded rows with a chance: the chance was on the right side of 50%. */
  rightSide: number | null;
  brier: number | null;
  brierBase: number | null;
  brierPersist: number | null;
  months: number;
  verdict: "NOT YET" | "PASS" | "NO BETTER THAN THE BASE RATE";
  words: string;
};

/** The registered judgement: 400 graded rows over 4 months, Brier gain over both baselines with a month-cluster t of 2, three calibration groups within 6 points. */
export function forwardTally(rows: ReadonlyArray<{ detail: ForwardDetail; outcome: ForwardOutcome | null }>): ForwardTally {
  const graded = rows.filter((r): r is { detail: ForwardDetail; outcome: Extract<ForwardOutcome, { grew: 0 | 1 }> } => !!r.outcome && "grew" in r.outcome && r.detail.cls === "ok" && r.detail.pGrow != null);
  const noReport = rows.filter((r) => r.outcome && "noReport" in r.outcome).length;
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
  const verdict: ForwardTally["verdict"] = !ready ? "NOT YET" : pass ? "PASS" : "NO BETTER THAN THE BASE RATE";
  const words = n === 0
    ? `Live record: ${rows.length.toLocaleString("en-US")} estimate${rows.length === 1 ? "" : "s"} written, none graded yet (each is graded at the company's next report).`
    : `Live record: ${n.toLocaleString("en-US")} graded at the next report, the chance on the right side of 50% in ${Math.round((right as number) * 100)}%${verdict === "NOT YET" ? ` (judged at ${MIN_GRADED} graded over ${MIN_MONTHS} months)` : verdict === "PASS" ? "; passed its forward rule" : "; no better than the base rate"}.`;
  return { written: rows.length, graded: n, noReport, rightSide: right, brier, brierBase: withBase.length ? withBase.reduce((a, r) => a + ((r.detail.base as number) - r.outcome.grew) ** 2, 0) / withBase.length : null, brierPersist: withBase.length ? withBase.reduce((a, r) => a + ((r.detail.persist as number) - r.outcome.grew) ** 2, 0) / withBase.length : null, months: months.length, verdict, words };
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
