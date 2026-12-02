// Every constant of the three archive entries registered 2026-12-02, in one place.
// FROZEN before any result was read. Pure data and pure functions of non-result fields
// (prices, times, volumes, categories, anchors). Nothing here reads a file.
//
// Entries: 2026-12-02-archive-calibration-atlas (1), -discover-confirm (2), -same-question (3),
// in research/register.json. Where a number below differs from the entry text, the comment says
// why; README.md lists every such change.
import { DAY, HOUR, MIN, nyDate } from "./archive-io.mjs";

// ---------------------------------------------------------------- order of work (F6) --------
export const ORDER = [
  "1. freeze: scripts/atlas/* and data/cache/becker/blockts_step20.bin hashed (this step)",
  "2. stage A: per-market rows, drop counts, median anchor dates, power table; hash -> snapshotFrozen",
  "3. integrity gate (Polymarket); first read of any outcome field",
  "4. entry 2 DISCOVER on the early half; short list -> research/archive-shortlist.json; hash it",
  "5. entry 2 CONFIRM (forecast, trade); results hashed",
  "6. entry 1 stage B (atlas) and entry 3 (same question)",
];

// ---------------------------------------------------------------- data bounds ----------------
export const KALSHI = {
  first: Date.parse("2021-07-01T00:00:00Z"),          // outer bound for the split (entry 2)
  last: Date.parse("2025-11-25T00:00:00Z"),
  closeAfterExcluded: Date.parse("2025-11-25T22:00:00Z"), // close_time after this: excluded
  excludeSeriesPrefix: /^KXMVE/,                       // parlays
  excludeStatus: new Set(["disputed", "determined"]),  // market status (not an outcome field)
  excludeTradeYesPrice: new Set([0, 100]),
  excludeTradeAfterClose: true,
};
export const POLYMARKET = {
  first: Date.parse("2023-03-05T00:00:00Z"),
  lastAnchor: Date.parse("2025-12-20T05:00:00Z"),      // anchors after 2025-12-19 (New York) excluded
  secondarySplit: "2025-06-30",                        // reported separately for carried cells
  exchangeContracts: new Set(["0x4bfb41d5b3570defd03c39a9a4d8de6bd8b8982e", "0xc5d563a36ae78145c45a50134d48a1215220f80a"]),
  excludeLegacyAmm: true,                              // legacy_trades/ is never read
  outcomesRequired: 2,                                 // the 3-7 outcome markets are excluded
  excludeNullEndDate: true,
  usdcDecimals: 6,
};
/** Polymarket anchor bound in New York dates: an anchor whose New York date is after this is out. */
export const polymarketAnchorInRange = (anchorMs) => nyDate(anchorMs) <= "2025-12-19";

// ---------------------------------------------------------------- categories ----------------
// Kalshi: kalshi-classify.mjs atlasCategory(). Polymarket: polymarket-classify.mjs classify()
// top level, with crypto up/down split by interval as below.
export const KALSHI_CATEGORIES = [
  "weather", "economics and the Fed", "crypto", "financial prices (stocks, rates, FX, oil, gas)",
  "politics, elections and government", "mentions (what will X say)", "companies, tech and AI",
  "entertainment and culture", "other",
  "sports / game winner / NFL", "sports / game winner / NCAA football", "sports / game winner / NBA",
  "sports / game winner / NHL", "sports / game winner / MLB", "sports / game winner / NCAA men's basketball",
  "sports / game winner / tennis", "sports / game winner / soccer", "sports / game winner / other",
  "sports / spread", "sports / total", "sports / player prop", "sports / playoff series winner",
  "sports / outrights / golf", "sports / outrights / NFL", "sports / outrights / MLB", "sports / outrights / other",
];
export const KALSHI_EXCLUDED_CATEGORIES = new Set(["sports / parlays (excluded)"]);
/** A league or bet type with fewer than this many clusters in a cell is pooled into 'other sports'. */
export const POOL_SPORTS_BELOW_CLUSTERS = 30;
export const POOLED_SPORTS = "other sports";

/** Polymarket atlas category from classify()'s [cat, sub]. Entry 1: "classify.mjs subcategories.
 *  Crypto up/down 15m, 1h, 4h and daily are each their own category." So the category is the
 *  classify.mjs subcategory ('<cat> / <sub>'; the top level alone when sub is empty), which also
 *  gives every up/down interval its own category (checker correction 2026-12-01: the freeze had
 *  used the top level and pooled 5m with weekly). */
