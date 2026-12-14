// The three model re-scores registered 2026-12-07 for the Picks tab and the model cards, and the plain words the
// pages build from them. The figures live in picks-models-results.ts, written by scripts/backtest-picks-models.mjs
// through the shared harness (model-eval.ts). Pure: no server, no clock. Nothing here is typed in by hand.

export const PICKS_HARNESS_ID = "2026-12-07-picks-engine-harness";
export const OUTLOOK_HARNESS_ID = "2026-12-07-outlook-5d-harness";
export const COMBINED_ID = "2026-12-07-combined-passed-signals-history";

/** The verdict words scripts/backtest-picks-models.mjs writes; anything else is "not yet run" on the page. */
export const HARNESS_VERDICTS = ["passed", "passed in part", "did not pass", "void"] as const;
export type HarnessVerdict = (typeof HARNESS_VERDICTS)[number];

export type T = { n: number; mean: number | null; se: number | null; t: number | null; lag: number; p: number | null };
export type Half = { from: string | null; to: string | null; blocks: number; mean: number | null };
export type Bucket = { lo: number; hi: number; n: number; meanP: number | null; rate: number | null };
export type Trials = { tried: number; tNeeded: number; luckyBestT: number; words: string };
export type Ranking = { days: number; picks: number; cost: number; excess: T; hitRate: number | null; baseRate: number | null; pickMean: number | null; benchMean: number | null; early: Half; late: Half };
export type Probability = {
  n: number;
  blocks: number;
  baseRate: number | null;
  brier: { model: number | null; comparator: number | null };
  logLoss: { model: number | null; comparator: number | null };
  gain: T;
  early: Half;
  late: Half;
  calibration: { slope: number | null; intercept: number | null };
  buckets: Bucket[];
};

type Run = { registerId: string; status: "scored" | "not yet run"; generatedAt: string | null; entrySha256: string | null; verdict: HarnessVerdict | null; headline: string; why: string[] };

export type PicksHarness = Run & {
  cost: number;
  months: number;
  from: string | null;
  to: string | null;
  excess: T | null;
  early: Half | null;
  late: Half | null;
  ahead: number | null;
  avoid: { mean: number | null; t: number | null } | null;
  ranking: Ranking | null;
  /** Ten groups by the score's rank within its month (1 = lowest): share that beat the month's average stock, mean gap. */
  calibration: Array<{ group: number; n: number; beat: number | null; gap: number | null }>;
  /** The BUY list after the 0.5% round trip and the average stock, month by month. */
  monthly: Array<{ month: string; list: number; average: number }>;
  trials: Trials | null;
};

export type OutlookHarness = Run & { h: number; probability: Probability | null; ranking: Ranking | null; parts: { a: boolean; b: boolean } | null; trials: Trials | null };

export type CombinedHarness = Run & {
  rows: number;
  inputs: string[];
  predictedFrom: string | null;
  predictedTo: string | null;
  vsV2: Probability | null;
  vsBase: Probability | null;
  placebo: { gain: T; early: Half; late: Half; passes: boolean } | null;
  top20: { dates: number; precision: number | null; base: number | null; ranking: Ranking } | null;
  weights: { month: string; names: string[]; w: number[]; a: number } | null;
  counts: { withListing: number; withSize: number; fearDates: number; dates: number } | null;
  trials: Trials | null;
};

export type PicksModelsResults = { picks: PicksHarness; outlook: OutlookHarness; combined: CombinedHarness };

/** A verdict the file holds, or null when it is missing or not one of the script's words. */
export function verdictOf(run: { status?: string; verdict?: unknown } | null | undefined): HarnessVerdict | null {
  if (!run || run.status !== "scored") return null;
  return (HARNESS_VERDICTS as readonly string[]).includes(run.verdict as string) ? (run.verdict as HarnessVerdict) : null;
}

/**
 * The combined model's margin (models6 audit F10, checked by models7): it passed against squeeze v2 alone on a Brier
 * gain a reader cannot feel, so a bare "passed" overstates it. Read from the stored run; empty when not passed.
 */
export function combinedMargin(run: { status?: string; verdict?: unknown; vsV2?: { brier?: { model?: number | null; comparator?: number | null } | null; gain?: { t?: number | null } | null } | null } | null | undefined): string {
  if (verdictOf(run) !== "passed") return "";
  const b = run?.vsV2?.brier;
  const t = run?.vsV2?.gain?.t;
  if (!b || typeof b.model !== "number" || typeof b.comparator !== "number" || typeof t !== "number" || !Number.isFinite(b.model) || !Number.isFinite(b.comparator) || !Number.isFinite(t)) return "";
  const rel = ((b.comparator as number) - (b.model as number)) / (b.comparator as number);
  return `, by a very small margin (Brier score ${(b.model as number).toFixed(4)} against ${(b.comparator as number).toFixed(4)} for squeeze v2 alone, ${(rel * 100).toFixed(1)}% better, t ${(t as number).toFixed(1)} against a bar of 2)`;
}

