// sig21: the two sides of the strategy map: kinds of strategy (rows) and markets (columns). Names only, no results.

export const MARKETS = {
  L: "Large US stocks", M: "Mid-size US stocks", S: "Small US stocks", F: "Stock funds", C: "Commodities", X: "Currencies", K: "Coins", B: "Bonds",
  ke: "Kalshi: economy", km: "Kalshi: market prices", kp: "Kalshi: politics", ko: "Kalshi: everything else",
  pe: "Polymarket: economy", pm: "Polymarket: market prices", pp: "Polymarket: politics", po: "Polymarket: everything else",
  sp: "Sports", w: "Weather", pr: "Player props",
} as const;
export type MarketId = keyof typeof MARKETS;
export const MARKET_IDS = Object.keys(MARKETS) as MarketId[];
/** Markets with a price that goes on (an asset), against a contract that ends at 0 or 1 (a bet). */
export const ASSETS: readonly MarketId[] = ["L", "M", "S", "F", "C", "X", "K", "B"];
export const isAsset = (m: MarketId): boolean => ASSETS.includes(m);

export const FAMILIES = {
  TR: "Follow the trend (own it while it is above its own past)",
  XM: "Own the strongest of the group",
  BO: "Breakout or new high",
  SQ: "Quiet stretch, then a break upward",
  DIP: "Buy a dip inside an uptrend",
  REV: "Buy what just fell",
  LTR: "Buy the weakest of the past years",
  LV: "Own the calmest (or the wildest) of the group",
  VM: "Own less when it swings more",
  CAL: "Certain days or months",
  EXT: "After an extreme move, a gap or an after-hours move",
  LEAD: "One market moves first, another follows",
  CARRY: "Own what pays more to hold",
  POS: "Heavy short selling or crowded positions",
  OPT: "What options traders are doing",
  ACC: "Company accounts: cheap or good quality",
  EARN: "Earnings, sales growth and report dates",
  EVT: "Splits, share sales, spin-offs, dividends and deals",
  INS: "Insiders and members of Congress",
  NEWS: "News, mood and attention",
  FLOW: "Volume and money flows",
  SUP: "Supply, demand and use",
  MODEL: "A model of many inputs",
  BUY: "The site's own stock BUY rule",
  EXEC: "When and how to get in or out",
  FAV: "Favourites or long shots by price",
  RECAL: "Correct the price itself",
  DRIFT: "The bet's own price trend and time left",
  GAP: "Two prices for the same thing",
  OUT: "An outside source against the price",
  OWN: "Our own forecast against the price",
  MAKE: "Resting orders on both sides",
} as const;
export type FamilyId = keyof typeof FAMILIES;
export const FAMILY_IDS = Object.keys(FAMILIES) as FamilyId[];

/** after: a return after the entry's costs; before: a return with none taken off; score: a forecast score, no trade; saving: a better way to place a trade already decided on. */
export type Measure = "after" | "before" | "score" | "saving";