export function polymarketCategory(cat, sub) {
  return sub ? `${cat} / ${sub}` : cat;
}

// ---------------------------------------------------------------- horizons ------------------
// T and the price window [from, to) for each horizon, from the anchor record of anchors.mjs.
export const HORIZONS = ["1d", "7d", "30d", "G", "S"];
export const WINDOW = { "1d": 24 * HOUR, "7d": 72 * HOUR, "30d": 7 * DAY, G: 24 * HOUR, S_KALSHI: 30 * MIN };
/** @param a anchor record ({anchor, gT, sT, sStart, sOk, rule}); returns {T, from, to} or null. */
export function horizonWindow(h, a, exchange) {
  switch (h) {
    case "1d": { const T = a.anchor - DAY; return { T, from: T - WINDOW["1d"], to: T }; }
    case "7d": { const T = a.anchor - 7 * DAY; return { T, from: T - WINDOW["7d"], to: T }; }
    case "30d": { const T = a.anchor - 30 * DAY; return { T, from: T - WINDOW["30d"], to: T }; }
    case "G": { if (a.gT == null) return null; const T = a.gT; return { T, from: T - WINDOW.G, to: T }; }
    case "S": {
      if (exchange === "kalshi") { if (!a.sOk) return null; const T = a.anchor - 30 * MIN; return { T, from: T - WINDOW.S_KALSHI, to: T }; }
      if (a.sT == null || a.sStart == null) return null; return { T: a.sT, from: a.sStart, to: a.sT };
    }
    default: return null;
  }
}
/** Which horizons an anchor rule allows (entry 1 'anchors' and F4). */
export function horizonsFor(exchange, a) {
  const r = a.rule ?? "";
  if (exchange === "kalshi") {
    if (r.startsWith("kalshi game (other league)")) return ["1d"];          // no lookup, other leagues: 1d only
    if (r.startsWith("kalshi game: 00:00")) return a.gT != null ? ["1d", "7d", "30d", "G"] : ["1d"]; // MLB etc. without lookup: 1d only
    if (r.startsWith("kalshi game")) return ["1d", "7d", "30d", "G"];       // Polymarket kickoff found
    if (r.startsWith("kalshi scheduled:")) return a.sOk ? ["1d", "7d", "30d", "S"] : ["1d", "7d", "30d"];
    return ["1d", "7d", "30d"];
  }
  if (r.startsWith("game kickoff")) return ["1d", "7d", "30d", "G"];
  if (r.startsWith("interval end")) return a.sT != null ? ["1d", "7d", "30d", "S"] : ["1d", "7d", "30d"];
  return ["1d", "7d", "30d"];
}

// ---------------------------------------------------------------- price bands ---------------
export const BANDS = [[0, 2], [2, 5], [5, 10], [10, 20], [20, 30], [30, 40], [40, 50], [50, 60], [60, 70], [70, 80], [80, 90], [90, 95], [95, 98], [98, 100]];
/** Band label of a price in cents (0..100). The last band is closed: [98,100]. */
export function bandOf(cents) {
  if (!(cents >= 0 && cents <= 100)) return null;
  for (const [lo, hi] of BANDS) if (cents >= lo && (cents < hi || (hi === 100 && cents <= 100))) return `[${lo},${hi}${hi === 100 ? "]" : ")"}`;
  return null;
}
export const EXTREME_BANDS = new Set(["[0,2)", "[2,5)", "[95,98)", "[98,100]"]); // bands inside [0,5) and [95,100]

// ---------------------------------------------------------------- eligibility (known at T) --
export const ELIGIBILITY = {
  minDistinctTx: 2,                 // Polymarket transaction hashes; Kalshi distinct created_time
  minWindowUsdc: 100,               // maker-side USDC in the window ...
  minWindowContracts: 20,           // ... or contracts
  maxLastFillAge: { "1d": 24 * HOUR, G: 24 * HOUR, S: 24 * HOUR, "7d": 72 * HOUR, "30d": 72 * HOUR },
  minBeforeTUsdc: 500,              // volume before T ...
  minBeforeTContracts: 100,         // ... or contracts
  neverUse: ["markets.volume", "volume_24h", "open_interest"],
};
/**
 * @param s per-market, per-horizon summary built from fills strictly before T:
 *   { exchange, horizon, T, closeTime (Kalshi), distinctTx, windowUsdc, windowContracts,
 *     lastFillMs, beforeTUsdc, beforeTContracts }
 * @returns null when eligible, else the drop reason (counted).
 */
