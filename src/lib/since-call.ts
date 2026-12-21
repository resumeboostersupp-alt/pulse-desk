// tabs21 ("what's missing" on the buy lists, owner's most-used tabs): how far the price has moved since the close a
// reading was made on. A BUY read at Thursday's close of $10 means something else once the stock trades at $11.50; the
// lists showed the call and (on Best buys) that close, never the move since. Built only from the stored close and day
// each list already carries and the site's shared price stream (no new source). Descriptive: no call is changed by it.

export type SinceKind = "equity" | "crypto" | "futures" | "fx";
export type SinceQuote = { price: number; asOf: number } | null | undefined;

/**
 * When the stored close's day ends for a kind, in ms UTC: a print after it is a newer price. Stocks 21:00 UTC (4 PM in
 * New York's winter; in summer the hour of after-hours prints just after 4 PM is not counted, which only hides a move),
 * futures 22:00 UTC (their daily settle is earlier), coins and currencies the end of the UTC day.
 */
export function closeEndMs(day: string, kind: SinceKind): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const t = Date.parse(`${day}T${kind === "equity" ? "21:00:00" : kind === "futures" ? "22:00:00" : "23:59:59"}Z`);
  return Number.isFinite(t) ? t : null;
}

const px = (x: number) => (x >= 1000 ? x.toLocaleString("en-US", { maximumFractionDigits: 2 }) : x.toFixed(x < 1 ? 4 : 2));
const signed = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}%`;
const shortDay = (day: string) => {
  const t = Date.parse(`${day}T12:00:00Z`);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : day;
};

/**
 * The line: "Dec 18 close 12.10 · now 12.40, +2.5%" when the stream has a print after that close, else "Dec 18 close
 * 12.10". Null when there is no usable close (a starred market with no stored reading).
 */
export function sinceCall(close: number, day: string | null | undefined, kind: SinceKind, q: SinceQuote): { text: string; move: number | null; at: number | null } | null {
  if (!(close > 0) || !Number.isFinite(close) || !day) return null;
  const head = `${shortDay(day)} close ${px(close)}`;
  const end = closeEndMs(day, kind);
  if (!q || !(q.price > 0) || !Number.isFinite(q.price) || end == null || !(q.asOf > end)) return { text: head, move: null, at: null };
  const move = q.price / close - 1;
  // A move past ±90% on a newer print is far more often a bad print or a symbol mix-up than a real move: shown as the close only.
  if (!Number.isFinite(move) || Math.abs(move) > 0.9) return { text: head, move: null, at: null };
  return { text: `${head} · now ${px(q.price)}, ${signed(move)}`, move, at: q.asOf };
}
