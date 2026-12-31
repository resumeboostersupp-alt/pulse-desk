import { createServerFn } from "@tanstack/react-start";
import { plainUnavailable } from "../plain-unavailable.ts";

/**
 * learn1: a stock's winners and losers rating for its Signal card. One kv read (learn1-ratings, written once a session
 * by the rating job) plus the shipped model's held-out figures for the "i". No outside host is asked on a page view.
 */
export type ModelRatingAnswer = {
  symbol: string;
  /** The session rated, or null when this stock was not rated (or no model is shipped yet). */
  day: string | null;
  rating: string | null;
  /** The call the chance alone gave when the page shows HOLD instead, and why. */
  heldBack: string | null;
  heldBackWhy: string | null;
  chance20: number | null;
  chance5: number | null;
  /** Held-out figures, for the "i" only: one line per point, each with n, dates and after costs. */
  details: string[];
  forwardId: string;
  unavailable: string | null;
};

let kept: { at: number; view: unknown } | null = null;
const KEEP_MS = 5 * 60_000;

export const loadModelRating = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => ({ symbol: String(input.symbol ?? "").toUpperCase().slice(0, 24) }))
  .handler(async ({ data }): Promise<ModelRatingAnswer> => {
    const { WL_FORWARD_ID } = await import("@/lib/learn/wl-model");
    const empty: ModelRatingAnswer = { symbol: data.symbol, day: null, rating: null, heldBack: null, heldBackWhy: null, chance20: null, chance5: null, details: [], forwardId: WL_FORWARD_ID, unavailable: null };
    try {
      const [{ wlResults }, R, W, { baseFor }] = await Promise.all([import("@/lib/learn/wl-model-results"), import("@/lib/learn/ratings.server"), import("@/lib/learn/wl-model"), import("@/lib/learn/learn8-arms")]);
      const { modelTraded } = await import("@/lib/tests3/round3c");
      if (!wlResults || wlResults.smoke) return { ...empty, unavailable: "The model's history run is not in this build yet." };
      if (!kept || Date.now() - kept.at > KEEP_MS) {
        const { getSql } = await import("@/lib/db");
        kept = { at: Date.now(), view: await R.readRatings(await getSql()) };
      }
      const view = kept.view as Awaited<ReturnType<typeof R.readRatings>>;
      const row = view?.rows[data.symbol] ?? null;
      const h20 = wlResults.horizons.find((h) => h.h === 20);
      if (!view || !row || !h20) return { ...empty, unavailable: view ? "Not rated: fewer than a year of stored closes, or no close on the rated session." : "No ratings stored yet." };
      const shown = R.CODE_RATING[row[1]];
      const raw = R.CODE_RATING[row[2]];
      const held = shown === "HOLD" && raw !== "HOLD" ? raw : null;
      const why = held ? W.shownRating(row[0], h20.cuts, h20.report.bands, view.regimes).why : null;
      const rep = h20.report;
      const range = rep.from && rep.to ? `${rep.from} to ${rep.to}` : "";
      const pct = (x: number | null) => (x == null ? "–" : `${(x * 100).toFixed(1)}%`);
      const details: string[] = [];
      const band = rep.bands.find((b) => b.rating === (held ?? shown));
      if (band && band.rating !== "HOLD") {
        details.push(W.bandLine(band, 20, rep.base, baseFor(band.rating, 20)));
        if (band.meanAfterCosts != null) details.push(`Their average return after costs, in the rating's direction: ${pct(band.meanAfterCosts)} per 20 sessions (t ${band.t?.toFixed(1) ?? "–"}, ${band.dates} dates).`);
        if (band.failsIn.length) details.push(`Under 50% in: ${band.failsIn.join(", ")}.`);
      } else details.push(`HOLD: the chance is not far enough from the middle for a call that held up in held-out tests (${range}). Calls are made only where they did.`);
      details.push(`Whole model, held-out ${range} (${rep.dates} dates, n=${rep.n.toLocaleString("en-US")}): AUC ${rep.auc?.toFixed(3) ?? "–"}; top tenth minus bottom tenth ${pct(rep.spreadAfterCosts.mean)} per 20 sessions after costs (t ${rep.spreadAfterCosts.t?.toFixed(1) ?? "–"}) — ${rep.spreadAboveCosts ? "above costs" : "NOT above costs"}.`);
      details.push(...modelTraded(held ?? shown));
      details.push(`Trained on ${wlResults.data.stocks.toLocaleString("en-US")} of today's listed stocks (survivors only), ${wlResults.data.from} to ${wlResults.data.to}; chances are calibrated; cuts chosen on ${h20.selection.from} to ${h20.selection.to}, before the dates above. Model ${wlResults.version} (${h20.chosen}).`);
      details.push(`Live record: not tested yet (${WL_FORWARD_ID}); every rating from ${view.day} on is recorded and graded 20 sessions later.`);
      // The chance itself is shown only when the model passed its held-out test (spread above costs, AUC above 0.5,
      // Brier below the base rate's); otherwise a figure the test did not support would read as a forecast.
      const passed = rep.spreadAboveCosts && (rep.auc ?? 0) > 0.5 && (rep.brier ?? 1) < (rep.brierBase ?? 0);
      if (!passed) details.push(`The chance itself is not shown: in held-out tests it was no better than the share of all stocks that beat SPY (Brier ${rep.brier?.toFixed(4) ?? "–"} vs ${rep.brierBase?.toFixed(4) ?? "–"}).`);
      return { ...empty, day: view.day, rating: shown, heldBack: held, heldBackWhy: why, chance20: passed ? row[0] : null, chance5: passed ? row[3] : null, details };
    } catch (e) {
      return { ...empty, unavailable: plainUnavailable(e, "The ratings could not be read.", "rating.functions.ts") };
    }
  });

