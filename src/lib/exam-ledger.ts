// The exam ledger for the site's two weekly Economy models, exactly as registered in research/register.json:
//   2026-12-02-mortgage-treasury-conditional (with amendment1) and 2026-12-02-gas-weekly-3day (with amendment1).
// Pure functions only: no requests, no database, no clock reads (every "now" is passed in). The collector, the
// settler and the record loader that use them live in ./exam-ledger.server.ts.
//
// What the register fixes, and where it is applied here:
//   Mortgage (KXFRM). One crowd read a week, Wednesday 20:00-21:00 UTC (amendment1 moved it from Tuesday; the model
//     itself is unchanged: last week's survey rate plus beta times the 10-year move to this week's Monday and Tuesday
//     closes). A week whose Tuesday close is missing (a market holiday) gives no chance and counts as skipped. The
//     exchange's rules text is copied into each stored row.
//   Gas (KXAAAGASW). One row written 66 to 78 hours before the event closes (arm 2; amendment1 dropped arm 1).
//   Both. Unit: one weekly event. Score: multi-rung Brier, ours against the crowd's bid-ask middle on the same rungs.
//     Statistic: mean gap (crowd minus ours). Interval: 90% moving-block bootstrap, 4-week blocks, 2,000 resamples.
//     Pass: gap > 0 with the 90% interval excluding zero. Decided once, at 40 events or on 2027-12-31, whichever comes
//     first; VOID below 30 events.
//   Placebos. Mortgage: the Treasury move from a random other week of the same calendar year (200 draws) may pass in
//     at most 5%, and beta = 0 must not pass. Gas: drift = 0 must score worse than the full model, and the wholesale
//     series shifted by a random 26-78 weeks (200 shifts) may pass in at most 5%. A placebo that breaks its rule
//     voids a passing result (the gas amendment's own reading: "voids the entry as registered").
//
// Choices this file had to make where the register is silent, fixed here before any exam row exists:
//   - "Decided at 40 events": the first 40 scorable events in close order, once all 40 have settled. Later events do
//     not change a decided verdict.
//   - "Decided on 2027-12-31": the sample is every scorable event that closed before 2027-12-31 00:00 UTC, decided
//     once all of them have settled.
//   - The rungs scored are those with both a crowd middle (bid and ask both present; a rung with no order on either
//     side, bid 0 and ask 1, has no middle) and our chance; both sides are
//     scored on exactly that set. An event with no such rung is skipped, as is one the exchange voided.
//   - Each rung's outcome is the exchange's own settled result (for mortgage that is the published Thursday rate
//     applied through the copied settle rule).
//   - The gas wholesale placebo uses the 200 shifted fits frozen with the model (./gas-placebo-fits.ts, copied from
//     research/frozen/gas-weekly-fit.json): series moved back in time, a, b and errors refit, scored like the model.
//   - Mortgage beta = 0 is "today's unconditional table" as the fit script built it: last week's rate plus the raw
//     weekly changes of the fit window (rawWeeklyChanges). Drift = 0 for gas keeps the real error table.
//   - Seeds are fixed: the main bootstrap uses gapWithBlockBootstrap's own default seed; placebo draw d uses
//     PLACEBO_SEED + 1 + d for its bootstrap, and the mortgage random weeks are drawn with PLACEBO_SEED.

import { MORTGAGE_FIT, type MortgageFit } from "./mortgage-fit.ts";
import { ENTRY_ID as MORTGAGE_ENTRY, chanceAbove as mortgageChanceAbove, crowdMid, mortgageRungChances, predictRate, surveyWeek, tenYearChange, type CrowdRung, type PmmsPoint, type TreasuryClose } from "./mortgage-model.ts";
import { GAS_FIT, type GasFit } from "./gas-fit.ts";
import { ENTRY_ID as GAS_ENTRY, gapWithBlockBootstrap, gasCentre, hoursBeforeClose, inGasWriteWindow, multiRungBrier, rungChances, wholesaleChange, type GasInput, type SpotPoint } from "./gas-model.ts";
import { GAS_PLACEBO_FITS, type GasPlaceboFit } from "./gas-placebo-fits.ts";

export const EXAM_KIND = "exam";
export type ExamModel = "mortgage" | "gas";
export type Verdict = "NOT YET" | "PASS" | "FAIL" | "VOID";

export const PLACEBO_SEED = 20261203;

export const EXAM_RULES = {
  mortgage: {
    exam: "mortgage" as const,
    entryId: MORTGAGE_ENTRY,
    series: "KXFRM",
    name: "30-year mortgage rate (weekly)",
    fitVersion: MORTGAGE_FIT.fitVersion,
    decideAt: 40,
    voidBelow: 30,
    deadline: "2027-12-31T00:00:00.000Z",
    block: 4,
    resamples: 2000,
    placeboDraws: 200,
    placeboMaxShare: 0.05,
    minPerArm: null as number | null,
  },
  gas: {
    exam: "gas" as const,
    entryId: GAS_ENTRY,
    series: "KXAAAGASW",
    name: "National gas price (weekly)",
    fitVersion: GAS_FIT.fitVersion,
    decideAt: 40,
    voidBelow: 30,
    deadline: "2027-12-31T00:00:00.000Z",
    block: 4,
    resamples: 2000,
    placeboDraws: 200,
    placeboMaxShare: 0.05,
    minPerArm: 15 as number | null,
  },
};
export type ExamRules = (typeof EXAM_RULES)[ExamModel];

