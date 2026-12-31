// kpm173 (register 2026-12-31-kpm173-old-prices-and-unused-chances), part B: a row of the kind "news and price apart" that has a
// fresh chance on the site after all. The row keeps its place, side and reason. Pure: no database, no network.
import type { OwnChance } from "../kpm170/newer.ts";

/** `from`: the outside view worked out in the same run, or our own coin chance. */
export type Spare = OwnChance & { from: "others" | "ours" };
export type ViewNow = { chance: number | null; low: number | null; high: number | null; /** the oldest of its figures; only set when every one was read within an hour of the price */ at?: string | null; closes?: string | null };

/** The chance to keep for a listing: the outside view first, then our own coin chance; null when neither is held or fresh. */
export function spareOf(view: ViewNow | undefined, coin: OwnChance | undefined): Spare | null {
  if (view?.chance != null && view.at && view.closes) return { p: view.chance, low: view.low ?? view.chance, high: view.high ?? view.chance, at: view.at, settles: view.closes, from: "others" };
  return coin ? { p: coin.p, low: coin.low, high: coin.high, at: coin.at, settles: coin.settles, from: "ours" } : null;
}
/** Which of the two things such a row says: from the page's own sentence. */
export const kindOf = (sentence: string): "the price moved, no news found" | "the news moved, the price did not" => (/^The price moved/.test(sentence) ? "the price moved, no news found" : "the news moved, the price did not");
