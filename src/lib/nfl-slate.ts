// The NFL board's slate from nflverse (feeds round 2, 2026-12-08). The board read ESPN's scoreboard, game summaries and
// team rosters until ESPN refused this site (403; the collector's NFL step failed with "ESPN 403"). The same figures
// now come from the nflverse files the NFL desk already keeps (kv "nfl-desk-core", nfl-data.server.ts, read from
// github.com at most every 6 hours by the collector's "nfl desk" step), so building the board makes no outside request:
//   - games, kickoff, home and away: nflverse's schedule (games.csv);
//   - the line and total: the schedule's spread_line and total_line; the home side's chance from its moneylines with
//     the bookmaker's margin removed (the desk's own market.home);
//   - injuries: the NFL's official injury report as nflverse publishes it (each side's Out/Doubtful and Questionable).
//     Players on reserve lists or the practice squad are not on that report; ESPN's rosters were how the board caught
//     them, so they are no longer flagged (each game says so in its notes).
// Pure.
import type { NflCore, Matchup, Injury } from "./nfl-data.ts";

/** nflverse writes two teams differently from the abbreviations the season file (built from ESPN) uses. */
const TO_SEASON: Record<string, string> = { LA: "LAR", WAS: "WSH" };
export const seasonAbbr = (team: string) => TO_SEASON[team] ?? team;

export type SlateGame = {
  id: string;
  when: string;
  state: "pre" | "in" | "post";
  home: string;
  away: string;
  /** Points the home side is favoured by, as the board's model takes it: negative when the home side is favoured. */
  homeSpread: number | null;
  total: number | null;
  line: string | null;
  homeWin: number | null;
  indoor: boolean;
  /** Injury report rows for both sides (Out, Doubtful, Questionable). */
  injuries: Injury[];
};

/** A game under way from kickoff until it has a final score (nflverse writes the score after the game). */
export function stateOf(m: Pick<Matchup, "played" | "kickoff">, now: number): SlateGame["state"] {
  if (m.played) return "post";
  return m.kickoff != null && Number.isFinite(m.kickoff) && m.kickoff <= now ? "in" : "pre";
}

/** "KC -3.5" style line, the favourite named; "PK" when level; null without a spread. */
export function lineText(home: string, away: string, homeFavouredBy: number | null): string | null {
  if (homeFavouredBy == null || !Number.isFinite(homeFavouredBy)) return null;
  if (homeFavouredBy === 0) return "PK";
  return homeFavouredBy > 0 ? `${home} -${homeFavouredBy}` : `${away} -${-homeFavouredBy}`;
}

/**
 * The week the board shows and its games: the desk's current week, or the next week once every game of it is final
 * (the same rule the ESPN scoreboard read used). Null when the desk has no stored copy yet.
 */
export function slateFromCore(core: NflCore | null, now: number): { week: number; games: SlateGame[] } | null {
  if (!core || !Array.isArray(core.matchups)) return null;
  let week = core.week;
  let list = core.matchups.filter((m) => m.week === week && m.season === core.season);
  if (list.length && list.every((m) => m.played)) {
    const next = core.matchups.filter((m) => m.week === week + 1 && m.season === core.season);
    if (next.length) {
      week += 1;
      list = next;
    }
  }
  const games = list.map((m): SlateGame => {
    const home = seasonAbbr(m.home.team);
    const away = seasonAbbr(m.away.team);
    const fav = m.market?.spread ?? null;
    return {
      id: m.id,
      when: m.kickoff != null && Number.isFinite(m.kickoff) ? new Date(m.kickoff).toISOString() : `${m.day}T17:00:00.000Z`,
      state: stateOf(m, now),
      home,
      away,
      homeSpread: fav == null || !Number.isFinite(fav) ? null : -fav,
      total: m.market?.total ?? null,
      line: lineText(home, away, fav),
      homeWin: m.market?.home ?? null,
      indoor: /^(dome|closed)$/i.test(m.roof ?? ""),
      injuries: [...(m.home.out ?? []), ...(m.home.questionable ?? []), ...(m.away.out ?? []), ...(m.away.questionable ?? [])].map((i) => ({ ...i, team: seasonAbbr(i.team) })),
    };
  });
  return { week, games };
}

const plain = (s: string) => s.toLowerCase().replace(/[.'’]/g, "").replace(/\s+(jr|sr|ii|iii|iv)$/i, "").replace(/\s+/g, " ").trim();

/**
 * Injury report rows as status by the season file's player ids, matched by name and team (the two files use different
 * player ids). A name that matches no player, or two, is left out rather than guessed.
 */
export function statusByPid(injuries: Injury[], names: Map<string, string>, rosterTeam: Record<string, string>): Map<string, string> {
  const byName = new Map<string, string[]>();
  for (const [pid, name] of names) {
    const key = `${rosterTeam[pid] ?? ""}|${plain(name)}`;
    byName.set(key, [...(byName.get(key) ?? []), pid]);
  }
  const out = new Map<string, string>();
  for (const i of injuries) {
    const hit = byName.get(`${i.team}|${plain(i.name)}`);
    if (hit && hit.length === 1 && i.status) out.set(hit[0], i.status);
  }
  return out;
}

export const RESERVE_NOTE = "Injury list from the NFL's official report (via nflverse); players on a reserve list (injured reserve, PUP) come from nflverse's weekly roster file and are left out of the picks.";

/** The winning side of a final score, or null for a tie or a score that is not a number. */
export function lineResult(homeScore: number, awayScore: number): "home" | "away" | null {
  if (!Number.isFinite(homeScore) || !Number.isFinite(awayScore) || homeScore === awayScore) return null;
  return homeScore > awayScore ? "home" : "away";
}
