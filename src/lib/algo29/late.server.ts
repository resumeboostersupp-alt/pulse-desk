// algo29: GET /api/jobs?mode=algo29-status&what=late. The boards' BUY rows on NFL and NHL games made after a known start, by
// Kalshi's series (winner, spread, total, a player's yards, ...), with the number of games. It says how many of those BUYs a
// chance from the score can reach. Times and ids only: never a side, a price or how a bet ended.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { BUYS_SQL, CALL_MS, PART_ROWS, walk } from "../algo27/prices.server.ts";
import { startBook } from "../game-start.server.ts";
import { bookFacts, gameKeys, startBounds } from "../game-start.ts";

/** The series 'score-v1' gives a chance for. */
const REACHED = /^KX(NFL|NHL)(GAME|SPREAD|TOTAL)$/;
export async function lateBuys(sql: Sql, after: string | null) {
  const book = await startBook(sql), by = new Map<string, { rows: number; games: Set<string> }>();
  const w = await walk<{ id: string; kind: string; at: number }>(sql, BUYS_SQL, after ?? "", { rows: PART_ROWS, until: Date.now() + CALL_MS }, (bet) => {
    const { id } = bet[0], [league, game] = gameKeys("kalshi", id)?.untimed.split("|") ?? [];
    if (league !== "NFL" && league !== "NHL") return;
    const b = startBounds(bookFacts(book, "kalshi", id)), late = b.known === "clash" ? 0 : bet.filter((r) => Number(r.at) >= b.hi).length;
    if (!late) return;
    const series = id.split("-")[0], x = by.get(series) ?? { rows: 0, games: new Set<string>() };
    x.rows += late;
    x.games.add(game);
    by.set(series, x);
  });
  const series = [...by].map(([name, x]) => ({ series: name, rows: x.rows, games: x.games.size, chanceFromScore: REACHED.test(name) })).sort((a, b) => b.rows - a.rows);
  const sum = (f: (s: (typeof series)[number]) => boolean) => series.filter(f).reduce((a, s) => a + s.rows, 0);
  return { ok: true, what: "late", done: w.next == null, next: w.next, rows: sum(() => true), reached: sum((s) => s.chanceFromScore), series, note: "BUY rows on NFL and NHL games made after a known start, by series. Games may repeat between series. Times and ids only. Call again with after=<next> until done." };
}
