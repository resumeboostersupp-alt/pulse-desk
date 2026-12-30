// The Model tab's scorecard (brief models3, item 4): every model or score the site shows, in plain words, with the
// register entries that tested it on history and the ones that keep its forward record. Verdicts are NOT typed here:
// the page reads them from the register through the ledger (model.functions loadRegister). Pure: no server, no clock.
import { testedOn } from "./sig24/tested-on.ts";
import { verdictState } from "./test-ledger.ts";

export type ScoreModel = {
  id: string;
  /** What it is, in a few plain words. */
  name: string;
  /** What it says about a stock, coin or bet, in plain words. */
  says: string;
  /** Where on the site it is shown. */
  tab: string;
  /** Every registered test of this model or a variant of it on history, oldest first. Each counts as a variant tried. */
  history: string[];
  /** Forward records: written before the outcome, never rewritten. */
  forward: string[];
  /**
   * History entries whose own registered rule also keeps a forward record in the database (a "forward" field or a
   * dated forward amendment), with no separate register id. Their verdict is the history verdict, so they are counted
   * as filling in, never as decided. Math audit 2026-12-07: the Picks and Earnings rows said "none kept yet" while the
   * site was writing their forward records.
   */
  forwardInEntry?: string[];
};

export const SCORECARD: readonly ScoreModel[] = [
  { id: "picks", name: "Picks list", says: "Which stocks beat the average stock next month (a ranking)", tab: "Picks", history: ["2026-12-02-picks-engine", "2026-12-02-model-stock-portfolio", "2026-12-07-picks-engine-harness", "2026-12-07-picks-boosted-trees-holdout"], forward: [], forwardInEntry: ["2026-12-02-picks-engine", "2026-12-02-model-stock-portfolio"] },
  { id: "drivers", name: "Drivers outlook", says: "Chance a stock closes higher in 1 to 30 sessions", tab: "Explosive, Under $10", history: ["2026-12-06-indicator-direction-baselines", "2026-12-07-drivers-ensemble-history", "2026-12-07-drivers-readings-history", "2026-12-07-outlook-5d-harness", "2026-12-07-drivers-weighted-history"], forward: ["2026-12-07-drivers-ensemble-forward", "2026-12-07-drivers-readings-forward"] },
  { id: "squeeze", name: "Short-squeeze score", says: `Chance of a sharp jump for heavily shorted stocks (it also flags big falls). ${testedOn("squeeze").short}`, tab: "Squeeze watch", history: ["2026-12-06-explosive-h1-days-to-cover", "2026-12-07-squeeze-setup-history", "2026-12-07-squeeze-v2-history", "2026-12-07-squeeze-rebuilt-history"], forward: ["2026-12-07-squeeze-watch-forward", "2026-12-07-squeeze-v2-forward"] },
  { id: "combined", name: "Combined passed signals", says: "Chance a stock closes 25% higher within 10 sessions", tab: "Picks", history: ["2026-12-07-combined-passed-signals-history", "2026-12-07-combined-regime-history"], forward: [] },
  { id: "big-move", name: "Big move either way", says: "Chance a stock moves 25% up OR down within 10 sessions (size, not direction)", tab: "Picks", history: ["2026-12-07-big-move-either-way-history"], forward: [] },
  { id: "catalyst-size", name: "Catalyst size score", says: "How big a stock's earnings move will be (size only)", tab: "Catalysts", history: ["2026-12-07-catalyst-range-coverage", "2026-12-07-catalyst-size-history"], forward: ["2026-12-07-catalyst-size-forward"] },
  { id: "fear", name: "Short-end fear gauge", says: "SPY over the next 60 sessions after extreme short-term fear", tab: "Sentiment", history: ["2026-12-07-sentiment-gauges-history"], forward: [] },
  { id: "under10", name: "Under $10 jump rule", says: "Cheap stocks breaking out on heavy volume jump 30% more often", tab: "Under $10", history: ["2026-12-02-cheap-stock-jump"], forward: ["2026-12-02-cheap-growth-forward", "2026-12-07-cheap-accel-forward"] },
  { id: "explosive", name: "Explosive lists", says: "Stocks likely to move a lot, either way", tab: "Explosive", history: ["2026-12-02-exploder-anatomy", "2026-12-07-explosive-v2-history", "2026-12-07-explosive-lifecycle-history", "2026-12-07-explosive-v3-history", "2026-12-07-explosive-downside-history"], forward: ["2026-12-02-exploder-score-forward", "2026-12-06-explosive-board-forward", "2026-12-08-explosive-board-forward-v2", "2026-12-07-explosive-v2-forward"] },
  { id: "explosive-assets", name: "Explosive coins and funds", says: "Coins and funds whose volume points to a big move", tab: "Explosive", history: ["2026-12-07-explosive-assets-history"], forward: [] },
  { id: "crypto-dev", name: "Crypto developer activity", says: "Coins whose developer work is growing, against the rest over 90 days", tab: "Crypto", history: ["2026-12-07-crypto-dev-history"], forward: ["2026-12-07-crypto-dev-forward"] },
  { id: "crypto-drivers", name: "Crypto drivers", says: "A coin's next-day range from its driver readings", tab: "Crypto", history: ["2026-12-07-crypto-drivers-history"], forward: ["2026-12-07-crypto-drivers-forward"] },
  { id: "buying-windows", name: "Buying windows", says: "Buy rules on a stock's own chart whose picks beat the average stock the next month (on today's listings, which flatters them)", tab: "Buying windows", history: ["2026-12-02-rule-sweep"], forward: ["2026-12-07-buying-windows-forward", "2026-12-07-buying-windows-tiers-forward"], forwardInEntry: ["2026-12-02-rule-sweep"] },
  { id: "breakout", name: "Breakout rules", says: "Classic chart breakouts against the average stock", tab: "Breakouts", history: ["2026-12-05-breakout-rules-history"], forward: ["2026-12-05-breakout-rules-forward"] },
  { id: "options-lean", name: "Options lean", says: "Stocks whose options lean to calls, over the next 20 sessions", tab: "Options", history: ["2026-12-05-options-lean-history"], forward: ["2026-12-06-sentiment-agreement-forward"] },
  // Two rows, not one (math audit 2026-12-07): the earnings-beat test checked whether a company beats analysts'
  // forecast again, not how its stock does afterwards; the only test of the stock afterwards (PEAD) did not pass.
  { id: "earnings-beat", name: "Earnings beat chance", says: "How likely a company is to beat analysts' profit forecast in its next report (not whether the stock rises)", tab: "Catalysts", history: ["2026-12-02-earnings-beat"], forward: [], forwardInEntry: ["2026-12-02-earnings-beat"] },
  { id: "pead", name: "After an earnings beat", says: "Stocks after a big beat against stocks after a big miss, over the next 20 sessions", tab: "Catalysts", history: ["2026-12-07-pead-history"], forward: [] },
  { id: "price-target", name: "12-month price ranges", says: "Where a stock's price may be in a year (a range, no direction)", tab: "Stock card", history: ["2026-12-02-price-target-12m"], forward: [] },
  { id: "ranges", name: "Swing ranges", says: "How far a fund or market may swing in a week or month (no direction)", tab: "Markets", history: ["2026-12-02-swing-size-forecast", "2026-12-02-range-calibration", "2026-12-02-stock-fund-range-repair", "2026-12-02-stock-weekly-ranges", "2026-12-02-xasset-swing-within", "2026-12-02-xasset-swing-within-v2"], forward: [] },
  { id: "weather", name: "Weather correction", says: "Each station's forecast corrected for its own bias", tab: "Weather bets", history: ["2026-12-02-weather-bias-correction", "2026-12-02-weather-corrected-pick-hit"], forward: ["2026-12-02-weather-forward-nbm"] },
  { id: "nfl", name: "NFL game model", says: "Win chances for NFL games", tab: "NFL", history: ["2026-12-05-nfl-game-model-history"], forward: ["2026-12-05-nfl-game-model-forward", "2026-12-06-nfl-game-anchored-forward"] },
  { id: "devig", name: "Bookmaker odds cleaned", says: "Win chances from bookmaker odds with the bookmaker's cut taken out", tab: "Bets", history: ["2026-12-02-devig-method"], forward: [] },
];

