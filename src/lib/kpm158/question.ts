// kpm158: which questions get our own coin chance (register 2026-12-30-kpm158-coins-own-chance-forward, "question"). Two
// programs read the title, the outcome and the stored rule; only what both read the same way is taken. Pure.
import { readA } from "./read-a.ts";
import { readB } from "./read-b.ts";

export type CoinQuestion = { venue: string; event: string; outcome: string; closes: string | null; rule: string | null };
/** Yes is paid when the price ends above `lo` and not above `hi`, at `end`, by the index or the candle named. */
export type CoinRead = { coin: "BTC" | "ETH"; lo: number | null; hi: number | null; end: number; source: "cf" | "binance" };
/** Why a question gets no chance: `left` = left out by name, `unsure` = the text does not say enough. */
export type CoinNot = { left: string } | { unsure: string };

export const SOURCE_WORDS: Record<CoinRead["source"], string> = { cf: "CF Benchmarks' index, averaged over the last 60 seconds", binance: "the close of one Binance minute" };
export const isRead = (x: CoinRead | CoinNot): x is CoinRead => "coin" in x;

export function readCoin(q: CoinQuestion): CoinRead | CoinNot {
  const a = readA(q);
  if (!isRead(a)) return a;
  const b = readB(q);
  if (!b) return { unsure: "the second reading is not sure" };
  const near = (x: number | null, y: number | null) => (x === null || y === null ? x === y : Math.abs(x - y) <= 1e-9 * Math.abs(x));
  return a.coin === b.coin && a.source === b.source && a.end === b.end && near(a.lo, b.lo) && near(a.hi, b.hi) ? a : { unsure: "the two readings differ" };
}
