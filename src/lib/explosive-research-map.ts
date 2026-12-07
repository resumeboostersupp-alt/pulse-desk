// The owner's research of 2026-12-07 ("How to identify stocks and assets before they explode"), item by item: built
// now from data the site already reads (and where), not built yet but buildable from free data (next round), needs a
// paid source (owner decision; nothing was signed up for), or needs a host this machine refuses. Display only.

export type MapClass = "built" | "next round (free data)" | "paid source" | "refused host";
export type MapRow = { item: string; cls: MapClass; where: string };

export const RESEARCH_MAP: readonly MapRow[] = [
  { item: "Six-stage lifecycle + lead time", cls: "built", where: "Stage chips on v2 cards; stage table and lead-time headline (register 2026-12-07-explosive-lifecycle-history, descriptive)" },
  { item: "Volatility compression (BB width) then breakout", cls: "built", where: "v2 N1 coiled (carried), N2 coil break (did not carry); round 3 Keltner squeeze with low ATR (R9/A7) did not repeat" },
  { item: "Unusual volume with flat price (accumulation)", cls: "built", where: "Round 3: relative volume vs 20/50/100 days with rising dollar volume (R5) is in v3 for +25%/10 and, for coins (A4), passed for rises; OBV divergence, Chaikin flow and money-flow index on a flat price did not carry" },
  { item: "Breakout proximity (20d/50d/52w highs)", cls: "built", where: "v2 N4 quiet high (did not carry), Pre-breakout stage; round 3 higher lows with resistance tests (R10/A8) did not carry" },
  { item: "Relative strength (vs SPY, sector fund, BTC/class), RS acceleration, momentum acceleration (ROC, MACD)", cls: "built", where: "Round 3 (2026-12-07-explosive-v3-history R1-R4; assets A1-A3): beating SPY and beating its sector carried and are in v3 for +25%/10 (they raise falls too); RS and momentum acceleration did not repeat; for coins and futures none carried" },
  { item: "12-1 momentum", cls: "built", where: "Round 3 R11 (stocks) and A9 (coins, futures): did not carry as an explosion ingredient beyond v1" },
  { item: "Sector/peer sympathy", cls: "built", where: "v2 N5 peer jumped (did not repeat)" },
  { item: "Short-interest pressure (SI, DTC, SI change, Reg SHO)", cls: "built", where: "Squeeze-v1 (N7, carried for +25%/10 and +50%/20) and squeeze-v2 (other builder; chips on cards). SI % of float and borrow fee: paid (no free point-in-time float or borrow)" },
  { item: "Catalysts (earnings, FDA, index reconstitution, lock-ups)", cls: "built", where: "N6 earnings ahead (carried) and the catalyst size score (other builder, passed); chips on cards" },
  { item: "Earnings surprise + PEAD with revenue confirmation; revenue acceleration", cls: "built", where: "PEAD on EPS surprises (2026-12-07-pead-history): did not pass over 9 months of 600 large companies. Revenue confirmation and acceleration: no stored revenue history (4 companies), so not testable until a revenue history is collected forward" },
  { item: "Options: unusual call volume, OI change, IV", cls: "next round (free data)", where: "Options collector covers about 60 names (forward only, no history); the H3 forward record and the options builders' unusual-trades records collect it; context only until one of those settles" },
  { item: "Signed options order imbalance", cls: "paid source", where: "Needs trade-level options data (e.g. Unusual Whales, Polygon/Massive); owner decision" },
  { item: "Order-book imbalance (depth, aggressor volume)", cls: "paid source", where: "Needs depth data (Polygon/Massive or exchange feeds)" },
  { item: "Institutional accumulation (13F, blocks), insider purchases", cls: "refused host", where: "13F and Form 4 come from sec.gov, which refuses this machine; insider reads that exist elsewhere on the site are context only" },
  { item: "News/catalyst materiality scoring (NLP)", cls: "next round (free data)", where: "Headlines the board already reads (RSS); needs a registered scoring test" },
  { item: "Attention acceleration (search, social)", cls: "refused host", where: "Google Trends, reddit and Wikimedia are refused hosts; paid alternatives (Santiment, Quiver) are owner decisions" },
  { item: "Supply: float, issuance, buybacks, converts", cls: "paid source", where: "No free point-in-time float; issuance filings are on sec.gov (refused); FMP/Finnhub are paid" },
  { item: "Crypto supply shock: exchange balances, whales, unlocks", cls: "paid source", where: "Glassnode, CoinGlass, Santiment are paid; no free keyless exchange-flow history found" },
  { item: "Crypto funding / open-interest compression, flush", cls: "built", where: "H8 crowded-long flush runs forward (history inconclusive, 22 onsets); compression untested (two coins, short history)" },
  { item: "Market regime (trending / ranging / stressed / recovering)", cls: "built", where: "Round 3 rule (VIX 25+, SPY 10% off its high, SPY vs its 200-day, breadth): every held-out figure split by regime; reported, not tested; a hidden-state model was not fitted" },
  { item: "Anomaly flag (several sources abnormal at once)", cls: "built", where: "Round 3 R12 / A10 (volume, move size, day range, gap at 3+ sd): carried on the early years for stocks but did not repeat; nothing for coins or futures" },
  { item: "Telling up-moves from down-moves (a downside filter)", cls: "built", where: "Round 3 (2026-12-07-explosive-downside-history): above the 200-day, beating SPY, not in a slide, not already run, up on the month: none separated risers from fallers in v1's top tenth" },
  { item: "Coins and futures with the same signals", cls: "built", where: "Round 3 (2026-12-07-explosive-assets-history): coins' relative volume passed for rises; nothing else for coins or futures; readings shown per row in the tab's first section" },
  { item: "Upside and downside probabilities per horizon and class; MAE", cls: "built", where: "Per stage: up and down rates at 3/7/14/30 sessions by size class and median 30-session fall (descriptive); v2 calibrated chances only where a test passes (none did)" },
  { item: "0-100 ranking score", cls: "built", where: "On each v2 card, labelled 'a ranking, not a probability'" },
  { item: "Logistic baseline; boosted trees only if they beat it", cls: "built", where: "Round 3: depth-2 boosted trees beat a logistic baseline on 18 features walk-forward for all three targets; only for +25%/10 did the baseline also beat v1, and they rank movers, not direction; history only, no live list this round" },
  { item: "Metrics: precision@10/@20, PR-AUC, Brier, calibration, recall, FPR, after-cost return, drawdown, lead time", cls: "built", where: "Metrics table in the v2 panel (lifecycle record) and the v2 verdict cards" },
  { item: "Cross-asset lead-lag, supplier/customer graph, dealer gamma", cls: "next round (free data)", where: "comovement-* tests exist (see Tests tab); supplier graph and dealer gamma need data not read yet (gamma needs open interest: H4 cannot be measured)" },
];
