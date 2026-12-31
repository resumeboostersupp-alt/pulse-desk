// Deribit's public volatility and funding history for Bitcoin and Ether (no key), for the Crypto tab. The existing
// readers (deribit.ts, deribit-options.ts) answer single questions; this reads three more public methods for a
// standing panel:
//  - public/get_volatility_index_data: DVOL, the yearly swing options traders are paying for, as daily candles;
//  - public/get_historical_volatility: the swing the price actually made (Deribit's realised volatility, hourly);
//  - public/get_funding_rate_history: the perpetual's funding, what holders of rising bets pay holders of falling
//    bets, as an 8-hour rate each hour.
// Six requests per read (three per coin). Context only.

export const DERIBIT_API = "https://www.deribit.com/api/v2/public";
export const DERIBIT_COINS = ["BTC", "ETH"] as const;
export type DeribitCoin = (typeof DERIBIT_COINS)[number];

export type DeribitVol = {
  coin: DeribitCoin;
  /** DVOL now, 30 days ago, and the 30-day low and high, in percent a year. */
  dvol: number | null;
  dvol30dAgo: number | null;
  dvolLow: number | null;
  dvolHigh: number | null;
  /** Realised volatility, percent a year, latest reading. */
  realised: number | null;
  /** DVOL minus realised: how much more swing the options price in than the price has made. */
  premium: number | null;
  /** Funding as an 8-hour rate (share), latest and averaged over the last 24 hourly readings. */
  funding8h: number | null;
  funding8hDay: number | null;
};

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const result = (json: unknown): unknown => (json && typeof json === "object" ? (json as { result?: unknown }).result : null);

/** The days of candles the panel's figures are made from. */
export const DVOL_DAYS = 31;
/** `days`: more than the panel needs only while sent6 fills the past; one answer holds at most 1,000. */
export const dvolUrl = (coin: DeribitCoin, now: number, days: number = DVOL_DAYS) => `${DERIBIT_API}/get_volatility_index_data?currency=${coin}&resolution=86400&start_timestamp=${now - days * 86400_000}&end_timestamp=${now}`;
export const hvUrl = (coin: DeribitCoin) => `${DERIBIT_API}/get_historical_volatility?currency=${coin}`;
export const fundingUrl = (coin: DeribitCoin, now: number) => `${DERIBIT_API}/get_funding_rate_history?instrument_name=${coin}-PERPETUAL&start_timestamp=${now - 26 * 3600_000}&end_timestamp=${now}`;

/** A longer answer cut to the candles the usual request would have brought, so the panel's low and high stay 30-day ones. Pure. */
export function lastDvolDays(json: unknown, now: number): unknown {
  const data = (result(json) as { data?: unknown } | null)?.data;
  return Array.isArray(data) ? { result: { data: data.filter((x) => !Array.isArray(x) || typeof x[0] !== "number" || x[0] >= now - DVOL_DAYS * 86400_000) } } : json;
}

/** DVOL daily candles [ms, open, high, low, close]: latest close, the close about 30 days back, the low and high. Pure. */
export function parseDvolCandles(json: unknown): Pick<DeribitVol, "dvol" | "dvol30dAgo" | "dvolLow" | "dvolHigh"> {
  const r = result(json) as { data?: unknown } | null;
  const rows = (Array.isArray(r?.data) ? (r!.data as unknown[]) : []).filter((x): x is number[] => Array.isArray(x) && x.length >= 5 && x.every((v) => num(v) != null)).sort((a, b) => a[0] - b[0]);
  if (!rows.length) return { dvol: null, dvol30dAgo: null, dvolLow: null, dvolHigh: null };
  return {
    dvol: rows[rows.length - 1][4],
    dvol30dAgo: rows.length >= 2 ? rows[0][4] : null,
    dvolLow: Math.min(...rows.map((x) => x[3])),
    dvolHigh: Math.max(...rows.map((x) => x[2])),
  };
}

/** Historical volatility [[ms, value], ...]: the newest value. Pure. */
export function parseHistoricalVol(json: unknown): number | null {
  const rows = (Array.isArray(result(json)) ? (result(json) as unknown[]) : []).filter((x): x is number[] => Array.isArray(x) && num(x[0]) != null && num(x[1]) != null);
  if (!rows.length) return null;
  return rows.reduce((a, b) => (b[0] >= a[0] ? b : a))[1];
}

/** Funding history rows {timestamp, interest_8h}: the newest and the mean of the last 24. Pure. */
export function parseFundingHistory(json: unknown): Pick<DeribitVol, "funding8h" | "funding8hDay"> {
  const rows = (Array.isArray(result(json)) ? (result(json) as Array<Record<string, unknown>>) : [])
    .filter((x) => num(x?.timestamp) != null && num(x?.interest_8h) != null)
    .sort((a, b) => (a.timestamp as number) - (b.timestamp as number));
  if (!rows.length) return { funding8h: null, funding8hDay: null };
  const last = rows.slice(-24);
  return { funding8h: rows[rows.length - 1].interest_8h as number, funding8hDay: last.reduce((s, x) => s + (x.interest_8h as number), 0) / last.length };
}

export function deribitRow(coin: DeribitCoin, dvol: unknown, hv: unknown, funding: unknown): DeribitVol | null {
  const d = parseDvolCandles(dvol);
  const realised = parseHistoricalVol(hv);
  const f = parseFundingHistory(funding);
  if (d.dvol == null && realised == null && f.funding8h == null) return null;
  return { coin, ...d, realised, premium: d.dvol != null && realised != null ? d.dvol - realised : null, ...f };
}
