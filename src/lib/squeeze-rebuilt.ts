// The rebuilt squeeze score (owner 2026-12-07: "Let's try to upgrade our drivers and short squeeze indicators").
// Register entry 2026-12-07-squeeze-rebuilt-history, scored by scripts/backtest-squeeze-rebuilt.mjs into
// src/lib/squeeze-rebuilt-results.ts. Pure: the five parts, the "+25% within 10 sessions after a cost" label, and the
// one plain answer a row shows ("Short squeeze: likely / unlikely / not enough data" and how far to trust it).
// squeeze-v1 (squeeze.ts) and squeeze-v2 (squeeze-v2.ts) are unchanged; this file imports their definitions.
//
// The answer may only say "likely" as a call if the history test PASSED. Until then (or if it failed) the row says
// so first, and the parts are shown as description only, in the neutral colour.
import { dtcPart, predict, shortVolTrend, type ShortVolStore, type V2Parts } from "./squeeze-v2.ts";

export const REBUILT_ID = "2026-12-07-squeeze-rebuilt-history";
export const R_SEED = 20261208;
export const dash = "–";

/** Fixed in the register entry. */
export const R_LINES = Object.freeze({ svClip: 0.2, likelyX: 2, up: 0.255, down: 0.25, h: 10, minLikely: 5, minDates: 40, passT: 2, nwLags: 1, minTrainMonths: 12 });

export const R_PARTS = ["dtc", "svRise", "svMissing", "brk20", "rvol2in5"] as const;
export type RPartKey = (typeof R_PARTS)[number];
export type RParts = Record<RPartKey, number>;

export const R_PART_WORDS: Record<RPartKey, string> = {
  dtc: "days to cover (rank among stocks)",
  svRise: "short-sale share of daily volume, last 5 sessions against the last 20",
  svMissing: "short-sale volume not read for this stock",
  brk20: "close above its 20-session high on 2x volume",
  rvol2in5: "a 2x volume day in the last 5 sessions",
};

/** The short-sale volume part: r5 - r20 clipped to ±0.2; "missing" when fewer than 10 of the 20 files hold the stock. */
export function svPart(tr: ReturnType<typeof shortVolTrend> | null | undefined): { svRise: number; svMissing: number } {
  if (!tr || !Number.isFinite(tr.r5) || !Number.isFinite(tr.r20)) return { svRise: 0, svMissing: 1 };
  const d = Math.max(-R_LINES.svClip, Math.min(R_LINES.svClip, tr.r5 - tr.r20));
  return { svRise: Math.round(d * 1e4) / 1e4, svMissing: 0 };
}

/** The five parts, or the list of what was not read (a row with an unread part gets "not enough data"). */
export function rebuiltParts(a: { dtcRank: number | null | undefined; sv: ReturnType<typeof shortVolTrend> | null | undefined; brk20: boolean | number | null | undefined; rvol2in5: boolean | number | null | undefined }): { parts: RParts | null; missing: string[] } {
  const dtc = dtcPart(a.dtcRank ?? null);
  const b = (x: boolean | number | null | undefined) => (x == null ? null : x === true || x === 1 ? 1 : 0);
  const brk = b(a.brk20);
  const rv = b(a.rvol2in5);
  const missing: string[] = [];
  if (dtc == null) missing.push("days to cover (no FINRA row)");
  if (brk == null) missing.push("the 20-session high on volume (chart not read with volume)");
  if (rv == null) missing.push("volume against its 50-session average (not read)");
  if (missing.length) return { parts: null, missing };
  return { parts: { dtc: dtc!, ...svPart(a.sv), brk20: brk!, rvol2in5: rv! }, missing };
}

export const rVector = (p: RParts): number[] => R_PARTS.map((k) => p[k]);

