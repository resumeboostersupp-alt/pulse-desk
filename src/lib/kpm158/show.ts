// kpm158: what a page and a practice card are told about our own coin chance. One plain sentence, no code words; it changes no
// call. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { flagFor, type Quote } from "../bet-models/mismatch.ts";
import { feePerShare } from "../bet-value.ts";
import { fillFor } from "../bets6.ts";
import { RULE } from "./ids.ts";

/** One question's chance as the last run of the step kept it; `at`: when it was worked out. */
export type CoinLine = { p: number; low: number; high: number; settles: string; at: string };
/** kv kpm158-coins: every open question with a chance, keyed "venue|id", and what was left out. */
export type KeptCoins = {
  at: string; version: string;
  coins: Record<string, { price: number; at: string } | null>;
  rows: Record<string, [p: number, low: number, high: number, settles: number]>;
  /** questions now in their 12 to 15 hours, and how many went through them without a price on both sides */
  waiting: string[]; missed: number;
  counts: { listed: number; read: number; withChance: number; left: Record<string, number>; unsure: Record<string, number>; noChance: Record<string, number>; by: Record<string, number> };
};
export function lineFor(kept: KeptCoins, venue: string, id: string): CoinLine | null {
  const r = kept.rows[`${venue}|${id}`];
  return r ? { p: r[0], low: r[1], high: r[2], settles: new Date(r[3]).toISOString(), at: kept.at } : null;
}

/** "about 4 times in 10"; the far ends in twentieths, so a long shot is never called one in ten. */
export function timesWords(p: number): string {
  if (p < 0.01) return "less than 1 time in 100";
  if (p < 0.075) return p < 0.035 ? "about 1 time in 50" : "about 1 time in 20";
  if (p > 0.99) return "more than 99 times in 100";
  if (p > 0.925) return p > 0.965 ? "about 49 times in 50" : "about 19 times in 20";
  const n = Math.min(9, Math.max(1, Math.round(p * 10)));
  return `about ${n} ${n === 1 ? "time" : "times"} in 10`;
}
/** The sentence on the bet; null once it is too old or the question has settled. */
export function coinWords(l: CoinLine, now: number): string | null {
  if (now >= Date.parse(l.settles) || now - Date.parse(l.at) > 60 * 60_000) return null;
  return `We think this happens ${timesWords(l.p)} (untested).`;
}

export type CoinCard =
  | { card: true; side: "yes" | "no"; /** our chance that this side wins, and its range */ chance: number; low: number; high: number; price: number; fee: number; /** the highest price in whole cents still worth paying after its fee, at the near end of the range */ payUpTo: number; practiceOnly: boolean }
  | { card: false; why: string };
/** The facts for one practice card. `open`: the group "Coins" is open (coin-buy.server.ts). No amount, ever. */
export function coinCard(venue: string, line: CoinLine | null, q: Quote & { seenAt: string | null; bidSize: number | null; askSize: number | null }, now: number, open = false): CoinCard {
  const no = (why: string): CoinCard => ({ card: false, why });
  if (!line) return no("we have no chance of our own for this bet");
  const old = (at: string | null, min: number) => { const t = Date.parse(at ?? ""); return !Number.isFinite(t) || now - t > min * 60_000 || t - now > 60_000; };
  if (now >= Date.parse(line.settles)) return no("the bet has reached its settling time");
  if (old(line.at, RULE.chanceMin)) return no("our chance is too old");
  if (old(q.seenAt, RULE.quoteMin)) return no("the price is too old");
  if (q.bid == null || q.ask == null || !(q.bid > 0) || !(q.ask < 1) || !(q.ask > q.bid)) return no("there is no price on both sides");
  if (q.ask - q.bid > 0.1 + 1e-9) return no("the two prices are too far apart");
  const f = flagFor(venue, line, q);
  if (!f) return no("the price is not clearly better than our chance after the fee");
  if (fillFor(q, f.side)?.fills === false) return no("too little is on offer at the price");
  let cents = 0;
  for (let c = 1; c <= 99; c++) if (f.near - c / 100 - feePerShare(venue, c / 100, q.feeRate) >= -1e-9) cents = c;
  const yes = f.side === "yes";
  return { card: true, side: f.side, chance: f.chance, low: yes ? line.low : 1 - line.high, high: yes ? line.high : 1 - line.low, price: f.price, fee: f.fee, payUpTo: cents / 100, practiceOnly: !open };
}
