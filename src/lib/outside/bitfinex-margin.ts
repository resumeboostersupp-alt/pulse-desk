// Bitfinex margin positions (api-pub.bitfinex.com, public, no key): the total size of open margin longs and
// shorts in Bitcoin and Ether on Bitfinex, the long-watched "Bitfinex longs and shorts" series. Read from the stats
// endpoint as the latest one-minute value and the value 24 hours earlier:
//   /v2/stats1/pos.size:1m:tBTCUSD:long/last          -> [ms, size]
//   /v2/stats1/pos.size:1m:tBTCUSD:long/hist?limit=1&end=<ms> -> [[ms, size]]
// Bitfinex allows 15 stats requests a minute; a read makes eight, one after another, every 15 minutes or more.
// Sizes are in coins. Context only: one exchange's margin book, not the whole market.

export const BITFINEX_API = "https://api-pub.bitfinex.com/v2/stats1";
export const BITFINEX_PAIRS: Array<[string, string]> = [["tBTCUSD", "BTC"], ["tETHUSD", "ETH"]];

export const bitfinexUrl = (pair: string, side: "long" | "short", end?: number) =>
  end == null ? `${BITFINEX_API}/pos.size:1m:${pair}:${side}/last` : `${BITFINEX_API}/pos.size:1m:${pair}:${side}/hist?limit=1&end=${end}`;

export type BitfinexMargin = { coin: string; longs: number | null; shorts: number | null; longsDayAgo: number | null; shortsDayAgo: number | null; /** longs / (longs + shorts) */ longShare: number | null };

/** A /last answer [ms, value] or a /hist answer [[ms, value]]: the value. Pure. */
export function parseStat(json: unknown): number | null {
  const row = Array.isArray(json) && Array.isArray(json[0]) ? json[0] : json;
  if (!Array.isArray(row) || row.length < 2) return null;
  const v = row[1];
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
}

export function bitfinexRow(coin: string, longs: unknown, shorts: unknown, longsAgo: unknown, shortsAgo: unknown): BitfinexMargin | null {
  const l = parseStat(longs);
  const s = parseStat(shorts);
  if (l == null && s == null) return null;
  return { coin, longs: l, shorts: s, longsDayAgo: parseStat(longsAgo), shortsDayAgo: parseStat(shortsAgo), longShare: l != null && s != null && l + s > 0 ? l / (l + s) : null };
}
