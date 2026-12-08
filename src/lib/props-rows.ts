// Joins each exchange prop row (props.functions loadProps) to its context (props-context.server loadPropsContext): the
// player's usage, the opponent's defense against his position, the game's weather and injuries, the stored
// sportsbook line, and the frozen forward rule's side. Pure, so the page and the forward record join the same way.
import { agreeSide, canonTeam, matchupFor, playerKey, SHARE_FOR, STAT_FOR, teamsOfLabel, teammatesOut, weatherChips, type Matchup, type PlayerContext, type PropStatId } from "./props-context.ts";
import type { BookLine, GameContext, PropsContextView } from "./props-context.server.ts";
import { chipFor, type RoleItem } from "./nfl-role-news.ts";

export type BoardRow = { player: string; team: string; stat: PropStatId; threshold: number; crowd: number; ours: number | null; games: number; average: number | null; ticker: string; closes: string | null };
export type BoardGame = { key: string; day: string; label: string; when: string | null; rows: BoardRow[] };

export type RowContext = {
  player: PlayerContext | null;
  team: string | null;
  opp: string | null;
  matchup: Matchup | null;
  game: GameContext | null;
  weather: string[];
  outMates: string[];
  book: BookLine | null;
  side: "up" | "down" | null;
  /** The player's newest role news of the last 7 days (nfl-role-news.ts chipFor): context only, never in a number. */
  role: RoleItem | null;
};

/** The player's usage record: by team and name when his team is known, else the one player of that name in the game. */
export function findPlayer(players: PlayerContext[], name: string, team: string, teams: { away: string; home: string } | null): PlayerContext | null {
  const key = playerKey(name);
  const t = canonTeam(team);
  if (t) {
    const hit = players.find((p) => p.key === key && p.team === t);
    if (hit) return hit;
  }
  const inGame = players.filter((p) => p.key === key && (!teams || p.team === teams.away || p.team === teams.home));
  return inGame.length === 1 ? inGame[0] : null;
}

/** The game's context (weather, injuries) for a board label such as "KC at LAR", either way round. */
export function gameFor(label: string, games: GameContext[] | null | undefined): GameContext | null {
  const teams = teamsOfLabel(label);
  if (!teams || !games) return null;
  return games.find((x) => x.away === teams.away && x.home === teams.home) ?? games.find((x) => x.away === teams.home && x.home === teams.away) ?? null;
}

export function rowContext(row: BoardRow, game: Pick<BoardGame, "label">, view: Pick<PropsContextView, "players" | "defence" | "defenceTeams" | "games" | "book"> & { role?: RoleItem[] } | null, now: number = Date.now()): RowContext {
  const teams = teamsOfLabel(game.label);
  const empty: RowContext = { player: null, team: canonTeam(row.team) || null, opp: null, matchup: null, game: null, weather: [], outMates: [], book: null, side: null, role: null };
  if (!view) return empty;
  const player = findPlayer(view.players, row.player, row.team, teams);
  const team = player?.team ?? (canonTeam(row.team) || null);
  const opp = teams && team ? (team === teams.away ? teams.home : team === teams.home ? teams.away : null) : null;
  const g = gameFor(game.label, view.games);
  const pos = player?.pos ?? null;
  const matchup = opp && pos ? matchupFor(view.defence, opp, pos, STAT_FOR[row.stat], view.defenceTeams) : null;
  const share = player ? player[SHARE_FOR[row.stat]] : null;
  const side = player && matchup ? agreeSide({ stat: row.stat, pos, games: player.games, last3: share?.last3 ?? null, season: share?.season ?? null, rank: matchup.rank, defGames: matchup.games, teams: view.defenceTeams }) : null;
  const book = view.book.find((b) => b.stat === row.stat && b.key === playerKey(row.player) && b.threshold === row.threshold) ?? null;
  return {
    player,
    team,
    opp,
    matchup,
    game: g,
    weather: g ? weatherChips(g.roof, g.weather) : [],
    outMates: g && team ? teammatesOut(g.out, team, row.player) : [],
    book,
    side,
    role: view.role?.length ? chipFor(view.role, row.player, team, now) : null,
  };
}