/** learn1: the Research view (Sources > Research): the shipped model's held-out report and today's live counts. */
export type ResearchHorizon = Omit<import("./wl-results-type").WlHorizon, "final"> & { finalThrough: string };
export type ResearchAnswer = {
  results: { version: string; generatedAt: string; data: import("./wl-results-type").WlResults["data"]; horizons: ResearchHorizon[] } | null;
  live: { day: string; rated: number; counts: Record<string, number>; heldBack: number; regimes: string[] } | null;
  verdict: { verdict: string; judgedOn: string } | null;
  unavailable: string | null;
  /** Stage 2: each challenger against the champion on the same rows (report period only), and the promotion rule. */
  challengers?: ChallengerLine[] | null;
  promotion?: Array<{ h: number; promoted: string | null; why: string }> | null;
  /** The survivorship check's totals (Tiingo sample; no ticker or price). */
  survivor?: import("./wl-survivor").SurvivorView | null;
  /** Trading less, the newest run: learn3's rerun on the second-source split screen (2026-12-20-learn3-second-source-rerun),
   *  else learn2's first run (2026-12-19-learn2-wl-trade-less-history); report period only, after the costs of each trade. */
  tradeLess?: TradeLessView | null;
  /** learn3: where the monthly SELL list's edge sits, by size third and sector (2026-12-20-learn3-laggard-where). */
  laggardWhere?: LaggardWhereView | null;
  /** learn3: the 12-month trend rule on currencies, commodity funds and coins (2026-12-20-learn3-asset-trend). */
  assetTrend?: AssetTrendView | null;
  /** learn3 stage C: the indicator workbench, the event family and the combined score (2026-12-20-learn3-*). */
  events?: EventsView | null;
};

export type EventsView = {
  runId: number;
  coverage: Array<{ feature: string; series: number; stamps: number; first: string | null; last: string | null; freshShare: number | null; lookAhead: number }>;
  notTested: string[];
  cells: Array<{ cell: string; h: number; events: number; months: number; meanMonthly: number | null; t: number | null; heldFrom: string | null; heldTo: string | null; verdict: string }>;
  passed: string[];
  combined: { months: number; annualNet: number | null; t: number | null; heldFrom: string | null; heldTo: string | null; verdict: string } | null;
};