/** How far to trust a model, in everyday words, for the one-line answer that leads every card. */
export type Trust = "passed a registered test" | "passed in part" | "tested, no edge" | "test void" | "untested" | "still being graded";
export function trustOf(v: string | null | undefined): Trust {
  if (v === "passed") return "passed a registered test";
  if (v === "passed in part") return "passed in part";
  if (v === "did not pass" || v === "no edge") return "tested, no edge";
  if (v === "void") return "test void";
  if (v === "running") return "still being graded";
  return "untested";
}

/** The plain direction answer for a stock on the BUY or AVOID list, read from the engine's verdicts. */
export function directionLine(side: "buy" | "avoid", engineVerdict: string | null | undefined, harness: HarnessVerdict | null): { answer: string; trust: Trust } {
  const passed = engineVerdict === "PASS ON HISTORY" && harness === "passed";
  const way = side === "buy" ? "Points up: the model ranks it to beat the average stock next month." : "Points down: the model ranks it to trail the average stock next month.";
  if (passed) return { answer: `${way} That kind of pick passed its registered test on history; the live record is still being graded.`, trust: "passed a registered test" };
  return {
    answer: `${way} That kind of pick failed its registered test: on history the ${side === "buy" ? "top-ranked stocks did not beat" : "bottom-ranked stocks did not trail"} the average stock, so treat it as no call. The live record is still being graded.`,
    trust: "tested, no edge",
  };
}

/** One sentence that says, from the stored results only, whether anything on the Picks tab passed. */
export function picksVerdictLine(r: PicksModelsResults, engine: { buy: string; avoid: string }): string {
  const p = verdictOf(r.picks);
  const c = verdictOf(r.combined);
  const o = verdictOf(r.outlook);
  const pct = (x: number | null | undefined, d = 2) => (x == null ? "–" : `${(x * 100).toFixed(d)}%`);
  const tt = (x: number | null | undefined) => (x == null ? "–" : x.toFixed(1));
  // The question is the direction of the listed stocks, so only the lists' own tests can answer it.
  const listsPass = engine.buy === "PASS ON HISTORY" && p === "passed";
  const lead = listsPass
    ? "The ranked list passed its tests on history; each card says how far that goes."
    : "Nothing on this tab can tell you whether these stocks will go up or down: the ranked lists did not pass their tests.";
  const picks = p && r.picks.excess
    ? ` After a 0.5% trading cost the list was ${r.picks.excess.mean != null && r.picks.excess.mean >= 0 ? "ahead of" : "behind"} the average stock by ${pct(Math.abs(r.picks.excess.mean ?? 0))} a month (t ${tt(r.picks.excess.t)}, 2 needed; ${r.picks.months} months).`
    : " The ranked list's re-test at a 0.5% trading cost has not been run yet.";
  const comb = c
    ? c === "passed"
      ? " Separately, one model of the signals that did pass beat the best of them alone at spotting stocks likely to jump 25% within 10 sessions; it says a big move is likelier, not which way, and it does not choose these lists."
      : c === "void"
        ? " The combination of passed signals decided nothing (its shuffled check also passed)."
        : " Combining the signals that did pass did not beat the best of them alone."
    : "";
  const out = o === "passed" ? " The Drivers 5-session chance passed its re-test." : "";
  return `${lead}${picks}${comb}${out}`;
}

