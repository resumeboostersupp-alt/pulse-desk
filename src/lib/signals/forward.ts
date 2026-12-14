// signals1 stage 2: the grading and the judgement of register entry 2026-12-14-signals1-indicator-rule-forward, as
// written down before any outcome (research/register.json). Pure: the job (grade.server.ts) reads the store and calls
// these. Nothing here may be re-tuned after the first graded session: any change is a new register entry.
//
//   LABEL   for a stock-session: close 20 NYSE sessions later over the formation close (both closes_daily x adj_factor),
//           minus SPY's return over the same sessions, minus 0.2% (0.5% when the recorded formation close is under $5).
//           A stock with either close missing is unlabelled and counted.
//   ARMS    BUY: mean excess > 0 with Newey-West t (lag 19) >= 2.0; SELL: mean excess < 0 with t <= -2.0; the statistic is
//           the mean over sessions of each session's mean excess. Holm across the two: the smaller one-sided p is held
//           to 0.025, the other to 0.05.
//   JUDGED  once on 2027-06-30, or at 60 sessions whose windows have closed if that comes first. Under 40 such sessions,
//           or under 500 labelled names in an arm: TOO FEW TO TELL for that arm.
//   PLACEBO as many names as the BUY arm each session, chosen by the FNV-1a hash of symbol and session (seed 20261214)
//           from the stocks the rule read, scored as ARM BUY. A placebo |t| of 3.0 or more voids both arms.
import { isSession } from "../nyse-calendar.ts";
import type { Reading } from "./asset-signal.ts";

export const FORWARD_ID = "2026-12-14-signals1-indicator-rule-forward";
export const HORIZON = 20;
export const NW_LAG = 19;
export const JUDGE_ON = "2027-06-30";
export const JUDGE_AT_SESSIONS = 60;
export const MIN_SESSIONS = 40;
export const MIN_NAMES = 500;
export const PLACEBO_SEED = 20261214;
export const PLACEBO_VOID_T = 3;
export const cost = (formationClose: number) => (formationClose < 5 ? 0.005 : 0.002);

/** The n-th NYSE session after `day`. */
export function sessionAfter(day: string, n: number): string {
  let d = day;
  let k = 0;
  while (k < n) {
    d = new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    if (isSession(d)) k++;
  }
  return d;
}

/** FNV-1a (32-bit) of a string, mixed with the seed. */
export function fnv1a(text: string, seed = PLACEBO_SEED): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export type RecordRow = [symbol: string, reading: Reading, score: number, close: number];
export type ArmTally = { n: number; mean: number | null; meanBeforeCosts: number | null };
export type SessionOutcome = {
  registerId: string;
  day: string;
  horizonDay: string;
  spy: number | null;
  read: number;
  unlabelled: number;
  arms: Record<Reading, ArmTally>;
  placebo: ArmTally;
  /** Per labelled name: [symbol, reading, excess after costs] (the judge and any audit recompute from these). */
  names: Array<[string, Reading, number]>;
};

/**
 * Whether a recorded session may be graded now (dataaudit10 F6). The horizon close of SPY alone says nothing about the
 * other names: the nightly scan counts as done at 80% of the universe and the rest arrive a night later, and a name
 * missing its horizon close is left unlabelled for good. So grade once READY_SHARE of the recorded names have both closes,
 * or once the horizon is GIVE_UP_SESSIONS sessions old (whatever is stored then is what there is).
 */
