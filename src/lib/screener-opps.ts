// screener3 stage D (owner 2026-12-20: "Keep upgrading the screeners tab now that we have more stocks to identifying
// buying opportunities better"): the Screener's Opportunities view. Today's BUYs across the whole universe, ordered by
// how many INDEPENDENT readings agree, never by a raw signal value, and with names that cannot really be traded kept
// under every name that can. The ordering rule is register entry 2026-12-20-screener3-opportunities-forward, fixed
// here before any outcome; until it passes the page says "ranked by evidence, not yet tested" with its live record.
//
//   READINGS   rule       the BUY itself (the Signal card's BUY for a $1B+ scan stock; the indicator rule on its own
//                         stored closes for any other listing): +1, every row has it
//              value      on the Undervalued list with a BUY verdict (value_rows.not_buy = 0): +1
//              insiders   two or more insiders bought on the open market (Form 4 code P) in the 90 days to the close: +1
//              laggard    on the newest likely-laggard list (learn2, a SELL-side reading): -1
//              analysts   not used: their only source (Nasdaq) refused the site
//   EVIDENCE   the sum (at most 3).
//   TRADABLE   liquid ($1M a day or more, usual dollar volume): ranked first. Thin, very thin or unknown: listed after
//              every tradable name, whatever their evidence. No bid-ask spread is stored for these listings, so dollar
//              volume is the only tradability measure; the page says so.
//   ORDER      tradable first, then evidence (high first), then usual dollar volume (high first), then symbol.
import { fnv1a } from "./signals/forward.ts";
import { ratingEvidence } from "./rating-evidence.ts";
import type { UnlabelledLast, UnlabelledTally } from "./sig2/unlabelled.ts";

export const OPPS_ID = "2026-12-20-screener3-opportunities-forward";
export const OPPS_KIND = "screener3-opps-day";
export const INSIDER_CLUSTER = 2;
export const OPPS_PLACEBO_SEED = 20261221;

export type OppInput = {
  symbol: string; name: string; close: number; day: string; verdict: number; /** buys9: the session a page's BUY word is for, when it is not `day`. Never in a record. */ wordDay?: string; liquidity: string | null; dollarVol: number | null;
  /** sig3 (2026-12-23-sig3-record-liquidity-basis): what the liquidity was read from (screener_rows.dv_basis). Record only. */
  dvBasis?: string | null;
  value: boolean; insiders: number | null; laggard: boolean; inScan: boolean; sector: string | null; reason: string | null;
};
export type Part = "rule" | "value" | "insiders" | "laggard";
export type Opp = OppInput & { evidence: number; parts: Part[]; tradable: boolean };

/** What each reading is and how far it is tested (shown beside it on the page). */
export const PART_TEXT: Record<Part, { label: string; status: string }> = {
  // ratings4: the words and the record come from rating-evidence.ts, so a chip never says plain BUY for an unproven rating.
  rule: { label: `${ratingEvidence("stocks-indicator", "buy").word} reading`, status: ratingEvidence("stocks-indicator", "buy").line },
  value: { label: "Undervalued value check", status: ratingEvidence("stocks-value", "buy").line },
  insiders: { label: `${INSIDER_CLUSTER}+ insiders bought (90 days)`, status: "not tested on this site" },
  laggard: { label: "On the likely-laggard list", status: "led its history test but did not pass it; live record running (2026-12-20-learn2-laggard-forward)" },
};

export function evidenceOf(x: OppInput): Opp {
  const parts: Part[] = ["rule"];
  if (x.value) parts.push("value");
  if ((x.insiders ?? 0) >= INSIDER_CLUSTER) parts.push("insiders");
  if (x.laggard) parts.push("laggard");
  const evidence = parts.reduce((s, p) => s + (p === "laggard" ? -1 : 1), 0);
  return { ...x, evidence, parts, tradable: x.liquidity === "liquid" };
}