export type ScoreVerdict = { id: string; verdict: string; date: string; said?: string | null };

/** Plain standing of a model from its history verdicts: the best any variant reached, and whether a later one failed. */
export function standingOf(m: ScoreModel, byId: ReadonlyMap<string, ScoreVerdict>): { words: string; tone: "pass" | "part" | "fail" | "open" } {
  const states = m.history.map((id) => verdictState(byId.get(id)?.verdict));
  const passes = states.filter((s) => s === "pass").length;
  const parts = states.filter((s) => s === "part").length;
  // "No edge" is only what a test that ran and failed found; a void test or one with too few cases decided nothing
  // (math audit 2026-12-07: both were counted as "no edge").
  const fails = states.filter((s) => s === "fail").length;
  const undecided = states.filter((s) => s === "void" || s === "too few").length;
  if (passes) return { words: `passed ${passes} of ${m.history.length} test${m.history.length === 1 ? "" : "s"}${parts ? `, ${parts} in part` : ""}`, tone: "pass" };
  if (parts) return { words: `passed in part (${parts} of ${m.history.length})`, tone: "part" };
  if (fails) return { words: `no edge in ${fails} of ${m.history.length} test${m.history.length === 1 ? "" : "s"}${undecided ? `, ${undecided} undecided (void or too few)` : ""}`, tone: "fail" };
  if (undecided) return { words: `undecided: ${undecided} of ${m.history.length} test${m.history.length === 1 ? "" : "s"} void or too few to tell`, tone: "open" };
  return { words: "not yet decided", tone: "open" };
}

