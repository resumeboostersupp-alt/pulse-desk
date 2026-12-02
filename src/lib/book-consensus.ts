// The bookmakers' consensus for this week's NFL games, for the NFL page: the average of every listed book's
// winner line with each book's margin taken out (the-odds-api.ts does the arithmetic and keeps to the free
// allowance: one request per six hours). Context beside the single-book line; it moves no pick.
import { MIN_BOOKS, consensus, loadSport, oddsApiKey, type OddsEvent } from "./outside/the-odds-api.ts";

export type BookLine = { home: number; low: number; high: number; books: number; asOf: string | null };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The consensus for one game, matched by both teams' full names and a kickoff within a day and a half. */
export function bookLine(events: OddsEvent[], home: string, away: string, kickoff: string, fetchedAt: number): BookLine | null {
  const when = Date.parse(kickoff);
  const hit = events.find((e) => norm(e.home) === norm(home) && norm(e.away) === norm(away) && Math.abs(Date.parse(e.commence) - when) < 36 * 3600_000);
  if (!hit) return null;
  const c = consensus(hit, "two", fetchedAt);
  if (!c || c.books.length < MIN_BOOKS) return null;
  return { home: c.chances[0], low: c.low[0], high: c.high[0], books: c.books.length, asOf: c.asOf };
}

/** This week's NFL list from the bookmakers, or null with no key or no answer. Never throws. */
export async function nflBooks(now: number): Promise<{ events: OddsEvent[]; at: number } | null> {
  try {
    const key = oddsApiKey();
    if (!key) return null;
    return await loadSport({ sport: "americanfootball_nfl", name: "NFL", region: "us", kind: "two" }, key, now);
  } catch {
    return null;
  }
}
