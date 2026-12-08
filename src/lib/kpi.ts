/**
 * The KPI header row's figures (UI round 5, 2026-12-08), worked out from the price board each price tab already loads.
 * Arithmetic on the quotes as shown, nothing new read and nothing tested: how many names are priced, how many are up
 * and down on the day, the middle (median) day move, and the biggest gain and drop. Pure, tested in kpi.test.ts.
 */

export type KpiQuote = { id: string; symbol: string; name: string; price: number; change: number; asOf?: number };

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

const usable = (q: KpiQuote) => Number.isFinite(q.price) && q.price > 0 && Number.isFinite(q.change);

/**
 * Breadth of a set of quotes. A day move past ±90% is left out of best/worst (a bad print or a split, not a move a
 * reader should see headlined) but still counts as up or down.
 */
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