const DAY = 86_400_000;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const r4 = (x: number) => Math.round(x * 10000) / 10000;

// ------------------------------------------------------------------ write windows

/** Mortgage (amendment1): the one crowd read is on a Wednesday, 20:00 to 21:00 UTC (21:00 itself excluded). */
export function inMortgageExamWindow(now: number): boolean {
  const d = new Date(now);
  return d.getUTCDay() === 3 && d.getUTCHours() === 20;
}

/** Gas (arm 2): the row is written 66 to 78 hours before the event closes, both ends included. */
export function inGasExamWindow(closesAt: string, now: number): boolean {
  return inGasWriteWindow(closesAt, new Date(now).toISOString());
}

// ------------------------------------------------------------------ the exchange's event

export type KalshiMarketRaw = {
  ticker?: string;
  strike_type?: string | null;
  floor_strike?: number | string | null;
  yes_bid_dollars?: string | number | null;
  yes_ask_dollars?: string | number | null;
  close_time?: string;
  rules_primary?: string;
  rules_secondary?: string;
  result?: string | null;
  expiration_value?: string | null;
  status?: string;
};
export type KalshiEventRaw = { event_ticker?: string; series_ticker?: string; title?: string; sub_title?: string; markets?: KalshiMarketRaw[] };

export type ExamQuestion = {
  eventTicker: string;
  series: string;
  title: string;
  closesAt: string | null;
  /** The exchange's own rules text, copied as read (primary then secondary), from the lowest rung. */
  rules: string;
  rungs: CrowdRung[];
  /** Markets that are not an "above X" rung (no strike, or another strike type), left out of the exam. */
  dropped: number;
};

const money = (x: unknown): number | null => {
  if (x == null || x === "") return null;
  const v = Number(x);
  return Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;
};

/** One event as the exchange sends it, reduced to its "above X" rungs with bid and ask (0-1). Null when unusable. */
export function parseExamEvent(raw: KalshiEventRaw | null | undefined, series: string): ExamQuestion | null {
  if (!raw?.event_ticker || !Array.isArray(raw.markets) || !raw.markets.length) return null;
  const kept: Array<{ m: KalshiMarketRaw; level: number; strict: boolean }> = [];
  let dropped = 0;
  for (const m of raw.markets) {
    const level = m.floor_strike == null || m.floor_strike === "" ? NaN : Number(m.floor_strike);
    const strict = m.strike_type === "greater" ? true : m.strike_type === "greater_or_equal" ? false : null;
    if (!m.ticker || strict == null || !Number.isFinite(level)) {
      dropped++;
      continue;
    }
    kept.push({ m, level, strict });
  }
  if (!kept.length) return null;
  kept.sort((a, b) => a.level - b.level);
  const closes = kept.map((k) => k.m.close_time).filter((t): t is string => typeof t === "string" && Number.isFinite(Date.parse(t))).sort();
  const first = kept[0].m;
  const rules = [first.rules_primary, first.rules_secondary].filter((x): x is string => typeof x === "string" && !!x).join("\n\n").slice(0, 6000);
  const title = `${raw.title ?? series}${raw.sub_title && !String(raw.title ?? "").includes(raw.sub_title) ? ` (${raw.sub_title})` : ""}`;
  return {
    eventTicker: raw.event_ticker,
    series: raw.series_ticker ?? series,
    title,
    closesAt: closes.length ? new Date(Date.parse(closes[0])).toISOString() : null,
    rules,
    rungs: kept.map((k) => ({ ticker: k.m.ticker as string, level: k.level, strict: k.strict, bid: money(k.m.yes_bid_dollars), ask: money(k.m.yes_ask_dollars) })),
    dropped,
  };
}

/** Of several open events, the one that closes soonest after `now`. */
export function soonestQuestion(questions: Array<ExamQuestion | null>, now: number): ExamQuestion | null {
  return questions.filter((q): q is ExamQuestion => !!q && q.closesAt != null && Date.parse(q.closesAt) > now).sort((a, b) => Date.parse(a.closesAt!) - Date.parse(b.closesAt!))[0] ?? null;
}

// ------------------------------------------------------------------ the exam row

export type ExamRung = { ticker: string; level: number; strict: boolean; bid: number | null; ask: number | null; crowdMid: number | null; ours: number | null };

export type MortgageExamInputs = { kind: "mortgage"; lastPmms: PmmsPoint; dT: number; lastWindow: TreasuryClose[]; thisWindow: TreasuryClose[]; weekMonday: string; surveyThursday: string };
export type GasExamInputs = { kind: "gas"; aaaToday: number; aaaAsOf: string; aaaWeekAgo: number; wholesaleChange: number; settleDate: string };

