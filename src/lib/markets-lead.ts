// The one-line lead over a price list (Stocks, Futures, Currencies, Crypto; tabs upgrade 2026-12-07): how many rows
// are up and down against their prior close, and the biggest moves each way. Pure; the page passes its live rows.
// A description of the board as it stands; none of it is a forecast or a tested signal.

export type LeadRow = { id: string; symbol: string; price: number; change: number; asOf?: number | null; /** Quote.sinceLastTrade: not a day's change, so not counted (e2e14). */ sinceLastTrade?: true };
export type BookLead = { counted: number; up: number; down: number; top: LeadRow[]; bottom: LeadRow[] };

/**
 * Rows with a price and a finite change, optionally only those printed at or after `since` (ms), so a row still
 * holding an older session's move does not lead the list. `n` biggest each way; a side with no move that way is empty.
 */
export function bookLead<T extends LeadRow>(rows: readonly T[], n = 3, since: number | null = null): { counted: number; up: number; down: number; top: T[]; bottom: T[] } {
  const ok = rows.filter((r) => r.price > 0 && !r.sinceLastTrade && Number.isFinite(r.change) && Math.abs(r.change) < 5 && (since == null || (r.asOf != null && r.asOf >= since)));
  const sorted = [...ok].sort((a, b) => b.change - a.change);
  return {
    counted: ok.length,
    up: ok.filter((r) => r.change > 0).length,
    down: ok.filter((r) => r.change < 0).length,
    top: sorted.filter((r) => r.change > 0).slice(0, n),
    bottom: sorted.filter((r) => r.change < 0).slice(-n).reverse(),
  };
}

/**
 * Commodities: the day in one line (tabs upgrade 2026-12-07): how many rose and fell over the last daily close, and the biggest of
 * each. A description of what happened; nothing here was tested as a sign of what comes next.
 */
export function dayLead(rows: ReadonlyArray<{ name: string; d1: number | null }>): { up: number; down: number; top: { name: string; d1: number } | null; bottom: { name: string; d1: number } | null } {
  const moved = rows.filter((r): r is { name: string; d1: number } => typeof r.d1 === "number" && Number.isFinite(r.d1));
  const sorted = [...moved].sort((a, b) => b.d1 - a.d1);
  const top = sorted[0] && sorted[0].d1 > 0 ? { name: sorted[0].name, d1: sorted[0].d1 } : null;
  const last = sorted[sorted.length - 1];
  const bottom = last && last.d1 < 0 ? { name: last.name, d1: last.d1 } : null;
  return { up: moved.filter((r) => r.d1 > 0).length, down: moved.filter((r) => r.d1 < 0).length, top, bottom };
}


// Crypto price board (tabs upgrade 2026-12-07).
/**
 * Coins meant to hold a fixed price (dollar, euro and pound coins) and gold tokens. Hidden by default (tabs upgrade
 * 2026-12-07): "Most traded" opened on USDC, FDUSD and EUR, which never move. One chip shows them again.
 */
export const PEGGED = new Set(["USDT", "USDC", "FDUSD", "RLUSD", "RWUSD", "U", "DAI", "USDS", "PYUSD", "TUSD", "USDE", "USDD", "USD1", "USDP", "USDG", "GUSD", "BUSD", "FRAX", "LUSD", "EURC", "EURI", "AEUR", "EUR", "GBP", "XAUT", "PAXG"]);
/** The most-traded coins' biggest 24-hour rise and fall, among coins with at least $1 million traded (thin coins swing on a few trades). */
export function moversOf<T extends { coin: string; traded: number | null }>(rows: readonly T[], move: (r: T) => number | null, minTraded = 1e6): { up: T | null; down: T | null; counted: number } {
  const liquid = rows.filter((r) => !PEGGED.has(r.coin) && (r.traded ?? 0) >= minTraded && move(r) != null);
  const byMove = [...liquid].sort((a, b) => (move(b) as number) - (move(a) as number));
  const up = byMove[0] && (move(byMove[0]) as number) > 0 ? byMove[0] : null;
  const last = byMove[byMove.length - 1];
  const down = last && (move(last) as number) < 0 ? last : null;
  return { up, down, counted: liquid.length };
}

