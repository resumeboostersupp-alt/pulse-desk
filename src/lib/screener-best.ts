// screener4 stage BEST (owner 2026-12-20: "lets continue upgrading our screener board to pick the best buys"): the
// Screener's Best buys view. Today's BUYs ordered by REGISTERED evidence only, never by a raw signal value:
//
//   TIER A  "rule passed"     the BUY comes from a rule whose forward (or registered) record PASSED: a tested board rule
//                             that fired today (recordPasses on its edge-ledger row) or an active learned rule
//                             (tested-rules.server.ts, only rules whose forward record passed). More passing rules first.
//   TIER B  "under test"      the BUY is recorded in a live registered forward test: the indicator rule's
//                             (2026-12-14-signals1-indicator-rule-forward for a $1B+ scan stock,
//                             2026-12-20-screener2-wide-indicator-forward for any other listing) and the agreement test
//                             (2026-12-20-screener3-opportunities-forward). More independent agreeing readings first.
//   TIER C  "outside a record" the rest: a BUY read on a longer or Marketstack history, which no registered record holds.
//
// Inside a tier: tradable ($1M a day or more) first, then agreeing readings (screener-opps.ts evidenceOf), then usual
// dollar volume, then symbol. Each row says why it ranks there and shows the record of the rule behind it.
//
// THE REPORT CARD (register 2026-12-21-screener4-best-buys-forward, appended before the first recorded session): the
// first BEST_TOP tradable names of this order are written once a session (estimates kind screener4-best-day) with the
// pool of every tradable BUY (for the placebo), and graded 5, 20 and 60 NYSE sessions later against SPY after costs.
// The 20-session cell is judged once; 5 and 60 are described only. Rules fixed here before any outcome: never re-tune.
// Store only; no orders, no sizes.
import { hitHidden, NO_HIT_WORDS } from "./algo14/no-hit.ts";
import { lastSessionOfMonth } from "./nyse-calendar.ts";
import { fnv1a } from "./signals/forward.ts";
import { evidenceOf, liquidityBasisOf, oppCost, type Opp, type OppInput } from "./screener-opps.ts";
import { OUTSIDE_RECORD_NOTE } from "./screener-scan.ts";
import { unlabelledOf } from "./screener-opps.ts";
import type { UnlabelledLast, UnlabelledTally } from "./sig2/unlabelled.ts";

export const BEST_ID = "2026-12-21-screener4-best-buys-forward";
export const BEST_KIND = "screener4-best-day";
export const BEST_KIND_AT: Record<BestHorizon, string> = { 5: "screener4-best-5", 20: "screener4-best-20", 60: "screener4-best-60" };
export const BEST_HORIZONS = [5, 20, 60] as const;
export type BestHorizon = (typeof BEST_HORIZONS)[number];
export const BEST_JUDGED_AT: BestHorizon = 20;
export const BEST_TOP = 10;
/** The first session recorded: after the register entry is in and the build that writes it is live. */
export const BEST_FROM = "2026-12-22";
export const BEST_PLACEBO_SEED = 20261222;
export const BEST_JUDGE_ON = "2027-06-30";
export const BEST_JUDGE_AT = 60;
export const BEST_MIN_SESSIONS = 40;
export const BEST_PLACEBO_VOID_T = 3;
export const BEST_PASS_T = 2;
/** A rule's record is shown as figures only from this many graded sessions; before it, "too few graded yet". */
export const RECORD_SHOW_MIN = 10;

export type Tier = "a" | "b" | "c";
export const TIER_TEXT: Record<Tier, { label: string; why: string }> = {
  a: { label: "Another rule names it", why: "Another rule, whose own test passed, names this stock today, so it is listed first. That test did not judge the BUY shown here." },
  b: { label: "Under a forward test", why: "The BUY is written down every session in a registered forward test that has not been judged yet." },
  c: { label: "Outside any record", why: "The BUY was read on a longer or Marketstack history, which no registered record holds, so it is listed last." },
};

export type BestInput = OppInput & { passing: string[] };
export type Best = Opp & { tier: Tier; passing: string[]; recordId: string; why: string };

/** sig7: why a BUY with no liquidity reading is listed after the tradable ones (screener-every.ts liquidityFor). */
export const NOT_MEASURED_TEXT = "its usual trading is not measured yet (fewer than 5 stored sessions of volume, or none)";
/** sig7: the short mark beside a row that is not tradable: thin, or not measured. */
export const untradableMark = (liquidity: string | null): string => (liquidity == null ? "volume not measured" : "hard to trade");