export type ExamRow = {
  exam: ExamModel;
  entryId: string;
  series: string;
  eventTicker: string;
  title: string;
  writtenAt: string;
  closesAt: string | null;
  hoursBeforeClose: number | null;
  inWindow: boolean;
  rules: string;
  fitVersion: string;
  rungs: ExamRung[];
  /** Our forecast's middle: the predicted survey rate (mortgage) or the settle-day price (gas). */
  ourMiddle: number | null;
  inputs: MortgageExamInputs | GasExamInputs | null;
  /** True when the model gave no chance (a holiday week, a missing input); kept as a record, never scored. */
  skipped: boolean;
  reason: string | null;
  /** Mortgage only: the survey week's Thursday, one row per week. */
  surveyThursday: string | null;
};

const hoursLeft = (closesAt: string | null, now: number) => (closesAt ? Math.round(hoursBeforeClose(closesAt, new Date(now).toISOString()) * 100) / 100 : null);

/**
 * The crowd's middle for one rung. The exchange sends a bid of 0 when nobody is bidding and an ask of 1 when nobody is
 * offering; with neither side quoted there is no crowd price at all (the midpoint would be an invented 0.50), so the
 * rung has no middle and is left out of both scores.
 */
const examCrowdMid = (bid: number | null, ask: number | null): number | null => (bid != null && ask != null && bid <= 0 && ask >= 1 ? null : crowdMid(bid, ask));

const withCrowd = (rungs: CrowdRung[], ours: Array<number | null>): ExamRung[] =>
  rungs.map((r, i) => ({ ticker: r.ticker, level: r.level, strict: r.strict, bid: r.bid, ask: r.ask, crowdMid: examCrowdMid(r.bid, r.ask), ours: ours[i] ?? null }));

/** The mortgage exam row for this week's question, read in the Wednesday hour. */
export function buildMortgageExamRow(args: { question: ExamQuestion; lastPmms: PmmsPoint; closes: TreasuryClose[]; now: number; fit?: MortgageFit }): ExamRow {
  const fit = args.fit ?? MORTGAGE_FIT;
  const q = args.question;
  const week = surveyWeek(args.now);
  const res = mortgageRungChances({ lastPmms: args.lastPmms, closes: args.closes, rungs: q.rungs.map((r) => ({ level: r.level, strict: r.strict })), now: args.now, closesAt: q.closesAt ? Date.parse(q.closesAt) : null, fit });
  return {
    exam: "mortgage",
    entryId: MORTGAGE_ENTRY,
    series: q.series,
    eventTicker: q.eventTicker,
    title: q.title,
    writtenAt: new Date(args.now).toISOString(),
    closesAt: q.closesAt,
    hoursBeforeClose: hoursLeft(q.closesAt, args.now),
    inWindow: inMortgageExamWindow(args.now),
    rules: q.rules,
    fitVersion: fit.fitVersion,
    rungs: withCrowd(q.rungs, res.ok ? res.rungs.map((r) => r.chance) : []),
    ourMiddle: res.ok ? res.predicted : null,
    inputs: res.ok ? { kind: "mortgage", lastPmms: res.inputs.lastPmms, dT: res.dT, lastWindow: res.inputs.lastWindow, thisWindow: res.inputs.thisWindow, weekMonday: week.monday, surveyThursday: week.thursday } : null,
    skipped: !res.ok,
    reason: res.ok ? null : res.reason,
    surveyThursday: week.thursday,
  };
}

/** The gas exam row, 66 to 78 hours before the close. `settleDate` is the date of the AAA figure the question settles on. */
export function buildGasExamRow(args: {
  question: ExamQuestion;
  aaa: { current: number; weekAgo: number | null; asOf: string | null } | null;
  wholesaleChange: number | null;
  settleDate: string | null;
  now: number;
  fit?: GasFit;
}): ExamRow {
  const fit = args.fit ?? GAS_FIT;
  const q = args.question;
  const base = {
    exam: "gas" as const,
    entryId: GAS_ENTRY,
    series: q.series,
    eventTicker: q.eventTicker,
    title: q.title,
    writtenAt: new Date(args.now).toISOString(),
    closesAt: q.closesAt,
    hoursBeforeClose: hoursLeft(q.closesAt, args.now),
    inWindow: q.closesAt != null && inGasExamWindow(q.closesAt, args.now),
    rules: q.rules,
    fitVersion: fit.fitVersion,
    surveyThursday: null,
  };
  const skip = (reason: string): ExamRow => ({ ...base, rungs: withCrowd(q.rungs, []), ourMiddle: null, inputs: null, skipped: true, reason });
  const a = args.aaa;
  if (!a || !Number.isFinite(a.current) || a.weekAgo == null || !Number.isFinite(a.weekAgo) || !a.asOf) return skip("AAA's national average, its week-ago figure or its date is missing.");
  if (args.wholesaleChange == null || !Number.isFinite(args.wholesaleChange)) return skip("Last week's wholesale gasoline change is missing.");
  if (!args.settleDate) return skip("The question's settle date is not known.");
  const input: GasInput = { aaaToday: a.current, aaaAsOf: a.asOf, aaaWeekAgo: a.weekAgo, wholesaleChange: args.wholesaleChange, settleDate: args.settleDate };
  const centre = gasCentre(input, fit);
  if (centre == null) return skip("The settle day is outside the model's 1 to 7 days ahead.");
  const chances = rungChances(q.rungs.map((r) => r.level), input, fit).map((c) => (c.chance == null ? null : r4(c.chance)));
  if (chances.some((c) => c == null)) return skip("The model gave no chance for a rung.");
  return {
    ...base,
    rungs: withCrowd(q.rungs, chances),
    ourMiddle: r4(centre),
    inputs: { kind: "gas", ...input, wholesaleChange: r4(input.wholesaleChange) },
    skipped: false,
    reason: null,
  };
}

