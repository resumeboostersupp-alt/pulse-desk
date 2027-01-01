// kpm187 (register 2026-12-31-kpm187-four-hockey-clubs-read): from when each running hockey record reads Kalshi's bets on the four clubs
// it writes with two letters. The same rule as kpm185's: from a record's first run with this code, only if it holds no row that will be
// judged, for algo29 only before its first judged day; written down once, never again. Stored rows only, no request.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { mergeKept, readKept, takesSpreads, type From } from "../kpm185/spreads.server.ts";
import type { ClubTally } from "./clubs.ts";

export const KEY = "kpm187-clubs";
type Record_ = "nhl" | "nhlCards";
type Stored = Partial<Record<Record_, From>> & { lastGames?: { at: string } & ClubTally };
/** Whether a record reads them; no where that cannot be read. `write` false (a dry run): what would be said now, nothing kept. */
export const readsClubs = (sql: Sql, record: Record_, now: number, write: boolean): Promise<boolean> => takesSpreads(sql, record, now, write, KEY).catch(() => false);
export const keptClubs = (sql: Sql): Promise<Stored> => readKept<Stored>(sql, KEY);
/** The last run's counts, for the status route. */
export const keepClubs = (sql: Sql, tally: ClubTally, now: number): Promise<unknown> => mergeKept(sql, KEY, { lastGames: { at: new Date(now).toISOString(), ...tally } } satisfies Stored, false).catch(() => null);
export const clubsNote = (t: ClubTally | null): string => (t?.bets ? `; ${t.read} of ${t.bets} Kalshi bets on Los Angeles, New Jersey, San Jose and Tampa Bay read` : "");