export const tierOf = (x: BestInput): Tier => (x.passing.length ? "a" : (x.reason ?? "").includes(OUTSIDE_RECORD_NOTE) ? "c" : "b");
const TIER_ORDER: Record<Tier, number> = { a: 0, b: 1, c: 2 };

/**
 * sig2 (register 2026-12-23-sig2-best-tier-a-session): the NYSE session a board list or ratings view was read for: a
 * YYYY-MM-DD as it is, a YYYY-MM as that month's last session (sig4), a timestamp as the last session closed by then;
 * null when missing or unreadable.
 */
export function firingSession(asOf: string | null | undefined, lastClosed: (ms: number) => string): string | null {
  if (typeof asOf !== "string" || !asOf) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return asOf;
  // sig4 (register 2026-12-24-sig4-month-flags-session): a list dated by its month (the rule sweep's month-end flags)
  // counts for that month's last session, the close its history test entered at; read as a timestamp it was the
  // session before the month began.
  if (/^\d{4}-\d{2}$/.test(asOf)) return lastSessionOfMonth(`${asOf}-01`);
  const ms = Date.parse(asOf);
  return Number.isFinite(ms) ? lastClosed(ms) : null;
}

/** A passing rule's firings count for a BUY of session `day` only when read for that session (tier A's session check). */
export const passingFor = (firings: ReadonlyArray<{ id: string; day: string | null }>, day: string): string[] => [...new Set(firings.filter((f) => f.day === day).map((f) => f.id))];

/** The registered record the row's BUY belongs to (the rule behind it). */
export function recordIdOf(x: BestInput, tier: Tier): string {
  if (tier === "a") return x.passing[0];
  if (tier === "c") return "";
  return x.inScan ? "2026-12-14-signals1-indicator-rule-forward" : "2026-12-20-screener2-wide-indicator-forward";
}

function whyOf(o: Opp, tier: Tier, passing: string[]): string {
  const agree = o.parts.filter((p) => p !== "rule" && p !== "laggard").length;
  const head = tier === "a" ? `${passing.length} rule${passing.length === 1 ? "" : "s"} whose own test passed also name${passing.length === 1 ? "s" : ""} it (not a test of this BUY)` : tier === "b" ? "Its BUY is under a registered forward test" : "Its BUY is outside any registered record";
  const more = agree ? `; ${agree} other independent reading${agree === 1 ? "" : "s"} agree${agree === 1 ? "s" : ""}` : "; no other reading agrees";
  const lag = o.parts.includes("laggard") ? "; on the likely-laggard list, which counts against it" : "";
  // sig7: a name whose trading is not measured (fewer than 5 stored volumes on a figure that would read $1M a day, or
  // none) is not called hard to trade: on 2026-12-23 that was 235 $1B+ scan stocks with refilled packs.
  const trade = o.tradable ? "" : o.liquidity == null ? `; ${NOT_MEASURED_TEXT}, so it is listed after every tradable name` : "; hard to trade (under $1M a day), so it is listed after every tradable name";
  return `${head}${more}${lag}${trade}.`;
}

/** The order, fixed before any outcome. */
export function rankBest(list: readonly BestInput[]): Best[] {
  return list
    .map((x) => {
      const o = evidenceOf(x);
      const tier = tierOf(x);
      return { ...o, tier, passing: x.passing, recordId: recordIdOf(x, tier), why: whyOf(o, tier, x.passing) };
    })
    .sort((a, b) =>
      TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || b.passing.length - a.passing.length || Number(b.tradable) - Number(a.tradable) || b.evidence - a.evidence ||
      (b.dollarVol ?? -1) - (a.dollarVol ?? -1) || (a.symbol < b.symbol ? -1 : 1));
}

// ------------------------------------------------------------------ the report card

/**
 * A recorded name: [symbol, tier, evidence, close], and from sig3 (2026-12-23-sig3-record-liquidity-basis, descriptive)
 * the dollar volume and basis its liquidity was read from. Every grader reads the first four only.
 */
export type BestRow = [symbol: string, tier: Tier, evidence: number, close: number, dollarVol?: number | null, dvBasis?: string | null];
export type BestDetail = { registerId: string; day: string; top: BestRow[]; pool: Array<[string, number]> };

/** The day's record: the first BEST_TOP tradable names, and every tradable BUY (symbol, close) as the placebo pool. */
export function bestRecordOf(day: string, ranked: readonly Best[]): BestDetail {
  const tradable = ranked.filter((b) => b.tradable);
  return {
    registerId: BEST_ID, day,
    top: tradable.slice(0, BEST_TOP).map((b) => [b.symbol, b.tier, b.evidence, b.close, ...liquidityBasisOf(b)]),
    pool: tradable.map((b) => [b.symbol, b.close]),
  };
}