/** The database key of an exam row: its own kind, the register entry as subject, the event as slot. */
export function examKey(row: Pick<ExamRow, "entryId" | "eventTicker">): { kind: string; subject: string; slot: string } {
  return { kind: EXAM_KIND, subject: row.entryId, slot: row.eventTicker };
}

/** True when a row for this event (or, for mortgage, this survey week) is already stored: a second row is refused. */
export function isSecondRow(candidate: Pick<ExamRow, "entryId" | "eventTicker" | "surveyThursday">, stored: Array<Pick<ExamRow, "entryId" | "eventTicker" | "surveyThursday">>): boolean {
  return stored.some((s) => s.entryId === candidate.entryId && (s.eventTicker === candidate.eventTicker || (candidate.surveyThursday != null && s.surveyThursday === candidate.surveyThursday)));
}

// ------------------------------------------------------------------ settlement

export type ExamOutcome =
  | { status: "settled"; results: Record<string, 0 | 1>; values: Record<string, string | null> }
  | { status: "voided"; reason: string }
  | { status: "skipped"; reason: string };

/**
 * The exchange's settlement of the row's rungs, from a fresh read of the event. Null while any rung is still open.
 * "voided" when the exchange settled a rung other than yes or no.
 */
export function parseSettlement(raw: KalshiEventRaw | null | undefined, row: Pick<ExamRow, "rungs">): ExamOutcome | null {
  const markets = new Map((raw?.markets ?? []).filter((m) => m.ticker).map((m) => [m.ticker as string, m]));
  const results: Record<string, 0 | 1> = {};
  const values: Record<string, string | null> = {};
  for (const r of row.rungs) {
    const m = markets.get(r.ticker);
    if (!m) return null;
    const res = String(m.result ?? "").toLowerCase();
    if (res === "yes" || res === "no") {
      results[r.ticker] = res === "yes" ? 1 : 0;
      values[r.ticker] = m.expiration_value ?? null;
    } else if (res) {
      return { status: "voided", reason: `The exchange settled ${r.ticker} as "${res}".` };
    } else {
      return null;
    }
  }
  return { status: "settled", results, values };
}

// ------------------------------------------------------------------ scoring

export type ExamRecordRow = { row: ExamRow; outcome: ExamOutcome | null };

export type EventScore = {
  eventTicker: string;
  closesAt: string;
  rungs: number;
  ours: number;
  crowd: number;
  /** Crowd Brier minus ours: above zero when we did better. */
  gap: number;
  /** Rungs where our side of 50% and the crowd's differ, and how many of those we had right. */
  differ: number;
  oursRight: number;
};

/** One event's score on the rungs that have both a crowd middle and our chance. Null when unscorable or unsettled. */
export function scoreEvent(rec: ExamRecordRow): EventScore | null {
  const { row, outcome } = rec;
  if (row.skipped || !row.closesAt || !outcome || outcome.status !== "settled") return null;
  const use = row.rungs.filter((r) => r.ours != null && r.crowdMid != null && outcome.results[r.ticker] !== undefined);
  if (!use.length) return null;
  const y = use.map((r) => outcome.results[r.ticker]);
  const ours = multiRungBrier(use.map((r) => r.ours as number), y);
  const crowd = multiRungBrier(use.map((r) => r.crowdMid as number), y);
  let differ = 0;
  let oursRight = 0;
  use.forEach((r, i) => {
    const o = (r.ours as number) >= 0.5;
    const c = (r.crowdMid as number) >= 0.5;
    if (o !== c) {
      differ++;
      if ((o ? 1 : 0) === y[i]) oursRight++;
    }
  });
  return { eventTicker: row.eventTicker, closesAt: row.closesAt, rungs: use.length, ours, crowd, gap: crowd - ours, differ, oursRight };
}

/** Whether a stored row belongs to the registered exam at all (right entry, frozen fit, written in the window). */
function rowStatus(rules: ExamRules, row: ExamRow): "exam" | "skipped" | "outside-window" | "other-fit" {
  if (row.fitVersion !== rules.fitVersion) return "other-fit";
  if (!row.inWindow) return "outside-window";
  if (row.skipped || !row.closesAt || !row.rungs.some((r) => r.ours != null && r.crowdMid != null)) return "skipped";
  return "exam";
}

