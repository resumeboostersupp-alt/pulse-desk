// screener3 (2026-12-20): the grading and the judgement of register entry 2026-12-20-screener2-wide-indicator-forward,
// exactly as written down before any outcome (research/register.json), plus the 60-session figure registered as
// described only (2026-12-20-screener3-wide-60-describe). Pure: the job (screener-forward.server.ts) reads the store and
// calls these. Nothing here may be re-tuned after the first graded session: any change is a new register entry.
//
//   RECORD  one estimates row a session (kind screener2-wide-day, written by /api/jobs?screener=build): every listing
//           outside the $1B+ scan the indicator rule read that session, [symbol, reading, verdict, close, dollarVol,
//           liquidity].
//   LABEL   for a name-session: its close 20 NYSE sessions later over its close on the session, both from the same
//           universe_bars pack (so a split the pack has since taken in moves both), minus SPY's return over the same
//           sessions (closes_daily x adj_factor), minus 0.5% (1.0% when the recorded formation close is under $5). A name
//           without both closes is unlabelled and counted.
//   ARMS    BUY-LIQUID: read "buy" (the Screener's BUY: verdict 1 or 2) and liquidity "liquid" ($1M a day or more).
//           Judged: mean over sessions of each session's mean excess after costs > 0 with a Newey-West t (lag 19) of 2.0
//           or more. One cell. BUY-THIN (thin or very thin): described, never judged. NOT A BUY: described.
//   JUDGED  once on 2027-06-30, or at 60 graded sessions if that comes first. Under 40 sessions, or under 500 labelled
//           names in BUY-LIQUID: TOO FEW TO TELL.
//   PLACEBO as many names as BUY-LIQUID each session, the lowest FNV-1a hashes of symbol|session (seed 20261220) among
//           the liquid names the rule read, scored as the arm. A placebo |t| of 3.0 or more voids the arm.
import { fnv1a, neweyWestT, sessionAfter } from "./signals/forward.ts";
import { RECORD_SHOW_MIN, wideOwnCostLine, type WideOwnCostSummary } from "./sig5/own-cost-lines.ts";

export const FORWARD_ID = "2026-12-20-screener2-wide-indicator-forward";
export const DESCRIBE_60_ID = "2026-12-20-screener3-wide-60-describe";
export const DAY_KIND = "screener2-wide-day";
/** The 60-session figure of a recorded session, written once when its window closes (described only). */
export const KIND_60 = "screener3-wide-60";
export const HORIZON = 20;
export const HORIZON_60 = 60;
export const NW_LAG = 19;
export const JUDGE_ON = "2027-06-30";
export const JUDGE_AT_SESSIONS = 60;
export const MIN_SESSIONS = 40;
export const MIN_NAMES = 500;
export const PLACEBO_SEED = 20261220;
export const PLACEBO_VOID_T = 3;
export const PASS_T = 2;
export const cost = (formationClose: number) => (formationClose < 5 ? 0.01 : 0.005);
/** As signals1 (dataaudit10 F6): grade once this share of the names have both closes, or this many sessions past the horizon. */
export const READY_SHARE = 0.95;
export const GIVE_UP_SESSIONS = 3;

export { sessionAfter };

export type RecordRow = [symbol: string, reading: string, verdict: number, close: number, dollarVol: number | null, liquidity: string | null];
export type ArmId = "buyLiquid" | "buyThin" | "buyUnknown" | "notBuy";
export const ARM_IDS: readonly ArmId[] = ["buyLiquid", "buyThin", "buyUnknown", "notBuy"];
export type ArmTally = { n: number; mean: number | null; meanBeforeCosts: number | null };
export type SessionOutcome = {
  registerId: string;
  day: string;
  horizon: number;
  horizonDay: string;
  spy: number;
  read: number;
  unlabelled: number;
  arms: Record<ArmId, ArmTally>;
  placebo: ArmTally;
  /** Per labelled name: [symbol, arm, excess after costs] (the judge and any audit recompute from these). */
  names: Array<[string, ArmId, number]>;
  /** sig2: names left unlabelled because a stored split falls between the two closes (2026-12-23-sig2-pack-label-splits). */
  splitUnlabelled?: string[];
};