export type BestOutcome = {
  registerId: string; day: string; horizon: BestHorizon; horizonDay: string; spy: number;
  top: { n: number; mean: number | null; meanBeforeCosts: number | null; hits: number };
  placebo: { n: number; mean: number | null };
  unlabelled: number;
  /** Per labelled name of the top: [symbol, excess after costs]. */
  names: Array<[string, number]>;
  /** sig2: names of the top left unlabelled because a stored split falls between the two closes (2026-12-23-sig2-pack-label-splits). */
  splitUnlabelled?: string[];
  /** sig2 (descriptive, 2026-12-23-sig2-unlabelled-last-close-read): the top's other unlabelled names to their last stored close. */
  unlabelledLast?: UnlabelledLast[];
};
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

/**
 * One recorded session at one horizon. Each name: its close on the session and `horizon` NYSE sessions later (its own
 * stored closes), minus SPY's return over the same sessions, minus the cost of a round trip (1% under $5, else 0.5%).
 * Placebo: as many names as the top holds, the lowest FNV-1a hashes of symbol|session (seed 20261222) in the pool.
 */
export function gradeBest(d: BestDetail, horizon: BestHorizon, horizonDay: string, closes: ReadonlyMap<string, [number | null, number | null]>, spyCloses: [number | null, number | null]): BestOutcome | null {
  if (!(spyCloses[0]! > 0) || !(spyCloses[1]! > 0)) return null;
  const spy = spyCloses[1]! / spyCloses[0]! - 1;
  const excess = (s: string, c0: number): [number, number] | null => {
    const c = closes.get(s);
    if (!c || !(c[0]! > 0) || !(c[1]! > 0)) return null;
    const before = c[1]! / c[0]! - 1 - spy;
    return [before - oppCost(c0), before];
  };
  const after: number[] = [];
  const before: number[] = [];
  const names: Array<[string, number]> = [];
  let unlabelled = 0;
  for (const [s, , , c0] of d.top) {
    const x = excess(s, c0);
    if (!x) {
      unlabelled++;
      continue;
    }
    after.push(x[0]);
    before.push(x[1]);
    names.push([s, r6(x[0])]);
  }
  const pick = [...d.pool].sort((a, b) => fnv1a(`${a[0]}|${d.day}`, BEST_PLACEBO_SEED) - fnv1a(`${b[0]}|${d.day}`, BEST_PLACEBO_SEED) || (a[0] < b[0] ? -1 : 1)).slice(0, d.top.length);
  const plac = pick.map(([s, c0]) => excess(s, c0)?.[0]).filter((x): x is number => x != null);
  return {
    registerId: BEST_ID, day: d.day, horizon, horizonDay, spy,
    top: { n: after.length, mean: mean(after), meanBeforeCosts: mean(before), hits: after.filter((x) => x > 0).length },
    placebo: { n: plac.length, mean: mean(plac) }, unlabelled, names,
  };
}

export type BestCell = {
  sessions: number; names: number; hitRate: number | null; mean: number | null; meanBeforeCosts: number | null; t: number | null; placebo: number | null; placeboT: number | null;
  /** sig2 (descriptive, never judged): the top's names left unlabelled, those a split left out, and the others' last-close read. */
  unlabelled?: UnlabelledTally;
};
export type BestCard = {
  registerId: string; written: number; firstDay: string | null;
  cells: Record<BestHorizon, BestCell>;
  /** sig4 (2026-12-24-sig3-own-cost-reread, descriptive): each horizon re-read at the site's own cost line. Absent from older cards. */
  ownCost?: Partial<Record<BestHorizon, import("./sig4/own-cost-card.ts").OwnCostCell>>;
  verdict: { verdict: "passed" | "did not pass" | "too few to tell" | "void"; judgedOn: string; cell: BestCell } | null;
};

/**
 * sig1: whether a cell's Newey-West t may be shown. Sessions overlap: a 60-session window graded on 10 sessions is one
 * window counted ten times, and the Bartlett weights at lag h - 1 cut to n - 1 then barely widen the error, so a t read
 * that early is not a t. Shown only from twice the horizon in graded sessions (the judged 20-session cell's own
 * judgement is untouched: it is read once, at 40 sessions or more, as registered).
 */
export const showT = (sessions: number, horizon: number): boolean => sessions >= 2 * horizon;