export type ExamSample = {
  /** Exam rows (in window, frozen fit, with a chance), in close order. */
  candidates: ExamRecordRow[];
  /** Scored events so far, in close order. */
  scored: Array<{ rec: ExamRecordRow; score: EventScore }>;
  /** The events the verdict is decided on, once decided. */
  decision: Array<{ rec: ExamRecordRow; score: EventScore }> | null;
  decidedBy: "count" | "deadline" | null;
  waiting: number;
  voidedByExchange: number;
};

/** Which events count, and whether the registered moment of decision has come. */
export function examSample(rules: ExamRules, records: ExamRecordRow[], now: number): ExamSample {
  const mine = records.filter((r) => r.row.entryId === rules.entryId && rowStatus(rules, r.row) === "exam");
  const voidedByExchange = mine.filter((r) => r.outcome?.status === "voided").length;
  const candidates = mine.filter((r) => r.outcome?.status !== "voided").sort((a, b) => Date.parse(a.row.closesAt!) - Date.parse(b.row.closesAt!));
  const scoreOf = (rec: ExamRecordRow) => scoreEvent(rec);
  const scored = candidates.map((rec) => ({ rec, score: scoreOf(rec) })).filter((x): x is { rec: ExamRecordRow; score: EventScore } => x.score != null);
  const waiting = candidates.filter((r) => !r.outcome).length;
  // At 40 events: the first 40 in close order, once every one of them has settled.
  // Walked in close order and stopped at the first unsettled event, so a settled but unscorable event is passed over
  // (the next scorable one takes its place) and never holds the count back for good.
  const firstN: Array<{ rec: ExamRecordRow; score: EventScore }> = [];
  const deadline = Date.parse(rules.deadline);
  for (const rec of candidates) {
    // algo12: from the deadline on, an event that closed after it never fills the count: the deadline's own rule reads the rest.
    if (!rec.outcome || (now >= deadline && Date.parse(rec.row.closesAt!) >= deadline)) break;
    const score = scoreOf(rec);
    if (score) firstN.push({ rec, score });
    if (firstN.length === rules.decideAt) return { candidates, scored, decision: firstN, decidedBy: "count", waiting, voidedByExchange };
  }
  // On 2027-12-31: every event that closed before that day, once all of them have settled.
  if (now >= deadline) {
    const before = candidates.filter((r) => Date.parse(r.row.closesAt!) < deadline);
    if (before.every((r) => r.outcome)) {
      const decision = before.map((rec) => ({ rec, score: scoreOf(rec) })).filter((x): x is { rec: ExamRecordRow; score: EventScore } => x.score != null).slice(0, rules.decideAt);
      return { candidates, scored, decision, decidedBy: "deadline", waiting, voidedByExchange };
    }
  }
  return { candidates, scored, decision: null, decidedBy: null, waiting, voidedByExchange };
}

export type GapStat = { n: number; mean: number; lo90: number; hi90: number };

/** The registered statistic on events in close order: mean gap with the 4-week block bootstrap, 2,000 resamples. */
export function examGap(rules: ExamRules, gaps: number[], seed?: number): GapStat | null {
  return gapWithBlockBootstrap(gaps, { block: rules.block, resamples: rules.resamples, ...(seed != null ? { seed } : {}) });
}

/** The registered bar: gap above zero with the 90% interval excluding zero. */
export const clearsBar = (g: GapStat | null) => g != null && g.mean > 0 && g.lo90 > 0;

// ------------------------------------------------------------------ placebos

export type PlaceboResult = {
  ok: boolean;
  lines: string[];
  /** Mortgage: share of random-week draws that passed; gas: share of shifted-wholesale draws that passed. */
  share: number | null;
  draws: number;
  /** Mortgage: whether beta = 0 passed (must not). Gas: whether drift = 0 scored worse than the full model (must). */
  control: boolean | null;
  error?: string;
};

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Gaps (crowd minus re-computed ours) for the decision events with substitute chances; null when one cannot be computed. */
function recomputedGaps(decision: Array<{ rec: ExamRecordRow; score: EventScore }>, chance: (row: ExamRow, rung: ExamRung, i: number) => number | null): number[] | null {
  const gaps: number[] = [];
  for (let k = 0; k < decision.length; k++) {
    const rec = decision[k].rec;
    const outcome = rec.outcome as Extract<ExamOutcome, { status: "settled" }>;
    const use = rec.row.rungs.filter((r) => r.ours != null && r.crowdMid != null && outcome.results[r.ticker] !== undefined);
    const ours: number[] = [];
    for (let i = 0; i < use.length; i++) {
      const p = chance(rec.row, use[i], k);
      if (p == null || !Number.isFinite(p)) return null;
      ours.push(p);
    }
    const y = use.map((r) => outcome.results[r.ticker]);
    gaps.push(multiRungBrier(use.map((r) => r.crowdMid as number), y) - multiRungBrier(ours, y));
  }
  return gaps;
}

