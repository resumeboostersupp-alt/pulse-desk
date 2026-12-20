// The daily health item for the NFL box scores (nfl2, 2026-12-20). The season file stayed at week 12 for three weeks
// (its ESPN build stopped at a refusal) and nothing said so. Now: red when a game the schedule calls finished more than
// two days ago is not in the box scores the tab reads; green otherwise (out of season nothing is missing, so it stays
// green). Measured against the schedule, not the calendar: the league's gap from Monday night to Thursday night is
// three days, so "the newest game is over two days old" alone would turn red every Wednesday.
// Pure: the season record and the desk's stored schedule (kv nfl-desk-core) in, one item out.
import type { DailyItem } from "./health-daily.ts";

export const NFL_SEASON_LAG_MS = 2 * 86400_000;

export type NflSeasonFacts = {
  year: number;
  builtAt: string;
  throughWeek: number;
  newestKickoff: string | null;
  from: "database" | "file";
  /** Games the schedule has final scores for that the box scores lack, kickoff in ms. */
  missing: Array<{ id: string; kickoff: number }>;
  /** Whether the desk's stored schedule was there to compare with. */
  schedule: boolean;
};

type SeasonLike = { year: number; builtAt: string; throughWeek: number; newestKickoff?: string | null; from: "database" | "file"; games: Array<{ id: string; gameId?: string }> };
type MatchupLike = { id: string; season: number; played: boolean; kickoff: number | null };

/** The facts: which finished games of the schedule's season are not in the season record. */
export function nflSeasonFacts(season: SeasonLike, matchups: MatchupLike[] | null): NflSeasonFacts {
  const have = new Set(season.games.flatMap((g) => [g.id, g.gameId ?? ""]).filter(Boolean));
  const missing = (matchups ?? [])
    .filter((m) => m.season === season.year && m.played && m.kickoff != null && Number.isFinite(m.kickoff) && !have.has(m.id))
    .map((m) => ({ id: m.id, kickoff: m.kickoff as number }))
    .sort((a, b) => a.kickoff - b.kickoff);
  return { year: season.year, builtAt: season.builtAt, throughWeek: season.throughWeek, newestKickoff: season.newestKickoff ?? null, from: season.from, missing, schedule: Array.isArray(matchups) };
}

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function judgeNflSeason(f: NflSeasonFacts, now: number): DailyItem {
  const late = f.missing.filter((m) => now - m.kickoff > NFL_SEASON_LAG_MS);
  const where = f.from === "database" ? "the daily job's database copy" : "the file built into the site";
  const base = `NFL box scores (nflverse): ${f.year} through week ${f.throughWeek}${f.newestKickoff ? `, newest game ${day(Date.parse(f.newestKickoff))}` : ""}, built ${day(Date.parse(f.builtAt))} (${where}).`;
  if (late.length) {
    const days = Math.floor((now - late[0].kickoff) / 86400_000);
    return { id: "nfl-season", group: "feeds", level: "red", text: `${base} ${late.length} finished game${late.length === 1 ? " is" : "s are"} missing, the oldest from ${days} days ago (${late[0].id}): the projections, props context and defence tables are behind. Check the "NFL season box scores" job (nfl-season.yml).` };
  }
  // The desk's own schedule copy has its own freshness item; without it there is nothing to compare, which is not this item's fault.
  if (!f.schedule) return { id: "nfl-season", group: "feeds", level: "green", text: `${base} Not compared: the NFL desk's stored schedule was not there.` };
  return { id: "nfl-season", group: "feeds", level: "green", text: `${base} Every game the schedule finished more than two days ago is in.` };
}
