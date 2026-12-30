// tabs12: the first line of a list tab: which of its markets read BUY today under the shared reading (the same cell the
// Screener, the market page and every list show), how many read NOT A BUY and how many are not read, from which
// close, and the rule's record. Pure; the component is src/components/tab-buy-line.tsx.
import { isBuyCode } from "./signals/asset-signal.ts";
import { ratingWords, verdictWord, type Board } from "./rating-words.ts";
import { pastOfBoard } from "./sig22/shown.ts";

export type BuyCell = { code: number; rank: number; day: string | null };
export type BuySummary = { buys: string[]; strong: number; notBuy: number; notRead: number; day: string | null; asked: number };

/** One listed market: the name shown and the keys its reading may be stored under (a coin: BTC or BTC-USD). */
export type BuyItem = string | { show: string; keys: readonly string[] };

/** BUYs strongest first (then A to Z), the rest counted; each market once; the newest close among the read. */
export function buySummary(items: readonly BuyItem[], cells: ReadonlyMap<string, BuyCell>): BuySummary {
  const seen = new Set<string>();
  const buys: Array<{ s: string; rank: number; code: number }> = [];
  let notBuy = 0;
  let notRead = 0;
  let day: string | null = null;
  for (const item of items) {
    const s = String(typeof item === "string" ? item : item.show);
    const keys = typeof item === "string" ? [item] : item.keys;
    if (!s || seen.has(s.toUpperCase())) continue;
    seen.add(s.toUpperCase());
    let c: BuyCell | undefined;
    for (const k of keys) c ??= cells.get(k) ?? cells.get(String(k).toUpperCase());
    if (!c) {
      notRead += 1;
      continue;
    }
    if (c.day && (!day || c.day > day)) day = c.day;
    if (isBuyCode(c.code)) buys.push({ s, rank: c.rank, code: c.code });
    else notBuy += 1;
  }
  buys.sort((a, b) => b.rank - a.rank || a.s.localeCompare(b.s));
  return { buys: buys.map((b) => b.s), strong: buys.filter((b) => b.code === 2).length, notBuy, notRead, day, asked: seen.size };
}

/**
 * The line's record in words, for the market the list holds. tests1: Crypto and Commodities quoted the stock record ("its
 * calls beat SPY 41.2% of the time"); a list now quotes a record of its own market, or says there is none yet. sig22:
 * coins, commodities and currencies have a finished test on past prices, so their lists say how it went.
 */
export function buyRecordWords(board: Board): string {
  const w = ratingWords(board, "buy");
  const past = w.proven ? null : pastOfBoard(board);
  if (past) return `${w.phrase}. ${past}. A reading, not an order.`;
  return w.proven ? `${w.phrase}: ${w.why}. A reading, not an order.` : `${w.phrase}: ${w.why}${/^no test/.test(w.why) ? ", so there is no record to show" : ""}. A reading, not an order.`;
}

/** The line's sentence: "3 BUY today on this page (BTC, ETH, SOL), 71 NOT A BUY, 108 not read." */
export function buySentence(s: BuySummary, what: string, show = 5, board: Board = "stocks-indicator"): string {
  // tabs20 item 1: the buy word from rating-words.ts ("LEANS UP" until the board's live record passes), as the badges.
  const word = verdictWord(board, true);
  if (!s.asked) return `No ${what} listed yet.`;
  // show 0: no names in the sentence (the line draws them as buttons).
  const named = show > 0 ? ` (${s.buys.slice(0, show).join(", ")}${s.buys.length > show ? ` and ${s.buys.length - show} more` : ""})` : "";
  const lead = s.buys.length ? `${s.buys.length.toLocaleString("en-US")} of these ${what} read ${word} today${named}${s.strong ? `, ${s.strong} of them strong` : ""}` : `None of these ${what} reads ${word} today`;
  const rest = [s.notBuy ? `${s.notBuy.toLocaleString("en-US")} NOT A BUY` : "", s.notRead ? `${s.notRead.toLocaleString("en-US")} not read` : ""].filter(Boolean).join(", ");
  return `${lead}${rest ? `; ${rest}` : ""}.`;
}
