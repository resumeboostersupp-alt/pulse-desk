// The owner's research of 2026-12-07 ("How to identify stocks and assets before they explode"), item by item: built
// now from data the site already reads (and where), not built yet but buildable from free data (next round), needs a
// paid source (owner decision; nothing was signed up for), or needs a host this machine refuses. Display only.

export type MapClass = "built" | "next round (free data)" | "paid source" | "refused host";
export type MapRow = { item: string; cls: MapClass; where: string };

export const RESEARCH_MAP: readonly MapRow[] = [
  { item: "Six-stage lifecycle + lead time", cls: "built", where: "Stage chips on v2 cards; stage table and lead-time headline (register 2026-12-07-explosive-lifecycle-history, descriptive)" },
  { item: "Volatility compression (BB width) then breakout", cls: "built", where: "v2 ingredients N1 coiled (carried) and N2 coil break (did not carry); ATR and Keltner variants next round" },
  { item: "Unusual volume with flat price (accumulation)", cls: "built", where: "v2 N3 quiet buying (did not carry) and the Accumulation stage; RVOL vs 20/50/100 days, OBV/CMF/MFI/A-D divergence next round" },
  { item: "Breakout proximity (20d/50d/52w highs)", cls: "built", where: "v2 N4 quiet high (did not carry), Pre-breakout stage; higher-lows and resistance-test counts next round" },
  { item: "Relative strength, RS acceleration, momentum acceleration (5/10/20d, ROC, MACD)", cls: "next round (free data)", where: "Daily bars the site reads; v1 already holds 20/60/250-session returns and return minus sector fund" },
  { item: "12-1 momentum", cls: "next round (free data)", where: "Already tested on the site (factors); to be added as a v2 candidate, registered first" },
  { item: "Sector/peer sympathy", cls: "built", where: "v2 N5 peer jumped (did not repeat)" },
  { item: "Short-interest pressure (SI, DTC, SI change, Reg SHO)", cls: "built", where: "Squeeze-v1 (N7, carried for +25%/10 and +50%/20) and squeeze-v2 (other builder; chips on cards). SI % of float and borrow fee: paid (no free point-in-time float or borrow)" },
  { item: "Catalysts (earnings, FDA, index reconstitution, lock-ups)", cls: "built", where: "N6 earnings ahead (carried) and the catalyst size score (other builder, passed); chips on cards" },
  { item: "Earnings surprise + PEAD with revenue confirmation; revenue acceleration", cls: "next round (free data)", where: "earnings-beat results and quarterlyRevenue the site already reads (filing-date lagged); not registered this round" },
  { item: "Options: unusual call volume, OI change, IV", cls: "next round (free data)", where: "Options collector covers about 60 names and OCC daily volumes; H3 forward record collects; context only until tested" },
  { item: "Signed options order imbalance", cls: "paid source", where: "Needs trade-level options data (e.g. Unusual Whales, Polygon/Massive); owner decision" },
  { item: "Order-book imbalance (depth, aggressor volume)", cls: "paid source", where: "Needs depth data (Polygon/Massive or exchange feeds)" },
  { item: "Institutional accumulation (13F, blocks), insider purchases", cls: "refused host", where: "13F and Form 4 come from sec.gov, which refuses this machine; insider reads that exist elsewhere on the site are context only" },
  { item: "News/catalyst materiality scoring (NLP)", cls: "next round (free data)", where: "Headlines the board already reads (RSS); needs a registered scoring test" },
  { item: "Attention acceleration (search, social)", cls: "refused host", where: "Google Trends, reddit and Wikimedia are refused hosts; paid alternatives (Santiment, Quiver) are owner decisions" },
  { item: "Supply: float, issuance, buybacks, converts", cls: "paid source", where: "No free point-in-time float; issuance filings are on sec.gov (refused); FMP/Finnhub are paid" },
  { item: "Crypto supply shock: exchange balances, whales, unlocks", cls: "paid source", where: "Glassnode, CoinGlass, Santiment are paid; no free keyless exchange-flow history found" },
  { item: "Crypto funding / open-interest compression, flush", cls: "built", where: "H8 crowded-long flush runs forward (history inconclusive, 22 onsets); compression untested (two coins, short history)" },
  { item: "Market regime (trending / ranging / stressed / recovering)", cls: "next round (free data)", where: "SPY, breadth and VIX the site already reads; v1's market-wide conditions did not carry (2026-12-02)" },
  { item: "Anomaly flag (several sources abnormal at once)", cls: "next round (free data)", where: "Needs per-source z-scores stored daily; not built this round" },
  { item: "Upside and downside probabilities per horizon and class; MAE", cls: "built", where: "Per stage: up and down rates at 3/7/14/30 sessions by size class and median 30-session fall (descriptive); v2 calibrated chances only where a test passes (none did)" },
  { item: "0-100 ranking score", cls: "built", where: "On each v2 card, labelled 'a ranking, not a probability'" },
  { item: "Logistic baseline; boosted trees only if they beat it", cls: "built", where: "v2 is the logistic baseline; boosted trees not fitted this round (would need to beat it walk-forward first)" },
  { item: "Metrics: precision@10/@20, PR-AUC, Brier, calibration, recall, FPR, after-cost return, drawdown, lead time", cls: "built", where: "Metrics table in the v2 panel (lifecycle record) and the v2 verdict cards" },
  { item: "Cross-asset lead-lag, supplier/customer graph, dealer gamma", cls: "next round (free data)", where: "comovement-* tests exist (see Tests tab); supplier graph and dealer gamma need data not read yet (gamma needs open interest: H4 cannot be measured)" },
];