/** Some close of i+1..i+10 at least 25.5% above the close of i (+25% after a 0.5% round trip). Null when bars do not reach. */
export function upNetAt(closes: readonly number[], i: number): 0 | 1 | null {
  if (i < 0 || i + R_LINES.h > closes.length - 1 || !(closes[i] > 0)) return null;
  for (let k = i + 1; k <= i + R_LINES.h; k++) if (closes[k] >= (1 + R_LINES.up) * closes[i]) return 1;
  return 0;
}

/** Some close of i+1..i+10 at least 25% below the close of i (reported, not decided). */
export function downAt(closes: readonly number[], i: number): 0 | 1 | null {
  if (i < 0 || i + R_LINES.h > closes.length - 1 || !(closes[i] > 0)) return null;
  for (let k = i + 1; k <= i + R_LINES.h; k++) if (closes[k] <= (1 - R_LINES.down) * closes[i]) return 1;
  return 0;
}

/** Shorthand used by the script to turn cached day files into the live store shape (so the very same trend code runs). */
export function storeOf(days: ReadonlyArray<{ day: string; rows: Record<string, [number, number]> | null }>): ShortVolStore {
  return { at: "", days: days.map((d) => ({ day: d.day, v: d.rows })) };
}

// ------------------------------------------------------------------ the results file's shape

export type HalfResult = { from: string | null; to: string | null; dates: number; meanE: number | null; t: number | null; likelyRate: number | null; allRate: number | null; brierGain: number | null; months: number };

export type RebuiltHistory = {
  registerId: string;
  status: "pending" | "scored";
  generatedAt: string | null;
  entrySha256: string | null;
  verdict: "passed" | "did not pass" | "too few to tell" | "void" | "pending";
  headline: string;
  answer: string;
  coverage: { stockDates: number; distinct: number; formations: number; from: string | null; to: string | null; predictedFrom: string | null; predictedTo: string | null; svRead: number | null; files: number; refusal: string | null };
  early: HalfResult;
  late: HalfResult;
  placebo: { early: { meanE: number | null; t: number | null }; late: { meanE: number | null; t: number | null }; passes: boolean };
  likely: { perDate: number | null; upRate: number | null; allUpRate: number | null; downRate: number | null; allDownRate: number | null };
  fit: { month: string; a: number; w: number[]; base: number } | null;
  why: string;
  caveats: string[];
};

// ------------------------------------------------------------------ the one plain answer

export type SqueezeCall = {
  word: "likely" | "unlikely" | "not enough data";
  /** The newest fit's chance and its base rate (null when not read). */
  chance: number | null;
  base: number | null;
  /** Did the history test pass, and (models8) hold against stocks of the same recent volatility? Only then is the word a tested call. */
  tested: boolean;
  /** The parent passed but the volatility-matched re-test (2026-12-14-m8-squeeze-rebuilt-vol-matched) did not. */
  volFailed: boolean;
  /** "how far to trust it", in plain words. */
  trust: string;
  missing: string[];
  parts: RParts | null;
};

const inHundred = (p: number | null) => (p == null || !Number.isFinite(p) ? dash : `${Math.round(p * 100)} in 100`);