export function eventsView(w: Record<string, any> | null, f: Record<string, any> | null, c: Record<string, any> | null): EventsView | null {
  if (!w || !f) return null;
  return {
    runId: f.runId,
    coverage: (w.coverage ?? []).map((x: Record<string, any>) => ({ feature: x.feature, series: x.series, stamps: x.stamps, first: x.first, last: x.last, freshShare: x.freshShare, lookAhead: x.lookAhead })),
    notTested: Object.keys(w.notPointInTime ?? {}),
    cells: (f.cells ?? []).map((x: Record<string, any>) => ({ cell: x.cell, h: x.h, events: x.events, months: x.months, meanMonthly: x.meanMonthly, t: x.t, heldFrom: x.heldFrom, heldTo: x.heldTo, verdict: x.verdict })),
    passed: f.passed ?? [],
    combined: c ? { months: c.months, annualNet: c.annualNet, t: c.t, heldFrom: c.heldFrom, heldTo: c.heldTo, verdict: c.verdict } : null,
  };
}

export type LaggardWhereView = { arm: { annualNet: number | null; t: number | null; periods: number }; family: number; passed: string[]; cells: Array<{ id: string; annualNet: number | null; t: number | null; periods: number; share: number | null; inFamily: boolean; passes: boolean }> };
export type AssetTrendView = { passed: string[]; classes: Array<{ id: string; name: string; markets: string[]; heldFrom: string | null; heldTo: string | null; months: number; annualNet: number | null; t: number | null; buyAndHold: number | null; placebo: number | null; verdict: string }> };

export function laggardWhereView(w: Record<string, any> | null): LaggardWhereView | null {
  if (!w) return null;
  return {
    arm: { annualNet: w.arm?.annualNet ?? null, t: w.arm?.t ?? null, periods: w.arm?.periods ?? 0 }, family: w.family ?? 0, passed: w.passed ?? [],
    cells: (w.cells ?? []).map((c: Record<string, any>) => ({ id: c.id, annualNet: c.annualNet, t: c.t, periods: c.periods, share: c.share, inFamily: c.inFamily === true, passes: c.passes === true })),
  };
}

export function assetTrendView(a: Record<string, any> | null): AssetTrendView | null {
  if (!a) return null;
  return {
    passed: a.passed ?? [],
    classes: (a.classes ?? []).map((c: Record<string, any>) => ({ id: c.id, name: c.name, markets: c.markets, heldFrom: c.heldFrom, heldTo: c.heldTo, months: c.months, annualNet: c.annualNet, t: c.t, buyAndHold: c.buyAndHold?.annual ?? null, placebo: c.placebo?.share ?? null, verdict: c.verdict })),
  };
}

export type TradeLessArm = { h: number; rule: "H" | "M"; side: "BUY" | "SELL"; from: string | null; to: string | null; periods: number; annualNet: number | null; t: number | null; turnoverYear: number | null; held: number | null; passes: boolean; failsIn: string[] };
export type TradeLessView = {
  inputs: number; stocks: number; from: string | null; to: string | null;
  cleaned: { foreignLeftOut: number; keptYahoo: number; badPrintDays: number; seriesCut: number };
  /** learn3's second-source split screen against learn2's on the same series (null for learn2's run). */
  screen: { registerId: string; real: number; errors: number; keptBack: number; cutMore: number; daysCut: number; firstScreenDaysCut: number; abvxKept: boolean | null } | null;
  /** learn3 stage B: the split repair step on the same export (src/lib/learn/split-repair.ts), from its stored run. */
  repair: { runId: number; version: number; series: number; steps: number; splitRecordBefore: number; splitRecordSeriesBefore: number; splitRecordAfter: number; daysBack: number; yahooSteps: number; yahooStepsAgree: number; aapl: boolean } | null;
  auc: Array<{ h: number; auc: number | null; brier: number | null; brierBase: number | null }>;
  arms: TradeLessArm[]; chanceOnly: TradeLessArm[]; passed: string[];
};