/** The registered order. */
export function rankOpps(list: readonly OppInput[]): Opp[] {
  return list.map(evidenceOf).sort((a, b) =>
    Number(b.tradable) - Number(a.tradable) || b.evidence - a.evidence || (b.dollarVol ?? -1) - (a.dollarVol ?? -1) || (a.symbol < b.symbol ? -1 : 1));
}

// ------------------------------------------------------------------ the forward record and its grading

/**
 * One recorded name: [symbol, evidence, parts ("r", "v", "i", "l"), close, liquidity], and from sig3
 * (2026-12-23-sig3-record-liquidity-basis, descriptive) the dollar volume and its basis the liquidity was read from.
 * Rows written before carry five columns; every grader reads the first five only.
 */
export type OppRecordRow = [symbol: string, evidence: number, parts: string, close: number, liquidity: string | null, dollarVol?: number | null, dvBasis?: string | null];
export const recordRowOf = (o: Opp): OppRecordRow => [o.symbol, o.evidence, o.parts.map((p) => p[0]).join(""), o.close, o.liquidity, liquidityBasisOf(o)[0], liquidityBasisOf(o)[1]];
/** sig3: [dollar volume rounded to the dollar, basis] of a recorded name; nulls when not read. */
export const liquidityBasisOf = (o: { dollarVol: number | null; dvBasis?: string | null }): [number | null, string | null] => [o.dollarVol == null || !Number.isFinite(o.dollarVol) ? null : Math.round(o.dollarVol), o.dvBasis ?? null];

export const oppCost = (close: number) => (close < 5 ? 0.01 : 0.005);
export type OppOutcome = {
  registerId: string; day: string; horizonDay: string; spy: number; read: number; unlabelled: number;
  agree: { n: number; mean: number | null }; alone: { n: number; mean: number | null }; placebo: { n: number; mean: number | null };
  /** agree minus alone this session (null when either group is empty): the judged series. */
  diff: number | null;
  thin: { n: number; mean: number | null };
  /** sig2: names left unlabelled because a stored split falls between the two closes (2026-12-23-sig2-pack-label-splits). */
  splitUnlabelled?: string[];
  /** sig2 (descriptive, 2026-12-23-sig2-unlabelled-last-close-read): tradable unlabelled names to their last stored close. */
  unlabelledLast?: UnlabelledLast[];
};
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/**
 * One recorded session at 20 sessions. AGREE: tradable names with evidence 2 or more; ALONE: tradable names with
 * evidence 1 or less. Placebo: as many tradable names as AGREE, the lowest FNV-1a hashes of symbol|session (seed
 * 20261221), scored as AGREE. Labels as the screener2 entry: each name's own pack closes, minus SPY, minus costs.
 */
export function gradeOpps(day: string, horizonDay: string, rows: readonly OppRecordRow[], closes: ReadonlyMap<string, [number | null, number | null]>, spyCloses: [number | null, number | null]): OppOutcome | null {
  if (!(spyCloses[0]! > 0) || !(spyCloses[1]! > 0)) return null;
  const spy = spyCloses[1]! / spyCloses[0]! - 1;
  const agree: number[] = [];
  const alone: number[] = [];
  const thin: number[] = [];
  const lab = new Map<string, number>();
  let unlabelled = 0;
  for (const [s, e, , c0, liq] of rows) {
    const c = closes.get(s);
    if (!c || !(c[0]! > 0) || !(c[1]! > 0)) {
      unlabelled++;
      continue;
    }
    const x = c[1]! / c[0]! - 1 - spy - oppCost(c0);
    if (liq !== "liquid") thin.push(x);
    else {
      (e >= 2 ? agree : alone).push(x);
      lab.set(s, x);
    }
  }
  const nAgree = rows.filter((r) => r[4] === "liquid" && r[1] >= 2).length;
  const pick = rows.filter((r) => r[4] === "liquid").map((r) => r[0]).sort((a, b) => fnv1a(`${a}|${day}`, OPPS_PLACEBO_SEED) - fnv1a(`${b}|${day}`, OPPS_PLACEBO_SEED) || (a < b ? -1 : 1)).slice(0, nAgree);
  const plac = pick.map((s) => lab.get(s)).filter((x): x is number => x != null);
  const a = mean(agree);
  const b = mean(alone);
  return {
    registerId: OPPS_ID, day, horizonDay, spy, read: rows.length, unlabelled,
    agree: { n: agree.length, mean: a }, alone: { n: alone.length, mean: b }, placebo: { n: plac.length, mean: mean(plac) },
    diff: a != null && b != null ? a - b : null, thin: { n: thin.length, mean: mean(thin) },
  };
}

