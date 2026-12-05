// How traders on OKX are positioned in Bitcoin and Ether, from OKX's public "rubik" trading statistics (no key):
//  - /api/v5/rubik/stat/contracts/long-short-account-ratio: accounts holding rising bets over accounts holding
//    falling bets on its futures (a count of accounts, not of money);
//  - /api/v5/rubik/stat/taker-volume: money traded by orders that hit the book, split into buys and sells;
//  - /api/v5/rubik/stat/contracts/open-interest-volume: money in open futures bets, and money traded.
// Daily readings, newest first, each row an array of strings. Paths and row shapes were checked against live
// answers on 2026-12-05. The existing crypto-funding.ts reads OKX's funding rate; this file adds the rest.
// Six requests per read (three per coin), made one after another (OKX allows 5 per 2 seconds here). Context only.

export const OKX_API = "https://www.okx.com/api/v5/rubik/stat";
export const OKX_COINS = ["BTC", "ETH"] as const;
export type OkxCoin = (typeof OKX_COINS)[number];

export const okxUrls = (coin: OkxCoin) => ({
  ratio: `${OKX_API}/contracts/long-short-account-ratio?ccy=${coin}&period=1D`,
  taker: `${OKX_API}/taker-volume?ccy=${coin}&instType=CONTRACTS&period=1D`,
  oi: `${OKX_API}/contracts/open-interest-volume?ccy=${coin}&period=1D`,
});

export type OkxPositioning = {
  coin: OkxCoin;
  day: string | null;
  /** Accounts long per account short, latest day and a week before. */
  ratio: number | null;
  ratioWeekAgo: number | null;
  /** Taker buys as a share of taker buys plus sells, latest day. */
  takerBuyShare: number | null;
  takerVolume: number | null;
  /** Open futures bets in US dollars, latest day and a week before. */
  openInterest: number | null;
  openInterestWeekAgo: number | null;
};

const rows = (json: unknown): string[][] => {
  const o = json as { code?: unknown; data?: unknown } | null;
  if (!o || String(o.code) !== "0" || !Array.isArray(o.data)) return [];
  return (o.data as unknown[]).filter((r): r is string[] => Array.isArray(r) && r.length >= 2 && Number.isFinite(Number(r[0]))).sort((a, b) => Number(b[0]) - Number(a[0]));
};
const n = (x: unknown): number | null => {
  const v = Number(x);
  return x != null && x !== "" && Number.isFinite(v) ? v : null;
};

/** One coin's three answers. Null when none of them parse. Pure. */
export function parseOkxPositioning(coin: OkxCoin, ratio: unknown, taker: unknown, oi: unknown): OkxPositioning | null {
  const r = rows(ratio);
  const t = rows(taker);
  const o = rows(oi);
  if (!r.length && !t.length && !o.length) return null;
  const newest = [r[0]?.[0], t[0]?.[0], o[0]?.[0]].map(n).filter((x): x is number => x != null);
  const sell = n(t[0]?.[1]);
  const buy = n(t[0]?.[2]);
  return {
    coin,
    // OKX's days start at 00:00 in Hong Kong (UTC+8), so the stamp is labelled on that clock. The newest day is still running.
    day: newest.length ? new Date(Math.max(...newest) + 8 * 3600_000).toISOString().slice(0, 10) : null,
    ratio: n(r[0]?.[1]),
    ratioWeekAgo: n(r[7]?.[1]),
    takerBuyShare: buy != null && sell != null && buy + sell > 0 ? buy / (buy + sell) : null,
    takerVolume: buy != null && sell != null ? buy + sell : null,
    openInterest: n(o[0]?.[1]),
    openInterestWeekAgo: n(o[7]?.[1]),
  };
}
