// kpm185 (register 2026-12-31-kpm185-polymarket-spreads-counted, written before this file): Polymarket's point spreads for the running
// hockey, football and basketball records. The listing names no team; the bet's stored rule does (kpm184/read.ts). Here such a bet gets
// the event text the older readers (algo29/state.ts askOf, card7/bets.ts askNba) know, and they find game and side themselves, unchanged.
// Both programs of kpm184 must say the same; anything else is left out with its reason. No other bet is ever named here. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { asNamed, formOf, spreadOf, WHY_NOT, type Held, type PolyListing } from "../kpm184/read.ts";
import { givenByFirst } from "../kpm184/read-b.ts";

export const SPREADS_ID = "2026-12-31-kpm185-polymarket-spreads-counted";
export type League = "NBA" | "NHL" | "NFL";
export type Listed = PolyListing & { venue: string; id: string; url: string };
export type Tally = { spreads: number; named: number; leftOut: Record<string, number> };
export const DIFFER = "our two programs do not agree";

/** The league of a Polymarket spread that names no team; null for every other bet, all of Kalshi's among them. */
export function spreadLeague(b: Pick<Listed, "venue" | "url" | "event">): League | null {
  const l = b.venue === "polymarket" ? /\/event\/(nba|nhl|nfl)-/.exec(b.url)?.[1] : undefined;
  return l && formOf(b.event) === "spread, no team named" ? (l.toUpperCase() as League) : null;
}
/** The event text with the team in it, or why the bet is left out. */
export function namedEvent(b: PolyListing, held: Held | null | undefined, second: typeof givenByFirst = givenByFirst): { event: string } | { why: string } {
  const s = spreadOf(b, held);
  if ("why" in s) return { why: WHY_NOT[s.why] };
  return second(b, held) === (s.yes ? s.line : -s.line) ? { event: asNamed(b, s).event } : { why: DIFFER };
}
export const betKey = (b: { venue: string; id: string }): string => `${b.venue}|${b.id}`;
/** Of all rows the spreads of these leagues, by "venue|id", with the event text to read them by. */
export function nameAll(rows: readonly Listed[], rules: ReadonlyMap<string, Held>, leagues: ReadonlySet<League>): { events: Map<string, string>; tally: Tally } {
  const events = new Map<string, string>(), tally: Tally = { spreads: 0, named: 0, leftOut: {} };
  for (const b of rows) {
    const l = spreadLeague(b);
    if (!l || !leagues.has(l)) continue;
    tally.spreads++;
    const x = namedEvent(b, rules.get(betKey(b)));
    if ("why" in x) { tally.leftOut[x.why] = (tally.leftOut[x.why] ?? 0) + 1; continue; }
    tally.named++;
    events.set(betKey(b), x.event);
  }
  return { events, tally };
}

/** Rows a basketball game can have without these spreads: Kalshi's two winners, three spreads and three totals, Polymarket's winner and three totals. */
export const OTHER_ROWS = 12;
/** How many of these spreads each game may have on a day with `games` games, so that they never take another row's place under the day's ceiling. */
export const spreadsAGame = (games: number, aDay: number, most: number): number => (games > 0 ? Math.max(0, Math.min(most, Math.floor((aDay - OTHER_ROWS * games) / games))) : most);

/** One question whichever exchange or side it is asked from: the home side's, and whether "yes" there is "yes" here. */
export function questionOf(q: { kind: string; side: string; line: number }): { key: string; same: boolean } {
  return q.side === "away" ? { key: `${q.kind}|home|${q.line === 0 ? 0 : -q.line}`, same: false } : { key: `${q.kind}|${q.side}|${q.line}`, same: true };
}