/** learn2's results file as the Research view reads it (null until the run's file is in the build). */
export function repairView(r: Record<string, any> | null): TradeLessView["repair"] {
  if (!r) return null;
  return {
    runId: r.runId, version: r.repairVersion, series: r.repair.series, steps: r.repair.repairs,
    splitRecordBefore: r.before.splitRecord.days, splitRecordSeriesBefore: r.before.splitRecord.series, splitRecordAfter: r.after.splitRecord.days,
    daysBack: r.daysBack, yahooSteps: r.repair.stepWithYahoo, yahooStepsAgree: r.repair.stepAgreeAfter,
    aapl: (r.repair.aapl ?? []).length === 2 && r.repair.aapl.every((x: Record<string, any>) => x.agrees === true),
  };
}

export function tradeLessView(r: Record<string, any> | null): TradeLessView | null {
  const t = r && !r.smoke ? r.tradeLess : null;
  if (!t) return null;
  const arm = (a: Record<string, any>): TradeLessArm => ({ h: a.h, rule: a.rule, side: a.side, from: a.from, to: a.to, periods: a.periods, annualNet: a.annualNet, t: a.t, turnoverYear: a.turnoverYear, held: a.held, passes: a.passes === true, failsIn: a.failsIn ?? [] });
  return {
    inputs: t.inputs?.length ?? 0, stocks: t.data?.seriesUsed ?? 0, from: t.data?.from ?? null, to: t.data?.to ?? null,
    cleaned: { foreignLeftOut: t.data?.foreignLeftOut ?? 0, keptYahoo: t.data?.s1?.keptYahoo ?? 0, badPrintDays: t.data?.s2?.days ?? 0, seriesCut: t.data?.s3b?.seriesCut ?? t.data?.s3?.seriesCut ?? 0 },
    screen: t.data?.s3b
      ? { registerId: t.registerId, real: t.data.uncovered?.a ?? 0, errors: t.data.uncovered?.b ?? 0, keptBack: t.data.keptByS3bCutByLearn2 ?? 0, cutMore: t.data.cutByS3bKeptByLearn2 ?? 0, daysCut: t.data.s3b.daysCut ?? 0, firstScreenDaysCut: t.data.learn2S3?.daysCut ?? 0, abvxKept: t.data.abvx?.keptByS3b ?? null }
      : null,
    repair: null,
    auc: (t.horizons ?? []).map((h: Record<string, any>) => ({ h: h.h, auc: h.report?.auc ?? null, brier: h.report?.brier ?? null, brierBase: h.report?.brierBase ?? null })),
    arms: (t.horizons ?? []).flatMap((h: Record<string, any>) => (h.arms?.primary ?? []).map(arm)),
    chanceOnly: (t.horizons ?? []).flatMap((h: Record<string, any>) => (h.arms?.secondary ?? []).map(arm)),
    passed: t.passed ?? [],
  };
}

export type ChallengerLine = {
  challenger: string; h: number; inputs: number; from: string | null; to: string | null; n: number; auc: number | null; brier: number | null; brierBase: number | null;
  spreadAfterCosts: { mean: number | null; t: number | null }; passes: boolean; championAuc: number | null; gain: { mean: number | null; t: number | null; dates: number };
  top: Array<{ input: string; rise: number | null }>; heldUp: string[];
};

