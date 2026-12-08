// Bitfinex perpetual open interest, one value per UTC day (sources round 3, 2026-12-08).
//
//   GET https://api-pub.bitfinex.com/v2/status/deriv/tBTCF0:USTF0/hist?end=<ms>&limit=5&sort=-1
//     -> [[MTS, null, DERIV_PRICE, SPOT_PRICE, null, INSURANCE_FUND, null, NEXT_FUNDING_MTS, FUNDING_ACCRUED,
//          FUNDING_STEP, null, CURRENT_FUNDING, null, null, MARK_PRICE, null, null, OPEN_INTEREST, …], …]
// Bitfinex keeps one row a minute, so the site asks for the last few rows before each UTC midnight and keeps the
// newest row at or before it as that day's close: one request per day, a one-time backfill of at most 90 days spread
// over several collector runs (BACKFILL_PER_RUN a run). Open interest is in coins (BTC, ETH). Public, keyless; the
// same host already serves the margin longs and shorts. Context only, in no score.

export const BITFINEX_STATUS = "https://api-pub.bitfinex.com/v2/status/deriv";
export const BFX_PERPS: Array<{ key: string; coin: "BTC" | "ETH" }> = [{ key: "tBTCF0:USTF0", coin: "BTC" }, { key: "tETHF0:USTF0", coin: "ETH" }];
export const BACKFILL_DAYS = 90;
export const BACKFILL_PER_RUN = 12;
export const OI_INDEX = 17;
const DAY = 86400_000;

export const bfxOiUrl = (key: string, endMs: number) => `${BITFINEX_STATUS}/${key}/hist?end=${endMs}&limit=5&sort=-1`;

export type BfxOiDay = { day: string; coins: number; at: string };

/** The day's close: the newest row at or before `endMs` with a numeric open interest. Pure. */
export function parseBfxOiClose(json: unknown, endMs: number): { coins: number; at: number } | null {
  if (!Array.isArray(json)) return null;
  let best: { coins: number; at: number } | null = null;
  for (const r of json) {
    if (!Array.isArray(r)) continue;
    const at = r[0];
    const oi = r[OI_INDEX];
    if (typeof at !== "number" || typeof oi !== "number" || !Number.isFinite(oi) || oi < 0 || at > endMs) continue;
    // A row more than an hour before midnight is not that day's close.
    if (endMs - at > 3600_000) continue;
    if (!best || at > best.at) best = { coins: oi, at };
  }
  return best;
}

/** The UTC midnight that closes `day` (YYYY-MM-DD). */
export const closeOf = (day: string) => Date.parse(`${day}T00:00:00Z`) + DAY;

/**
 * The days to ask this run, newest first: yesterday when missing, then the missing days of the backfill window, at most
 * `perRun`. Days that answered with no row are kept in `tried` and not asked again. Pure.
 */
export function daysToAsk(have: readonly string[], tried: readonly string[], now: number, perRun = BACKFILL_PER_RUN, window = BACKFILL_DAYS): string[] {
  const known = new Set([...have, ...tried]);
  const out: string[] = [];
  const today = Date.parse(new Date(now).toISOString().slice(0, 10) + "T00:00:00Z");
  for (let i = 1; i <= window && out.length < perRun; i++) {
    const d = new Date(today - i * DAY).toISOString().slice(0, 10);
    if (!known.has(d)) out.push(d);
  }
  return out;
}
