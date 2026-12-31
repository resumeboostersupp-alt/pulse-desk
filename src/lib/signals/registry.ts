// One list of every signal the site computes (owner 2026-12-08: "keep upgrading our buying signals across all tabs").
// Each entry says what it fires on, over what horizon, which registered test(s) judge it, and which edge-ledger row
// (src/lib/edge-ledger-results.ts) gives its after-cost verdict. Nothing here types a verdict or a figure: the verdict is
// read from the edge ledger, or, for a signal the ledger has no row for, from its registered test's own verdict state
// (signalVerdict below). The "Signals firing" strip (src/components/signals-strip.tsx), Today's board and the edge
// ledger read from this one list.
//
// Pure data and pure functions (no server or bundler imports), so a node test checks every id against the register,
// the ledger and the board.
import type { EdgeLedger, EdgeRow, EdgeVerdict } from "../edge-ledger.ts";
import type { VerdictState } from "../test-ledger.ts";

/** Tabs that list markets and show the strip, plus the stock page ("markets"). */
export const STRIP_TABS = ["equity", "live", "screener", "exploder", "cheap", "options", "crypto", "futures", "fx", "commodities", "kalshi", "polymarket", "bets", "sports", "nfl", "props", "weather", "congress", "markets"] as const;
export type StripTab = (typeof STRIP_TABS)[number];
export const isStripTab = (t: string): t is StripTab => (STRIP_TABS as readonly string[]).includes(t);

/** Where a signal's list of the day comes from (when the site keeps one). */
export type FiringSource =
  /** Today's board store (kv "board-today"), by board signal id. */
  | { kind: "board"; boardId: string }
  /** The page passes its own rows (e.g. the squeeze view's chips). */
  | { kind: "page" }
  /** No daily list is kept yet; `why` says what is missing and who builds it. */
  | { kind: "none"; why: string };

export type SiteSignal = {
  id: string;
  /** Plain words. */
  name: string;
  /** What it fires on, in one line. */
  firesOn: string;
  horizon: string;
  /** Register ids; the first is the one whose verdict decides. */
  registerIds: string[];
  /** The edge ledger row that judges it after costs, or null. */
  edgeRowId: string | null;
  /** The family it belongs to for multiple testing (signals-2026-12-08), if any. */
  family: "signals-2026-12-08" | null;
  tabs: readonly StripTab[];
  firing: FiringSource;
  /** Where its data's as-of date comes from. */
  asOf: string;
  /**
   * "size": the signal is a forecast of HOW BIG a move is, not which way, and not a trade. When its first registered
   * test passed, the chip reads "passed: size, not direction" (insights round, 2026-12-12): "not yet testable" hid a
   * pass, since a size forecast has no after-cost trade to test. The verdict used for ordering is unchanged.
   */
  forecast?: "size";
};

const FAMILY_NONE = (owner: string, input: string): FiringSource => ({ kind: "none", why: `Written down in advance, not yet run. Missing input: ${input} (owner: ${owner}).` });
/** Its inputs are being written forward by the betsmodel step (bet_refs: the reference beside the exchange's quote); not scored yet, and no daily list is kept here: the flags are on the Kalshi and Polymarket tabs. */
const FAMILY_COLLECTING = (input: string): FiringSource => ({ kind: "none", why: `Written down in advance, not yet scored. Being collected forward since 2026-12-09: ${input} (owner: betsmodel).` });
/** Closed without a run on 2026-12-31 (register 2026-12-31-algo30-three-tests-will-not-be-run and 2026-12-31-wx2-three-weather-tests-will-not-be-run). */
const FAMILY_CLOSED = (why: string): FiringSource => ({ kind: "none", why: `This test will not be run: ${why}` });
/** Scored on stored history by models4 (scripts/backtest-models4-signals.mjs); its verdict is on its test. No daily list is kept. */
const FAMILY_SCORED = (input: string): FiringSource => ({ kind: "none", why: `Tested on stored history (models4, 2026-12-08); the chip shows its verdict. No daily list is kept yet; its input: ${input} (owner: models4).` });

