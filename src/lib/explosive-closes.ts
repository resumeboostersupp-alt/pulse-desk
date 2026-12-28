// The closes-only version of the explosive size model (register 2026-12-14-explosive-closes-only, the u10explode
// family's try 2 of 3). Pure: its inputs from daily closes and the stored earnings dates, the frozen fit's chance, the
// forward record's shape, its label from later stored closes, and the running tally. New version, not tested yet:
// the history fit is never its test (ground rule 2); the forward record is.
import { jumpCount, logSd, scoreFrozen, type FrozenModel } from "./explosive4.ts";
import { neweyWestT } from "./explosive-today.ts";

export const CLOSES_ID = "2026-12-14-explosive-closes-only";
export const CLOSES_KIND = "explosive-closes-day";
export const CLOSES_FIRST_DAY = "2026-12-15";
export const CLOSES_SEED = 20261214;
export const CLOSES_VIEW_KEY = "explosive-closes-view";
/** The eight inputs, in vector order (the frozen weights follow it): the explosive4 inputs that need closes only. */
export const CLOSES_FEATURES = ["lvol20", "absRet5", "ret20", "lnPrice", "jumps60", "earnNext5", "earnNext6to10", "earnJust"] as const;
export const CLOSES_RULES = Object.freeze({ minCloses: 141, minPrice: 1, move: 0.25, h: 10, judgeSessions: 60, minSessions: 30, minBig: 100, judgeBy: "2027-12-31", nwLag: 9, dropAfter: 20 });

const fin = (x: number) => Number.isFinite(x);
const cl = (x: number, lo: number, hi: number) => (fin(x) ? Math.max(lo, Math.min(hi, x)) : NaN);

/**
 * The vector at the last close of `c` (oldest first): the same formulas and clips as explosive4's stockBarFeatures
 * (lvol20, absRet5, ret20, lnPrice, jumps60) and stockVector (the three earnings flags). Null under 141 closes, a close
 * under $1, or a missing value.
 */
export function closesVector(c: readonly number[], earn: { ahead: number | null; since: number | null }): number[] | null {
  const i = c.length - 1;
  if (i < CLOSES_RULES.minCloses - 1) return null;
  const close = c[i];
  if (!(close >= CLOSES_RULES.minPrice)) return null;
  const sd20 = logSd(c, i, 20);
  const r5 = c[i - 5] > 0 ? close / c[i - 5] - 1 : NaN;
  const r20 = c[i - 20] > 0 ? close / c[i - 20] - 1 : NaN;
  const { ahead, since } = earn;
  const out = [
    cl(Math.log(Math.max(sd20, 1e-4)), -7, 0),
    cl(Math.abs(r5), 0, 2),
    cl(r20, -0.9, 3),
    cl(Math.log(close), -3, 9),
    cl(jumpCount(c, i, 60, 0.1), 0, 30),
    ahead != null && ahead >= 1 && ahead <= 5 ? 1 : 0,
    ahead != null && ahead >= 6 && ahead <= 10 ? 1 : 0,
    since != null && since >= 0 && since <= 2 ? 1 : 0,
  ];
  return out.every(fin) ? out : null;
}

export function closesChance(m: FrozenModel, x: readonly number[]): number | null {
  if (m.w.length !== x.length) return null;
  const p = scoreFrozen(m, x).p;
  return fin(p) ? Math.min(1, Math.max(0, p)) : null;
}

/** One session's record: every scored stock's chance and close, written before the next open. */
export type ClosesRecord = { v: 1; day: string; month: string; base: number; n: number; rows: Array<[string, number, number]> };

/** The label: a stored close in the next 10 stored sessions at least 25% from the session's close; null short of 10. */
export function closesLabel(close: number, later: readonly number[]): 0 | 1 | null {
  if (!(close > 0) || later.length < CLOSES_RULES.h) return null;
  for (const x of later.slice(0, CLOSES_RULES.h)) {
    if (!(x > 0)) return null;
    if (Math.abs(x / close - 1) >= CLOSES_RULES.move) return 1;
  }
  return 0;
}

