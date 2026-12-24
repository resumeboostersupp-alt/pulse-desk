// audit19 (audit18's ranked list, Formulas 2): what a ladder pair on offer really locks in.
//
// The gaps list's ladder table (bet-gaps.tsx, "Pairs on offer") showed "N (locks in $X)" with X = N x the ONE-contract
// net: each contract charged as its own order, Kalshi's fee rounded up to the cent on every one. Buying the N pairs is
// one order of N a leg, and Kalshi rounds once on the whole order (bets-strategy.ts legFee with `contracts`; audit18 did
// the same for the cross walk and the one-winner fields). So the line understated what the pairs lock in, and hid every
// ladder whose one-contract figure is eaten by the round-up while the N-contract order pays (the live check's `sizes`:
// 24 of 116 cross pairs at 10:37Z on 2026-12-24 are of that kind). Only the best prices and their sizes are known for a
// ladder (no walk down the book), so this is the best-price figure, as the column already was.
import { legFee } from "../bets-strategy.ts";

/** Dollars locked in by `shares` pairs bought at these best prices, each leg ONE order of that size; null without a size. */
export function ladderLocked(venue: string, easyAsk: number, easyRate: number | null | undefined, hardBid: number, hardRate: number | null | undefined, shares: number | null): number | null {
  if (shares == null || !(shares >= 1)) return null;
  const n = Math.floor(shares);
  const perPair = hardBid - easyAsk - (legFee(venue, easyAsk, easyRate, n) + legFee(venue, 1 - hardBid, hardRate, n));
  return Math.round(n * perPair * 1e6) / 1e6;
}