/**
 * The weekly 10-year move (as the model measures it) for every Monday of `year` whose Tuesday close exists,
 * keyed by Monday. The pool for the random-other-week placebo.
 */
export function weeklyTreasuryMoves(closes: TreasuryClose[], year: number): Map<string, number> {
  const out = new Map<string, number>();
  const has = new Set(closes.filter((c) => Number.isFinite(c.y10)).map((c) => c.date));
  let d = `${year}-01-01`;
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = addDays(d, 1);
  for (; d.startsWith(String(year)); d = addDays(d, 7)) {
    if (!has.has(addDays(d, 1))) continue;
    const t = tenYearChange(closes, d);
    if (t) out.set(d, t.dT);
  }
  return out;
}

/** The fit window of the frozen mortgage fit (research/frozen/mortgage-treasury-fit.json). */
export const MORTGAGE_FIT_WINDOW = { from: "2022-12-01", to: "2026-11-26" } as const;

/**
 * "Today's unconditional table" for the beta = 0 placebo, exactly as scripts/fit-mortgage-treasury.mjs built its beta-0
 * comparison: every week-over-week change of the published 30-year rate whose survey date falls in the fit window and
 * whose previous survey was 5 to 9 days earlier, rounded to 4 decimals. The frozen fit dropped no week, so this must give
 * exactly MORTGAGE_FIT.n changes; any other count means the history has been revised and the table cannot be rebuilt.
 */
export function rawWeeklyChanges(pmms: PmmsPoint[], window: { from: string; to: string } = MORTGAGE_FIT_WINDOW): number[] {
  const rows = [...pmms].sort((a, b) => (a.date < b.date ? -1 : 1));
  const out: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    const cur = rows[i];
    const prev = rows[i - 1];
    if (cur.date < window.from || cur.date > window.to) continue;
    const gap = Math.round((Date.parse(`${cur.date}T00:00:00Z`) - Date.parse(`${prev.date}T00:00:00Z`)) / DAY);
    if (gap < 5 || gap > 9) continue;
    out.push(r4(cur.rate30 - prev.rate30));
  }
  return out;
}

/**
 * Mortgage placebos on the decision events: (1) 200 draws, each event's Treasury move replaced by the move of a random
 * other week of the same calendar year (of its survey Thursday); at most 5% may pass. (2) beta = 0, meaning today's
 * unconditional table (last week's rate plus the spread of raw weekly changes, `rawChanges`), must not pass.
 */
export function mortgagePlacebo(
  decision: Array<{ rec: ExamRecordRow; score: EventScore }>,
  moves: Map<string, number>,
  rawChanges: number[],
  opts: { fit?: MortgageFit; draws?: number; seed?: number } = {},
): PlaceboResult {
  const rules = EXAM_RULES.mortgage;
  const fit = opts.fit ?? MORTGAGE_FIT;
  const draws = opts.draws ?? rules.placeboDraws;
  const inputsOf = (row: ExamRow) => (row.inputs?.kind === "mortgage" ? row.inputs : null);
  if (decision.some(({ rec }) => !inputsOf(rec.row) || rec.row.fitVersion !== fit.fitVersion)) {
    return { ok: false, lines: [], share: null, draws: 0, control: null, error: "A decision event is missing its stored inputs or was made with another fit." };
  }
  if (rawChanges.length !== fit.n) {
    return { ok: false, lines: [], share: null, draws: 0, control: null, error: `The unconditional table has ${rawChanges.length} weekly changes, not the fit's ${fit.n}.` };
  }
  const pools = decision.map(({ rec }) => {
    const inp = inputsOf(rec.row)!;
    const year = inp.surveyThursday.slice(0, 4);
    return [...moves].filter(([monday]) => monday.slice(0, 4) === year && monday !== inp.weekMonday).map(([, dT]) => dT);
  });
  if (pools.some((p) => !p.length)) return { ok: false, lines: [], share: null, draws: 0, control: null, error: "No other week of the same year has a Treasury move to draw." };
  const rnd = mulberry32(opts.seed ?? PLACEBO_SEED);
  let passes = 0;
  for (let d = 0; d < draws; d++) {
    const picked = pools.map((p) => p[Math.floor(rnd() * p.length)]);
    const gaps = recomputedGaps(decision, (row, rung, i) => mortgageChanceAbove(predictRate(inputsOf(row)!.lastPmms.rate30, picked[i], fit), rung.level, fit, rung.strict));
    if (gaps && clearsBar(examGap(rules, gaps, (opts.seed ?? PLACEBO_SEED) + 1 + d))) passes++;
  }
  const fit0: MortgageFit = { ...fit, beta: 0, intercept: 0, residuals: rawChanges, n: rawChanges.length };
  const zeroGaps = recomputedGaps(decision, (row, rung) => mortgageChanceAbove(predictRate(inputsOf(row)!.lastPmms.rate30, 0, fit0), rung.level, fit0, rung.strict));
  const zeroPasses = zeroGaps != null && clearsBar(examGap(rules, zeroGaps));
  const share = passes / draws;
  const ok = share <= rules.placeboMaxShare && !zeroPasses;
  return {
    ok,
    share,
    draws,
    control: zeroPasses,
    lines: [
      `A Treasury move from a random other week of the same year passed in ${passes} of ${draws} draws (${Math.round(share * 1000) / 10}%; at most 5% allowed).`,
      zeroPasses ? "The same model with no Treasury term (beta = 0) also passed, which it must not." : "The same model with no Treasury term (beta = 0) did not pass, as required.",
    ],
  };
}

