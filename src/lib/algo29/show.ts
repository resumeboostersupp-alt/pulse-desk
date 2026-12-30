// algo29: the line under a BUY on a running NFL or NHL game, from what the last run of the step kept (kv algo29-lines). Every
// BUY on a game that is on gets one: the chance that knows the score, or that this BUY does not know it. Pure.
import type { ScoreLine } from "./buy.ts";
import type { Kind } from "./score-chance.ts";
import { gameOf, type Scheduled } from "./state.ts";

/** A game that is on; `why`: the reason no chance was worked out on it. */
export type KeptGame = Omit<ScoreLine, "league" | "kind" | "p" | "before" | "passed"> & { g: Scheduled; passed: Kind[] };
export type KeptLines = { at: string; games: KeptGame[]; lines: Record<string, [game: number, kind: Kind, p: number, before: number]> };

/** The line for one bet; null when it is about no game that is on. */
export function lineOf(b: { venue: string; id: string; event: string; url: string }, kept: KeptLines): ScoreLine | null {
  const l = kept.lines[`${b.venue}|${b.id}`], g = l ? kept.games[l[0]] : null;
  const line = (x: KeptGame, over: Pick<ScoreLine, "kind" | "p" | "before" | "passed" | "why">): ScoreLine => ({ league: x.g.league, home: x.home, away: x.away, homeName: x.homeName, awayName: x.awayName, clock: x.clock, scoreAt: x.scoreAt, ...over });
  if (l && g) return line(g, { kind: l[1], p: l[2], before: l[3], passed: g.passed.includes(l[1]), why: null });
  const at = gameOf(b, kept.games.map((x) => x.g)), on = at && kept.games.find((x) => x.g === at);
  return on ? line(on, { kind: "other", p: null, before: null, passed: false, why: on.why ?? "only an open bet on the winner, the spread or the total has a chance worked out from it" }) : null;
}