/** A graded session: Brier gain over the base rate (positive = better), its rows, big moves, mean chance and drops. */
export type ClosesOutcome = { n: number; big: number; meanP: number; gain: number; dropped: number };

export function gradeSession(rec: ClosesRecord, labels: ReadonlyMap<string, 0 | 1>): ClosesOutcome | null {
  let n = 0;
  let big = 0;
  let sp = 0;
  let g = 0;
  for (const [s, p] of rec.rows) {
    const y = labels.get(s);
    if (y == null) continue;
    n++;
    big += y;
    sp += p;
    g += (rec.base - y) ** 2 - (p - y) ** 2;
  }
  return n ? { n, big, meanP: sp / n, gain: g / n, dropped: rec.rows.length - n } : null;
}

export type ClosesTally = {
  written: number;
  graded: number;
  rows: number;
  big: number;
  meanP: number | null;
  rate: number | null;
  gain: number | null;
  t: number | null;
  halves: [number | null, number | null];
  state: "filling in" | "too few to tell" | "passed" | "no edge";
};

export function closesTally(written: number, outs: readonly ClosesOutcome[], today: string): ClosesTally {
  const R = CLOSES_RULES;
  const rows = outs.reduce((a, o) => a + o.n, 0);
  const big = outs.reduce((a, o) => a + o.big, 0);
  const meanP = rows ? outs.reduce((a, o) => a + o.meanP * o.n, 0) / rows : null;
  const rate = rows ? big / rows : null;
  const gains = outs.map((o) => o.gain);
  const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const gain = mean(gains);
  const t = gains.length > R.nwLag + 1 ? neweyWestT(gains, R.nwLag) : null;
  const h = Math.floor(gains.length / 2);
  const halves: [number | null, number | null] = [mean(gains.slice(0, h)), mean(gains.slice(h))];
  const due = outs.length >= R.judgeSessions || today >= R.judgeBy;
  let state: ClosesTally["state"] = "filling in";
  if (due) {
    if (outs.length < R.minSessions || big < R.minBig) state = "too few to tell";
    else {
      const calOk = meanP != null && rate != null && Math.abs(meanP - rate) <= 0.2 * rate;
      state = gain != null && gain > 0 && t != null && t >= 2 && (halves[0] ?? 0) > 0 && (halves[1] ?? 0) > 0 && calOk ? "passed" : "no edge";
    }
  }
  return { written, graded: outs.length, rows, big, meanP, rate, gain, t, halves, state };
}

/** The page's stored view: the session's ten highest chances, how many were scored, and the record's state. */
export type ClosesView = { v: 1; day: string | null; builtAt: string; scored: number; top: Array<{ s: string; n: string; p: number; close: number }>; tally: ClosesTally | null; note: string | null };

export function tallyLine(t: ClosesTally | null): string {
  if (!t || !t.written) return "Its forward record starts with the first session the new step writes; nothing is graded yet.";
  if (!t.graded) return `${t.written.toLocaleString("en-US")} session${t.written === 1 ? "" : "s"} written down, none old enough to grade yet (each is graded 10 trading days later).`;
  const pc = (x: number | null) => (x == null ? "–" : `${(x * 100).toFixed(1)}%`);
  return `${t.written.toLocaleString("en-US")} sessions written, ${t.graded.toLocaleString("en-US")} graded (${t.rows.toLocaleString("en-US")} stock-days): ${pc(t.rate)} moved 25% against an average chance of ${pc(t.meanP)}. ${t.state === "filling in" ? `A running count, not a result: judged once at ${CLOSES_RULES.judgeSessions} graded sessions or on ${CLOSES_RULES.judgeBy}.` : t.state === "too few to tell" ? "Too few to tell." : t.state === "passed" ? "Passed its own forward test alone; the correction across its family is not applied here, so it is not called a pass." : "No edge on its forward test."}`;
}
