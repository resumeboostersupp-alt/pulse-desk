// Squeeze-v3: "if it moves 25%, which way?" (owner 2026-12-08: "upgrade our buy signals and short squeeze
// identification"). Design: research/squeeze3-design.md. Register entries 2026-12-08-squeeze-v3-direction-history
// (scored by scripts/backtest-squeeze-v3.mjs into src/lib/squeeze-v3-results.ts) and 2026-12-08-squeeze-v3-forward.
// Pure: the sixteen parts, the SIGN label, and the one line a squeeze card shows. squeeze-v1, -v2 and the rebuilt score
// are unchanged; this file imports their definitions.
//
// The line may say "leans up" or "leans down" as a forecast only if the history test's DIRECTION part PASSED. Until then
// the card says "finds big moves both ways" and shows v3 as untested.
import { PART_KEYS as V2_PART_KEYS, dtcPart, predict, shortVolTrend, vectorOf, type V2Fit, type V2Parts } from "./squeeze-v2.ts";

export const V3_HISTORY_ID = "2026-12-08-squeeze-v3-direction-history";
export const V3_FORWARD_ID = "2026-12-08-squeeze-v3-forward";
export const V3_VERSION = "squeeze-v3";
export const V3_SEED = 20261210;
export const dash = "–";

/** Fixed in the register entry. */
export const V3_LINES = Object.freeze({ move: 0.25, h: 10, siClip: 1, dtcClip: 1, svClip: 0.2, ret5Clip: 0.5, ret20Clip: 1, lnPriceMax: 5, passT: 2, nwLags: 1, minTrainMonths: 12, boot: 2000, minBig: 3000, minMonths: 24 });

export const V3_PARTS = ["dtc", "siChg", "dtcChg", "svLevel", "svRise", "svMissing", "ret5", "ret20", "brk20", "gap10", "up3", "rvol2in5", "siIntoStrength", "svFight", "catalyst", "lnPrice"] as const;
export type V3PartKey = (typeof V3_PARTS)[number];
export type V3Parts = Record<V3PartKey, number>;

export const V3_PART_WORDS: Record<V3PartKey, string> = {
  dtc: "days to cover (rank among stocks)",
  siChg: "change in shares sold short since the report before",
  dtcChg: "change in days to cover since the report before",
  svLevel: "short-sale share of daily volume, last 20 sessions",
  svRise: "short-sale share, last 5 sessions against the last 20",
  svMissing: "short-sale volume not read",
  ret5: "5-session return",
  ret20: "20-session return",
  brk20: "close above its 20-session high on 2x volume",
  gap10: "opened 10% above the close before",
  up3: "three up closes in a row",
  rvol2in5: "a 2x volume day in the last 5 sessions",
  siIntoStrength: "shorts added while the price rose (or fell)",
  svFight: "short selling rose while the price rose (or fell)",
  catalyst: "earnings within 10 sessions",
  lnPrice: "price level (low-priced stocks fall more often)",
};

const clip = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const sgn = (x: number) => (x > 0 ? 1 : x < 0 ? -1 : 0);
const b = (x: boolean | number | null | undefined) => (x == null ? null : x === true || x === 1 ? 1 : 0);

export type V3Inputs = {
  dtcRank: number | null | undefined;
  shares: number | null | undefined;
  previous: number | null | undefined;
  dtc: number | null | undefined;
  /** Days to cover at the report before; null = no row there (reads 0 change, as the entry says). */
  dtcBefore: number | null | undefined;
  sv: ReturnType<typeof shortVolTrend> | null | undefined;
  /** Closes up to and including t (oldest first); at least 21. */
  closes: readonly number[] | null | undefined;
  brk20: boolean | number | null | undefined;
  gap10: boolean | number | null | undefined;
  up3: boolean | number | null | undefined;
  rvol2in5: boolean | number | null | undefined;
  catalyst: boolean | number | null | undefined;
};

