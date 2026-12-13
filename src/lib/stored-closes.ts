// My desk's fallback price (tabs1 stage A, 2026-12-13). A watchlist symbol the live board does not carry (most small
// stocks) used to show a dash for its price and its change. It now shows the last close the nightly scan stored for it
// (`screen_days`), with that close's date beside it, so the reader can see how old it is. Live always wins. Pure rules
// here, tested in stored-closes.test.ts; stored-closes.functions.ts reads the rows.

export type StoredClose = { close: number; day: string; /** That day's change against the close before it, as a fraction. */ ret1: number | null };
export type DeskPrice = { price: number | null; change: number | null; from: "live" | "close" | null; day: string | null };

/** At most this many symbols are asked for at once (a watchlist holds up to 40; several lists). */
export const STORED_CLOSE_MAX = 200;

/** Symbols the scan could hold: plain tickers, upper-cased, de-duplicated, at most STORED_CLOSE_MAX. */
export function storedCloseSymbols(list: readonly unknown[]): string[] {
  const out: string[] = [];
  for (const raw of list) {
    const s = String(raw ?? "").trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(s) || out.includes(s)) continue;
    out.push(s);
    if (out.length >= STORED_CLOSE_MAX) break;
  }
  return out;
}

/** The price a desk row shows: live when the board has one, else the stored close with its date, else nothing. */
export function deskPrice(live: { price: number; change: number } | null | undefined, stored: StoredClose | null | undefined): DeskPrice {
  if (live && Number.isFinite(live.price) && live.price > 0) return { price: live.price, change: Number.isFinite(live.change) ? live.change : null, from: "live", day: null };
  if (stored && Number.isFinite(stored.close) && stored.close > 0 && /^\d{4}-\d{2}-\d{2}$/.test(stored.day)) {
    return { price: stored.close, change: stored.ret1 != null && Number.isFinite(stored.ret1) ? stored.ret1 : null, from: "close", day: stored.day };
  }
  return { price: null, change: null, from: null, day: null };
}

/** "close Dec 12": the date the stored close is from (a market date, read as written, never shifted by time zone). */
export function closeDayLabel(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1];
  return month && y && d ? `close ${month} ${d}` : "stored close";
}
