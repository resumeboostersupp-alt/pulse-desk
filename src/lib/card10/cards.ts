// card10 (register 2026-12-31-card10-mlb-cards-rule): the step from our own baseball chance to the shape every practice card is made
// from. PREPARED AND CLOSED: openKind() knows none of these kinds, so the card rule turns each away. No switch, writer or money test
// exists; they belong to the entry that opens a kind, which also names the width of the range. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { CardBet } from "../card8/cards.ts";
import type { Ask } from "../card7/nba.ts";
import type { CardIn } from "../kpm157/card.ts";
import { mlbOther, mlbQuestion, nickOf } from "./bets.ts";

/** One bet on a coming game to a card's input; `half`: half the width of the range. Null when a team has no name. */
export function mlbIn(l: { bet: CardBet; g: { day: string; start: number; home: string; away: string }; ask: Ask; p: number }, half: number, chanceAt: number): CardIn | null {
  const home = nickOf(l.g.home), away = nickOf(l.g.away), iso = (t: number) => new Date(t).toISOString(), r4 = (x: number) => Math.min(1, Math.max(0, Math.round(x * 1e4) / 1e4));
  if (!home || !away) return null;
  const what = mlbQuestion(l.ask, home, away), named = l.bet.venue === "polymarket" && l.bet.outcome && l.bet.other;
  return {
    // Two games of the same teams on one day share this key: together they get one card at most.
    kind: `mlb-${l.ask.kind}`, venue: l.bet.venue, id: l.bet.id, eventKey: `MLB|${l.g.day}|${l.g.away}|${l.g.home}`, eventDay: l.g.day, event: `${away} at ${home}`,
    what: { yes: what, no: named ? mlbOther(l.ask, home, away) : what }, pick: named ? { yes: `"${l.bet.outcome}"`, no: `"${l.bet.other}"` } : { yes: "YES", no: "NO" },
    chance: r4(l.p), low: r4(l.p - half), high: r4(l.p + half), chanceAt: iso(chanceAt),
    bid: l.bet.bid, ask: l.bet.ask, bidSize: l.bet.bidSize, askSize: l.bet.askSize, feeRate: l.bet.feeRate, priceAt: l.bet.seenAt,
    startsAt: iso(l.g.start), endsAt: iso(l.g.start + 4 * 3_600_000),
  };
}