/** The sixteen parts, or what was not read (a row with an unread part is not scored). */
export function v3Parts(a: V3Inputs): { parts: V3Parts | null; missing: string[] } {
  const missing: string[] = [];
  const dtc = dtcPart(a.dtcRank ?? null);
  if (dtc == null) missing.push("days to cover (no FINRA row)");
  const c = a.closes ?? null;
  const t = c ? c.length - 1 : -1;
  const ok = (x: number | undefined) => x != null && Number.isFinite(x) && x > 0;
  if (!c || t < 20 || !ok(c[t]) || !ok(c[t - 5]) || !ok(c[t - 20])) missing.push("21 daily closes");
  const ign = { brk20: b(a.brk20), gap10: b(a.gap10), up3: b(a.up3), rvol2in5: b(a.rvol2in5), catalyst: b(a.catalyst) };
  if (ign.brk20 == null) missing.push("the 20-session high on volume");
  if (ign.gap10 == null) missing.push("the opening gap");
  if (ign.up3 == null) missing.push("three up closes");
  if (ign.rvol2in5 == null) missing.push("volume against its 50-session average");
  if (ign.catalyst == null) missing.push("the earnings calendar");
  if (missing.length) return { parts: null, missing };
  const siChg = a.shares != null && a.previous != null && a.shares > 0 && a.previous > 0 ? clip(Math.log(a.shares / a.previous), -V3_LINES.siClip, V3_LINES.siClip) : 0;
  const dtcChg = a.dtc != null && a.dtcBefore != null && Number.isFinite(a.dtc) && Number.isFinite(a.dtcBefore) ? clip((a.dtc - a.dtcBefore) / Math.max(a.dtcBefore, 1), -V3_LINES.dtcClip, V3_LINES.dtcClip) : 0;
  const tr = a.sv;
  const svRead = !!tr && Number.isFinite(tr.r5) && Number.isFinite(tr.r20);
  const svLevel = svRead ? tr!.r20 - 0.5 : 0;
  const svRise = svRead ? clip(tr!.r5 - tr!.r20, -V3_LINES.svClip, V3_LINES.svClip) : 0;
  const ret5 = clip(Math.log(c![t] / c![t - 5]), -V3_LINES.ret5Clip, V3_LINES.ret5Clip);
  const ret20 = clip(Math.log(c![t] / c![t - 20]), -V3_LINES.ret20Clip, V3_LINES.ret20Clip);
  const parts: V3Parts = {
    dtc: dtc!,
    siChg: r4(siChg),
    dtcChg: r4(dtcChg),
    svLevel: r4(svLevel),
    svRise: r4(svRise),
    svMissing: svRead ? 0 : 1,
    ret5: r4(ret5),
    ret20: r4(ret20),
    brk20: ign.brk20!,
    gap10: ign.gap10!,
    up3: ign.up3!,
    rvol2in5: ign.rvol2in5!,
    // Shorts adding into a rise are the squeeze's fuel; adding into a fall, they have been right so far.
    siIntoStrength: r4(siChg * sgn(ret20)),
    // Short selling pressing harder while the price rises (shorts fighting) vs while it falls; scaled to [-1, 1].
    svFight: r4((svRise * sgn(ret5)) / V3_LINES.svClip),
    catalyst: ign.catalyst!,
    lnPrice: r4(clip(Math.log(c![t]), 0, V3_LINES.lnPriceMax) / V3_LINES.lnPriceMax),
  };
  return { parts, missing };
}

export const v3Vector = (p: V3Parts): number[] => V3_PARTS.map((k) => p[k]);

/**
 * The SIGN label: 1 when the first close of i+1..i+10 to cross +25% or -25% from close i crosses +25%, 0 when it crosses
 * -25%, null when neither does (not a big move) or the bars do not reach.
 */
export function signAt(closes: readonly number[], i: number): { up: 0 | 1; down: 0 | 1; sign: 0 | 1 | null } | null {
  if (i < 0 || i + V3_LINES.h > closes.length - 1 || !(closes[i] > 0)) return null;
  let up: 0 | 1 = 0;
  let down: 0 | 1 = 0;
  let sign: 0 | 1 | null = null;
  for (let k = i + 1; k <= i + V3_LINES.h; k++) {
    const r = closes[k] / closes[i] - 1;
    if (r >= V3_LINES.move) {
      up = 1;
      if (sign == null) sign = 1;
    } else if (r <= -V3_LINES.move) {
      down = 1;
      if (sign == null) sign = 0;
    }
  }
  return { up, down, sign };
}

// ------------------------------------------------------------------ the results file's shape