export const VOL_MATCHED_ID = "2026-12-14-m8-squeeze-rebuilt-vol-matched";
/** The volatility-matched re-test's kept result, as the page reads it (src/lib/m8-squeeze-vol-matched-results.ts). */
export type VolMatched = {
  jumpVerdict: string;
  returnVerdict: string;
  kept: number;
  unmatched: { likely: { jump: number | null }; everyone: { jump: number | null } };
  size: { first: { z: { jump: number | null } }; second: { z: { jump: number | null } }; whole: { mean: { jump: number | null; drop: number | null } } };
  ret: { whole: { mean: { r1: number | null } } };
  tenthShare: ReadonlyArray<number | null>;
};
const pts = (x: number | null) => (x == null ? dash : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)} points`);
/** One plain sentence on the volatility-matched re-test (models8 H1). */
export function volMatchedLine(v: VolMatched): string {
  const jumpOk = v.jumpVerdict === "PASS ON HISTORY";
  const top = v.tenthShare[v.tenthShare.length - 1];
  return `Against stocks of the same recent volatility on the same dates (${VOL_MATCHED_ID}, run once): the likely group's extra +25% moves shrink from ${pts(v.unmatched.likely.jump != null && v.unmatched.everyone.jump != null ? v.unmatched.likely.jump - v.unmatched.everyone.jump : null)} to ${pts(v.size.whole.mean.jump)} (t ${v.size.first.z.jump?.toFixed(2) ?? dash} and ${v.size.second.z.jump?.toFixed(2) ?? dash} in the two halves; 2.3 needed in each): ${jumpOk ? "it holds" : "no edge, so most of its extra big rises are what stocks that volatile do anyway"}${top != null ? ` (${Math.round(top * 100)}% of its picks sit in the most volatile tenth)` : ""}. Return over 10 sessions from the next open after costs against the same stocks: ${pts(v.ret.whole.mean.r1)}, ${v.returnVerdict === "PASS ON HISTORY" ? "an edge" : "no edge"}.`;
}

/**
 * How the history test entered (dataaudit10 B3): the breakout and volume parts are read on day i's close and the +25%
 * is measured from that same close (upNetAt), so the figure is for a buyer AT the signal day's close. A reader who sees
 * the call after the close can only buy the next session, often after a gap. Said beside every tested figure.
 */
export const SAME_CLOSE_ENTRY = "The history figure is measured from the signal day's own close, the close the breakout and volume were read on; buying the next session, after any gap, was not tested.";

/** The answer for one stock from its parts and the scored history (and, when given, the volatility-matched re-test). */
export function squeezeCall(a: { dtcRank: number | null | undefined; sv: ReturnType<typeof shortVolTrend> | null | undefined; brk20: boolean | number | null | undefined; rvol2in5: boolean | number | null | undefined }, h: Pick<RebuiltHistory, "status" | "verdict" | "fit">, vm?: Pick<VolMatched, "jumpVerdict"> | null): SqueezeCall {
  const { parts, missing } = rebuiltParts(a);
  const parentPassed = h.status === "scored" && h.verdict === "passed";
  // Registered display rule (2026-12-14-m8-squeeze-rebuilt-vol-matched): if the jump claim fails against same-volatility
  // stocks, "likely" is no longer shown as a tested call.
  const volFailed = parentPassed && vm != null && vm.jumpVerdict !== "PASS ON HISTORY";
  const tested = parentPassed && !volFailed;
  if (!parts || !h.fit) {
    return { word: "not enough data", chance: null, base: h.fit?.base ?? null, tested, volFailed, trust: !parts ? `Not enough data: ${missing.join("; ")}.` : "The rebuilt score has not been scored yet.", missing, parts };
  }
  const chance = predict({ a: h.fit.a, w: h.fit.w }, rVector(parts));
  const likely = chance >= R_LINES.likelyX * h.fit.base;
  const trust = volFailed
    ? `Passed its history test against all stocks (${REBUILT_ID}), but not against stocks of the same recent volatility (${VOL_MATCHED_ID}): ${inHundred(chance)} chance of +25% within 10 sessions after costs, against ${inHundred(h.fit.base)} for a typical stock, and most of that gap is what stocks this volatile do anyway. They also fall 25% more often. Description only, not a tested call. ${SAME_CLOSE_ENTRY}`
    : tested
    ? `Tested on 2022-2026 history (${REBUILT_ID}, passed): ${inHundred(chance)} chance of +25% within 10 sessions after costs, against ${inHundred(h.fit.base)} for a typical stock. Most "likely" stocks still do not squeeze, and they also fall 25% more often than others: it finds big moves both ways, not which way. ${SAME_CLOSE_ENTRY}`
    : h.status !== "scored"
      ? "The rebuilt score has not been scored on history yet: description only."
      : `Failed its history test (${REBUILT_ID}, ${h.verdict}): the stocks it called likely did not reach +25% in 10 sessions reliably more often than other stocks. Description only, not a forecast.`;
  return { word: likely ? "likely" : "unlikely", chance, base: h.fit.base, tested, volFailed, trust, missing, parts };
}