/** Every model the site shows, for the model cards. Status and figures are read from stored results by the page. */
export type ModelCard = { id: string; name: string; predicts: string; inputs: string; training: string; testIds: string[] };
export const MODEL_CARDS: readonly ModelCard[] = [
  { id: "picks-engine", name: "Picks engine", predicts: "Whether a stock beats the average stock next month (a ranking, not a chance)", inputs: "Nine price readings: 12- and 6-month gains, last month, swing, distance below the 12-month high, share of up months, deepest fall, gain against its sector, months 13-36", training: "Ridge regression refitted each month-end on every finished stock-month since 2001 (expanding window)", testIds: ["2026-12-02-picks-engine", PICKS_HARNESS_ID, "2026-12-07-picks-boosted-trees-holdout"] },
  { id: "drivers-outlook", name: "Drivers outlook", predicts: "Chance a stock closes higher 1, 5, 10 or 30 sessions later", inputs: "22 readings: momentum, swing, volume, short interest, options call share, earnings dates, sector moves, market trend", training: "Logistic regression refitted monthly on stock-dates since 2022-03 whose outcome had finished (expanding window)", testIds: ["2026-12-07-drivers-ensemble-history", OUTLOOK_HARNESS_ID] },
  { id: "squeeze-v2", name: "Squeeze v2", predicts: "Chance of +10% in 5, +25% in 10, +50% in 20 sessions, or −10% in 5", inputs: "Days to cover, short interest change, earnings soon, breakout on volume, gap up, up days in a row", training: "Logistic regression refitted monthly on FINRA report dates since 2021 (expanding window)", testIds: ["2026-12-07-squeeze-v2-history", "2026-12-07-squeeze-v2-forward"] },
  { id: "catalyst-size", name: "Catalyst size score", predicts: "How big a stock's earnings move will be (size only, never direction)", inputs: "The stock's last up to 8 report moves and its 20-day swing", training: "One ratio per year from every earlier report (walk-forward)", testIds: ["2026-12-07-catalyst-size-history", "2026-12-07-catalyst-size-forward"] },
  { id: "short-end-fear", name: "Short-end fear gauge", predicts: "SPY over the next 60 sessions after extreme fear (VIX9D ÷ VIX in its top tenth)", inputs: "VIX9D and VIX daily closes", training: "None: a fixed percentile against the gauge's own last three years", testIds: ["2026-12-07-sentiment-gauges-history"] },
  { id: "combined", name: "Combined passed signals", predicts: "Chance a stock closes 25% higher within 10 sessions", inputs: "Squeeze v2's eleven parts + catalyst size rank (earnings within 10 sessions) + short-end fear flag", training: "Logistic regression (penalty 1.0, fixed) refitted monthly; training rows purged until their outcome finished", testIds: [COMBINED_ID, "2026-12-07-combined-regime-history"] },
  { id: "big-move", name: "Big move either way", predicts: "Chance a stock closes 25% above OR below today's close within 10 sessions (size only, never direction)", inputs: "Recent swing and price under $10 (the baseline), plus squeeze v2's eleven parts, catalyst size rank and the Under $10 breakout on volume", training: "Logistic regression (penalty 1.0, fixed) refitted monthly; training rows purged until their outcome finished, 14-day embargo", testIds: ["2026-12-07-big-move-either-way-history"] },
];

// ------------------------------------------------------------------ the live record, month by month

const prevMonth = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 2, 1)).toISOString().slice(0, 7);
};
/** The last close in `days` on or before the end of month m, only when the series runs past that month. */
function monthEndClose(days: readonly string[], closes: readonly number[], m: string): number | null {
  let k = -1;
  for (let i = 0; i < days.length; i++) if (days[i].slice(0, 7) <= m) k = i;
  if (k < 0 || !days.some((d) => d.slice(0, 7) > m)) return null;
  const c = closes[k];
  return Number.isFinite(c) && c > 0 ? c : null;
}

/** SPY's return over month m (month-end close to month-end close), or null when the stored series does not cover it. */
export function spyMonth(spy: { days: string[]; closes: number[] } | null | undefined, m: string): number | null {
  if (!spy) return null;
  const a = monthEndClose(spy.days, spy.closes, prevMonth(m));
  const b = monthEndClose(spy.days, spy.closes, m);
  return a != null && b != null ? b / a - 1 : null;
}

export type LiveRow = { month: string; list: number; listAtHalf: number | null; average: number; spy: number | null };
/** The 0.5% round trip the harness uses, from a month graded at 0.10% of turnover: cost x 2.5. */
export const HALF_PCT_FACTOR = 2.5;
/** Graded months, newest first, with the list re-costed at a 0.5% round trip where its gross and cost were stored. */
export function liveRows(months: ReadonlyArray<{ month: string; port: number; yard: number; gross?: number; cost?: number }>, spy: { days: string[]; closes: number[] } | null | undefined): LiveRow[] {
  return [...months]
    .sort((a, b) => (a.month < b.month ? 1 : -1))
    .map((m) => ({ month: m.month, list: m.port, listAtHalf: typeof m.gross === "number" && typeof m.cost === "number" ? m.gross - m.cost * HALF_PCT_FACTOR : null, average: m.yard, spy: /^\d{4}-\d{2}$/.test(m.month) ? spyMonth(spy, m.month) : null }));
}