/** One horizon over its graded sessions: the mean of per-session means, its Newey-West t (lag horizon - 1). */
export function cellOf(outs: readonly BestOutcome[], nwT: (xs: readonly number[], lag: number) => number | null): BestCell {
  const live = outs.filter((o) => o.top.n > 0 && o.top.mean != null);
  const xs = live.map((o) => o.top.mean!);
  const lag = Math.max(0, (outs[0]?.horizon ?? 1) - 1);
  const p = outs.filter((o) => o.placebo.n > 0 && o.placebo.mean != null).map((o) => o.placebo.mean!);
  const names = live.reduce((s, o) => s + o.top.n, 0);
  return {
    sessions: xs.length, names, hitRate: names ? live.reduce((s, o) => s + o.top.hits, 0) / names : null, mean: mean(xs),
    meanBeforeCosts: mean(live.map((o) => o.top.meanBeforeCosts).filter((x): x is number => x != null)), t: nwT(xs, lag), placebo: mean(p), placeboT: nwT(p, lag),
    unlabelled: unlabelledOf(outs),
  };
}

export const bestIsDue = (today: string, graded20: number) => today >= BEST_JUDGE_ON || graded20 >= BEST_JUDGE_AT;

/** The judgement of the 20-session cell, as registered. */
export function judgeBest(cell: BestCell, today: string): NonNullable<BestCard["verdict"]> {
  let verdict: NonNullable<BestCard["verdict"]>["verdict"];
  if (cell.placeboT != null && Math.abs(cell.placeboT) >= BEST_PLACEBO_VOID_T) verdict = "void";
  else if (cell.sessions < BEST_MIN_SESSIONS) verdict = "too few to tell";
  else verdict = cell.mean != null && cell.mean > 0 && cell.t != null && cell.t >= BEST_PASS_T ? "passed" : "did not pass";
  return { verdict, judgedOn: today, cell };
}

// ------------------------------------------------------------------ each rule's record, as the rows show it

export type RuleLine = {
  registerId: string; label: string;
  /** "passed", "did not pass", ... once judged; "running" while the forward record is open. */
  status: string;
  graded: number; names: number | null; hitRate: number | null; mean: number | null; horizon: string;
  /** signals1: the share of EVERY name the record graded (all readings) that beat SPY after costs: the hit rate's base rate. */
  baseRate?: number | null;
  /** ratings2: which names the base rate counts, when not every name read. */
  baseOf?: string;
  /** The line the page shows. */
  line: string;
};

const pctS = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`;
/** ratings2: the header's sentence while no rule has passed; BUYs outside every record (tier C) are in no test, and it says so. */
export const noPassedRuleNote = (outside: number): string =>
  ` No other rule that passed its own test names one of today's BUYs, so the first group is empty${outside ? `; the second group is still being tested, and the ${outside.toLocaleString("en-US")} in the last group are in no test at all.` : " and every name here is still being tested."}`;

/** tests1: what lifts a name, and what a lift is not (the order is the registered one and does not change). */
export const LIFT_LINE = "What lifts a name: first, being named today by another rule that passed its own test; then being under a live test; then being easy to trade, more readings agreeing, and more money traded. A lift is not a test of the BUY shown.";
/** tests1: which list the record keeps. */
export const RECORDED_LIST = `The list being recorded is another one: the older rule's first ${BEST_TOP}. This page lists the stricter rule's names, so the record does not say how this list does.`;

/** The record in words: "too few graded yet" under RECORD_SHOW_MIN graded sessions, else the figures. */
export function ruleLineText(r: Omit<RuleLine, "line">): string {
  const head = r.status === "running" ? "forward record running, not judged" : `judged: ${r.status}`;
  if (r.graded < RECORD_SHOW_MIN) return `${r.label}: ${head}; ${r.graded ? `${r.graded} session${r.graded === 1 ? "" : "s"} graded, ` : ""}too few graded yet (figures from ${RECORD_SHOW_MIN} sessions, ${r.horizon}).`;
  const parts = [`${r.graded} sessions graded`];
  if (r.names != null) parts.push(`${r.names.toLocaleString("en-US")} names`);
  if (hitHidden(r.registerId, r.status)) parts.push(NO_HIT_WORDS);
  else if (r.hitRate != null) parts.push(`${Math.round(r.hitRate * 100)}% beat SPY${r.baseRate != null ? ` (base rate ${Math.round(r.baseRate * 100)}%: ${r.baseOf ?? "every name it read"})` : ""}`);
  if (r.mean != null) parts.push(`${pctS(r.mean)} a name vs SPY after costs`);
  return `${r.label}: ${head}; ${parts.join(", ")} (${r.horizon}).`;
}