async function stage2(sql: unknown): Promise<Pick<ResearchAnswer, "challengers" | "promotion" | "survivor" | "tradeLess" | "laggardWhere" | "assetTrend" | "events">> {
  const { wlChallengers: c } = await import("@/lib/learn/wl-challenger-results");
  const { learn2Results: l2 } = await import("@/lib/learn/learn2-results");
  const { learn3Rerun, learn3Where, learn3AssetTrend, learn3Repair, learn3Workbench, learn3EventFamily, learn3Combined } = await import("@/lib/learn/learn3-arms");
  const tl = tradeLessView(learn3Rerun ? { tradeLess: learn3Rerun } : null);
  const tradeLess = tl ? { ...tl, repair: repairView(learn3Repair) } : tradeLessView(l2);
  const more = { laggardWhere: laggardWhereView(learn3Where), assetTrend: assetTrendView(learn3AssetTrend), events: eventsView(learn3Workbench, learn3EventFamily, learn3Combined) };
  const B = await import("@/lib/learn/wl-survivor-read.server");
  const survivor = await B.readSurvivor(sql as never).catch(() => null);
  if (!c || c.smoke) return { challengers: null, promotion: null, survivor, tradeLess, ...more };
  const challengers: ChallengerLine[] = [];
  for (const run of Object.values(c.runs ?? {}) as Array<Record<string, any>>) {
    for (const h of run.horizons ?? []) {
      const rep = h.challenger.report;
      challengers.push({
        challenger: run.challenger, h: h.h, inputs: run.inputs?.length ?? 0, from: rep.from, to: rep.to, n: rep.n, auc: rep.auc, brier: rep.brier, brierBase: rep.brierBase,
        spreadAfterCosts: rep.spreadAfterCosts, passes: h.passes, championAuc: h.championSameRows?.report?.auc ?? null, gain: h.gain,
        top: (h.importance?.inputs ?? []).slice(0, 8), heldUp: (rep.bands ?? []).filter((b: { heldUp: boolean }) => b.heldUp).map((b: { rating: string }) => b.rating),
      });
    }
  }
  // learn2: A2 rerun on the fixed export (2026-12-19-learn2-a2-rerun-fixed-export), beside the first run.
  const rr = l2 && !l2.smoke ? l2.rerun : null;
  for (const h of rr?.horizons ?? []) {
    const rep = h.report;
    challengers.push({
      challenger: "a2 on fixed data", h: h.h, inputs: c.runs?.a2?.inputs?.length ?? 0, from: rep.from, to: rep.to, n: rep.n, auc: rep.auc, brier: rep.brier, brierBase: rep.brierBase,
      spreadAfterCosts: rep.spreadAfterCosts, passes: h.passes, championAuc: h.championSameRows?.auc ?? null, gain: h.gain,
      top: (h.importance?.inputs ?? []).slice(0, 8), heldUp: [],
    });
  }
  return { challengers, promotion: (c.promotion ?? []).map((x: { h: number; promoted: string | null; why: string }) => ({ h: x.h, promoted: x.promoted, why: x.why })), survivor, tradeLess, ...more };
}

export const loadResearch = createServerFn({ method: "GET" }).handler(async (): Promise<ResearchAnswer> => {
  try {
    const { wlResults } = await import("@/lib/learn/wl-model-results");
    if (!wlResults || wlResults.smoke) return { results: null, live: null, verdict: null, unavailable: "The winners and losers model's history run is not in this build yet." };
    const [{ getSql }, R, G] = await Promise.all([import("@/lib/db"), import("@/lib/learn/ratings.server"), import("@/lib/learn/wl-grade.server")]);
    const sql = await getSql();
    const [view, v, s2] = await Promise.all([R.readRatings(sql).catch(() => null), G.readWlVerdict(sql).catch(() => null), stage2(sql).catch(() => ({ challengers: null, promotion: null, survivor: null, tradeLess: null }))]);
    return {
      results: { version: wlResults.version, generatedAt: wlResults.generatedAt, data: wlResults.data, horizons: wlResults.horizons.map(({ final, ...h }) => ({ ...h, finalThrough: final.through })) },
      live: view ? { day: view.day, rated: view.rated, counts: view.counts, heldBack: view.heldBack, regimes: view.regimes } : null,
      verdict: v ? { verdict: v.verdict, judgedOn: v.judgedOn } : null,
      unavailable: null,
      ...s2,
    };
  } catch (e) {
    return { results: null, live: null, verdict: null, unavailable: plainUnavailable(e, "Could not be read.", "rating.functions.ts") };
  }
});
