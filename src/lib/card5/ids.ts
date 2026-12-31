// card5: names, days and figures of 2026-12-31-card5-btc15-after-fees-forward, as registered. A change of any is a new version with
// a new entry. Pure.
export const BUYS_ID = "2026-12-31-card5-btc15-after-fees-forward";
export const VERSION = "btc15-buys-v1";
export const RULE = {
  /** cents of a contract that pays $1 */ leaves: 0.02, minPrice: 0.05, maxPrice: 0.95, maxSpread: 0.1, contracts: 10,
  firstWithinSec: 120, laterFromSec: 20, laterToSec: 120, windowSec: 900,
} as const;
export const JUDGE = { on: "2027-07-08", from: "2027-01-01T00:00:00Z", endsBy: "2027-07-01T00:00:00Z", buys: 1800, days: 120, t: 2.5, losesAt: -2, keepDays: 90 } as const;