export type V3Half = { from: string | null; to: string | null; months: number; big: number; auc: number | null; gainBase: number | null; gainV2: number | null };
export type V3History = {
  registerId: string;
  status: "pending" | "scored";
  generatedAt: string | null;
  entrySha256: string | null;
  verdict: "passed" | "passed in part" | "did not pass" | "too few to tell" | "void" | "pending";
  headline: string;
  answer: string;
  coverage: { stockDates: number; distinct: number; formations: number; from: string | null; to: string | null; predictedFrom: string | null; predictedTo: string | null; big: number; bigPredicted: number; upShare: number | null };
  direction: {
    pass: boolean | null;
    auc: { v3: number | null; lo: number | null; hi: number | null; v2dir: number | null; v2up: number | null };
    brier: { v3: number | null; base: number | null; v2dir: number | null };
    logLoss: { v3: number | null; base: number | null; v2dir: number | null };
    gainBase: { mean: number | null; t: number | null };
    gainV2: { mean: number | null; t: number | null };
    early: V3Half;
    late: V3Half;
    calTable: Array<{ bin: number; n: number; meanP: number | null; rate: number | null }>;
    why: string;
  };
  upChance: { pass: boolean | null; gainV2: { mean: number | null; t: number | null }; gainBase: { mean: number | null; t: number | null }; early: number | null; late: number | null; why: string };
  likelyGroup: { leanUp: { n: number; up: number | null; down: number | null }; leanDown: { n: number; up: number | null; down: number | null } } | null;
  placebo: { auc: number | null; aucLo: number | null; gainBase: { mean: number | null; t: number | null }; early: number | null; late: number | null; passes: boolean };
  /** The last DIRECTION fit (sixteen weights in V3_PARTS order), frozen for the page and the forward record. */
  fit: { month: string; a: number; w: number[]; base: number } | null;
  /** The last +25% CHANCE fit (squeeze-v2's parts then the v3-only parts, the order the script's xu uses); absent before the 2026-12-13 re-run. */
  upFit?: { month: string; a: number; w: number[]; base: number } | null;
  caveats: string[];
};

// ------------------------------------------------------------------ what a card shows

export type V3Reading = {
  /** "forecast" only when the history test's DIRECTION part passed. */
  kind: "forecast" | "untested" | "not read";
  /** P(up | a 25% move) from the frozen fit; shown as a number only for a forecast. */
  pUp: number | null;
  /** "leans up" / "leans down" / "no lean" (|p - base| under 0.05), or null when not a forecast. */
  lean: "leans up" | "leans down" | "no lean" | null;
  words: string;
};

export const BOTH_WAYS = "finds big moves both ways, not which way";

/** The v3 line of one row. `h` is the history results file. */
export function v3Reading(parts: V3Parts | null, h: Pick<V3History, "status" | "verdict" | "direction" | "fit">): V3Reading {
  if (h.status !== "scored" || !h.fit) return { kind: "untested", pUp: null, lean: null, words: `Which way (squeeze-v3): not scored yet; the score ${BOTH_WAYS}.` };
  if (!parts) return { kind: "not read", pUp: null, lean: null, words: "Which way (squeeze-v3): a part was not read." };
  if (h.direction.pass !== true) return { kind: "untested", pUp: null, lean: null, words: `Which way (squeeze-v3): its history test ${h.verdict === "passed in part" ? "did not pass on direction" : h.verdict}, so the score ${BOTH_WAYS}.` };
  const p = predict({ a: h.fit.a, w: h.fit.w } as V2Fit, v3Vector(parts));
  const lean = p >= h.fit.base + 0.05 ? "leans up" : p <= h.fit.base - 0.05 ? "leans down" : "no lean";
  return { kind: "forecast", pUp: p, lean, words: `If it moves 25% within 10 sessions: ${Math.round(p * 100)}% chance the move is up (${lean}; ${Math.round(h.fit.base * 100)}% of past big moves were up).` };
}

/** The frozen P(up | big) for the forward record: written whatever the history verdict (the record decides on its own). */
export function frozenV3(parts: V3Parts | null, h: Pick<V3History, "status" | "fit">): number | null {
  if (!parts || h.status !== "scored" || !h.fit) return null;
  return Math.round(predict({ a: h.fit.a, w: h.fit.w }, v3Vector(parts)) * 1e6) / 1e6;
}

// ------------------------------------------------------------------ v3's +25% chance on screen (owner 2026-12-14)