/**
 * A shifted-wholesale placebo model as frozen with the fit: its own a, b and 7-day error quantiles, with 1-6 day errors
 * scaled by the real model's k exactly as scripts/fit-gas-weekly.mjs scales the real table (rounded to 4 decimals).
 */
export function gasPlaceboModel(p: GasPlaceboFit, fit: GasFit = GAS_FIT): GasFit {
  const round4 = (x: number) => Math.round(x * 1e4) / 1e4;
  return { ...fit, a: p.a, b: p.b, n: p.n, errorTable: Array.from({ length: 7 }, (_, i) => p.q7.map((q) => round4(q * ((i + 1) / 7) ** fit.k))) };
}

/**
 * Gas placebos on the decision events: (1) drift = 0 (today's AAA price carried forward, same error table) must score
 * worse than the full model; (2) the 200 shifted-wholesale fits frozen with the model (each moves the wholesale series
 * back 26-78 whole weeks and has its own refit a, b and errors); at most 5% may pass.
 */
export function gasPlacebo(decision: Array<{ rec: ExamRecordRow; score: EventScore }>, spot: SpotPoint[], opts: { fit?: GasFit; shifts?: readonly GasPlaceboFit[] } = {}): PlaceboResult {
  const rules = EXAM_RULES.gas;
  const fit = opts.fit ?? GAS_FIT;
  const shifts = opts.shifts ?? GAS_PLACEBO_FITS;
  const draws = shifts.length;
  const inputsOf = (row: ExamRow) => (row.inputs?.kind === "gas" ? row.inputs : null);
  if (decision.some(({ rec }) => !inputsOf(rec.row) || rec.row.fitVersion !== fit.fitVersion)) {
    return { ok: false, lines: [], share: null, draws: 0, control: null, error: "A decision event is missing its stored inputs or was made with another fit." };
  }
  const chanceWith = (inp: GasExamInputs, level: number, dW: number, f: GasFit) => {
    const c = rungChances([level], { aaaToday: inp.aaaToday, aaaAsOf: inp.aaaAsOf, aaaWeekAgo: inp.aaaWeekAgo, wholesaleChange: dW, settleDate: inp.settleDate }, f)[0].chance;
    return c == null ? null : r4(c);
  };
  // (1) Drift = 0: mean Brier of persistence against the full model's, on the same rungs.
  const fit0: GasFit = { ...fit, a: 0, b: 0 };
  const persistGaps = recomputedGaps(decision, (row, rung) => chanceWith(inputsOf(row)!, rung.level, inputsOf(row)!.wholesaleChange, fit0));
  const fullGapMean = decision.reduce((s, d) => s + d.score.gap, 0) / decision.length;
  const persistGapMean = persistGaps ? persistGaps.reduce((s, g) => s + g, 0) / persistGaps.length : NaN;
  // Same crowd on both sides, so persistence scores worse exactly when its gap is smaller than the full model's.
  const persistWorse = persistGaps != null && persistGapMean < fullGapMean;
  // (2) Shifted wholesale: each frozen shift, scored the same way as the real model.
  let passes = 0;
  let incomplete = 0;
  shifts.forEach((p, d) => {
    const model = gasPlaceboModel(p, fit);
    const shifted = decision.map(({ rec }) => wholesaleChange(spot, addDays(inputsOf(rec.row)!.aaaAsOf, -p.shiftDays)));
    if (shifted.some((x) => x == null)) {
      incomplete++;
      return;
    }
    const gaps = recomputedGaps(decision, (row, rung, i) => chanceWith(inputsOf(row)!, rung.level, shifted[i] as number, model));
    if (gaps && clearsBar(examGap(rules, gaps, PLACEBO_SEED + 1 + d))) passes++;
  });
  if (incomplete) return { ok: false, lines: [], share: null, draws, control: persistWorse, error: `${incomplete} of ${draws} shifted draws had no wholesale prices for some week.` };
  const share = passes / draws;
  return {
    ok: persistWorse && share <= rules.placeboMaxShare,
    share,
    draws,
    control: persistWorse,
    lines: [
      persistWorse ? "Carrying today's price forward with no drift scored worse than the full model, as required." : "Carrying today's price forward with no drift scored no worse than the full model, which voids the result.",
      `Wholesale prices shifted back 26 to 78 weeks passed in ${passes} of ${draws} draws (${Math.round(share * 1000) / 10}%; at most 5% allowed).`,
    ],
  };
}

// ------------------------------------------------------------------ the summary

