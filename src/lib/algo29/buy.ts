// algo29: when a chance that knows the score is written as a BUY of 'score-v1', and the words beside the present BUY. Pure.
// It never touches the present BUY's call.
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

/** What the page is handed for one bet on a running game (kv algo29-lines). `p` null: the score is not known. */
export type ScoreLine = { league: League; /** other: a player, a half, anything without a chance from the score */ kind: Kind | "other"; p: number | null; before: number | null; home: number | null; away: number | null; homeName: string; awayName: string; clock: string; scoreAt: string | null; passed: boolean; why: string | null };
/** How long a score may stand beside a BUY before the line says it is too old (audit, "What an old score costs"). */
export const SHOW_MIN = 10;
const pct = (p: number) => (p >= 0.995 ? "over 99%" : p < 0.005 ? "under 1%" : `${Math.round(p * 100)}%`);

/** The one line under a BUY. `side`: the side the present BUY is on. */
export function scoreWords(l: ScoreLine, side: "yes" | "no", now: number): string {
  if (l.p == null || !l.scoreAt || l.home == null || l.away == null) return `This BUY does not know the score${l.why ? `: ${l.why}` : ""}.`;
  const age = Math.floor((now - Date.parse(l.scoreAt)) / 60_000);
  if (age > SHOW_MIN) return `This BUY does not know the score: it was last read ${age} minutes ago.`;
  const mine = (p: number) => pct(side === "yes" ? p : 1 - p);
  return `With the score (${l.awayName} ${l.away}, ${l.homeName} ${l.home}, ${l.clock}, read ${age <= 0 ? "just now" : `${age} min ago`}): ${mine(l.p)} for this side${l.before == null ? "" : `, ${mine(l.before)} before the game`}. ${l.passed ? "Not tested yet on live games." : "This kind of bet did not pass on past games."}`;
}