/** The v3-only parts, in the order scripts/backtest-squeeze-v3.mjs appends them after v2's eleven (its `xu`). */
export const V3_ONLY_PARTS: readonly V3PartKey[] = V3_PARTS.filter((k) => !(V2_PART_KEYS as readonly string[]).includes(k));

/** The +25% chance's input row exactly as the history script built it: v2's vector, then the v3-only parts. */
export function upVector(v2: V2Parts, v3: V3Parts): number[] {
  return [...vectorOf(v2), ...V3_ONLY_PARTS.map((k) => v3[k])];
}

export type V3Up = { kind: "forecast" | "untested" | "not read"; p: number | null; base: number | null };

/**
 * Squeeze v3's chance of +25% within 10 sessions, from the saved last fit of the arm that passed (upFit; register
 * 2026-12-08-squeeze-v3-direction-history, "up chance": Brier gain over v2 t 4.05, over the base t 5.56). A number
 * only when that arm passed, the fit is saved and both rows of parts were read. Counted from the flag-day close.
 */
export function v3UpChance(v2: V2Parts | null | undefined, v3: V3Parts | null | undefined, h: Pick<V3History, "status" | "upChance" | "upFit">): V3Up {
  const fit = h.upFit ?? null;
  if (h.status !== "scored" || h.upChance?.pass !== true || !fit) return { kind: "untested", p: null, base: fit?.base ?? null };
  if (!v2 || !v3) return { kind: "not read", p: null, base: fit.base };
  const x = upVector(v2, v3);
  if (x.length !== fit.w.length || x.some((v) => !Number.isFinite(v))) return { kind: "not read", p: null, base: fit.base };
  return { kind: "forecast", p: predict({ a: fit.a, w: fit.w }, x), base: fit.base };
}

// ------------------------------------------------------------------ the forward record (2026-12-08-squeeze-v3-forward)

export const V3FWD = Object.freeze({ minBig: 300, minSessions: 60, tooFewBig: 100, nwLags: 9, passT: 2, endDay: "2027-12-31", giveUpDays: 40 });

export type V3Day = {
  day: string;
  version: string;
  writtenAt: string;
  /** The frozen fit's month and its base rate (share of past big moves that were up). */
  fit: string;
  base: number;
  /** [symbol, frozen P(up | 25% move), close] */
  scored: Array<[string, number, number]>;
  notScored: Record<string, number>;
};

/** Per symbol: [UP25_10, DOWN25_10, SIGN (1 up, 0 down, -1 no big move)]. */
export type V3Outcome = { gradedAt: string; labels: Record<string, [0 | 1, 0 | 1, 1 | 0 | -1]>; missing: number };

/** The grader's labels after `day` (10 sessions from its close); null when the bars do not cover them. */
export function v3LabelsAfterDay(days: readonly string[], closes: readonly number[], day: string): [0 | 1, 0 | 1, 1 | 0 | -1] | null {
  const i = days.indexOf(day);
  const l = i < 0 ? null : signAt(closes, i);
  return l ? [l.up, l.down, l.sign == null ? -1 : l.sign] : null;
}

/** Mann-Whitney AUC (ties count half); null without both classes. */
export function aucOf(rows: ReadonlyArray<{ p: number; y: 0 | 1 }>): number | null {
  const s = [...rows].sort((a, b) => a.p - b.p);
  let neg = 0;
  let sum = 0;
  let pos = 0;
  let negAll = 0;
  for (let i = 0; i < s.length; ) {
    let j = i;
    let tp = 0;
    let tn = 0;
    while (j < s.length && s[j].p === s[i].p) {
      if (s[j].y) tp++;
      else tn++;
      j++;
    }
    sum += tp * (neg + tn / 2);
    neg += tn;
    pos += tp;
    negAll += tn;
    i = j;
  }
  return pos && negAll ? sum / (pos * negAll) : null;
}

function nwSe(xs: readonly number[], lags: number): number | null {
  const n = xs.length;
  if (n < 2) return null;
  const m = xs.reduce((a, x) => a + x, 0) / n;
  const e = xs.map((x) => x - m);
  let v = e.reduce((a, x) => a + x * x, 0) / n;
  for (let l = 1; l <= Math.min(lags, n - 1); l++) {
    let c = 0;
    for (let t = l; t < n; t++) c += e[t] * e[t - l];
    v += 2 * (1 - l / (lags + 1)) * (c / n);
  }
  return v > 0 ? Math.sqrt(v / n) : null;
}