export function ineligibleReason(s) {
  if (s.exchange === "kalshi" && !(s.closeTime > s.T)) return "closed before T";
  if (!(s.distinctTx >= ELIGIBILITY.minDistinctTx)) return "thin window: under 2 transactions";
  if (!(s.windowUsdc >= ELIGIBILITY.minWindowUsdc || s.windowContracts >= ELIGIBILITY.minWindowContracts)) return "thin window: under $100 and 20 contracts";
  if (!(s.T - s.lastFillMs <= ELIGIBILITY.maxLastFillAge[s.horizon])) return "stale: last fill too old";
  if (!(s.beforeTUsdc >= ELIGIBILITY.minBeforeTUsdc || s.beforeTContracts >= ELIGIBILITY.minBeforeTContracts)) return "under the volume before T";
  return null;
}

// ---------------------------------------------------------------- price at T ----------------
/** Volume-weighted price (cents of 'yes' / outcome 0) of fills with from <= t < to.
 *  fills: [{ t (ms), cents, w (contracts or tokens) }]. Fills in the same millisecond all enter
 *  with their own weights. Returns { vwap, n, w, lastCents, lastAgeMs } or null. */
export function priceAtT(fills, from, to) {
  let sw = 0, swp = 0, n = 0, last = null;
  for (const f of fills) {
    if (!(f.t >= from && f.t < to) || !(f.w > 0)) continue;
    sw += f.w; swp += f.w * f.cents; n++;
    if (!last || f.t >= last.t) last = f;
  }
  if (!n) return null;
  return { vwap: swp / sw, n, w: sw, lastCents: last.cents, lastAgeMs: to - last.t };
}
/** Polymarket fill decoding (F10): token = the asset id that is not "0"; usdc and tokens are
 *  amounts / 1e6; price = usdc / tokens; a token-1 fill counts as outcome 0 at 1 - p. */
export function polyFillPrice(makerAssetId, takerAssetId, makerAmount, takerAmount) {
  const mUsdc = String(makerAssetId) === "0";
  const usdc = Number(mUsdc ? makerAmount : takerAmount) / 1e6, tokens = Number(mUsdc ? takerAmount : makerAmount) / 1e6;
  const token = mUsdc ? String(takerAssetId) : String(makerAssetId);
  if (!(usdc > 0 && tokens > 0)) return null;
  return { token, p: usdc / tokens, usdc, tokens };
}

// ---------------------------------------------------------------- seen marks (F13) ----------
export const SEEN_SERIES = new Set(["KXBTCD","KXBTC","KXETHD","KXETH","KXDOGE","KXDOGED","KXXRPD","KXXRP","KXSHIBAD","KXSHIBA","BTCD","ETHD","BTC","ETH","KXBTCE","KXETHE","KXETHEU","KXBTCEU","FRM","U3","CPICOREYOY","CPIYOY","CPICORE","KXPAYROLLS","PROLLS","KXFED","KXJOBLESSCLAIMS","KXFEDDECISION","KXCPIYOY","KXPCECORE","CPIGAS","KXCPICOREYOY","CPIUSEDCAR","CPIAPPAREL","KXU3","KXCPI","PAYROLLS","CPIFOOD","JOBLESS","KXCPICORE","FEDDECISION","KXCPIGAS","CPISHELTER","KXCBDECISIONCANADA","KXISMPMI","KXCPIAPPAREL","KXCPIUSEDCAR","KXARGINFLATIONM","ECB","KXCPISHELTER","KXCPIFOOD","ACPI","PCECORE","KXECONSTATU3","BOE","KXECONSTATCORECPIYOY","KXECONSTATCPIYOY","ACPICORE","KXCPICOREA","KXACPI","KXGDPYEAR","USEDCAR","KXHICP","KXECONSTATCPI","GDPW","KXECONSTATCPICORE","CPIEU","CPIAR","KXCBDECISIONEU","KXCBDECISIONENGLAND","GDPCN","KXIRACUTS","LCPIMAXYOY","KXECB","KXCPIYOYBANK","KXFEDRATEMIN","GDPUSMIN","GDPEU","CPICN","KXBRAZILINF","KXNYCHECKS","KXREALWAGES","REALWAGES","LCPIMAX","LCPIMIN","U3MAX","U3MIN","GDPUSMAX","NGDP","NGDPQ","CNGDP","KXCITIESWEATHER","HIGHNY","HIGHCHI","HIGHMIA","HIGHAUS","KXHIGHAUS","KXHIGHMIA","KXHIGHCHI","KXHIGHNY","KXHIGHDEN","KXHIGHPHIL","KXHIGHLAX","KXHIGHHOU","HIGHUS"]);
/** Atlas: Kalshi rows of a seen series in [2,20) or [80,98) are flagged 'outcomes seen by the fills test'. */
export const seenInAtlas = (series, cents) => SEEN_SERIES.has(series) && ((cents >= 2 && cents < 20) || (cents >= 80 && cents < 98));
/** Entry 2: Kalshi rows of a seen series below 20 or at 80 and above are excluded. */
export const excludedFromDiscover = (series, cents) => SEEN_SERIES.has(series) && (cents < 20 || cents >= 80);

