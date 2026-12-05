// Bybit's public v5 market data (no key): open interest and the share of accounts holding rising versus falling
// bets on the Bitcoin and Ether linear perpetuals.
//
// SWITCHED OFF BY DEFAULT. On 2026-12-05 api.bybit.com answered this machine 403 ("The Amazon CloudFront
// distribution is configured to block access from your country"), so it was built from Bybit's documentation and
// not asked again. Set PULSE_BYBIT_ON=1 only if the site's server runs somewhere Bybit serves; a refusal there
// pauses it for a day like every other feed.
//   GET /v5/market/open-interest?category=linear&symbol=BTCUSDT&intervalTime=1d&limit=8
//     -> { retCode: 0, result: { list: [{ openInterest: "…", timestamp: "ms" }, …] } } (newest first, in coins)
//   GET /v5/market/account-ratio?category=linear&symbol=BTCUSDT&period=1d&limit=8
//     -> { retCode: 0, result: { list: [{ symbol, buyRatio: "0.51", sellRatio: "0.49", timestamp: "ms" }, …] } }

export const BYBIT_API = "https://api.bybit.com/v5/market";
export const BYBIT_ENV = "PULSE_BYBIT_ON";
export const BYBIT_SYMBOLS: Array<[string, string]> = [["BTCUSDT", "BTC"], ["ETHUSDT", "ETH"]];

export const bybitUrls = (symbol: string) => ({
  oi: `${BYBIT_API}/open-interest?category=linear&symbol=${symbol}&intervalTime=1d&limit=8`,
  ratio: `${BYBIT_API}/account-ratio?category=linear&symbol=${symbol}&period=1d&limit=8`,
});

export type BybitPositioning = { symbol: string; coin: string; openInterest: number | null; openInterestWeekAgo: number | null; buyShare: number | null; buyShareWeekAgo: number | null };

const list = (json: unknown): Array<Record<string, unknown>> => {
  const o = json as { retCode?: unknown; result?: { list?: unknown } } | null;
  if (!o || Number(o.retCode) !== 0 || !Array.isArray(o.result?.list)) return [];
  return (o.result!.list as Array<Record<string, unknown>>).filter((r) => Number.isFinite(Number(r?.timestamp))).sort((a, b) => Number(b.timestamp) - Number(a.timestamp));
};
const n = (x: unknown): number | null => {
  const v = Number(x);
  return x != null && x !== "" && Number.isFinite(v) ? v : null;
};

/** Whether the feed is switched on by its environment variable. */
export function bybitOn(env: Record<string, string | undefined> | undefined = typeof process !== "undefined" ? process.env : undefined): boolean {
  const v = env?.[BYBIT_ENV]?.trim().toLowerCase();
  return v === "1" || v === "true" || v === "on";
}

/** One symbol's two answers. Null when neither parses. Pure. */
export function parseBybit(symbol: string, coin: string, oi: unknown, ratio: unknown): BybitPositioning | null {
  const o = list(oi);
  const r = list(ratio);
  if (!o.length && !r.length) return null;
  return { symbol, coin, openInterest: n(o[0]?.openInterest), openInterestWeekAgo: n(o[7]?.openInterest), buyShare: n(r[0]?.buyRatio), buyShareWeekAgo: n(r[7]?.buyRatio) };
}
