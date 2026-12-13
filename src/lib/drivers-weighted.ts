// The Drivers strip as a weighted model (owner 2026-12-07: "Let's try to upgrade our drivers and short squeeze
// indicators"). Register entry 2026-12-07-drivers-weighted-history, scored by scripts/backtest-drivers-weighted.mjs into
// src/lib/drivers-weighted-results.ts. Pure: the readings and their leans (the card's fixed lines, LINES in
// drivers-live.ts), the lean S = sum of lean x weight, and the one plain answer a row shows ("Drivers: lean up / down /
// mixed" and how far to trust it). Each weight is the reading's own tested result, learned on earlier dates only.
//
// The lean may only be shown as a call if its history test PASSED at that horizon. Otherwise the row says first that
// it failed, and the lean is description only, in the neutral colour.
import { LINES, type DriverInput } from "./drivers-live.ts";

export const WEIGHTED_ID = "2026-12-07-drivers-weighted-history";
export const W_SEED = 20261208;
export const W_HORIZONS = [5, 20] as const;
export type WHorizon = (typeof W_HORIZONS)[number];
export const dash = "–";

/** Fixed in the register entry. */
export const W_LINES = Object.freeze({ gap: 0.04, momentum: 0.1, clip: 3, minPrior: 24, minFlagged: 5, minCalled: 20, minDates: 60, passT: 2, cost: 0.005 });

/** One stock's readings on a date (null: not read). */
export type WFacts = {
  ret20: number | null;
  above20: 0 | 1 | null;
  fromHigh: number | null;
  up5: 0 | 1 | null;
  rvol: number | null;
  chg: number | null;
  gap: number | null;
  dv20: number | null;
  secRel5: number | null;
  rsplit: 0 | 1 | null;
};

export type WRuleKey = "momUp" | "momDown" | "above20" | "below20" | "nearHigh" | "farFromHigh" | "up5" | "rvolUp" | "rvolDown" | "gapUp" | "gapDown" | "illiquid" | "sectorLead" | "sectorLag" | "reverseSplit";

export const W_RULES: ReadonlyArray<{ key: WRuleKey; lean: 1 | -1; label: string; fire: (x: WFacts) => boolean }> = [
  { key: "momUp", lean: 1, label: "Up 10% or more over 20 sessions", fire: (x) => x.ret20 != null && x.ret20 >= W_LINES.momentum },
  { key: "momDown", lean: -1, label: "Down 10% or more over 20 sessions", fire: (x) => x.ret20 != null && x.ret20 <= -W_LINES.momentum },
  { key: "above20", lean: 1, label: "Close above its 20-session average", fire: (x) => x.above20 === 1 },
  { key: "below20", lean: -1, label: "Close below its 20-session average", fire: (x) => x.above20 === 0 },
  { key: "nearHigh", lean: 1, label: "Within 5% of the 52-week high", fire: (x) => x.fromHigh != null && x.fromHigh >= LINES.nearHigh },
  { key: "farFromHigh", lean: -1, label: "50% or more below the 52-week high", fire: (x) => x.fromHigh != null && x.fromHigh <= LINES.farFromHigh },
  { key: "up5", lean: 1, label: "Up 10% or more in 5 sessions", fire: (x) => x.up5 === 1 },
  { key: "rvolUp", lean: 1, label: "Volume 2x normal on an up day", fire: (x) => x.rvol != null && x.rvol >= LINES.rvolHot && x.chg != null && x.chg >= 0 },
  { key: "rvolDown", lean: -1, label: "Volume 2x normal on a down day", fire: (x) => x.rvol != null && x.rvol >= LINES.rvolHot && x.chg != null && x.chg < 0 },
  { key: "gapUp", lean: 1, label: "Opened 4% or more higher", fire: (x) => x.gap != null && x.gap >= W_LINES.gap },
  { key: "gapDown", lean: -1, label: "Opened 4% or more lower", fire: (x) => x.gap != null && x.gap <= -W_LINES.gap },
  { key: "illiquid", lean: -1, label: "Under $1 million a day traded", fire: (x) => x.dv20 != null && x.dv20 < LINES.illiquid },
  { key: "sectorLead", lean: 1, label: "Sector fund ahead of SPY by 1%+ over 5 sessions", fire: (x) => x.secRel5 != null && x.secRel5 >= LINES.sectorLead },
  { key: "sectorLag", lean: -1, label: "Sector fund behind SPY by 1%+ over 5 sessions", fire: (x) => x.secRel5 != null && x.secRel5 <= -LINES.sectorLead },
  { key: "reverseSplit", lean: -1, label: "Reverse split within a year", fire: (x) => x.rsplit === 1 },
];

export type Weights = Partial<Record<WRuleKey, number>>;

/** t clipped to ±3; 0 when not finite. */
export const clipT = (t: number | null | undefined) => (t == null || !Number.isFinite(t) ? 0 : Math.max(-W_LINES.clip, Math.min(W_LINES.clip, t)));

export type Fired = { key: WRuleKey; label: string; lean: 1 | -1; w: number };

