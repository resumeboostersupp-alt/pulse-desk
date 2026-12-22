// ratings6: the grader of 2026-12-22-ratings6-lag-short-forward, the 120-session short reading of the monthly
// likely-laggard lists (2026-12-20-learn2-laggard-forward), registered before any list existed. Pure: no I/O. Every
// number here is the registration's. The server part is lag-short.server.ts (/api/jobs?mode=ratings6-lag-short-grade).
import { nw6, pUpper, mean6 } from "./study.ts";

export const LS = {
  registerId: "2026-12-22-ratings6-lag-short-forward",
  /** SHA-256 of JSON.stringify(the register entry); graders.test.ts fails CI if the entry changes, so a changed entry never reaches the deployed grader. */
  entrySha256: "744a8562f0942330f2c172811deebf074c85620ce411bcece2426b5629a07c19",
  kind: "ratings6-lag-short",
  recordKey: "ratings6-lag-short-record",
  verdictKey: "ratings6-lag-short-verdict",
  horizon: 120,
  borrowYear: 0.03,
  minClose: 5,
  maxCost: 0.01,
  minNames: 10,
  lag: 5,
  judgeAtLists: 24,
  minLists: 12,
  judgeOn: "2029-12-31",
} as const;

/** The parent's stored list row: [symbol, list-day close, round-trip cost, score]. */
export type ListRow = readonly [symbol: string, close: number, cost: number, score: number];

/** Borrowable from the stored row alone: a close of $5 or more and a cost under 1% (costRT is under 1% exactly when the median 20-session dollar volume is $5M or more and the close $5 or more). */
export const borrowable = (r: ListRow): boolean => r[1] >= LS.minClose && r[2] < LS.maxCost;

export type ShortOutcome = {
  day: string;
  names: number;
  labelled: number;
  spy: number;
  S: number | null;
  S2x: number | null;
  Sany: number | null;
  gap: number | null;
  hit: number | null;
  left: string | null;
};

/** One list's short reading. `closes`: symbol to [list-day close, close at the 120th session or the last stored close inside the window]. */
export function gradeShort(day: string, rows: readonly ListRow[], placebo: readonly ListRow[], closes: ReadonlyMap<string, readonly [number | null, number | null]>, spy: readonly [number, number]): ShortOutcome {
  const R = spy[1] / spy[0] - 1;
  const borrow = (LS.borrowYear * LS.horizon) / 252;
  const leg = (rs: readonly ListRow[]) => {
    const rets: number[] = [], costs: number[] = [];
    for (const r of rs) {
      if (!borrowable(r)) continue;
      const c = closes.get(r[0]);
      const c0 = c?.[0] ?? null, c1 = c?.[1] ?? null;
      if (!(c0 != null && c0 > 0) || !(c1 != null && c1 > 0)) continue;
      rets.push(c1 / c0 - 1);
      costs.push(r[2]);
    }
    return { rets, costs, n: rs.filter(borrowable).length };
  };
  const a = leg(rows), b = leg(placebo);
  const base = { day, names: a.n, labelled: a.rets.length, spy: R };
  if (a.rets.length < LS.minNames) return { ...base, S: null, S2x: null, Sany: null, gap: null, hit: null, left: `${a.rets.length} borrowable listed names with both closes, ${LS.minNames} needed` };
  const mr = mean6(a.rets) as number, mc = mean6(a.costs) as number;
  const S = R - mr - mc - borrow;
  const Sany = b.rets.length >= LS.minNames ? R - (mean6(b.rets) as number) - (mean6(b.costs) as number) - borrow : null;
  const hit = a.rets.filter((r, i) => R - r - a.costs[i] - borrow > 0).length / a.rets.length;
  return { ...base, S, S2x: S - borrow, Sany, gap: Sany == null ? null : S - Sany, hit, left: null };
}

export type ShortRecord = {
  lists: number;
  meanS: number | null;
  tS: number | null;
  meanGap: number | null;
  tGap: number | null;
  firstHalf: number | null;
  secondHalf: number | null;
  meanS2x: number | null;
  leftOut: number;
};

export function shortRecord(outs: readonly ShortOutcome[]): ShortRecord {
  const ok = outs.filter((o) => o.S != null).sort((x, y) => (x.day < y.day ? -1 : 1));
  const s = ok.map((o) => o.S as number), g = ok.filter((o) => o.gap != null).map((o) => o.gap as number);
  const a = nw6(s, LS.lag), b = nw6(g, LS.lag);
  const h = Math.floor(s.length / 2);
  return { lists: s.length, meanS: a.mean, tS: a.t, meanGap: b.mean, tGap: b.t, firstHalf: s.length >= 2 ? mean6(s.slice(0, h)) : null, secondHalf: s.length >= 2 ? mean6(s.slice(h)) : null, meanS2x: mean6(ok.map((o) => o.S2x as number)), leftOut: outs.length - ok.length };
}

export const isDue = (today: string, lists: number): boolean => lists >= LS.judgeAtLists || today >= LS.judgeOn;

export type ShortJudgement = { registerId: string; judgedOn: string; verdict: "too few to tell" | "did not pass" | "conditions 1-3 hold: the whole-register check decides"; record: ShortRecord; p: number | null; why: string };

/** Conditions (1) to (3) of the registration; (4), the whole-register Benjamini-Hochberg check, needs the register on the judging day and is left to the integrator's run with the printed p. */
export function judgeShort(outs: readonly ShortOutcome[], today: string): ShortJudgement {
  const rec = shortRecord(outs);
  const p = rec.tS == null ? null : pUpper(rec.tS);
  const base = { registerId: LS.registerId, judgedOn: today, record: rec, p };
  if (rec.lists < LS.minLists) return { ...base, verdict: "too few to tell", why: `${rec.lists} graded lists, ${LS.minLists} needed` };
  const fails: string[] = [];
  if (!((rec.meanS ?? 0) > 0 && (rec.tS ?? 0) >= 2)) fails.push("the short did not clear 2 standard errors after costs and borrow");
  if (!((rec.meanGap ?? 0) > 0 && (rec.tGap ?? 0) >= 2)) fails.push("it did not beat the same short on the list day's random names by 2 standard errors");
  if (!((rec.firstHalf ?? 0) > 0 && (rec.secondHalf ?? 0) > 0)) fails.push("not above zero in both halves");
  return fails.length ? { ...base, verdict: "did not pass", why: fails.join("; ") } : { ...base, verdict: "conditions 1-3 hold: the whole-register check decides", why: "an owner question follows only if the whole-register check also passes" };
}
