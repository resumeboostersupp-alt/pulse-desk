// Deribit open interest for Bitcoin and Ether futures and the perpetual (sources round 3, 2026-12-08), in place of
// Bybit, which refuses this site's country (403 from CloudFront, 2026-12-05) and is never asked again.
//
//   GET https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=future   (and ETH)
//     -> { result: [{ instrument_name: "BTC-PERPETUAL" | "BTC-25DEC26", open_interest, mark_price,
//                     estimated_delivery_price, volume_usd, creation_timestamp }, …] }
// Public, keyless; Deribit's public calls are free within its rate limits (the site makes two a day). These are the
// inverse contracts: Deribit states their open interest in US dollars (one contract = $10 for BTC, $1 for ETH), so
// the dollar figure is read as published and the coin figure is dollars / the index price. The linear USDC contracts
// are a separate book and are not included. One snapshot per UTC day is kept; context only, in no score.

export const DERIBIT_API = "https://www.deribit.com/api/v2/public";
export const DERIBIT_OI_COINS = ["BTC", "ETH"] as const;
export type OiCoin = (typeof DERIBIT_OI_COINS)[number];
export const deribitOiUrl = (coin: OiCoin) => `${DERIBIT_API}/get_book_summary_by_currency?currency=${coin}&kind=future`;
export const DERIBIT_PAGE = "https://www.deribit.com/statistics/BTC/futures";

export type DeribitOi = {
  coin: OiCoin;
  /** UTC day of the read. */
  day: string;
  /** Open interest in US dollars as Deribit states it for its inverse contracts. */
  perpUsd: number | null;
  futuresUsd: number;
  totalUsd: number;
  /** Total in coins, at Deribit's index price (null without one). */
  totalCoins: number | null;
  index: number | null;
  /** Dated futures with open interest, nearest first. */
  expiries: Array<{ name: string; usd: number }>;
};

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** One coin's book summary. Null without a single instrument carrying a numeric open interest. Pure. */
export function parseDeribitOi(json: unknown, coin: OiCoin, day: string): DeribitOi | null {
  const rows = (json as { result?: unknown } | null)?.result;
  if (!Array.isArray(rows)) return null;
  let perp: number | null = null;
  let futures = 0;
  let index: number | null = null;
  let seen = 0;
  const expiries: Array<{ name: string; usd: number; at: number }> = [];
  for (const r of rows as Array<Record<string, unknown>>) {
    const name = typeof r?.instrument_name === "string" ? r.instrument_name : "";
    if (!name.startsWith(`${coin}-`)) continue;
    const oi = num(r.open_interest);
    if (oi == null || oi < 0) continue; // missing is never read as zero
    seen++;
    index ??= num(r.estimated_delivery_price);
    if (name === `${coin}-PERPETUAL`) perp = oi;
    else {
      futures += oi;
      const at = Date.parse(name.slice(coin.length + 1).replace(/^(\d{1,2})([A-Z]{3})(\d{2})$/, "$1 $2 20$3 UTC"));
      if (oi > 0) expiries.push({ name, usd: oi, at: Number.isFinite(at) ? at : Infinity });
    }
  }
  if (!seen) return null;
  const total = (perp ?? 0) + futures;
  return {
    coin,
    day,
    perpUsd: perp,
    futuresUsd: futures,
    totalUsd: total,
    totalCoins: index && index > 0 ? total / index : null,
    index,
    expiries: expiries.sort((a, b) => a.at - b.at).map(({ name, usd }) => ({ name, usd })),
  };
}

/** Day snapshots, newest first, one per day, at most `keep`. Pure. */
export function keepDays<T extends { day: string }>(old: readonly T[], add: readonly T[], keep = 120): T[] {
  const by = new Map<string, T>();
  for (const r of old) by.set(r.day, r);
  for (const r of add) by.set(r.day, r);
  return [...by.values()].sort((a, b) => b.day.localeCompare(a.day)).slice(0, keep);
}

/** Change against the snapshot at least `days` before the newest (null when none is kept). Pure. */
export function changeOver<T extends { day: string }>(rows: readonly T[], days: number, pick: (r: T) => number | null): { from: string; change: number } | null {
  if (!rows.length) return null;
  const newest = rows[0];
  const cut = new Date(Date.parse(`${newest.day}T00:00:00Z`) - days * 86400_000).toISOString().slice(0, 10);
  const then = rows.find((r) => r.day <= cut);
  const a = pick(newest);
  const b = then ? pick(then) : null;
  if (!then || a == null || b == null || b <= 0) return null;
  return { from: then.day, change: a / b - 1 };
}
