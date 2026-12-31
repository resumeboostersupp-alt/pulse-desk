// kpm171: what the older outside pass (2026-12-02-outside-forward) asks about when it comes to a game: one still to be played, or one
// that is over. From the list of questions it asked (outside_seen) and the day in Kalshi's own ticker. Counts only: no chance, price
// or result is read, and the pass is not touched. Asks nobody.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { LEAGUES } from "../card2/ids.ts";
import { usedOf } from "../card2/read.server.ts";
import { tickerGameDay } from "../game-day.ts";

const DAY = 86_400_000;
export type When = "over" | "played that day or the evening before" | "still to come";
/** The pass's day is a UTC day and a ticker's is New York's, so a game of the evening before can still be running: it is not called over. */
export function whenOf(gameDay: string, askedDay: string): When {
  const d = Math.round((Date.parse(`${askedDay}T00:00:00Z`) - Date.parse(`${gameDay}T00:00:00Z`)) / DAY);
  return d >= 2 ? "over" : d >= 0 ? "played that day or the evening before" : "still to come";
}
const leagueOf = (event: string) => Object.keys(LEAGUES).find((l) => event.startsWith(`KX${l}GAME-`)) ?? "other dated questions";

export async function gameCounts(sql: Sql, now = Date.now()) {
  const rows = (await sql.query(`select day::text as day, event_id from outside_seen where venue = 'kalshi' and day >= $1::date and event_id not like '%#miss%'`, [new Date(now - 6 * DAY).toISOString().slice(0, 10)])) as Array<{ day: string; event_id: string }>;
  const asked: Record<string, Record<When, number>> = {}, byDay: Record<string, { questions: number; /** who wins, in the five leagues whose lists are read */ games: number; over: number }> = {};
  for (const r of rows) {
    const d = (byDay[r.day] ??= { questions: 0, games: 0, over: 0 }), game = tickerGameDay(r.event_id);
    d.questions += 1;
    if (!game) continue;
    const when = whenOf(game, r.day), league = leagueOf(r.event_id);
    if (league !== "other dated questions") { d.games += 1; if (when === "over") d.over += 1; }
    (asked[league] ??= { over: 0, "played that day or the evening before": 0, "still to come": 0 })[when] += 1;
  }
  // Each list read for one question also gives kpm166's record every other game on it: that is what a better order would take from it.
  const lines = await (sql.query(`select league, count(*)::int as games, max(read_at) as last_read from game_lines where source = 'the-odds-api' and game not like 'card2|%' and read_at > $1::timestamptz group by 1 order by 2 desc`, [new Date(now - DAY).toISOString()]) as Promise<unknown>).catch(() => "migration 0400 has not run");
  return { kalshiQuestionsAskedInSevenDays: asked, byDay, oddsApi: await usedOf(sql, now), gamesOtherRecordsGotFromThoseListsInADay: lines };
}
