// algo29: when a chance that knows the score is written as a BUY of 'score-v1', and the words of our own chance on a bet's row. Pure.
// It never touches a call.
import { feePerShare } from "../bet-value.ts";
import { fillFor } from "../bets6.ts";
import { BUY_RULE as R } from "./ids.ts";
import type { Kind, League } from "./score-chance.ts";

export type Quote = { venue: string; bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null; feeRate: number | null; seenAt: string | null };
export type Written = { side: "yes" | "no" | null; cost: number | null; fee: number | null; edge: number | null; why: string | null };
const none = (why: string): Written => ({ side: null, cost: null, fee: null, edge: null, why });

/** The registered BUY rule on one bet: `p` is the chance of "yes". */
export function buyOf(p: number, q: Quote, scoreAt: number, now: number, passed: boolean): Written {
  if (!passed) return none("this kind of bet did not pass on past games");
  const priceAt = Date.parse(q.seenAt ?? "");
  if (!Number.isFinite(priceAt)) return none("no time for the price");
  const min = (a: number, b: number) => Math.abs(a - b) / 60_000;
  if (min(now, scoreAt) > R.oldMin) return none("the score is too old");
  if (min(now, priceAt) > R.oldMin) return none("the price is too old");
  if (min(scoreAt, priceAt) > R.apartMin) return none("score and price were read too far apart");
  if (q.bid == null || q.ask == null || !(q.bid > 0) || !(q.ask < 1) || q.ask < q.bid) return none("no two-sided price");
  if (q.ask - q.bid > R.spread + 1e-9) return none("bid and ask are too far apart");
  const sides = (["yes", "no"] as const).map((side) => { const cost = side === "yes" ? q.ask! : 1 - q.bid!, fee = feePerShare(q.venue, cost, q.feeRate); return { side, cost, fee, edge: (side === "yes" ? p : 1 - p) - cost - fee }; });
  const best = sides[0].edge >= sides[1].edge ? sides[0] : sides[1];
  if (best.edge < R.edge - 1e-9) return none("less than 4 cents over the cost");
  if (fillFor(q, best.side)?.fills === false) return none("$25 does not fill at the price");
  return { ...best, why: null };
}

/** What the page is handed for one bet on a game (made from kv algo29-lines). `p` null: the score is not known. */
export type ScoreLine = { league: League; /** other: a player, a half, anything without a chance of ours */ kind: Kind | "other"; /** the game had not begun when the chance was made */ pre: boolean; startsAt: string | null; p: number | null; home: number | null; away: number | null; homeName: string; awayName: string; clock: string; scoreAt: string | null; why: string | null };
/** How long a score may stand beside a bet before the line says it is too old (audit, "What an old score costs"). */
export const SHOW_MIN = 10;
const pct = (p: number) => (p >= 0.995 ? "over 99%" : p < 0.005 ? "under 1%" : `${Math.round(p * 100)}%`);

/** The one line on a bet's row. `buy`: the side of the BUY shown, or null under NO BET, where the chance is the listed outcome's. */
export function scoreWords(l: ScoreLine, buy: "yes" | "no" | null, now: number): string | null {
  const mine = (p: number) => pct(buy === "no" ? 1 - p : p), whose = buy ? "for this side" : "for this outcome", not = (why: string) => (buy ? `This BUY does not know the score: ${why}.` : null);
  if (l.pre) {
    if (now >= Date.parse(l.startsAt ?? "")) return not("the game has just begun");
    return l.p == null ? null : `Our own chance before the start: ${mine(l.p)} ${whose}, from past games only, no price and no line-ups. Untested on live games.`;
  }
  if (l.p == null || !l.scoreAt || l.home == null || l.away == null) return not(l.why ?? "it could not be read");
  const age = Math.floor((now - Date.parse(l.scoreAt)) / 60_000);
  if (age > SHOW_MIN) return not(`it was last read ${age} minutes ago`);
  return `Our own chance with the score (${l.awayName} ${l.away}, ${l.homeName} ${l.home}, ${l.clock}, read ${age <= 0 ? "just now" : `${age} min ago`}): ${mine(l.p)} ${whose}. Untested on live games.`;
}