/** The same from a stored squeeze row's squeeze-v2 parts and its short-sale volume trend. */
export function callFromV2(p: V2Parts | null | undefined, sv: ReturnType<typeof shortVolTrend> | null | undefined, h: Pick<RebuiltHistory, "status" | "verdict" | "fit">, vm?: Pick<VolMatched, "jumpVerdict"> | null): SqueezeCall {
  return squeezeCall({ dtcRank: p?.dtc ?? null, sv, brk20: p?.brk20 ?? null, rvol2in5: p?.rvol2in5 ?? null }, h, vm);
}

// ------------------------------------------------------------------ the five squeeze stages in plain words

export type StageLike = { id: string; on: boolean | null; why: string };

const STAGE_PLAIN: Record<string, string> = {
  accumulation: "short sellers piling in",
  supply: "slow to buy back (days to cover in the top fifth)",
  catalyst: "earnings or another dated event within 10 sessions",
  initiation: "price and volume picking up",
  acceleration: "a fast move or heavy call buying",
};

/** "stage 3 of 5: short sellers piling in, volume picking up" (the stages that are on), or a plain "none of 5". */
export function stagePlain(stages: readonly StageLike[]): string {
  const on = stages.filter((s) => s.on === true);
  const unread = stages.filter((s) => s.on == null).length;
  const tail = unread ? ` (${unread} not read)` : "";
  if (!on.length) return `stage 0 of ${stages.length}${tail}`;
  return `stage ${on.length} of ${stages.length}: ${on.map((s) => STAGE_PLAIN[s.id] ?? s.id).join(", ")}${tail}`;
}

// ------------------------------------------------------------------ the placebo that can fire (math fix 2026-12-07)

export const REBUILT_PLACEBO_ID = "2026-12-07-squeeze-rebuilt-placebo-v2";
type PlaceboV2 = { verdict: string; p: number | null; bhP: number | null; S: number | null; perm: { q975: number | null }; rule: { perms: number }; down: { p: number | null } } | null;

/**
 * One line for the squeeze sections: the original test's placebo (inputs shuffled, model refitted) could never form a
 * likely group, so it produced no statistic and could not fail; the registered replacement compares the likely group
 * with random groups of the same size on the same dates.
 */
export function placeboLine(h: Pick<RebuiltHistory, "placebo">, v2: PlaceboV2): string {
  const empty = h.placebo.early.t == null && h.placebo.late.t == null;
  const old = empty ? "The test's own placebo could not run: with its inputs shuffled the model had nothing to learn and never named a likely group, so it produced no figure (it could not have failed)." : `The test's own placebo: early t ${h.placebo.early.t ?? "–"}, late t ${h.placebo.late.t ?? "–"}.`;
  if (!v2) return old;
  const p = (x: number | null) => (x == null ? "–" : x < 0.001 ? x.toFixed(4) : x.toFixed(3));
  const every = v2.p != null && v2.p <= 1 / (v2.rule.perms + 1) + 1e-9;
  return `${old} A placebo that can fail, registered afterwards (${REBUILT_PLACEBO_ID}): against random groups of the same size from the same dates (${v2.rule.perms.toLocaleString("en-US")} shuffles), the likely group's weaker half (t ${v2.S ?? "–"}) ${every ? "beat every shuffle" : "was compared with the shuffles"} (97.5% of shuffles stayed below t ${v2.perm.q975 ?? "–"}): p ${p(v2.p)}, ${p(v2.bhP)} after adjusting for the round's two tests; ${v2.verdict}.${v2.down.p != null && v2.down.p <= 0.025 ? ` The same holds for 25% falls (p ${p(v2.down.p)}): it finds big moves both ways.` : ""}`;
}
