// algo29: the line on a bet's row about an NFL or NHL game, from what the last run of the step kept (kv algo29-lines): our own
// chance, before the start or with the score, for the kinds that passed on past games; and under a BUY on a game that is on,
// where there is none, that this BUY does not know the score. It never changes a call. Pure.
import type { ScoreLine } from "./buy.ts";
import type { Kind } from "./score-chance.ts";
import { gameOf, type Scheduled } from "./state.ts";

/** A game of the stored week; `why`: the reason it has no chance with the score; `passed`: the kinds that may be shown. */
export type KeptGame = Omit<ScoreLine, "league" | "kind" | "p" | "startsAt"> & { g: Scheduled; passed: Kind[] };
export type KeptLines = { at: string; /** kpm187: the run that kept them read Kalshi's two-letter clubs */ clubs?: true; games: KeptGame[]; lines: Record<string, [game: number, kind: Kind, p: number]> };

/** The line for one bet; null when there is nothing to say. `buy`: the row shows a BUY. */
export function lineOf(b: { venue: string; id: string; event: string; url: string }, kept: KeptLines, buy: boolean): ScoreLine | null {
  const l = kept.lines[`${b.venue}|${b.id}`], g = l ? kept.games[l[0]] : null;
  const line = (x: KeptGame, over: Pick<ScoreLine, "kind" | "p" | "why">): ScoreLine => ({ league: x.g.league, pre: x.pre, startsAt: x.g.startsAt, home: x.home, away: x.away, homeName: x.homeName, awayName: x.awayName, clock: x.clock, scoreAt: x.scoreAt, ...over });
  if (l && g?.passed.includes(l[1])) return line(g, { kind: l[1], p: l[2], why: null });
  if (!buy) return null;
  const on = kept.games.filter((x) => !x.pre), at = gameOf(b, on.map((x) => x.g), kept.clubs === true), game = at && on.find((x) => x.g === at);
  return game ? line(game, { kind: l?.[1] ?? "other", p: null, why: game.why ?? (l ? "our chance for this kind of bet did not hold up on past games" : "we have a chance from the score only for the winner and the total") }) : null;
}