export type V3Tally = {
  registerId: string;
  asOf: string;
  written: number;
  graded: number;
  /** Sessions with at least one graded big mover. */
  counted: number;
  big: number;
  upShare: number | null;
  auc: number | null;
  aucHalves: [number | null, number | null];
  gainBase: { mean: number | null; t: number | null };
  verdict: "COLLECTING" | "PASS" | "NO EDGE" | "TOO FEW TO TELL";
  note: string;
};

/** The running record: per session, the mean Brier gain of the frozen P(up | big) over the history base rate on that session's big movers. */
export function v3Tally(days: ReadonlyArray<{ rec: V3Day; out: V3Outcome | null }>, today: string): V3Tally {
  const graded = days.filter((d) => d.out != null) as Array<{ rec: V3Day; out: V3Outcome }>;
  const sessions: Array<{ day: string; gain: number; rows: Array<{ p: number; y: 0 | 1 }> }> = [];
  for (const { rec, out } of graded) {
    const rows: Array<{ p: number; y: 0 | 1 }> = [];
    for (const [s, p] of rec.scored) {
      const l = out.labels[s];
      if (l && l[2] !== -1) rows.push({ p, y: l[2] as 0 | 1 });
    }
    if (!rows.length) continue;
    const gain = rows.reduce((a, r) => a + (rec.base - r.y) ** 2 - (r.p - r.y) ** 2, 0) / rows.length;
    sessions.push({ day: rec.day, gain, rows });
  }
  const all = sessions.flatMap((s) => s.rows);
  const h = Math.floor(sessions.length / 2);
  const gains = sessions.map((s) => s.gain);
  const mean = gains.length ? gains.reduce((a, x) => a + x, 0) / gains.length : null;
  const se = nwSe(gains, V3FWD.nwLags);
  const t = mean != null && se ? mean / se : null;
  const auc = aucOf(all);
  const aucHalves: [number | null, number | null] = [aucOf(sessions.slice(0, h).flatMap((s) => s.rows)), aucOf(sessions.slice(h).flatMap((s) => s.rows))];
  const barMet = all.length >= V3FWD.minBig && sessions.length >= V3FWD.minSessions;
  let verdict: V3Tally["verdict"] = "COLLECTING";
  let note = `Filling in: ${all.length} graded big movers of ${V3FWD.minBig} (and ${V3FWD.minSessions} sessions) needed; judged then or on ${V3FWD.endDay}.`;
  if (barMet || today >= V3FWD.endDay) {
    if (all.length < V3FWD.tooFewBig) {
      verdict = "TOO FEW TO TELL";
      note = `Too few to tell: ${all.length} graded big movers over ${sessions.length} sessions.`;
    } else if (!barMet) {
      // Math audit 3: the register's pass rule says fewer than 100 big rows on the end date is TOO FEW TO TELL and
      // "Otherwise NO EDGE": 100 to 299 rows (or under 60 sessions) cannot meet the PASS bar, so they read NO EDGE.
      verdict = "NO EDGE";
      note = `No edge: ${all.length} graded big movers over ${sessions.length} sessions by ${V3FWD.endDay}, short of the ${V3FWD.minBig} (and ${V3FWD.minSessions} sessions) the pass bar needs.`;
    } else {
      const pass = mean != null && mean > 0 && t != null && t >= V3FWD.passT && auc != null && auc > 0.5 && (aucHalves[0] ?? 0) > 0.5 && (aucHalves[1] ?? 0) > 0.5;
      verdict = pass ? "PASS" : "NO EDGE";
      note = pass ? "Passed forward: v3's which-way chance beat the history base rate on live big movers." : "No edge: v3's which-way chance did not beat the history base rate by the registered margin.";
    }
  }
  const r6 = (x: number | null) => (x == null ? null : Math.round(x * 1e6) / 1e6);
  return { registerId: V3_FORWARD_ID, asOf: today, written: days.length, graded: graded.length, counted: sessions.length, big: all.length, upShare: r6(all.length ? all.filter((r) => r.y === 1).length / all.length : null), auc: r6(auc), aucHalves: [r6(aucHalves[0]), r6(aucHalves[1])], gainBase: { mean: r6(mean), t: t == null ? null : Math.round(t * 1000) / 1000 }, verdict, note };
}