export type ExamSummary = {
  exam: ExamModel;
  entryId: string;
  name: string;
  written: number;
  skipped: number;
  outsideWindow: number;
  otherFit: number;
  settled: number;
  scored: number;
  waiting: number;
  voidedByExchange: number;
  /** Mean multi-rung Brier over the scored events (the decision events once decided). Lower is better. */
  ourBrier: number | null;
  crowdBrier: number | null;
  gap: GapStat | null;
  verdict: Verdict;
  decidedBy: "count" | "deadline" | null;
  decisionEvents: number;
  /** True once the verdict is decided and the main test cleared the bar: the placebos must then be run. */
  needsPlacebo: boolean;
  placebo: PlaceboResult | null;
  picksDiffer: { rungs: number; oursRight: number };
  /** Mortgage: share of written weeks with a 10-year move over 10 basis points. */
  bigMoveShare: number | null;
  /** Gas: arm counts (arm 1 was dropped by amendment1). */
  arms: { arm1: number; arm2: number } | null;
  sentence: string;
  caveat: string;
};

const b3 = (x: number) => x.toFixed(3);

/** The scored summary of one exam, with its verdict in one plain sentence. Placebo results are passed in once run. */
export function scoreExam(exam: ExamModel, records: ExamRecordRow[], now: number, placebo: PlaceboResult | null = null): ExamSummary {
  const rules = EXAM_RULES[exam];
  const mine = records.filter((r) => r.row.entryId === rules.entryId);
  const status = mine.map((r) => rowStatus(rules, r.row));
  const sample = examSample(rules, mine, now);
  const shown = sample.decision ?? sample.scored;
  const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  const gap = examGap(rules, shown.map((x) => x.score.gap));
  const decided = sample.decision != null;
  const n = shown.length;
  let verdict: Verdict = "NOT YET";
  let needsPlacebo = false;
  let why = "";
  if (decided) {
    if (n < rules.voidBelow) {
      verdict = "VOID";
      why = `only ${n} weeks could be scored by the end date, fewer than the ${rules.voidBelow} required`;
    } else if (!clearsBar(gap)) {
      verdict = "FAIL";
      why = "our score was not better than the crowd's by a clear enough margin";
    } else if (rules.minPerArm != null && n < rules.minPerArm) {
      verdict = "FAIL";
      why = `fewer than ${rules.minPerArm} weeks in the forward arm`;
    } else {
      needsPlacebo = true;
      if (!placebo) {
        verdict = "NOT YET";
        why = "the checks against chance have not been run yet";
      } else if (placebo.error) {
        verdict = "NOT YET";
        why = `the checks against chance could not be run (${placebo.error})`;
      } else if (!placebo.ok) {
        verdict = "VOID";
        why = "a check against chance also passed, so the win cannot be credited to the model";
      } else {
        verdict = "PASS";
        why = "our score beat the crowd's with the 90% range above zero, and the checks against chance held";
      }
    }
  }
  const ourBrier = mean(shown.map((x) => x.score.ours));
  const crowdBrier = mean(shown.map((x) => x.score.crowd));
  const score = ourBrier != null && crowdBrier != null ? `our score ${b3(ourBrier)} against the crowd's ${b3(crowdBrier)} (lower is better)` : "no scored weeks yet";
  const sentence = decided
    ? `${verdict}: decided on ${n} weeks, ${score}; ${why}.`
    : why
      ? `NOT YET: ${score} over ${n} settled weeks; ${why}.`
      : `NOT YET: ${mine.length} weeks written down, ${n} settled and scored, ${score}.`;
  const dated = rules.deadline.slice(0, 10);
  const caveat = `Nothing is decided before ${rules.decideAt} scored weeks or ${dated}, whichever comes first; with fewer than ${rules.voidBelow} the test is void. Early numbers can swing either way.`;
  const differ = shown.reduce((a, x) => ({ rungs: a.rungs + x.score.differ, oursRight: a.oursRight + x.score.oursRight }), { rungs: 0, oursRight: 0 });
  const moves = mine.map((r) => (r.row.inputs?.kind === "mortgage" ? r.row.inputs.dT : null)).filter((x): x is number => x != null && Number.isFinite(x));
  return {
    exam,
    entryId: rules.entryId,
    name: rules.name,
    written: mine.length,
    skipped: status.filter((s) => s === "skipped").length,
    outsideWindow: status.filter((s) => s === "outside-window").length,
    otherFit: status.filter((s) => s === "other-fit").length,
    settled: mine.filter((r) => r.outcome && r.outcome.status !== "skipped").length,
    scored: sample.scored.length,
    waiting: sample.waiting,
    voidedByExchange: sample.voidedByExchange,
    ourBrier,
    crowdBrier,
    gap,
    verdict,
    decidedBy: sample.decidedBy,
    decisionEvents: decided ? n : 0,
    needsPlacebo,
    placebo,
    picksDiffer: differ,
    bigMoveShare: exam === "mortgage" ? (moves.length ? moves.filter((m) => Math.abs(m) > 0.1 + 1e-9).length / moves.length : null) : null,
    arms: exam === "gas" ? { arm1: 0, arm2: sample.scored.length } : null,
    sentence,
    caveat,
  };
}
