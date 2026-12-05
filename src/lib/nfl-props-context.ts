// Context for NFL player props, for this week's games: how each team's backs, receivers and tight ends have been used
// lately (nflverse snap counts and statistics, read by the player-usage loader) beside what the opponent's defense has
// given up to each position (this site's box scores) and its EPA per play against the pass and the run. Facts about
// past games only: nothing here is a projection or a pick.
import type { NflCore } from "./nfl-data.ts";
import type { UsagePlayer, UsageSummary } from "./outside/nflverse-usage.ts";

export type PropPos = "RB" | "WR" | "TE";
export const PROP_POSITIONS: PropPos[] = ["RB", "WR", "TE"];

/** Points a defense gave up to a position per game (a tenth per yard, six per touchdown, half per catch), over the league's average. */
export type AllowedCell = { perGame: number; ratio: number; rank: number; games: number };
export type AllowedTable = { throughWeek: number; cells: Record<string, Partial<Record<PropPos, AllowedCell>>> };

/** The site's box scores use ESPN's codes; nflverse's are used everywhere else on the desk. */
const ESPN_CODE: Record<string, string> = { LAR: "LA", WSH: "WAS" };
export const fromEspn = (team: string) => ESPN_CODE[team] ?? team;

/** Builds the table from per-team sums (key "TEAM|POS", ESPN or nflverse codes); rank 1 is the defense that gave up the most. */
export function allowedTable(sums: Map<string, { sum: number; n: number }>, league: Record<PropPos, number>, throughWeek: number): AllowedTable {
  const cells: AllowedTable["cells"] = {};
  for (const pos of PROP_POSITIONS) {
    const list = [...sums.entries()]
      .filter(([k, v]) => k.endsWith(`|${pos}`) && v.n > 0)
      .map(([k, v]) => ({ team: fromEspn(k.split("|")[0]), perGame: v.sum / v.n, games: v.n }))
      .sort((a, b) => b.perGame - a.perGame);
    list.forEach((x, i) => {
      cells[x.team] ??= {};
      cells[x.team][pos] = { perGame: x.perGame, ratio: league[pos] > 0 ? x.perGame / league[pos] : 1, rank: i + 1, games: x.games };
    });
  }
  return { throughWeek, cells };
}

export type PropPlayer = { id: string; name: string; pos: PropPos; snapWeek: number | null; snapSeason: number | null; snapChange: number | null; targetShareWeek: number | null; targetShareSeason: number | null; carriesWeek: number; carriesPerGame: number | null; targetsWeek: number; targetsPerGame: number | null };

export type PropSide = {
  team: string;
  opp: string;
  /** The opponent's EPA-per-play ranks against the pass and the run (1 = best defense). */
  oppPassDefRank: number | null;
  oppRushDefRank: number | null;
  oppAllowed: Partial<Record<PropPos, AllowedCell>>;
  players: PropPlayer[];
  /** Skill players listed Out or Doubtful for this team. */
  out: string[];
};

export type PropGame = { id: string; kickoff: number | null; home: PropSide; away: PropSide };

export type PropsContext = { week: number; usageWeek: number | null; allowedThrough: number | null; games: PropGame[] };

const usageLine = (p: UsagePlayer): PropPlayer => ({
  id: p.id,
  name: p.name,
  pos: p.pos as PropPos,
  snapWeek: p.week.snapPct,
  snapSeason: p.season.snapPct,
  snapChange: p.snapChange,
  targetShareWeek: p.week.targetShare,
  targetShareSeason: p.season.targetShare,
  carriesWeek: p.week.carries,
  carriesPerGame: p.season.games ? p.season.carries / p.season.games : null,
  targetsWeek: p.week.targets,
  targetsPerGame: p.season.games ? p.season.targets / p.season.games : null,
});

/** This week's games with each side's usage leaders (up to 3 backs, 4 receivers, 2 tight ends) and the opponent's figures. */
export function buildPropsContext(core: NflCore, usage: UsageSummary | null, allowed: AllowedTable | null): PropsContext {
  const team = new Map(core.teams.map((t) => [t.team, t]));
  const SHOWN: Record<PropPos, number> = { RB: 3, WR: 4, TE: 2 };
  const side = (t: string, opp: string, out: string[]): PropSide => {
    const o = team.get(opp);
    const players = PROP_POSITIONS.flatMap((pos) =>
      (usage?.players ?? [])
        .filter((p) => p.team === t && p.pos === pos)
        .sort((a, b) => (b.season.snapPct ?? 0) - (a.season.snapPct ?? 0) || (b.week.snapPct ?? 0) - (a.week.snapPct ?? 0))
        .slice(0, SHOWN[pos])
        .map(usageLine),
    );
    return { team: t, opp, oppPassDefRank: o?.ranks.passDef ?? null, oppRushDefRank: o?.ranks.rushDef ?? null, oppAllowed: allowed?.cells[opp] ?? {}, players, out };
  };
  const games = core.matchups
    .filter((m) => !m.played)
    .map((m) => ({
      id: m.id,
      kickoff: m.kickoff,
      home: side(m.home.team, m.away.team, m.home.out.filter((i) => ["RB", "WR", "TE"].includes(i.pos)).map((i) => `${i.name} (${i.pos}, ${i.status.toLowerCase()})`)),
      away: side(m.away.team, m.home.team, m.away.out.filter((i) => ["RB", "WR", "TE"].includes(i.pos)).map((i) => `${i.name} (${i.pos}, ${i.status.toLowerCase()})`)),
    }));
  return { week: core.week, usageWeek: usage?.week ?? null, allowedThrough: allowed?.throughWeek ?? null, games };
}
