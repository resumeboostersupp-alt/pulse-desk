// audit21 (owner yes 2026-12-24, item 1; register 2026-12-24-audit21-gap-books-walked): the regular gap check walks
// Kalshi's whole order book for every listed pair that shows a live gap, not only the twelve worth most at the top.
//
// Before: checkLive (bets.server.ts) read Kalshi's book (/markets/<ticker>/orderbook?depth=25) for at most DEPTH_READS =
// 12 pairs, those with the biggest top-of-book gap times size. Every other listed pair was walked on Kalshi's best price
// and the size standing at it alone, so a pair whose money sits a level or two down Kalshi's book showed and logged
// only its best-price stretch. Polymarket's side was already whole (one /books request for every listed pair).
//
// Now: every listed pair with a live gap (the list holds 60) is read, in the same order, one request each through the
// exchange pacer (bets-guard getJson: its turn, its share, its cool-off after a refusal, counted in dayByPath as
// "/markets/*/orderbook"). A refusal stops the reads at once; so does the check's own time. What was read and why it
// stopped is kept with the check, so a short read is never mistaken for a whole one. Pure apart from what it is given.

/** How many pairs the gaps list checks live (bets.server.ts betGaps `listed`), and so the most books one check reads. */
export const LISTED_PAIRS = 60;
/** Before audit21: the most Kalshi books one check read. Kept for the before/after evidence only. */
export const DEPTH_READS_BEFORE = 12;
/** A book read needs this much of the check's time left, or it is not asked. */
export const BOOK_MIN_LEFT_MS = 2000;

export type WayTop = { noBid: number; yesAsk: number; yesSize: number | null; noSize: number | null };

/** The pairs whose Kalshi book is read, worth most at the top first (gap times the smaller size, a missing size as 1): every one with a live gap. */
export function bookOrder<K>(ways: ReadonlyArray<[K, WayTop]>, max = LISTED_PAIRS): K[] {
  const worth = (w: WayTop) => (w.noBid - w.yesAsk) * Math.min(w.yesSize ?? 1, w.noSize ?? 1);
  return ways
    .filter(([, w]) => w.noBid - w.yesAsk > 0)
    .slice()
    .sort((x, y) => worth(y[1]) - worth(x[1]))
    .slice(0, max)
    .map(([k]) => k);
}

export type BookReads = { wanted: number; read: number; stopped: "refused" | "time" | "pacer" | null };

/**
 * Reads the books in order: `ask` sends one paced request and says whether it was a refusal, or was not sent because the
 * pacer had no turn soon enough (`skipped`); `left` is the check's time left. Stops at the first refusal (the pacer then
 * cools the host off for every caller), at the first request the pacer holds back, or when time runs short.
 */
export async function readBooks<K>(order: readonly K[], ask: (k: K) => Promise<{ refused: boolean; skipped?: boolean }>, left: () => number, pause: () => Promise<void> = async () => undefined): Promise<BookReads> {
  const out: BookReads = { wanted: order.length, read: 0, stopped: null };
  for (const k of order) {
    if (left() < BOOK_MIN_LEFT_MS) {
      out.stopped = "time";
      break;
    }
    const { refused, skipped } = await ask(k);
    if (refused) {
      out.stopped = "refused";
      break;
    }
    if (skipped) {
      out.stopped = "pacer";
      break;
    }
    out.read += 1;
    await pause();
  }
  return out;
}

/** The check's words for a book read that stopped short; "" when every wanted book was read. */
export function bookWords(b: BookReads | null | undefined): string {
  if (!b || b.read >= b.wanted) return "";
  const why = b.stopped === "refused" ? "Kalshi refused a request" : b.stopped === "pacer" ? "the exchange pacer had no turn soon enough" : "the check ran out of time";
  return `Kalshi's whole book was read for ${b.read} of the ${b.wanted} pairs with a gap (${why}); the rest are walked on Kalshi's best price alone.`;
}
