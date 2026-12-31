// card7 (register 2026-12-31-card7-nba-cards-forward): from a stored NBA bet and our own chance to a practice card, by the older
// card rule (kpm159) and what this entry adds: at most 24 hours ahead, and none on a bet the boards call a BUY. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { cardOf, type Card, type CardIn, type Maker, type NoCard } from "../kpm157/card.ts";
import { openKind } from "../kpm157/kinds.ts";
import { gameName, nbaOther, nbaQuestion, nickOf } from "./bets.ts";
import { LIVE } from "./ids.ts";
import type { Line } from "./live.server.ts";

const HOUR = 3_600_000, iso = (t: number) => new Date(t).toISOString();
/** One bet to the shape every card is made from; null where its kind may have no card. */
export function nbaIn(l: Line, chanceAt: number): CardIn | null {
  const kind = `nba-${l.ask.kind}`, k = openKind(kind), home = nickOf(l.g.home), away = nickOf(l.g.away);
  if (!k) return null;
  const r4 = (x: number) => Math.min(1, Math.max(0, Math.round(x * 1e4) / 1e4)), what = nbaQuestion(l.ask, home, away), named = l.bet.venue === "polymarket" && l.bet.outcome && l.bet.other;
  return {
    kind, venue: l.bet.venue, id: l.bet.id, eventKey: gameName(l.g), eventDay: l.g.day, event: `${away} at ${home}`,
    what: { yes: what, no: named ? nbaOther(l.ask, home, away) : what }, pick: named ? { yes: `"${l.bet.outcome}"`, no: `"${l.bet.other}"` } : { yes: "YES", no: "NO" },
    chance: r4(l.p), low: r4(l.p - k.half), high: r4(l.p + k.half), chanceAt: iso(chanceAt),
    bid: l.bet.bid, ask: l.bet.ask, bidSize: l.bet.bidSize, askSize: l.bet.askSize, feeRate: l.bet.feeRate, priceAt: l.bet.seenAt,
    startsAt: iso(l.g.start), endsAt: iso(l.g.start + LIVE.gameH * HOUR),
  };
}
/** The maker for a run. `buys`: the bets that carry a BUY on the boards at this moment, "venue|id". */
export const nbaMaker = (buys: ReadonlySet<string>): Maker => (x, now): { card: Card } | NoCard => {
  if (buys.has(`${x.venue}|${x.id}`)) return { why: "boardBuy" };
  return Date.parse(x.startsAt ?? "") - now > LIVE.cardFromH * HOUR ? { why: "early" } : cardOf(x, now);
};