const isBuy = (r: RecordRow) => r[1] === "buy" || r[2] === 1 || r[2] === 2;
export function armOf(r: RecordRow): ArmId {
  if (!isBuy(r)) return "notBuy";
  if (r[5] === "liquid") return "buyLiquid";
  if (r[5] === "thin" || r[5] === "very-thin") return "buyThin";
  return "buyUnknown";
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/** Whether a recorded session may be graded now: READY_SHARE of the names hold both closes, or the horizon is old. */
export function readyToGrade(rows: readonly RecordRow[], closes: ReadonlyMap<string, [number | null, number | null]>, sessionsPastHorizon: number, split: readonly string[] = []): boolean {
  if (sessionsPastHorizon >= GIVE_UP_SESSIONS || !rows.length) return true;
  let have = 0;
  // sig2 (2026-12-23-sig2-pack-label-splits): a name left out only by a split is decided, so it does not hold the wait.
  const sp = new Set(split);
  for (const [s] of rows) {
    const c = closes.get(s);
    if (sp.has(s) || (c && c[0]! > 0 && c[1]! > 0)) have++;
  }
  return have / rows.length >= READY_SHARE;
}

/**
 * One recorded session's labels at `horizon` sessions. `closes`: symbol -> [close on the session, close `horizon`
 * sessions later], both from the name's own pack; `spy`: SPY's two closes. Null without SPY's two closes.
 */
export function gradeSession(day: string, rows: readonly RecordRow[], closes: ReadonlyMap<string, [number | null, number | null]>, spyCloses: [number | null, number | null], horizon = HORIZON): SessionOutcome | null {
  if (!(spyCloses[0]! > 0) || !(spyCloses[1]! > 0)) return null;
  const spy = spyCloses[1]! / spyCloses[0]! - 1;
  const by = Object.fromEntries(ARM_IDS.map((a) => [a, { after: [] as number[], before: [] as number[] }])) as Record<ArmId, { after: number[]; before: number[] }>;
  const names: SessionOutcome["names"] = [];
  const labelled = new Map<string, number>();
  let unlabelled = 0;
  for (const r of rows) {
    const c = closes.get(r[0]);
    if (!c || !(c[0]! > 0) || !(c[1]! > 0)) {
      unlabelled++;
      continue;
    }
    const arm = armOf(r);
    const before = c[1]! / c[0]! - 1 - spy;
    const after = before - cost(r[3]);
    by[arm].after.push(after);
    by[arm].before.push(before);
    names.push([r[0], arm, Math.round(after * 1e6) / 1e6]);
    labelled.set(r[0], after);
  }
  // Placebo: as many names as BUY-LIQUID recorded, the lowest hashes of symbol|session among the liquid names read.
  const nArm = rows.filter((r) => armOf(r) === "buyLiquid").length;
  const pick = rows.filter((r) => r[5] === "liquid").map((r) => r[0]).sort((a, b) => fnv1a(`${a}|${day}`, PLACEBO_SEED) - fnv1a(`${b}|${day}`, PLACEBO_SEED) || (a < b ? -1 : 1)).slice(0, nArm);
  const placeboXs = pick.map((s) => labelled.get(s)).filter((x): x is number => x != null);
  const tally = (a: ArmId): ArmTally => ({ n: by[a].after.length, mean: mean(by[a].after), meanBeforeCosts: mean(by[a].before) });
  return {
    registerId: horizon === HORIZON ? FORWARD_ID : DESCRIBE_60_ID,
    day,
    horizon,
    horizonDay: sessionAfter(day, horizon),
    spy,
    read: rows.length,
    unlabelled,
    arms: Object.fromEntries(ARM_IDS.map((a) => [a, tally(a)])) as Record<ArmId, ArmTally>,
    placebo: { n: placeboXs.length, mean: mean(placeboXs), meanBeforeCosts: null },
    names,
  };
}

export type ArmSummary = { sessions: number; names: number; mean: number | null; meanBeforeCosts: number | null; t: number | null };
export type Summary = { sessions: number; unlabelled: number; arms: Record<ArmId, ArmSummary>; placebo: { sessions: number; t: number | null } };

/** Each arm over the graded sessions: the mean of the per-session means and its Newey-West t (lag 19). */
export function summarise(outcomes: readonly SessionOutcome[]): Summary {
  const arm = (a: ArmId): ArmSummary => {
    const live = outcomes.map((o) => o.arms[a]).filter((x) => x.n > 0 && x.mean != null);
    const xs = live.map((x) => x.mean!);
    return { sessions: xs.length, names: live.reduce((s, x) => s + x.n, 0), mean: mean(xs), meanBeforeCosts: mean(live.filter((x) => x.meanBeforeCosts != null).map((x) => x.meanBeforeCosts!)), t: neweyWestT(xs, NW_LAG) };
  };
  const p = outcomes.map((o) => o.placebo).filter((x) => x.n > 0 && x.mean != null).map((x) => x.mean!);
  return {
    sessions: outcomes.length,
    unlabelled: outcomes.reduce((s, o) => s + o.unlabelled, 0),
    arms: Object.fromEntries(ARM_IDS.map((a) => [a, arm(a)])) as Record<ArmId, ArmSummary>,
    placebo: { sessions: p.length, t: neweyWestT(p, NW_LAG) },
  };
}

export type Verdict = "passed" | "did not pass" | "too few to tell" | "void";
export type Judgement = Summary & { registerId: string; judgedOn: string; verdict: Verdict; written: number };

/** Whether the entry is due: on or after JUDGE_ON, or once JUDGE_AT_SESSIONS sessions are graded. */
export const isDue = (today: string, graded: number): boolean => today >= JUDGE_ON || graded >= JUDGE_AT_SESSIONS;

/** The judgement from every graded 20-session outcome, as registered (one cell: BUY-LIQUID). */
export function judge(outcomes: readonly SessionOutcome[], today: string, written: number): Judgement {
  const s = summarise(outcomes.filter((o) => o.horizon === HORIZON));
  const a = s.arms.buyLiquid;
  let verdict: Verdict;
  if (s.placebo.t != null && Math.abs(s.placebo.t) >= PLACEBO_VOID_T) verdict = "void";
  else if (a.sessions < MIN_SESSIONS || a.names < MIN_NAMES) verdict = "too few to tell";
  else verdict = a.mean != null && a.mean > 0 && a.t != null && a.t >= PASS_T ? "passed" : "did not pass";
  return { ...s, registerId: FORWARD_ID, judgedOn: today, verdict, written };
}

/** The live record the page shows beside the BUY count (kv screener2-wide-record). Never a verdict before the judgement. */
export type LiveRecord = {
  registerId: string;
  at: string;
  written: number;
  firstDay: string | null;
  /** The first session's 20-session window closes on this NYSE session; no grade exists before it. */
  firstGradeDay: string | null;
  graded: number;
  waiting: number;
  s20: Summary | null;
  s60: Summary | null;
  verdict: Judgement | null;
  /** sig5 (descriptive): the liquid BUYs' 20-session mean at the site's own costs, over graded sessions that kept a re-read. */
  ownCost20?: WideOwnCostSummary | null;
};

const pct = (x: number | null, d = 1) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(d)}%`);

/** One plain line for the Screener header. */
export function recordLine(r: LiveRecord | null | undefined): string | null {
  if (!r) return null;
  if (r.verdict) {
    const a = r.verdict.arms.buyLiquid;
    return `BUY record (stocks outside the $1B+ scan trading $1M+ a day, 20 sessions vs SPY after costs): ${r.verdict.verdict}, judged ${r.verdict.judgedOn} on ${a.sessions} sessions and ${a.names.toLocaleString("en-US")} names, ${pct(a.mean, 2)} a name${a.t != null ? `, t ${a.t.toFixed(1)}` : ""}.`;
  }
  if (!r.graded) {
    if (!r.written) return "BUY record: the first session is written after the 2026-12-21 close; graded 20 sessions later against SPY after costs.";
    return `BUY record: ${r.written} session${r.written === 1 ? "" : "s"} written, none graded yet — the first grade is after the ${r.firstGradeDay} close (20 sessions on, against SPY after costs). Not tested until then.`;
  }
  // sig5: figures only from RECORD_SHOW_MIN graded sessions, as the Opportunities and Best buys lines (before: from one).
  if (r.graded < RECORD_SHOW_MIN) return `BUY record so far (not judged until ${JUDGE_ON} or 60 sessions): ${r.graded} of ${r.written} sessions graded, too few to show figures yet (from ${RECORD_SHOW_MIN} sessions, 20 sessions on, against SPY after costs).`;
  const a = r.s20?.arms.buyLiquid;
  const thin = r.s20?.arms.buyThin;
  return `BUY record so far (not judged until ${JUDGE_ON} or 60 sessions): ${r.graded} of ${r.written} sessions graded; liquid BUYs ${pct(a?.mean ?? null, 2)} vs SPY after costs over 20 sessions on ${(a?.names ?? 0).toLocaleString("en-US")} names${a?.t != null ? ` (t ${a.t.toFixed(1)})` : ""}; thin BUYs ${pct(thin?.mean ?? null, 2)} (described only).${wideOwnCostLine(r.ownCost20) ?? ""}`;
}