/** The forward record in plain words: none kept, or how many are filling in, not started, or decided. */
export function forwardOf(m: ScoreModel, byId: ReadonlyMap<string, ScoreVerdict>): string {
  const inEntry = m.forwardInEntry?.length ?? 0;
  const total = m.forward.length + inEntry;
  if (!total) return "none kept yet: nothing is written down before the outcome, so there is no live check";
  const vs = m.forward.map((id) => byId.get(id)?.verdict);
  // A forward record kept under a history entry's own rule is filling in: the entry's verdict is its history result.
  const filling = vs.filter((v) => v === "running").length + inEntry;
  const decided = vs.filter((v) => verdictState(v) !== "open").length;
  const waiting = total - filling - decided;
  const bits = [filling ? `${filling} filling in, nothing decided` : "", waiting ? `${waiting} written down but not started` : "", decided ? `${decided} decided` : ""].filter(Boolean);
  return `${total} record${total === 1 ? "" : "s"}: ${bits.join("; ")}`;
}

/**
 * tabs43: what the forward cell can say before the register arrives. A model with no forward record, or only records kept
 * under a history entry, gets forwardOf's own words at once (they need no verdict); one with records of its own gives
 * their count and waits for the verdicts.
 */
export function forwardHeld(m: ScoreModel): string {
  // Records kept under a history entry's own rule are "filling in" whatever the register says; only m.forward needs it.
  if (!m.forward.length) return forwardOf(m, new Map());
  const total = m.forward.length + (m.forwardInEntry?.length ?? 0);
  return `${total} record${total === 1 ? "" : "s"}: reading…`;
}

/** The newest registration date among the model's entries ("last tested"). */
export function lastTested(m: ScoreModel, byId: ReadonlyMap<string, ScoreVerdict>): string | null {
  const ds = [...m.history, ...m.forward].map((id) => byId.get(id)?.date).filter((d): d is string => typeof d === "string" && d.length > 0).sort();
  return ds.at(-1) ?? null;
}