export const SIGNALS_REGISTRY: readonly SiteSignal[] = [
  // ---------------------------------------------------------------- Today's board signals (board.ts SIGNALS)
  { id: "options-calls-top-fifth", name: "Heaviest call buying (top fifth by call share)", firesOn: "US stocks in the top fifth by the day's call share of options volume", horizon: "20 sessions", registerIds: ["2026-12-05-options-lean-history", "2026-12-06-sentiment-agreement-forward"], edgeRowId: "options-calls-top-fifth", family: null, tabs: ["options", "equity", "screener", "markets"], firing: { kind: "board", boardId: "options-calls-top-fifth" }, asOf: "the OCC volume day before" },
  { id: "kalshi-maker-dear", name: "Kalshi contracts at 91-99¢, resting (maker) side", firesOn: "Kalshi contracts priced 91-99¢", horizon: "to settlement", registerIds: ["2026-12-06-h9-maker-taker-split", "2026-12-06-paper-market-making"], edgeRowId: "kalshi-maker-dear", family: null, tabs: ["kalshi"], firing: { kind: "board", boardId: "kalshi-maker-dear" }, asOf: "the board's last Kalshi read" },
  { id: "breakout-htf-stocks", name: "High tight flag (stocks)", firesOn: "stocks up at least 90% within 40 sessions, a flag of at most 25% since, then a close above the high", horizon: "60 sessions", registerIds: ["2026-12-05-breakout-rules-history", "2026-12-05-breakout-rules-forward"], edgeRowId: "breakout-htf-stocks", family: null, tabs: ["equity", "screener", "markets"], firing: { kind: "board", boardId: "breakout-htf-stocks" }, asOf: "the breakout radar's session" },
  { id: "breakout-trend-futures", name: "Trend template (futures)", firesOn: "futures above their 50-, 150- and 200-session averages in that order, near the year's high, with strong relative strength", horizon: "60 bars", registerIds: ["2026-12-05-breakout-rules-history", "2026-12-05-breakout-rules-forward"], edgeRowId: "breakout-trend-futures", family: null, tabs: ["futures", "commodities"], firing: { kind: "board", boardId: "breakout-trend-futures" }, asOf: "the breakout radar's session" },
  { id: "cheap-arm-a", name: "Under $10: breakout on heavy volume", firesOn: "stocks $1 to under $10 closing at a 63-session high on at least 3x their usual dollar volume", horizon: "20 sessions", registerIds: ["2026-12-02-cheap-stock-jump"], edgeRowId: "cheap-arm-a", family: null, tabs: ["cheap", "markets"], firing: { kind: "board", boardId: "cheap-arm-a" }, asOf: "the Under $10 radar's session" },
  { id: "cheap-arm-b", name: "Under $10: strongest 20-session run", firesOn: "stocks $1 to under $10 in the top tenth by 20-session return", horizon: "20 sessions", registerIds: ["2026-12-02-cheap-stock-jump"], edgeRowId: "cheap-arm-b", family: null, tabs: ["cheap", "markets"], firing: { kind: "board", boardId: "cheap-arm-b" }, asOf: "the Under $10 radar's session" },
  { id: "rule-sweep-buy", name: "Monthly buy rules that passed the rule sweep (B12, B14, B17, B20)", firesOn: "US stocks worth $1 billion or more that meet a passed monthly rule", horizon: "1 month", registerIds: ["2026-12-02-rule-sweep", "2026-12-07-buying-windows-tiers-forward"], edgeRowId: "rule-sweep-buy", family: null, tabs: ["screener", "equity", "markets"], firing: { kind: "board", boardId: "rule-sweep-buy" }, asOf: "the rule sweep's month-end" },
  { id: "earnings-record", name: "Beat analysts' forecast in each of the last three reports", firesOn: "companies reporting in the next 14 days with three straight beats", horizon: "the next report", registerIds: ["2026-12-02-earnings-beat", "2026-12-07-pead-history"], edgeRowId: "earnings-record", family: null, tabs: ["live", "markets"], firing: { kind: "board", boardId: "earnings-record" }, asOf: "when the company's page was last opened" },

  // ---------------------------------------------------------------- other signals the site computes
  { id: "squeeze-explosive", name: "Squeeze and explosive scores", firesOn: "stocks the squeeze or explosive score calls likely to move 25% in 10 sessions", horizon: "10 sessions", registerIds: ["2026-12-07-squeeze-rebuilt-history", "2026-12-07-squeeze-v2-history", "2026-12-07-explosive-v3-history", "2026-12-07-squeeze-v2-forward"], edgeRowId: "squeeze-explosive", family: null, tabs: ["exploder", "cheap", "markets"], firing: { kind: "page" }, asOf: "the squeeze view's session (FINRA report 8 sessions after settlement)" },
  { id: "squeeze-v3-direction", name: "Squeeze-v3: if it moves 25%, which way", firesOn: "every stock the squeeze view scores with all sixteen parts read", horizon: "10 sessions", registerIds: ["2026-12-08-squeeze-v3-direction-history", "2026-12-08-squeeze-v3-forward"], edgeRowId: null, family: null, tabs: ["exploder", "cheap", "markets"], firing: { kind: "page" }, asOf: "the squeeze view's session" },
  { id: "explosive4-big-move", name: "Most likely to move big (calibrated chance, either way)", firesOn: "the stocks the Explosive board picked and could read, and every coin and future with a full read, ranked by the chance of a big move either way", horizon: "10 sessions", registerIds: ["2026-12-08-explosive4-stocks-history", "2026-12-08-explosive4-assets-history", "2026-12-08-explosive4-coins-vs-implied-history", "2026-12-08-explosive4-forward", "2026-12-08-explosive4-implied-forward"], edgeRowId: null, family: null, tabs: ["exploder", "cheap", "crypto", "futures", "fx", "commodities", "markets"], firing: { kind: "page" }, asOf: "the explosive board's session (stocks) and the breakout reader's session (coins, futures)", forecast: "size" },
  { id: "commodity-direction-10", name: "Walk-forward direction model, commodities", firesOn: "commodity futures after an unusual move (Up or Down)", horizon: "10 sessions", registerIds: ["2026-12-07-explosive-direction-logit-history", "2026-12-07-explosive-direction-commodity-forward"], edgeRowId: "commodity-direction-10", family: null, tabs: ["commodities", "futures", "exploder"], firing: { kind: "page" }, asOf: "the Explosive assets list's session" },
  { id: "options-flow", name: "Unusual options flow, skew, IV rank, dealer gamma", firesOn: "stocks with bought-side unusual call clusters and extreme skew or IV rank", horizon: "1 to 22 sessions", registerIds: ["2026-12-07-unusual-clusters-forward", "2026-12-07-options-ivrank-forward", "2026-12-07-options-skew-forward"], edgeRowId: "options-flow", family: null, tabs: ["options", "markets"], firing: { kind: "page" }, asOf: "the options flow collector's session" },
  { id: "catalysts", name: "Catalyst size score (earnings move size)", firesOn: "dated earnings reports, ranked by expected move size", horizon: "the report's two sessions", registerIds: ["2026-12-07-catalyst-size-history", "2026-12-08-catalyst-size-vs-implied-forward"], edgeRowId: "catalysts", family: null, tabs: ["live", "markets"], firing: { kind: "page" }, asOf: "the catalyst calendar's read", forecast: "size" },
  { id: "congress", name: "Politicians' disclosed trades", firesOn: "stocks House members disclosed buying or selling", horizon: "60 sessions", registerIds: ["2026-12-07-congress-trades-history"], edgeRowId: "congress", family: null, tabs: ["congress", "markets"], firing: { kind: "page" }, asOf: "the disclosure date" },
  { id: "crypto-dev", name: "Coins with fast-growing developer activity", firesOn: "coins whose code activity grew fastest", horizon: "30 and 90 days", registerIds: ["2026-12-07-crypto-dev-history", "2026-12-07-crypto-dev-forward"], edgeRowId: "crypto-dev", family: null, tabs: ["crypto"], firing: { kind: "page" }, asOf: "the developer read's week" },
  { id: "crypto-drivers", name: "Coin drivers (funding, flows, open interest)", firesOn: "coins whose drivers lean one way", horizon: "1 to 7 days", registerIds: ["2026-12-07-crypto-drivers-history", "2026-12-07-crypto-drivers-forward"], edgeRowId: null, family: null, tabs: ["crypto"], firing: { kind: "page" }, asOf: "the coin desk's read" },
  { id: "coin-flow", name: "Coin order flow", firesOn: "coins with one-sided order flow on Kraken", horizon: "1 day", registerIds: ["2026-12-07-crypto-orderflow-forward"], edgeRowId: null, family: null, tabs: ["crypto"], firing: { kind: "page" }, asOf: "the stream's minute" },
  { id: "supply-shock", name: "Commodity supply shocks from headlines", firesOn: "commodities with an unusual count of supply-shock headlines", horizon: "5 and 20 sessions", registerIds: ["2026-12-07-commodity-shock-headlines-forward"], edgeRowId: "supply-shock", family: null, tabs: ["commodities"], firing: { kind: "page" }, asOf: "the New York day of the headlines" },
  { id: "sentiment-vix9d", name: "Short-end fear (VIX9D ÷ VIX) at an extreme", firesOn: "days when VIX9D over VIX is extreme", horizon: "60 sessions", registerIds: ["2026-12-07-sentiment-gauges-history"], edgeRowId: "sentiment-vix9d", family: null, tabs: ["options", "equity"], firing: { kind: "page" }, asOf: "the CBOE close" },
  { id: "picks-top-ranked", name: "Top-ranked stocks and Model picks score", firesOn: "the 20 highest-scored stocks each month", horizon: "1 month", registerIds: ["2026-12-07-picks-engine-harness"], edgeRowId: "picks-top-ranked", family: null, tabs: ["screener"], firing: { kind: "page" }, asOf: "the month-end refit" },
  { id: "bets-likeliest", name: "Likeliest winners and the site's chance (Kalshi, Polymarket)", firesOn: "every open question's likelier side", horizon: "to settlement", registerIds: ["2026-11-30-likelier-side"], edgeRowId: "bets-likeliest", family: null, tabs: ["kalshi", "polymarket", "bets"], firing: { kind: "page" }, asOf: "the exchange read" },
  { id: "bets-cross-venue", name: "Cross-venue gaps (same question on Kalshi and Polymarket)", firesOn: "matched questions priced apart by more than both fees", horizon: "while the gap is open", registerIds: ["2026-12-06-h10-gap-sightings"], edgeRowId: "bets-cross-venue", family: null, tabs: ["bets", "kalshi", "polymarket"], firing: { kind: "page" }, asOf: "the exchange read" },
  { id: "sports", name: "NFL game chances, props and lines", firesOn: "NFL games and player props", horizon: "the game", registerIds: ["2026-12-05-nfl-game-model-history"], edgeRowId: "sports", family: null, tabs: ["sports", "nfl", "props"], firing: { kind: "page" }, asOf: "the slate read" },
  { id: "weather", name: "Weather questions: corrected forecast against the market", firesOn: "Kalshi daily high-temperature questions", horizon: "the settlement day", registerIds: ["2026-12-02-weather-corrected-pick-hit"], edgeRowId: "weather", family: null, tabs: ["weather"], firing: { kind: "page" }, asOf: "the forecast run" },

  // ---------------------------------------------------------------- family signals-2026-12-08 (registered 2026-12-08; sig-02 and sig-15 scored, both void)
  { id: "sig-01", name: "Weather model bucket chances vs Kalshi price", firesOn: "Kalshi high-temperature buckets where the corrected forecast and the price differ", horizon: "the settlement day", registerIds: ["2026-12-08-sig-01-weather-prob-vs-price"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["weather", "kalshi"], firing: FAMILY_CLOSED("its evening chance was never written. Another record sets our evening chance beside the price."), asOf: "18:00 local the day before" },
  { id: "sig-02", name: "Industry momentum (12-1 months)", firesOn: "the 5 industries (3 sector funds) that rose most over months t-12..t-1", horizon: "1 month", registerIds: ["2026-12-08-sig-02-industry-momentum"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["equity", "screener"], firing: FAMILY_NONE("models4", "a monthly sector-fund ranking step"), asOf: "month-end" },
  { id: "sig-03", name: "Coin momentum (28 days)", firesOn: "the 5 of the 20 largest coins with the highest 28-day return", horizon: "7 days", registerIds: ["2026-12-08-sig-03-coin-xs-momentum"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["crypto"], firing: FAMILY_SCORED("daily closes and 30-day dollar volume for the 20 largest coins"), asOf: "the UTC day" },
  { id: "sig-04", name: "Perpetual funding at an extreme (crash warning)", firesOn: "Bitcoin and Ether when Deribit funding is in its own top tenth", horizon: "14 days", registerIds: ["2026-12-08-sig-04-crypto-carry-crash"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["crypto", "exploder"], firing: FAMILY_SCORED("a daily funding read kept for 365 days (feeds3 Deribit reader)"), asOf: "the UTC day" },
  { id: "sig-05", name: "Sportsbook consensus vs exchange price", firesOn: "game-winner questions where 5+ books' devigged chance differs from the exchange", horizon: "the game", registerIds: ["2026-12-08-sig-05-sportsbook-consensus-vs-exchange"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["sports", "nfl", "kalshi", "polymarket", "bets"], firing: FAMILY_NONE("betsmodel", "book odds 60 minutes before start (Odds API quota used up until it resets, owner D7)"), asOf: "60 minutes before the start" },
  { id: "sig-06", name: "Call-put implied volatility spread", firesOn: "stocks whose calls are dear against their puts (or the reverse)", horizon: "5 sessions and 1 month", registerIds: ["2026-12-08-sig-06-iv-spread"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["options", "equity", "markets"], firing: FAMILY_NONE("swing", "matched-strike call and put IV from stored chains"), asOf: "the chain read" },
  { id: "sig-07", name: "Report moves vs what options charged", firesOn: "dated reports in the catalyst size score's top third", horizon: "2 sessions", registerIds: ["2026-12-08-sig-07-earnings-realized-vs-implied"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["live", "options", "markets"], firing: FAMILY_NONE("swing", "the straddle-implied move stored before each report"), asOf: "the close before the report" },
  { id: "sig-08", name: "Long-shot correction by category and horizon", firesOn: "Kalshi questions in categories where cheap prices ran too high", horizon: "to settlement", registerIds: ["2026-12-08-sig-08-longshot-by-category-horizon"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["kalshi", "polymarket", "bets"], firing: FAMILY_NONE("betsmodel", "the 2024 archive fit and a per-question category tag"), asOf: "the exchange read" },
  { id: "sig-09", name: "Factor composite that held before 2001", firesOn: "stocks in the favoured tenth of the pre-2001 strong predictors", horizon: "1 month", registerIds: ["2026-12-08-sig-09-pre2001-osap-composite"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["screener"], firing: FAMILY_SCORED("Open Source Asset Pricing portfolio returns"), asOf: "month-end" },
  { id: "sig-10", name: "Earnings announcement premium", firesOn: "stocks with a report due within 5 sessions", horizon: "to the session after the report", registerIds: ["2026-12-08-sig-10-earnings-announcement-premium"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["live", "markets"], firing: FAMILY_NONE("swing", "survivor-free history (Tiingo, server only)"), asOf: "the earnings calendar" },
  { id: "sig-11", name: "Insiders' out-of-routine buys", firesOn: "open-market buys by insiders with no same-month trade in the prior 3 years", horizon: "21 sessions", registerIds: ["2026-12-08-sig-11-opportunistic-insider-buys"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["markets", "equity"], firing: FAMILY_NONE("swing / deployed SEC reader", "Form 4 history (sec.gov from the deployed server only, owner D1)"), asOf: "the Form 4 filing date" },
  { id: "sig-12", name: "Unusually heavy daily short volume", firesOn: "stocks whose FINRA short-volume share is in the top tenth of their own 60-day z", horizon: "5 sessions", registerIds: ["2026-12-08-sig-12-finra-short-volume"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["exploder", "cheap", "markets"], firing: FAMILY_NONE("swing", "60 sessions of FINRA short-volume files kept live (the site keeps the newest 20)"), asOf: "the FINRA file's session" },
  { id: "sig-13", name: "Weather: today's observed high so far vs the price", firesOn: "settlement-day high-temperature buckets at 14:00 and 16:00 local", horizon: "the settlement day", registerIds: ["2026-12-08-sig-13-weather-intraday-observed"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["weather"], firing: FAMILY_CLOSED("the hourly forecast it needs was never stored. Another test asks the same with what we do store."), asOf: "14:00 and 16:00 local" },
  { id: "sig-14", name: "Weekly reversal against the sector", firesOn: "large stocks that lost most against their sector fund last week", horizon: "5 sessions", registerIds: ["2026-12-08-sig-14-weekly-industry-adj-reversal"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["equity", "screener"], firing: FAMILY_NONE("swing", "survivor-free daily history"), asOf: "the week's last close" },
  { id: "sig-15", name: "Holding less stock when swings are high", firesOn: "the US market weight scaled by last month's realised variance", horizon: "1 month", registerIds: ["2026-12-08-sig-15-vol-managed-exposure"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["equity"], firing: FAMILY_NONE("models4", "a monthly weight step on SPY's daily closes"), asOf: "month-end" },
  { id: "sig-16", name: "Implied borrow cost from options", firesOn: "stocks whose put-call parity says borrowing is dear (top 5%)", horizon: "20 sessions", registerIds: ["2026-12-08-sig-16-implied-borrow"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["exploder", "options", "markets"], firing: FAMILY_NONE("swing", "at-the-money call and put pairs with a rate curve"), asOf: "the chain read" },
  { id: "sig-17", name: "Currency carry", firesOn: "the 3 major currencies with the highest policy rate against the 3 lowest", horizon: "1 month", registerIds: ["2026-12-08-sig-17-fx-carry"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["fx"], firing: FAMILY_SCORED("monthly BIS policy rates beside month-end FX closes (both read; no history kept)"), asOf: "month-end" },
  { id: "sig-18", name: "Commodity futures curve (backwardation)", firesOn: "the 5 most backwardated of about 20 commodity futures", horizon: "1 month", registerIds: ["2026-12-08-sig-18-commodity-basis"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["commodities", "futures"], firing: FAMILY_CLOSED("the months of past prices for later delivery that it needs are not held."), asOf: "month-end" },
  { id: "sig-19", name: "Producer hedging pressure (CFTC)", firesOn: "futures where producers are most net short against their own 3 years", horizon: "4 weeks", registerIds: ["2026-12-08-sig-19-cot-hedging-pressure"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["futures", "commodities"], firing: FAMILY_SCORED("3 years of weekly CFTC positions kept"), asOf: "the CFTC report's Tuesday" },
  { id: "sig-20", name: "Fed funds futures vs Kalshi on the Fed's decision", firesOn: "Kalshi FOMC questions where futures and price differ", horizon: "the meeting", registerIds: ["2026-12-08-sig-20-fed-futures-vs-kalshi"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["kalshi"], firing: FAMILY_CLOSED("it needs 40 Fed meetings, about five years. Another test compares the same two chances."), asOf: "the day before the meeting" },
  { id: "sig-21", name: "Price ranges widened on stressful days", firesOn: "the weekly 80% ranges, scaled by a stress multiplier", horizon: "1 week", registerIds: ["2026-12-08-sig-21-stress-conditioned-ranges"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["futures", "fx", "markets"], firing: FAMILY_NONE("models4", "the OFR stress index kept beside each weekly range"), asOf: "the range's write" },
  { id: "sig-22", name: "Inflation nowcast vs Kalshi's CPI price", firesOn: "Kalshi CPI buckets where the Cleveland Fed nowcast and the price differ", horizon: "the release", registerIds: ["2026-12-08-sig-22-cpi-nowcast-vs-kalshi"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["kalshi"], firing: FAMILY_CLOSED("it needs 36 monthly releases, about three years. Another test compares the same two chances."), asOf: "the day before the release" },
  { id: "sig-23", name: "Coin options' chances vs exchange price", firesOn: "Bitcoin and Ether 'above X on date' questions", horizon: "to the date", registerIds: ["2026-12-08-sig-23-crypto-threshold-options-implied"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["kalshi", "polymarket", "crypto"], firing: FAMILY_COLLECTING("the Deribit option chain's chance, with and without the variance cut, beside the exchange's quote"), asOf: "the exchange read" },
  { id: "sig-24", name: "Dividend initiations", firesOn: "stocks paying a first dividend after 24 months without one", horizon: "250 sessions", registerIds: ["2026-12-08-sig-24-dividend-initiations"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["equity", "markets"], firing: FAMILY_NONE("swing", "dividend history (survivor-free, server only)"), asOf: "the declaration date" },
  { id: "sig-25", name: "Country funds: value and momentum", firesOn: "5 of about 20 single-country funds by 12-1 momentum and 5-year reversal", horizon: "1 month", registerIds: ["2026-12-08-sig-25-country-etf-value-momentum"], edgeRowId: null, family: "signals-2026-12-08", tabs: ["equity"], firing: FAMILY_SCORED("month-end closes for about 20 country funds"), asOf: "month-end" },
];

/** The four chip words the strip shows (the edge ledger's verdicts). */
export const CHIP_WORDS: Record<EdgeVerdict, string> = {
  "real edge after costs": "real edge",
  "edge before costs only": "before costs only",
  "not yet testable": "not yet testable",
  "no edge": "no edge",
};

/** `chip`: words shown on the chip in place of the verdict's own (only ever for a passed size forecast); else null. */
export type SignalVerdict = { verdict: EdgeVerdict; line: string; from: "edge ledger" | "registered test"; chip: string | null };

export const SIZE_PASS_CHIP = "passed: size, not direction";
const SIZE_PASS_LINE = "Its registered test passed as a forecast of how big the move is, not which way. It is not a trade, so it has no after-cost verdict: a pass here is no reason to buy or sell.";

/**
 * A signal's after-cost verdict. The edge ledger's row when it has one; otherwise its first registered test's state:
 * a failed test is "no edge"; a VOID test decided nothing (its placebo reached the void line), so it is "not yet
 * testable" (math audit 3: a void shown as "no edge" claimed a result the test never gave); anything that passed, or is still open, is "not yet testable" (a pass alone has
 * not been checked after costs, and the ledger alone may say "real edge"). Never "real edge after costs" from a test.
 */
export function signalVerdict(sig: Pick<SiteSignal, "edgeRowId" | "registerIds" | "forecast">, ledger: Pick<EdgeLedger, "rows">, testState: (registerId: string) => { state: VerdictState; word: string } | null): SignalVerdict {
  const row: EdgeRow | null = sig.edgeRowId ? ledger.rows.find((r) => r.id === sig.edgeRowId) ?? null : null;
  // A size forecast whose test passed in full, where the ledger has no trade verdict for it: say what passed.
  const sizePass = sig.forecast === "size" && (!row || row.verdict === "not yet testable") && testState(sig.registerIds[0])?.state === "pass";
  if (row) return { verdict: row.verdict, line: sizePass ? `${SIZE_PASS_LINE} ${row.line}` : row.line, from: "edge ledger", chip: sizePass ? SIZE_PASS_CHIP : null };
  const none = { from: "registered test" as const, chip: null };
  const t = testState(sig.registerIds[0]);
  if (!t) return { verdict: "not yet testable", line: "Its registered test has no verdict yet.", ...none };
  if (t.state === "void") return { verdict: "not yet testable", line: "Its registered test was void (its placebo reached the void line), so it decides nothing either way.", ...none };
  if (t.state === "fail") return { verdict: "no edge", line: `Its registered test ${t.word}.`, ...none };
  if (sizePass) return { verdict: "not yet testable", line: SIZE_PASS_LINE, from: "registered test", chip: SIZE_PASS_CHIP };
  if (t.state === "pass" || t.state === "part") return { verdict: "not yet testable", line: `Its registered test ${t.word}, but it has not been checked after trading costs.`, ...none };
  return { verdict: "not yet testable", line: t.word === "not yet run" ? "Written down in advance; not yet run." : t.state === "closed" ? "Its registered test will not be run, so nothing here is tested." : `Its registered test is ${t.word}.`, ...none };
}

/** The signals shown on a tab: listed first by verdict (real edge, before costs only, not yet testable), "no edge" last. */
export function signalsForTab(tab: StripTab): SiteSignal[] {
  return SIGNALS_REGISTRY.filter((s) => s.tabs.includes(tab));
}

const ORDER: Record<EdgeVerdict, number> = { "real edge after costs": 0, "edge before costs only": 1, "not yet testable": 2, "no edge": 3 };
export const byVerdict = <T extends { verdict: EdgeVerdict }>(xs: readonly T[]): T[] => [...xs].sort((a, b) => ORDER[a.verdict] - ORDER[b.verdict]);

/** Only a real edge after costs may be listed as a pick; "no edge" is folded as context. */
export const foldedAsContext = (v: EdgeVerdict) => v === "no edge";
