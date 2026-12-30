// What a price on the Kalshi and Polymarket tabs is, said one way everywhere (kpm2-b, 2026-12-30).
//   - A CHANCE is written as a percentage. It is the middle of the best bid and ask while both exist and stand at most
//     20 cents apart, else the last trade held inside whatever offer there is (bets.ts quoteOf). Nobody can buy at it.
//   - A PRICE is written in cents and is only ever what a share costs to buy now: Yes at the ask, No at one dollar less
//     the bid. A side nobody is selling has no price, and the page says that instead of a figure.
// Words only: no verdict, record or test reads this file. Pure.

export type Quote = { price: number | null; bid: number | null; ask: number | null };
export type BookState = "two-sided" | "wide" | "no sellers" | "no buyers" | "empty" | "crossed";

/** quoteOf's own limit: past it the middle says nothing and the last trade is used. */
export const WIDE = 0.2;
const EPS = 1e-9;
const offer = (x: number | null | undefined): number | null => (x != null && Number.isFinite(x) && x > 0 && x < 1 ? x : null);

/** The state of a market's best offers. A bid of 0 or an ask of $1 is no offer at all. */
export function bookState(bid: number | null | undefined, ask: number | null | undefined): BookState {
  const b = offer(bid);
  const a = offer(ask);
  if (b == null && a == null) return "empty";
  if (a == null) return "no sellers";
  if (b == null) return "no buyers";
  if (b > a + EPS) return "crossed";
  return a - b > WIDE + EPS ? "wide" : "two-sided";
}

/** What one share of each side costs to buy now, before the fee; null when nobody is selling it (or the book is crossed and cannot be read). */
export function buyNow(bid: number | null | undefined, ask: number | null | undefined): { yes: number | null; no: number | null } {
  if (bookState(bid, ask) === "crossed") return { yes: null, no: null };
  const b = offer(bid);
  return { yes: offer(ask), no: b == null ? null : 1 - b };
}

export type Basis = "middle" | "last trade" | "offer";
/** What the shown chance is made of; null when there is no price. */
export function chanceBasis(q: Quote): Basis | null {
  if (q.price == null) return null;
  const s = bookState(q.bid, q.ask);
  if (s === "two-sided") return "middle";
  // quoteOf holds an old trade inside the one offer there is: the figure is then that offer.
  if ((offer(q.ask) != null && Math.abs(q.price - (q.ask as number)) < EPS) || (offer(q.bid) != null && Math.abs(q.price - (q.bid as number)) < EPS)) return "offer";
  return "last trade";
}

/** The chance's basis in a sentence, for a title or a note. */
export function basisTitle(q: Quote): string {
  switch (chanceBasis(q)) {
    case "middle":
      return "The chance the market gives: the middle of its best bid and ask. Nobody can buy at it; what a share costs is given in cents.";
    case "offer":
      return "The chance the market gives, taken from the one offer there is: there is no close pair of bid and ask to take the middle of.";
    case "last trade":
      return "The chance the last trade gave: there is no close pair of bid and ask to take the middle of, and the exchange's list does not say when that trade was.";
    default:
      return "No price: no offers and no trade.";
  }
}

const c = (x: number): string => `${(x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0)}¢`;

/** What each side costs to buy now: "Yes costs 46¢, No 56¢", or which side nobody is selling. */
export function buyWords(bid: number | null | undefined, ask: number | null | undefined): string {
  const s = bookState(bid, ask);
  if (s === "crossed") return "the best bid is above the best ask, so no price can be read";
  if (s === "empty") return "nobody is selling either side";
  const { yes, no } = buyNow(bid, ask);
  if (yes == null) return `nobody is selling Yes, No costs ${c(no as number)}`;
  if (no == null) return `Yes costs ${c(yes)}, nobody is selling No`;
  return `Yes costs ${c(yes)}, No ${c(no)}`;
}

export const BUY_TITLE = "What one share costs to buy now, before the fee: Yes at the best ask, No at one dollar less the best bid. The chance shown beside it is not a price anyone can buy at.";

/** A chance as a percentage: "45%", "0.6%", "99.4%"; "–" with no price. */
export const chanceOf = (p: number | null | undefined): string => (p == null || !Number.isFinite(p) ? "–" : `${(p * 100).toFixed(p < 0.1 || p > 0.9 ? 1 : 0)}%`);

/** What the chance is made of, in a few words for a figure's note. */
export function basisShort(q: Quote): string {
  const b = chanceBasis(q);
  return b === "middle" ? "the middle of the bid and ask" : b === "offer" ? "the only offer there is" : b === "last trade" ? "the last trade; its time is not listed" : "no offers and no trade";
}

/** The chance on a list line; when it is not the middle of a live pair of offers, the line says what it is. */
export function chanceText(q: Quote): string {
  const b = chanceBasis(q);
  if (b == null) return "no price";
  return `${chanceOf(q.price)} Yes${b === "last trade" ? ", last trade" : b === "offer" ? ", one offer" : ""}`;
}
