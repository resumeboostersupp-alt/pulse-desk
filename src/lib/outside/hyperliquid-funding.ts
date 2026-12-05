// Funding across venues in one request: Hyperliquid's public info endpoint (no key) answers {"type":
// "predictedFundings"} with the next funding rate for every coin it lists, on Hyperliquid itself and as it reports
// them for Binance's and Bybit's perpetuals. That gives a Binance and Bybit read without asking either exchange (the
// site does not contact binance.com, and Bybit refuses this machine). Rates come per funding period (1 hour on
// Hyperliquid, usually 4 or 8 on the others), so each is put on an 8-hour footing to compare. Context only.

export const HL_INFO = "https://api.hyperliquid.xyz/info";
export const HL_FUNDING_BODY = JSON.stringify({ type: "predictedFundings" });
/** Coins shown first, in this order; the rest are counted. */
export const HL_FOCUS = ["BTC", "ETH", "SOL", "XRP", "DOGE", "HYPE"];

export type VenueFunding = { venue: "Hyperliquid" | "Binance" | "Bybit" | string; rate8h: number; nextAt: string | null; periodHours: number };
export type CoinFunding = { coin: string; venues: VenueFunding[]; /** Highest minus lowest 8-hour rate across venues. */ spread: number | null };
export type CrossFunding = { focus: CoinFunding[]; coins: number; /** Coins where every venue's rate is above zero / below zero. */ allPositive: number; allNegative: number };

const VENUE: Record<string, string> = { HlPerp: "Hyperliquid", BinPerp: "Binance", BybitPerp: "Bybit" };

/** The predictedFundings answer: [[coin, [[venue, {fundingRate, nextFundingTime, fundingIntervalHours}], ...]], ...]. Pure. */
export function parseCrossFunding(json: unknown, focus: string[] = HL_FOCUS): CrossFunding | null {
  if (!Array.isArray(json)) return null;
  const coins: CoinFunding[] = [];
  for (const entry of json) {
    if (!Array.isArray(entry) || typeof entry[0] !== "string" || !Array.isArray(entry[1])) continue;
    const venues: VenueFunding[] = [];
    for (const v of entry[1] as unknown[]) {
      if (!Array.isArray(v) || typeof v[0] !== "string" || !v[1] || typeof v[1] !== "object") continue;
      const o = v[1] as Record<string, unknown>;
      const rate = Number(o.fundingRate);
      const hours = Number(o.fundingIntervalHours ?? (v[0] === "HlPerp" ? 1 : 8));
      if (o.fundingRate == null || !Number.isFinite(rate) || !(hours > 0)) continue;
      const next = Number(o.nextFundingTime);
      venues.push({ venue: VENUE[v[0]] ?? v[0], rate8h: (rate / hours) * 8, nextAt: Number.isFinite(next) && next > 0 ? new Date(next).toISOString() : null, periodHours: hours });
    }
    if (!venues.length) continue;
    const rates = venues.map((x) => x.rate8h);
    coins.push({ coin: entry[0], venues, spread: venues.length > 1 ? Math.max(...rates) - Math.min(...rates) : null });
  }
  if (!coins.length) return null;
  return {
    focus: focus.map((c) => coins.find((x) => x.coin === c)).filter((x): x is CoinFunding => !!x),
    coins: coins.length,
    allPositive: coins.filter((c) => c.venues.length > 1 && c.venues.every((v) => v.rate8h > 0)).length,
    allNegative: coins.filter((c) => c.venues.length > 1 && c.venues.every((v) => v.rate8h < 0)).length,
  };
}
