import { createServerFn } from "@tanstack/react-start";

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
      const [{ wlResults }, R, W] = await Promise.all([import("@/lib/learn/wl-model-results"), import("@/lib/learn/ratings.server"), import("@/lib/learn/wl-model")]);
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
        details.push(W.bandLine(band, 20, rep.base));
        if (band.meanAfterCosts != null) details.push(`Their average return after costs, in the rating's direction: ${pct(band.meanAfterCosts)} per 20 sessions (t ${band.t?.toFixed(1) ?? "–"}, ${band.dates} dates).`);
        if (band.failsIn.length) details.push(`Under 50% in: ${band.failsIn.join(", ")}.`);
      } else details.push(`HOLD: the chance is not far enough from the middle for a call that held up in held-out tests (${range}). Calls are made only where they did.`);
      details.push(`Whole model, held-out ${range} (${rep.dates} dates, n=${rep.n.toLocaleString("en-US")}): AUC ${rep.auc?.toFixed(3) ?? "–"}; top tenth minus bottom tenth ${pct(rep.spreadAfterCosts.mean)} per 20 sessions after costs (t ${rep.spreadAfterCosts.t?.toFixed(1) ?? "–"}) — ${rep.spreadAboveCosts ? "above costs" : "NOT above costs"}.`);
      details.push(`Trained on ${wlResults.data.stocks.toLocaleString("en-US")} of today's listed stocks (survivors only), ${wlResults.data.from} to ${wlResults.data.to}; chances are calibrated; cuts chosen on ${h20.selection.from} to ${h20.selection.to}, before the dates above. Model ${wlResults.version} (${h20.chosen}).`);
      details.push(`Live record: not tested yet (${WL_FORWARD_ID}); every rating from ${view.day} on is recorded and graded 20 sessions later.`);
      // The chance itself is shown only when the model passed its held-out test (spread above costs, AUC above 0.5,
      // Brier below the base rate's); otherwise a figure the test did not support would read as a forecast.
      const passed = rep.spreadAboveCosts && (rep.auc ?? 0) > 0.5 && (rep.brier ?? 1) < (rep.brierBase ?? 0);
      if (!passed) details.push(`The chance itself is not shown: in held-out tests it was no better than the share of all stocks that beat SPY (Brier ${rep.brier?.toFixed(4) ?? "–"} vs ${rep.brierBase?.toFixed(4) ?? "–"}).`);
      return { ...empty, day: view.day, rating: shown, heldBack: held, heldBackWhy: why, chance20: passed ? row[0] : null, chance5: passed ? row[3] : null, details };
    } catch (e) {
      return { ...empty, unavailable: `The ratings could not be read (${e instanceof Error ? e.message.slice(0, 80) : "error"}).` };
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
};

export type ChallengerLine = {
  challenger: string; h: number; inputs: number; from: string | null; to: string | null; n: number; auc: number | null; brier: number | null; brierBase: number | null;
  spreadAfterCosts: { mean: number | null; t: number | null }; passes: boolean; championAuc: number | null; gain: { mean: number | null; t: number | null; dates: number };
  top: Array<{ input: string; rise: number | null }>; heldUp: string[];
};

async function stage2(sql: unknown): Promise<Pick<ResearchAnswer, "challengers" | "promotion" | "survivor">> {
  const { wlChallengers: c } = await import("@/lib/learn/wl-challenger-results");
  const B = await import("@/lib/learn/wl-survivor-read.server");
  const survivor = await B.readSurvivor(sql as never).catch(() => null);
  if (!c || c.smoke) return { challengers: null, promotion: null, survivor };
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
  return { challengers, promotion: (c.promotion ?? []).map((x: { h: number; promoted: string | null; why: string }) => ({ h: x.h, promoted: x.promoted, why: x.why })), survivor };
}

export const loadResearch = createServerFn({ method: "GET" }).handler(async (): Promise<ResearchAnswer> => {
  try {
    const { wlResults } = await import("@/lib/learn/wl-model-results");
    if (!wlResults || wlResults.smoke) return { results: null, live: null, verdict: null, unavailable: "The winners and losers model's history run is not in this build yet." };
    const [{ getSql }, R, G] = await Promise.all([import("@/lib/db"), import("@/lib/learn/ratings.server"), import("@/lib/learn/wl-grade.server")]);
    const sql = await getSql();
    const [view, v, s2] = await Promise.all([R.readRatings(sql).catch(() => null), G.readWlVerdict(sql).catch(() => null), stage2(sql).catch(() => ({ challengers: null, promotion: null, survivor: null }))]);
    return {
      results: { version: wlResults.version, generatedAt: wlResults.generatedAt, data: wlResults.data, horizons: wlResults.horizons.map(({ final, ...h }) => ({ ...h, finalThrough: final.through })) },
      live: view ? { day: view.day, rated: view.rated, counts: view.counts, heldBack: view.heldBack, regimes: view.regimes } : null,
      verdict: v ? { verdict: v.verdict, judgedOn: v.judgedOn } : null,
      unavailable: null,
      ...s2,
    };
  } catch (e) {
    return { results: null, live: null, verdict: null, unavailable: `Could not be read (${e instanceof Error ? e.message.slice(0, 80) : "error"}).` };
  }
});