/** S = sum over firing readings of lean x weight; the call is up (S > 0), down (S < 0) or none. */
export function leanOf(x: WFacts, w: Weights): { s: number; call: "up" | "down" | "none"; fired: Fired[] } {
  let s = 0;
  const fired: Fired[] = [];
  for (const r of W_RULES) {
    if (!r.fire(x)) continue;
    const wk = w[r.key] ?? 0;
    fired.push({ key: r.key, label: r.label, lean: r.lean, w: wk });
    s += r.lean * wk;
  }
  const z = Math.round(s * 1e9) / 1e9;
  return { s: z, call: z > 0 ? "up" : z < 0 ? "down" : "none", fired };
}

// ------------------------------------------------------------------ the results file's shape

export type WHalf = { from: string | null; to: string | null; dates: number; hit: number | null; tHit: number | null; x: number | null; xNet: number | null; tX: number | null };
export type WHorizonResult = {
  h: WHorizon;
  dates: number;
  calledPerDate: number | null;
  upShare: number | null;
  early: WHalf;
  late: WHalf;
  placebo: { early: { hit: number | null; t: number | null }; late: { hit: number | null; t: number | null }; passes: boolean };
  verdict: "passed" | "did not pass" | "too few to tell" | "void";
  why: string;
  /** The newest weights (each reading's own t on all dates before the last one), applied live. */
  weights: Weights;
  weightsAsOf: string | null;
};
export type WeightedHistory = {
  registerId: string;
  status: "pending" | "scored";
  generatedAt: string | null;
  entrySha256: string | null;
  verdict: "passed" | "passed in part" | "did not pass" | "too few to tell" | "void" | "pending";
  headline: string;
  coverage: { from: string | null; to: string | null; datesUsed: number; stocks: number; splitFiles: number };
  horizons: WHorizonResult[];
  caveats: string[];
};

// ------------------------------------------------------------------ the one plain answer

export type DriversCall = {
  word: "lean up" | "lean down" | "mixed" | "nothing read";
  /** The horizon whose test passed and whose lean is shown as tested, or null (description only). */
  testedH: WHorizon | null;
  trust: string;
  s5: number | null;
  s20: number | null;
  fired: Fired[];
};

/** The row's answer: the 5-session lean (the strip's horizon) unless only 20 sessions passed. */
export function driversCall(x: WFacts | null, h: Pick<WeightedHistory, "status" | "horizons">): DriversCall {
  const hz = (n: WHorizon) => (h.status === "scored" ? h.horizons.find((r) => r.h === n) ?? null : null);
  const h5 = hz(5);
  const h20 = hz(20);
  if (!x || !h5 || !h20) return { word: "nothing read", testedH: null, trust: !x ? "No readings for this stock." : "The weighted lean has not been scored on history yet: description only.", s5: null, s20: null, fired: [] };
  const passed = [h5, h20].filter((r) => r.verdict === "passed").map((r) => r.h);
  const use = passed.includes(5) ? h5 : passed.includes(20) ? h20 : h5;
  const l5 = leanOf(x, h5.weights);
  const l20 = leanOf(x, h20.weights);
  const l = use.h === 5 ? l5 : l20;
  const word = !l.fired.length ? "nothing read" : l.call === "up" ? "lean up" : l.call === "down" ? "lean down" : "mixed";
  const testedH = passed.includes(use.h) ? use.h : null;
  const trust = testedH
    ? `Tested on 2022-2026 history (${WEIGHTED_ID}, passed at ${testedH} sessions): the called side beat the same-day average after costs in both halves. A lean, not a promise.`
    : `Failed its history test (${WEIGHTED_ID}): weighting each reading by its own record did not call the next ${h5.h} or ${h20.h} sessions' direction better than the base rate. Description only, not a forecast.`;
  return { word, testedH, trust, s5: l5.s, s20: l20.s, fired: l.fired };
}

/**
 * The plain count beside the weighted lean. The lean weighs each reading by its own record; the count gives every
 * independent signal the same weight, so the two can point opposite ways ("lean up" beside "0 up, 6 down"). The
 * line names the count as unweighted and says so when they disagree.
 */
export function countLine(word: DriversCall["word"] | null | undefined, up: number, down: number): string {
  const base = `plain count: ${up} up, ${down} down`;
  const countSide = up > down ? "up" : down > up ? "down" : null;
  const leanSide = word === "lean up" ? "up" : word === "lean down" ? "down" : null;
  return leanSide && countSide && leanSide !== countSide ? `${base} (unweighted; the lean weighs each reading by its record, so the two differ)` : `${base} (unweighted)`;
}

/** The live readings of one row (drivers.server.ts's DriverInput), in the history test's terms. */
export function wFactsOf(d: DriverInput): WFacts {
  const b = (x: { v: boolean } | null | undefined): 0 | 1 | null => (x ? (x.v ? 1 : 0) : null);
  const rs = d.supply ? (d.supply.reverseSplit && d.supply.reverseSplit.daysAgo <= LINES.reverseSplitDays ? 1 : 0) : null;
  return {
    ret20: d.ret20?.v ?? null,
    above20: b(d.above20),
    fromHigh: d.fromHigh?.v ?? null,
    up5: b(d.up5),
    rvol: d.rvol?.v ?? null,
    chg: d.chg?.v ?? null,
    gap: d.gap?.v ?? null,
    dv20: d.dollarVol?.v ?? null,
    secRel5: d.sectorRel5?.v ?? null,
    rsplit: rs,
  };
}
