/**
 * The KPI header row's figures (UI round 5, 2026-12-08), worked out from the price board each price tab already loads.
 * Arithmetic on the quotes as shown, nothing new read and nothing tested: how many names are priced, how many are up
 * and down on the day, the middle (median) day move, and the biggest gain and drop. Pure, tested in kpi.test.ts.
 */

export type KpiQuote = { id: string; symbol: string; name: string; price: number; change: number; asOf?: number; /** Quote.sinceLastTrade: not a day's change, so not counted (e2e14). */ sinceLastTrade?: true };

export type Breadth = {
  /** Names with a price. */
  priced: number;
  up: number;
  down: number;
  flat: number;
  /** The middle day move (a fraction: 0.012 = +1.2%), so one wild mover does not drag it as an average would. */
  median: number | null;
  best: KpiQuote | null;
  worst: KpiQuote | null;
  /** The newest print among them (ms), for the row's as-of. */
  newest: number | null;
};

const usable = (q: KpiQuote) => Number.isFinite(q.price) && q.price > 0 && Number.isFinite(q.change) && !q.sinceLastTrade;

/**
 * Breadth of a set of quotes. A day move past ±90% is left out of best/worst (a bad print or a split, not a move a
 * reader should see headlined) but still counts as up or down.
 */
/**
 * A board row with a newer streamed print laid over it. The change is always measured from one prior close: the stored
 * one when there is one, else the prior close the row's own price and change imply. Before, a tick with no stored
 * prior replaced the price and kept the poll's change, so QQQ read an after-hours 642.32 beside the regular session's
 * +1.26% (dataaudit W5). A tick older than the row, or a row with no usable price, is left as it is.
 */
export function withTick<T extends { price: number; change: number; asOf?: number | null }>(row: T, tick: { price: number; asOf: number } | null | undefined, storedPrior: number | null | undefined): T {
  if (!tick || (row.asOf != null && tick.asOf < row.asOf)) return row;
  const implied = row.price > 0 && Number.isFinite(row.change) && row.change > -1 ? row.price / (1 + row.change) : null;
  const prior = storedPrior != null && storedPrior > 0 ? storedPrior : implied;
  const out = prior != null && prior > 0 ? { ...row, price: tick.price, asOf: tick.asOf, change: tick.price / prior - 1 } : { ...row, price: tick.price, asOf: tick.asOf };
  // The row's time is now a trade's, not the server's read (Quote.readTime, assets2-a).
  if ("readTime" in out) delete (out as { readTime?: unknown }).readTime;
  return out;
}

/**
 * The rows whose print belongs to the newest session on the list: those printed within `hours` of the newest print.
 * The "at a glance" counts read "60 up · 72 down of 134 today" on a Saturday when 6 rows had a print from the last
 * session and the rest were days old (dataaudit W7); the lead line above it already used this window. A list with no
 * print times is returned whole.
 */
export function freshQuotes<T extends { asOf?: number | null }>(quotes: readonly T[], hours = 20): T[] {
  const times = quotes.map((q) => q.asOf).filter((t): t is number => typeof t === "number" && Number.isFinite(t) && t > 0);
  if (!times.length) return [...quotes];
  const since = Math.max(...times) - hours * 3600_000;
  return quotes.filter((q) => typeof q.asOf === "number" && q.asOf >= since);
}

export function breadthOf(quotes: readonly KpiQuote[]): Breadth {
  const ok = quotes.filter(usable);
  const moves = ok.map((q) => q.change).sort((a, b) => a - b);
  const mid = moves.length ? (moves.length % 2 ? moves[(moves.length - 1) / 2] : (moves[moves.length / 2 - 1] + moves[moves.length / 2]) / 2) : null;
  let best: KpiQuote | null = null;
  let worst: KpiQuote | null = null;
  let newest: number | null = null;
  for (const q of ok) {
    if (Math.abs(q.change) <= 0.9) {
      if (q.change > 0 && (!best || q.change > best.change)) best = q;
      if (q.change < 0 && (!worst || q.change < worst.change)) worst = q;
    }
    if (q.asOf != null && Number.isFinite(q.asOf) && (newest == null || q.asOf > newest)) newest = q.asOf;
  }
  return {
    priced: ok.length,
    up: ok.filter((q) => q.change > 0).length,
    down: ok.filter((q) => q.change < 0).length,
    flat: ok.filter((q) => q.change === 0).length,
    median: mid,
    best,
    worst,
    newest,
  };
}

/** "312 up · 140 down" with the share up, for a tile's line: "69% of priced names up". */
export function breadthLine(b: Breadth): string {
  if (!b.priced) return "No prices yet";
  const share = Math.round((b.up / b.priced) * 100);
  return `${share}% of ${b.priced.toLocaleString("en-US")} priced up`;
}

/** Closing prices from bars, newest last, for a tile's sparkline (at most the last `n`). */
export function sparkOf(bars: ReadonlyArray<{ c: number }> | null | undefined, n = 60): number[] {
  if (!bars?.length) return [];
  return bars.slice(-n).map((b) => b.c).filter((c) => Number.isFinite(c));
}

/**
 * Of two prints of one market, the one to show: the newer by its own trade time. A thin stock's list row can carry a
 * print from early in the last session ("late: last trade Dec 11, 9:30 AM ET") while the chart's read has that
 * session's close; the header showed the older one (dataaudit M25). `first` wins a tie or an unknown time, as before.
 */
export function newerPrint<T extends { price: number; asOf?: number | null }>(first: T | null | undefined, second: T | null | undefined, marginMs = 15 * 60_000): T | null {
  const ok = (p: T | null | undefined): p is T => !!p && Number.isFinite(p.price) && p.price > 0;
  if (!ok(first)) return ok(second) ? second : null;
  if (!ok(second)) return first;
  const a = first.asOf;
  const b = second.asOf;
  return typeof a === "number" && typeof b === "number" && a > 0 && b > a + marginMs ? second : first;
}
