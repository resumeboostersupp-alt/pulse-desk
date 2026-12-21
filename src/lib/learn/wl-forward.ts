// learn1: grading and the one judgement of register 2026-12-14-learn1-wl-model-forward (pure; the job is
// wl-grade.server.ts). Each recorded session's rows: [symbol, chance20, raw call code, shown code, close].
//   ARM BUY:  names whose RAW call is BUY or STRONG BUY; per name close[+20]/close - SPY's - cost.
//   ARM SELL: names whose raw call is SELL or STRONG SELL; per name SPY's - close[+20]/close - cost (a short after costs).
//   Cost 0.5% round trip, 1% for a close under $5. Placebo: as many names as ARM BUY, picked by FNV-1a of symbol and
//   session (seed 20261214), scored as ARM BUY. Judged once at 60 graded sessions or on 2027-06-30.
import { fnv1a, neweyWestT, oneSidedP } from "../signals/forward.ts";
import { costOf, WL_FORWARD_ID } from "./wl-model.ts";

export const JUDGE_ON = "2027-06-30";
export const JUDGE_AT_SESSIONS = 60;
export const MIN_SESSIONS = 40;
export const MIN_NAMES = 500;
export const HORIZON = 20;
export const NW_LAG = 19;
export const PLACEBO_VOID_T = 3;

export type WlRow = [symbol: string, chance20: number, rawCall: number, shown: number, close: number];
export type Tally = { n: number; mean: number | null; hit: number | null };
/** `base` (learn8, register 2026-12-21-learn8-rating-base-rates): how any rated stock did that session, bought or sold, after costs. Described only: judgeWl never reads it, and sessions graded before 2026-12-21's build have none. */
export type WlOutcome = { day: string; buy: Tally; sell: Tally; placebo: Tally; byShown: Record<string, Tally>; unlabelled: number; base?: { buy: Tally; sell: Tally } };

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const tally = (xs: readonly number[]): Tally => ({ n: xs.length, mean: mean(xs), hit: xs.length ? xs.filter((x) => x > 0).length / xs.length : null });

/** One session's outcome; null when SPY's two closes are not both stored. closes: symbol -> [at the session, 20 later]. */
export function gradeWlSession(day: string, rows: readonly WlRow[], closes: ReadonlyMap<string, [number | null, number | null]>): WlOutcome | null {
  const spy = closes.get("SPY");
  if (!spy || !(spy[0]! > 0) || !(spy[1]! > 0)) return null;
  const spyRet = spy[1]! / spy[0]! - 1;
  const buy: number[] = [], sell: number[] = [], all: Array<[string, number]> = [], allSell: number[] = [];
  const shown = new Map<number, number[]>();
  let unlabelled = 0;
  for (const [s, , raw, sh, close] of rows) {
    const c = closes.get(s);
    const c0 = c?.[0] ?? close, c1 = c?.[1] ?? null;
    if (!(c0 > 0) || !(c1! > 0)) { unlabelled++; continue; }
    const ex = c1! / c0 - 1 - spyRet, cost = costOf(close);
    const long = ex - cost;
    all.push([s, long]);
    allSell.push(-ex - cost);
    if (raw > 0) buy.push(long);
    if (raw < 0) sell.push(-ex - cost);
    const k = shown.get(sh) ?? [];
    k.push(sh < 0 ? -ex - cost : long);
    shown.set(sh, k);
  }
  const picked = [...all].sort((a, b) => fnv1a(`${a[0]}|${day}`) - fnv1a(`${b[0]}|${day}`)).slice(0, buy.length).map((x) => x[1]);
  return { day, buy: tally(buy), sell: tally(sell), placebo: tally(picked), byShown: Object.fromEntries([...shown].map(([k, v]) => [String(k), tally(v)])), unlabelled, base: { buy: tally(all.map((x) => x[1])), sell: tally(allSell) } };
}

export type WlJudgement = {
  registerId: string;
  judgedOn: string;
  sessions: number;
  verdict: "passed" | "passed in part" | "did not pass" | "too few to tell" | "void";
  arms: Record<"buy" | "sell", { sessions: number; names: number; mean: number | null; t: number | null; p: number | null; verdict: "passed" | "did not pass" | "too few to tell" | "void" }>;
  placebo: { sessions: number; t: number | null };
  unlabelled: number;
};

export const isDue = (today: string, graded: number): boolean => today >= JUDGE_ON || graded >= JUDGE_AT_SESSIONS;

export function judgeWl(outcomes: readonly WlOutcome[], today: string): WlJudgement {
  const series = (pick: (o: WlOutcome) => Tally) => outcomes.map(pick).filter((a) => a.n > 0 && a.mean != null).map((a) => a.mean!);
  const placeboXs = series((o) => o.placebo);
  const placeboT = neweyWestT(placeboXs, NW_LAG);
  const isVoid = placeboT != null && Math.abs(placeboT) >= PLACEBO_VOID_T;
  const raw = (["buy", "sell"] as const).map((r) => {
    const xs = series((o) => o[r]);
    const t = neweyWestT(xs, NW_LAG);
    return { r, xs, t, m: mean(xs), n: outcomes.reduce((s, o) => s + o[r].n, 0), p: t == null ? null : oneSidedP(t) };
  });
  const ps = raw.map((x) => x.p ?? 1);
  const order = ps[0] <= ps[1] ? [0, 1] : [1, 0];
  const bar = new Map<number, number>([[order[0], 0.025], [order[1], 0.05]]);
  const firstFails = ps[order[0]] > 0.025;
  const arms = {} as WlJudgement["arms"];
  for (const [i, x] of raw.entries()) {
    let verdict: WlJudgement["arms"]["buy"]["verdict"];
    if (isVoid) verdict = "void";
    else if (x.xs.length < MIN_SESSIONS || x.n < MIN_NAMES) verdict = "too few to tell";
    else verdict = x.m != null && x.m > 0 && x.t != null && x.t >= 2 && (x.p ?? 1) <= bar.get(i)! && !(i === order[1] && firstFails) ? "passed" : "did not pass";
    arms[x.r] = { sessions: x.xs.length, names: x.n, mean: x.m, t: x.t, p: x.p, verdict };
  }
  const vs = [arms.buy.verdict, arms.sell.verdict];
  const verdict: WlJudgement["verdict"] = isVoid ? "void" : vs.every((v) => v === "passed") ? "passed" : vs.some((v) => v === "passed") ? "passed in part" : vs.every((v) => v === "too few to tell") ? "too few to tell" : "did not pass";
  return { registerId: WL_FORWARD_ID, judgedOn: today, sessions: outcomes.length, verdict, arms, placebo: { sessions: placeboXs.length, t: placeboT }, unlabelled: outcomes.reduce((s, o) => s + o.unlabelled, 0) };
}
