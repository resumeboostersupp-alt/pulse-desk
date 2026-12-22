// ratings6: the grader of 2026-12-22-ratings5-insider-cluster-forward (registered by ratings5; read as the procedural
// record 2026-12-22-ratings6-forward-graders says). Pure: no I/O. The formation is ratings5's own, unchanged
// (src/lib/ratings5/edge.ts isPurchase and clustersOf); this file holds the labels, the record and the judgement.
import { mean6, pUpper } from "./study.ts";
import { cost6 } from "./study.ts";

export const IC = {
  registerId: "2026-12-22-ratings5-insider-cluster-forward",
  /** SHA-256 of JSON.stringify(the register entry); graders.test.ts fails CI if the entry changes, so a changed entry never reaches the deployed grader. */
  entrySha256: "608d67bd79ee3792b3457593643ae574302645567dda9b5fbf659e0c7fda1917",
  kind: "ratings6-insider-cluster",
  recordKey: "ratings6-insider-record",
  verdictKey: "ratings6-insider-verdict",
  /** Clusters firing on sessions after this day count (registered 2026-12-22 16:31Z, before that session's close: that session is left out, the cautious reading). */
  firstAllowed: "2026-12-22",
  /** The Form 4 store counts as stale when its newest row was first seen more than this many days ago. */
  staleAfterDays: 3,
  horizons: [20, 60] as const,
  minClose: 1,
  minDollarVolume: 1e6,
  judgeAt: 150,
  voidUnder: 40,
  judgeOn: "2027-12-31",
  capacityMin: 5e6,
} as const;

export type Leg = { net: number; base: number | null };
export type ClusterOutcome = { symbol: string; day: string; close: number; dv: number; cost: number; h20: Leg | null; h60: Leg | null };

/** A stock's net over a window: its return less SPY's, less its round trip (learn2 costRT, as registered). */
export function netOf(c0: number, c1: number, spy0: number, spy1: number, cost: number): number {
  return c1 / c0 - 1 - (spy1 / spy0 - 1) - cost;
}

export const eligible = (close: number, dv: number): boolean => close >= IC.minClose && dv >= IC.minDollarVolume;
export const costOf = cost6;

/** Mean and t with the standard error clustered by firing month. */
export function clusteredT(xs: ReadonlyArray<{ month: string; v: number }>): { n: number; mean: number | null; t: number | null } {
  const n = xs.length;
  if (n < 3) return { n, mean: mean6(xs.map((x) => x.v)), t: null };
  const mu = xs.reduce((a, b) => a + b.v, 0) / n;
  const by = new Map<string, number>();
  for (const x of xs) by.set(x.month, (by.get(x.month) ?? 0) + (x.v - mu));
  const G = by.size;
  if (G < 2) return { n, mean: mu, t: null };
  let s = 0;
  for (const v of by.values()) s += v * v;
  const se = Math.sqrt((G / (G - 1)) * s) / n;
  return { n, mean: mu, t: se > 0 ? mu / se : null };
}

export type CellRecord = { cell: "C20" | "C60"; graded: number; meanNet: number | null; tNet: number | null; meanGap: number | null; tGap: number | null; firstHalf: number | null; secondHalf: number | null; medianDollarVolume: number | null };

export function cellRecord(outs: readonly ClusterOutcome[], cell: "C20" | "C60"): CellRecord {
  const key = cell === "C20" ? "h20" : "h60";
  const ok = outs.filter((o) => o[key] != null).sort((a, b) => (a.day < b.day ? -1 : 1));
  const net = clusteredT(ok.map((o) => ({ month: o.day.slice(0, 7), v: (o[key] as Leg).net })));
  const gap = clusteredT(ok.filter((o) => (o[key] as Leg).base != null).map((o) => ({ month: o.day.slice(0, 7), v: (o[key] as Leg).net - ((o[key] as Leg).base as number) })));
  const h = Math.floor(ok.length / 2);
  const dvs = ok.map((o) => o.dv).sort((a, b) => a - b);
  return { cell, graded: ok.length, meanNet: net.mean, tNet: net.t, meanGap: gap.mean, tGap: gap.t, firstHalf: ok.length >= 2 ? mean6(ok.slice(0, h).map((o) => (o[key] as Leg).net)) : null, secondHalf: ok.length >= 2 ? mean6(ok.slice(h).map((o) => (o[key] as Leg).net)) : null, medianDollarVolume: dvs.length ? dvs[Math.floor((dvs.length - 1) / 2)] : null };
}

export const isDue = (today: string, graded60: number): boolean => graded60 >= IC.judgeAt || today >= IC.judgeOn;

export type CellJudgement = { cell: "C20" | "C60"; verdict: "void" | "did not pass" | "conditions 1-3 and 5 hold: the whole-register check decides"; p: number | null; why: string; record: CellRecord };

/** Conditions (1), (2), (3) and (5) of the registration; (4), the whole-register check, is left to the integrator's run with the printed p. */
export function judgeCell(outs: readonly ClusterOutcome[], cell: "C20" | "C60"): CellJudgement {
  const r = cellRecord(outs, cell);
  const graded60 = outs.filter((o) => o.h60 != null).length;
  const p = r.tNet == null ? null : pUpper(r.tNet);
  if (graded60 < IC.voidUnder) return { cell, verdict: "void", p, why: `${graded60} clusters graded at 60 sessions, ${IC.voidUnder} needed`, record: r };
  const fails: string[] = [];
  if (!((r.meanNet ?? 0) > 0 && (r.tNet ?? 0) >= 2)) fails.push("the mean net was not 2 standard errors above zero");
  if (!((r.meanGap ?? 0) > 0 && (r.tGap ?? 0) >= 2)) fails.push("it did not beat buying any eligible stock that session by 2 standard errors");
  if (!((r.firstHalf ?? 0) > 0 && (r.secondHalf ?? 0) > 0)) fails.push("not above zero in both halves");
  if (!((r.medianDollarVolume ?? 0) >= IC.capacityMin)) fails.push("the median dollar volume was under $5M");
  return fails.length ? { cell, verdict: "did not pass", p, why: fails.join("; "), record: r } : { cell, verdict: "conditions 1-3 and 5 hold: the whole-register check decides", p, why: "an owner question follows only if the whole-register check also passes", record: r };
}
