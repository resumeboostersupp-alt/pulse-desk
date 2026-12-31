// card8 (register 2026-12-31-card8-nfl-cards-rule): the step from our own NFL chance to the shape every practice card is made from.
// PREPARED AND CLOSED: openKind() knows none of these kinds, so the card rule turns each away. No switch, writer or money test exists;
// they belong to the entry that opens a kind, which also names the width of the range. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { TEAMS } from "../bet-media/teams.ts";
import { nbaOther, nbaQuestion } from "../card7/bets.ts";
import type { CardIn } from "../kpm157/card.ts";
import type { Ask } from "./nfl.ts";

/** "Bears" of CHI; the names of bet-media/teams.ts, which writes the Rams LAR where nflverse writes LA. */
export const nickOf = (abbr: string): string | null => TEAMS.find((t) => t.league === "NFL" && t.abbr === (abbr === "LA" ? "LAR" : abbr))?.nick ?? null;
export type CardBet = { venue: string; id: string; outcome: string; other: string | null; bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null; feeRate: number | null; seenAt: string | null };
/** One bet on a coming game to a card's input; `half`: half the width of the range. Null when a team has no name. */
export function nflIn(l: { bet: CardBet; g: { day: string; start: number; home: string; away: string }; ask: Ask; p: number }, half: number, chanceAt: number): CardIn | null {
  const home = nickOf(l.g.home), away = nickOf(l.g.away), iso = (t: number) => new Date(t).toISOString(), r4 = (x: number) => Math.min(1, Math.max(0, Math.round(x * 1e4) / 1e4));
  if (!home || !away) return null;
  const what = nbaQuestion(l.ask, home, away), named = l.bet.venue === "polymarket" && l.bet.outcome && l.bet.other;
  return {
    kind: `nfl-${l.ask.kind}`, venue: l.bet.venue, id: l.bet.id, eventKey: `NFL|${l.g.day}|${l.g.away}|${l.g.home}`, eventDay: l.g.day, event: `${away} at ${home}`,
    what: { yes: what, no: named ? nbaOther(l.ask, home, away) : what }, pick: named ? { yes: `"${l.bet.outcome}"`, no: `"${l.bet.other}"` } : { yes: "YES", no: "NO" },
    chance: r4(l.p), low: r4(l.p - half), high: r4(l.p + half), chanceAt: iso(chanceAt),
    bid: l.bet.bid, ask: l.bet.ask, bidSize: l.bet.bidSize, askSize: l.bet.askSize, feeRate: l.bet.feeRate, priceAt: l.bet.seenAt,
    startsAt: iso(l.g.start), endsAt: iso(l.g.start + 4 * 3_600_000),
  };
}