export const OPPS_MIN_SESSIONS = 40;
export const OPPS_MIN_AGREE = 300;
export const OPPS_JUDGE_ON = "2027-06-30";
export const OPPS_JUDGE_AT = 60;
export type OppsSummary = {
  sessions: number; graded: number; agreeNames: number; aloneNames: number;
  diff: number | null; t: number | null; agree: number | null; alone: number | null; thin: number | null; placeboT: number | null;
  verdict: "passed" | "did not pass" | "too few to tell" | "void" | null;
  /** sig2 (descriptive): names the graded sessions left unlabelled, those a split left out, and how many had a last close, with their mean. */
  unlabelled?: UnlabelledTally;
};

/** sig2 (descriptive, never judged): the unlabelled names across graded outcomes. */
export function unlabelledOf(outcomes: ReadonlyArray<{ unlabelled: number; splitUnlabelled?: string[]; unlabelledLast?: UnlabelledLast[] }>): UnlabelledTally {
  const last = outcomes.flatMap((o) => o.unlabelledLast ?? []);
  return { n: outcomes.reduce((s, o) => s + o.unlabelled, 0), split: outcomes.reduce((s, o) => s + (o.splitUnlabelled?.length ?? 0), 0), last: last.length, mean: mean(last.map((r) => r[2])) };
}

/** The running figures, and the verdict once due (on or after OPPS_JUDGE_ON, or at OPPS_JUDGE_AT graded sessions). */
export function summariseOpps(outcomes: readonly OppOutcome[], today: string, nwT: (xs: readonly number[], lag: number) => number | null): OppsSummary {
  const both = outcomes.filter((o) => o.diff != null);
  const diffs = both.map((o) => o.diff!);
  const plac = both.filter((o) => o.placebo.mean != null && o.alone.mean != null).map((o) => o.placebo.mean! - o.alone.mean!);
  const t = nwT(diffs, 19);
  const placeboT = nwT(plac, 19);
  const agreeNames = outcomes.reduce((s, o) => s + o.agree.n, 0);
  const m = mean(diffs);
  const due = today >= OPPS_JUDGE_ON || outcomes.length >= OPPS_JUDGE_AT;
  let verdict: OppsSummary["verdict"] = null;
  if (due) {
    if (placeboT != null && Math.abs(placeboT) >= 3) verdict = "void";
    else if (diffs.length < OPPS_MIN_SESSIONS || agreeNames < OPPS_MIN_AGREE) verdict = "too few to tell";
    else verdict = m != null && m > 0 && t != null && t >= 2 ? "passed" : "did not pass";
  }
  const avg = (pick: (o: OppOutcome) => number | null) => mean(outcomes.map(pick).filter((x): x is number => x != null));
  return {
    sessions: both.length, graded: outcomes.length, agreeNames, aloneNames: outcomes.reduce((s, o) => s + o.alone.n, 0),
    diff: m, t, agree: avg((o) => o.agree.mean), alone: avg((o) => o.alone.mean), thin: avg((o) => o.thin.mean), placeboT, verdict,
    unlabelled: unlabelledOf(outcomes),
  };
}