export const READY_SHARE = 0.95;
export const GIVE_UP_SESSIONS = 3;
export function readyToGrade(rows: readonly RecordRow[], closes: ReadonlyMap<string, [number | null, number | null]>, sessionsPastHorizon: number): boolean {
  if (sessionsPastHorizon >= GIVE_UP_SESSIONS) return true;
  if (!rows.length) return true;
  let have = 0;
  for (const [s] of rows) {
    const c = closes.get(s);
    if (c && c[0]! > 0 && c[1]! > 0) have++;
  }
  return have / rows.length >= READY_SHARE;
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/**
 * One recorded session's labels. `closes`: symbol -> [formation close, horizon close] (closes_daily x adj_factor; null
 * where not stored). SPY must be in it; without SPY's two closes the session is not graded (null).
 */
export function gradeSession(day: string, rows: readonly RecordRow[], closes: ReadonlyMap<string, [number | null, number | null]>): SessionOutcome | null {
  const spyC = closes.get("SPY");
  if (!spyC || !(spyC[0]! > 0) || !(spyC[1]! > 0)) return null;
  const spy = spyC[1]! / spyC[0]! - 1;
  const by: Record<Reading, { after: number[]; before: number[] }> = { buy: { after: [], before: [] }, watch: { after: [], before: [] }, none: { after: [], before: [] }, sell: { after: [], before: [] } };
  const names: SessionOutcome["names"] = [];
  const labelled = new Map<string, number>();
  let unlabelled = 0;
  for (const [s, r, , close0] of rows) {
    const c = closes.get(s);
    if (!c || !(c[0]! > 0) || !(c[1]! > 0)) {
      unlabelled++;
      continue;
    }
    const before = c[1]! / c[0]! - 1 - spy;
    const after = before - cost(close0);
    by[r].after.push(after);
    by[r].before.push(before);
    names.push([s, r, Math.round(after * 1e6) / 1e6]);
    labelled.set(s, after);
  }
  // Placebo: as many names as the BUY arm, the lowest hashes of symbol|session among every stock the rule read.
  const nBuy = rows.filter((r) => r[1] === "buy").length;
  const pick = [...rows].map((r) => r[0]).sort((a, b) => fnv1a(`${a}|${day}`) - fnv1a(`${b}|${day}`) || (a < b ? -1 : 1)).slice(0, nBuy);
  const placeboXs = pick.map((s) => labelled.get(s)).filter((x): x is number => x != null);
  const arm = (r: Reading): ArmTally => ({ n: by[r].after.length, mean: mean(by[r].after), meanBeforeCosts: mean(by[r].before) });
  return {
    registerId: FORWARD_ID,
    day,
    horizonDay: sessionAfter(day, HORIZON),
    spy,
    read: rows.length,
    unlabelled,
    arms: { buy: arm("buy"), watch: arm("watch"), none: arm("none"), sell: arm("sell") },
    placebo: { n: placeboXs.length, mean: mean(placeboXs), meanBeforeCosts: null },
    names,
  };
}

/** Newey-West t of the mean of a series (Bartlett weights, `lag` lags). Null under 3 values or no variance. */
export function neweyWestT(xs: readonly number[], lag = NW_LAG): number | null {
  const n = xs.length;
  if (n < 3) return null;
  const m = xs.reduce((s, x) => s + x, 0) / n;
  const e = xs.map((x) => x - m);
  let v = e.reduce((s, x) => s + x * x, 0) / n;
  const L = Math.min(lag, n - 1);
  for (let k = 1; k <= L; k++) {
    let c = 0;
    for (let i = k; i < n; i++) c += e[i] * e[i - k];
    v += 2 * (1 - k / (L + 1)) * (c / n);
  }
  if (!(v > 0)) return null;
  return m / Math.sqrt(v / n);
}

/** One-sided p for a t in the claimed direction (normal approximation). */
export function oneSidedP(t: number): number {
  // Abramowitz-Stegun 26.2.17 for the upper tail of the standard normal.
  const z = Math.abs(t);
  const k = 1 / (1 + 0.2316419 * z);
  const tail = (Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI)) * k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
  return t >= 0 ? tail : 1 - tail;
}

export type ArmVerdict = "passed" | "did not pass" | "too few to tell" | "void";
export type Judgement = {
  registerId: string;
  judgedOn: string;
  sessions: number;
  verdict: "passed" | "passed in part" | "did not pass" | "too few to tell" | "void";
  arms: Record<"buy" | "sell", { sessions: number; names: number; mean: number | null; meanBeforeCosts: number | null; t: number | null; p: number | null; verdict: ArmVerdict }>;
  placebo: { sessions: number; t: number | null };
  described: Record<"watch" | "none", { names: number; mean: number | null }>;
  unlabelled: number;
};

/** Whether the entry is due: on or after JUDGE_ON, or once JUDGE_AT_SESSIONS sessions are graded. */
export const isDue = (today: string, graded: number): boolean => today >= JUDGE_ON || graded >= JUDGE_AT_SESSIONS;