// ---------------------------------------------------------------- split (entry 2) -----------
export const SPLIT = {
  rule: "per exchange x category: the median New York anchor date of the eligible rows, fixed in stage A; DISCOVER = before it, CONFIRM = from it on",
  electionWindow: ["2024-10-15", "2024-11-15"], // politics and world anchors in it: excluded, reported separately (both exchanges)
  // top-level categories; a Polymarket category is '<top> / <sub>', so the top level is matched
  electionCategories: { kalshi: new Set(["politics, elections and government"]), polymarket: new Set(["politics", "world/geopolitics"]) },
};
export const inElectionWindow = (exchange, category, anchorMs) => {
  const d = nyDate(anchorMs);
  const top = exchange === "polymarket" ? String(category).split(" / ")[0] : category;
  return SPLIT.electionCategories[exchange].has(top) && d >= SPLIT.electionWindow[0] && d <= SPLIT.electionWindow[1];
};
/** Median of New York anchor dates ('YYYY-MM-DD'), lower median for an even count. */
export function medianDate(dates) { const s = [...dates].sort(); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; }

// ---------------------------------------------------------------- clusters and weights ------
const WEEK_CATS = /^(crypto|financial|stocks)/;
const MONTH_CATS = /^(politics|world)/;
/** ISO week 'YYYY-Www' of a New York date. */
export function isoWeek(date) {
  const [y, m, d] = date.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1, d));
  const day = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - day + 3);
  const firstThu = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  const wk = 1 + Math.round(((t - firstThu) / DAY - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
  return `${t.getUTCFullYear()}-W${String(wk).padStart(2, "0")}`;
}
export function clusterKey(category, anchorMs) {
  const d = nyDate(anchorMs);
  if (WEEK_CATS.test(category)) return `${category}|${isoWeek(d)}`;
  if (MONTH_CATS.test(category)) return `${category}|${d.slice(0, 7)}`;
  return `${category}|${d}`;
}
/** Kalshi: 1 / (markets of that event_ticker in the cell). Polymarket: 1. */
export const weightOf = (exchange, marketsOfEventInCell) => (exchange === "kalshi" ? 1 / marketsOfEventInCell : 1);

// ---------------------------------------------------------------- display and power ---------
export const SHOW = { minMarkets: 100, minClusters: 30 };
export const POWER = { z: 2.58, maxMdePoints: 8, minConfirmEvents: 40, minConfirmClusters: 40 };
/** MDE in points: 2.58 * sqrt(sum w^2 p(1-p)) / sum w, p as a probability. rows: [{w, p}]. */
export function mdePoints(rows) { let sw = 0, s2 = 0; for (const { w, p } of rows) { sw += w; s2 += w * w * p * (1 - p); } return sw > 0 ? (100 * POWER.z * Math.sqrt(s2)) / sw : Infinity; }
export const DISCOVER = { minMarkets: 100, minClusters: 40, minAbsZ: 2.5, maxPerCategory: 3, maxPerCategoryBand: 1, maxCells: 10,
  tieBreak: ["|z| descending", "events descending", "cell id ascending"], side: "rate below price -> 'no'; rate above price -> 'yes'" };
export const CONFIRM = { familyAlpha: 0.05, holm: true, oneSided: true, minEvents: 40, minClusters: 40, minTakerClusters: 40,
  bootstrap: { draws: 9999, weights: "Rademacher on cluster residual sums", seed: 20261202 } };
/** Holm bar for the k-th smallest of m p-values (k from 1). */
export const holmBar = (k, m, alpha = CONFIRM.familyAlpha) => alpha / (m - k + 1);

// ---------------------------------------------------------------- fees and returns ----------
export const FEES = {
  // (i) recorded. Polymarket `fee` column: checked on 100 summary rows (check-fee-unit.mjs):
  // the fee is in the asset the order owner RECEIVES (tokens when buying, USDC when selling),
  // fee = rate * min(p, 1-p) * tokens (/ p for a buy, in tokens); every non-zero row read was
  // 1000 bps (98) or 100 bps (2). Kalshi: the general rule below.
  polymarketRecordedUnit: "asset received by the order owner",
  kalshiGeneral: (P, contracts) => Math.ceil(0.07 * contracts * P * (1 - P) * 100 - 1e-9) / 100, // dollars, P in dollars
  // (ii) conservative
  polymarketConservative: (P) => 0.05 * P * (1 - P),                                          // per $1 contract
  kalshiConservative: (P) => Math.ceil(0.07 * 20 * P * (1 - P) * 100 - 1e-9) / 100 / 20,       // per contract, 20-lot
};
/** Polymarket recorded fee in USDC per token bought, from a summary row that bought tokens. */
export const polyRecordedFeePerToken = (feeTokens, tokens, p) => (tokens > 0 ? (feeTokens * p) / tokens : NaN);
export const CAPITAL_CHARGE_PER_YEAR = 0.05; // extreme bands: subtract 5% a year x (anchor - T)
/** Return per dollar = (payout - P - fee) / (P + fee), less the capital charge in extreme bands. */
export function tradeReturn(payout, P, fee, band, anchorMs, T) {
  let r = (payout - P - fee) / (P + fee);
  if (EXTREME_BANDS.has(band)) r -= CAPITAL_CHARGE_PER_YEAR * ((anchorMs - T) / (365 * DAY));
  return r;
}
export const TAKER = {
  windowBeforeT: 24 * HOUR,
  kalshi: "taker_side 'yes' at yes_price, or 'no' at 100 - yes_price",
  polymarket: "summary rows whose incoming order BOUGHT the carried token, priced usdc / shares",
};

// ---------------------------------------------------------------- integrity gate (F11) ------
// Entry 1 'test': winner >= 0.90 in 97% or more "overall and within every top category" (F11's
// 95% per category was not carried into the entry; checker correction 2026-12-01).
export const INTEGRITY = { minFillsIn48h: 5, lastFills: 10, winnerMin: 0.9, winnerShare: 0.97, winnerSharePerCategory: 0.97, loserMax: 0.9, loserShare: 0.01 };

// ---------------------------------------------------------------- placebo -------------------
export const PLACEBO = { seeds: 200, seed0: 1, kalshiEventSumRange: [0.8, 1.2], polymarketCopulaRho: 0.3,
  atlasWarnShare: 0.1, entry2VoidSeeds: 20, entry3VoidShare: 0.1 };

// ---------------------------------------------------------------- entry 3 -------------------
export const SAME_QUESTION = {
  leagues: ["NFL", "NBA", "NHL", "MLB", "NCAAF", "NCAAMB"],
  from: "2025-01-01", to: "2025-11-25",
  fedFrom: "2023-03", fedTo: "2025-11", fedMoves: ["cut 25", "hold", "hike 25", "cut 50+"], fedHorizons: ["1d", "7d", "30d"],
  gameHorizons: ["G", "1d"], priceClamp: [1, 99], clusterBy: "New York date", halves: "split by date at the median",
  betterBySE: 2, minGamesPerHalf: 150, minDatesPerHalf: 40, averageNoWorseBySE: 1,
  leadLag: { bucket: 5 * MIN, hoursBeforeT: 6, lags: [-3, -2, -1, 0, 1, 2, 3] },
};
