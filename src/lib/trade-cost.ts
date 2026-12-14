// What a round trip costs, by price band, and honest ranges for the hit rates shown beside a chance
// (u10explode2 stage a, owner 2026-12-14: "lets also upgrade our under 10 and explosives tab").
//
// The bands are the ones the registered next-open re-test of the Under $10 rules used (2026-12-14-m6-next-open-rescore:
// "under $5 2.0%, $5 to under $10 1.0%, $10 and over 0.3%, round trip, by the entry price"). They are an ASSUMED cost
// for spread, slippage and fees together, not a measurement for any one stock: the site stores no bids or offers. The
// one-cent floor beside it is arithmetic (US stocks at $1 or more quote in whole cents). Pure; no figure is invented.

export const COST_REGISTER_ID = "2026-12-14-m6-next-open-rescore";

export type CostBand = { key: "under5" | "5to10" | "10plus"; label: string; roundTrip: number };

export const COST_BANDS: readonly CostBand[] = [
  { key: "under5", label: "under $5", roundTrip: 0.02 },
  { key: "5to10", label: "$5 to $10", roundTrip: 0.01 },
  { key: "10plus", label: "$10 and over", roundTrip: 0.003 },
];

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** The band a price falls in (null for a missing or non-positive price). */
export function costBand(price: number | null | undefined): CostBand | null {
  if (!fin(price) || price <= 0) return null;
  return price < 5 ? COST_BANDS[0] : price < 10 ? COST_BANDS[1] : COST_BANDS[2];
}

/** One cent as a share of the price: the least the spread can be at $1 or more (null under $1, where quotes go finer). */
export function centShare(price: number | null | undefined): number | null {
  if (!fin(price) || price < 1) return null;
  return 0.01 / price;
}

const pct = (x: number) => `${(x * 100).toFixed(x < 0.00995 ? 2 : x < 0.0995 ? 1 : 0)}%`;

/**
 * "A round trip costs about 2.0% here (the cost assumed for stocks under $5); one cent is 0.26% of the price, the least
 * the spread can be." Plain words, no jargon; the assumed cost is labelled as assumed.
 */
export function costLine(price: number | null | undefined): string | null {
  const b = costBand(price);
  if (!b) return null;
  const c = centShare(price);
  return `Buying and selling once costs about ${pct(b.roundTrip)} (the cost assumed for stocks ${b.label}, not measured for this one)${c != null ? `; one cent is ${pct(c)} of the price, the least the gap between buyers and sellers can be` : ""}.`;
}

/** Wilson score range for k hits in n tries (95% by default). Null when n is 0. */
export function wilsonRange(k: number, n: number, z = 1.959963984540054): { lo: number; hi: number } | null {
  if (!fin(k) || !fin(n) || n <= 0 || k < 0 || k > n) return null;
  const p = k / n;
  const z2 = z * z;
  const d = 1 + z2 / n;
  const mid = (p + z2 / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / d;
  return { lo: Math.max(0, mid - half), hi: Math.min(1, mid + half) };
}

/** A range from an estimate and its standard error (95%: 1.96 standard errors each way), clipped to what is possible. */
export function seRange(x: number, se: number, lo = -Infinity, hi = Infinity): { lo: number; hi: number } | null {
  if (!fin(x) || !fin(se) || se < 0) return null;
  return { lo: Math.max(lo, x - 1.96 * se), hi: Math.min(hi, x + 1.96 * se) };
}

/** "51 to 62 in 100" from a 0-1 range. */
export function inHundredRange(r: { lo: number; hi: number } | null): string {
  if (!r) return "–";
  return `${Math.round(r.lo * 100)} to ${Math.round(r.hi * 100)} in 100`;
}