/** The judgement from every graded session (oldest first), as registered. */
export function judge(outcomes: readonly SessionOutcome[], today: string): Judgement {
  const series = (pick: (o: SessionOutcome) => ArmTally) => outcomes.map(pick).filter((a) => a.n > 0 && a.mean != null).map((a) => a.mean!);
  const names = (r: Reading) => outcomes.reduce((s, o) => s + o.arms[r].n, 0);
  const placeboXs = series((o) => o.placebo);
  const placeboT = neweyWestT(placeboXs);
  const isVoid = placeboT != null && Math.abs(placeboT) >= PLACEBO_VOID_T;
  const raw = (["buy", "sell"] as const).map((r) => {
    const xs = series((o) => o.arms[r]);
    const t = neweyWestT(xs);
    const m = mean(xs);
    const signed = t == null ? null : r === "buy" ? t : -t;
    return { r, xs, t, m, n: names(r), p: signed == null ? null : oneSidedP(signed) };
  });
  // Holm across the two cells: the smaller p is held to 0.025, the other to 0.05.
  const ps = raw.map((x) => x.p ?? 1);
  const order = ps[0] <= ps[1] ? [0, 1] : [1, 0];
  const bar = new Map<number, number>([[order[0], 0.025], [order[1], 0.05]]);
  const holmFirstFails = ps[order[0]] > 0.025;
  const arms = {} as Judgement["arms"];
  for (const [i, x] of raw.entries()) {
    let verdict: ArmVerdict;
    if (isVoid) verdict = "void";
    else if (x.xs.length < MIN_SESSIONS || x.n < MIN_NAMES) verdict = "too few to tell";
    else {
      const signedOk = x.t != null && x.m != null && (x.r === "buy" ? x.m > 0 && x.t >= 2 : x.m < 0 && x.t <= -2);
      const holmOk = (x.p ?? 1) <= bar.get(i)! && !(i === order[1] && holmFirstFails);
      verdict = signedOk && holmOk ? "passed" : "did not pass";
    }
    const before = outcomes.map((o) => o.arms[x.r]).filter((a) => a.n > 0 && a.meanBeforeCosts != null).map((a) => a.meanBeforeCosts!);
    arms[x.r] = { sessions: x.xs.length, names: x.n, mean: x.m, meanBeforeCosts: mean(before), t: x.t, p: x.p, verdict };
  }
  const vs = [arms.buy.verdict, arms.sell.verdict];
  const verdict: Judgement["verdict"] = isVoid ? "void" : vs.every((v) => v === "passed") ? "passed" : vs.some((v) => v === "passed") ? "passed in part" : vs.every((v) => v === "too few to tell") ? "too few to tell" : "did not pass";
  const described = (r: "watch" | "none") => ({ names: names(r), mean: mean(series((o) => o.arms[r])) });
  return {
    registerId: FORWARD_ID,
    judgedOn: today,
    sessions: outcomes.length,
    verdict,
    arms,
    placebo: { sessions: placeboXs.length, t: placeboT },
    described: { watch: described("watch"), none: described("none") },
    unlabelled: outcomes.reduce((s, o) => s + o.unlabelled, 0),
  };
}

/** Coins' and futures' readings, described only (mustAlsoReport): each archived reading's return 20 archived bars later. */
export type AssetArchive = { day: string; rows: Array<{ s: string; r: Reading; close: number; day: string }> };
export function describeAssets(archives: readonly AssetArchive[]): Record<Reading, { names: number; mean: number | null }> {
  const byId = new Map<string, Array<{ day: string; r: Reading; close: number }>>();
  for (const a of archives) for (const x of a.rows) {
    const list = byId.get(x.s) ?? [];
    if (!list.some((y) => y.day === x.day) && x.close > 0) list.push({ day: x.day, r: x.r, close: x.close });
    byId.set(x.s, list);
  }
  const xs: Record<Reading, number[]> = { buy: [], watch: [], none: [], sell: [] };
  for (const list of byId.values()) {
    list.sort((a, b) => (a.day < b.day ? -1 : 1));
    for (let i = 0; i + HORIZON < list.length; i++) xs[list[i].r].push(list[i + HORIZON].close / list[i].close - 1);
  }
  const out = {} as Record<Reading, { names: number; mean: number | null }>;
  for (const r of ["buy", "watch", "none", "sell"] as const) out[r] = { names: xs[r].length, mean: mean(xs[r]) };
  return out;
}
