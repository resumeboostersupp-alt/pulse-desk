// What the NFL props page needs from the nflverse weekly files that the player-usage reader already streams
// (nflverse-usage.ts): each player's week-by-week usage for his last six games with the season to date beside it, and
// what every defense has given up to each position (QB, RB, WR, TE) per game, stat by stat. Pure: built from the rows
// that reader keeps, so no file is read twice and no new host is asked.
//
// Facts about games already played. Nothing here is a projection or a pick.

import type { Pos, SnapRow, StatRow } from "./nflverse-usage.ts";

/** One game of one player. Shares are 0 to 1 of his team's total in that game; null where the source has no figure. */
export type WeekUse = {
  w: number;
  opp: string;
  snap: number | null;
  tgt: number;
  tShare: number | null;
  car: number;
  cShare: number | null;
  air: number;
  aShare: number | null;
  rec: number;
  recYds: number;
  rushYds: number;
  td: number;
  att: number;
  passYds: number;
};

/** Season-to-date sums for one player, with his team's totals in the games he played (for shares). */
export type SeasonUse = {
  games: number;
  /** Average share of offensive snaps over his games with a snap record. */
  snap: number | null;
  tgt: number;
  car: number;
  air: number;
  teamTgt: number;
  teamCar: number;
  teamAir: number;
  rec: number;
  recYds: number;
  rushYds: number;
  td: number;
  att: number;
  passYds: number;
};

/**
 * A week packed as a tuple, so the stored copy stays small (some 250 players a season, six weeks each):
 * [week, opponent, snap share, targets, target share, carries, carry share, air yards, air-yard share, catches,
 * receiving yards, rushing yards, touchdowns, pass attempts, passing yards].
 */
export type WeekTuple = [number, string, number | null, number, number | null, number, number | null, number, number | null, number, number, number, number, number, number];

export const packWeek = (u: WeekUse): WeekTuple => [u.w, u.opp, u.snap, u.tgt, u.tShare, u.car, u.cShare, u.air, u.aShare, u.rec, u.recYds, u.rushYds, u.td, u.att, u.passYds];
export const unpackWeek = (t: WeekTuple): WeekUse => ({ w: t[0], opp: t[1], snap: t[2], tgt: t[3], tShare: t[4], car: t[5], cShare: t[6], air: t[7], aShare: t[8], rec: t[9], recYds: t[10], rushYds: t[11], td: t[12], att: t[13], passYds: t[14] });

export type PlayerUse = { id: string; name: string; team: string; pos: Pos; weeks: WeekTuple[]; season: SeasonUse };

/** Stats a defense gives up to a position, per game. */
export const DEF_STATS = ["rushYds", "recYds", "rec", "td", "passYds", "passTd"] as const;
export type DefStat = (typeof DEF_STATS)[number];
export type DefLine = Record<DefStat, number>;

/** One defense against one position: per game this season and over its last four games, rank (1 = gave up the most), and its ratio to the league's average per game. */
export type DefCell = {
  games: number;
  season: DefLine;
  last4: DefLine;
  rank: Partial<Record<DefStat, number>>;
  ratio: Partial<Record<DefStat, number>>;
};

export type DefenceTable = { throughWeek: number; teams: number; cells: Record<string, Partial<Record<Pos, DefCell>>> };

export type PropsUsage = { players: PlayerUse[]; defence: DefenceTable };

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const r1 = (x: number) => Math.round(x * 10) / 10;
const share = (own: number, team: number): number | null => (team > 0 ? r3(own / team) : null);

/** The four positions; anything else is null. Kept here so this file does not need the reader's helpers. */
function posOf(pos: string): Pos | null {
  const p = pos.toUpperCase();
  if (p === "QB" || p === "WR" || p === "TE") return p;
  if (p === "RB" || p === "HB" || p === "FB") return "RB";
  return null;
}

const normKey = (name: string) => name.toLowerCase().replace(/[.'’`,]/g, "").replace(/-/g, " ").replace(/\s+(jr|sr|ii|iii|iv|v)$/i, "").replace(/\s+/g, " ").trim();

/**
 * Each player's last six games and season to date, for players with at least three targets plus carries, or five
 * pass attempts, in one of their team's last three weeks (the props page lists no one else). Snap shares are joined by name, team and week, as
 * the usage summary does.
 */
export function playerUsage(stats: StatRow[], snaps: SnapRow[], throughWeek: number, keepWeeks = 6): PlayerUse[] {
  const team = new Map<string, { tgt: number; car: number; air: number }>();
  for (const r of stats) {
    if (r.week > throughWeek) continue;
    const k = `${r.team}|${r.week}`;
    const t = team.get(k) ?? { tgt: 0, car: 0, air: 0 };
    t.tgt += r.targets;
    t.car += r.carries;
    t.air += Math.max(0, r.airYards);
    team.set(k, t);
  }
  const snapAt = new Map<string, number>();
  for (const s of snaps) snapAt.set(`${normKey(s.name)}|${s.team}|${s.week}`, s.pct);
  const teamWeeks = new Map<string, number[]>();
  for (const k of team.keys()) {
    const [t, w] = k.split("|");
    teamWeeks.set(t, [...(teamWeeks.get(t) ?? []), Number(w)]);
  }
  const byId = new Map<string, StatRow[]>();
  for (const r of stats) {
    if (r.week > throughWeek || !posOf(r.pos)) continue;
    const list = byId.get(r.id);
    if (list) list.push(r);
    else byId.set(r.id, [r]);
  }
  const out: PlayerUse[] = [];
  for (const [id, rows] of byId) {
    rows.sort((a, b) => a.week - b.week);
    const last = rows[rows.length - 1];
    const recent = new Set((teamWeeks.get(last.team) ?? []).sort((a, b) => a - b).slice(-3));
    if (!rows.some((r) => r.team === last.team && recent.has(r.week) && (r.targets + r.carries >= 3 || r.passAtt >= 5))) continue;
    const weeks: WeekUse[] = rows.map((r) => {
      const t = team.get(`${r.team}|${r.week}`) ?? { tgt: 0, car: 0, air: 0 };
      const snap = snapAt.get(`${normKey(r.name)}|${r.team}|${r.week}`);
      return {
        w: r.week, opp: r.opp ?? "", snap: snap == null ? null : r3(snap), tgt: r.targets, tShare: share(r.targets, t.tgt), car: r.carries, cShare: share(r.carries, t.car),
        air: r.airYards, aShare: share(Math.max(0, r.airYards), t.air), rec: r.receptions, recYds: r.recYards, rushYds: r.rushYards, td: r.tds, att: r.passAtt, passYds: r.passYards,
      };
    });
    const season: SeasonUse = { games: rows.length, snap: null, tgt: 0, car: 0, air: 0, teamTgt: 0, teamCar: 0, teamAir: 0, rec: 0, recYds: 0, rushYds: 0, td: 0, att: 0, passYds: 0 };
    const snapsSeen: number[] = [];
    for (const [i, r] of rows.entries()) {
      const t = team.get(`${r.team}|${r.week}`) ?? { tgt: 0, car: 0, air: 0 };
      season.tgt += r.targets; season.car += r.carries; season.air += Math.max(0, r.airYards);
      season.teamTgt += t.tgt; season.teamCar += t.car; season.teamAir += t.air;
      season.rec += r.receptions; season.recYds += r.recYards; season.rushYds += r.rushYards; season.td += r.tds; season.att += r.passAtt; season.passYds += r.passYards;
      if (weeks[i].snap != null) snapsSeen.push(weeks[i].snap!);
    }
    season.snap = snapsSeen.length ? r3(snapsSeen.reduce((a, b) => a + b, 0) / snapsSeen.length) : null;
    out.push({ id, name: last.name, team: last.team, pos: posOf(last.pos)!, weeks: weeks.slice(-keepWeeks).map(packWeek), season });
  }
  return out.sort((a, b) => a.team.localeCompare(b.team) || a.name.localeCompare(b.name));
}

const zero = (): DefLine => ({ rushYds: 0, recYds: 0, rec: 0, td: 0, passYds: 0, passTd: 0 });

/**
 * What each defense gave up to each position per game, from the offense's rows (opponent_team is the defense). A
 * defense's games are the weeks any offense faced it, so a game where a position did nothing counts as zero. Rank 1 is
 * the defense that gave up the most of that stat per game this season; the ratio is its per-game figure over the
 * league's average per team-game.
 */
export function defenceTable(stats: StatRow[], throughWeek: number): DefenceTable {
  const games = new Map<string, Set<number>>();
  const given = new Map<string, DefLine>();
  for (const r of stats) {
    if (r.week > throughWeek || !r.opp) continue;
    const pos = posOf(r.pos);
    if (!pos) continue;
    (games.get(r.opp) ?? games.set(r.opp, new Set()).get(r.opp)!).add(r.week);
    const k = `${r.opp}|${pos}|${r.week}`;
    const line = given.get(k) ?? zero();
    line.rushYds += r.rushYards;
    line.recYds += r.recYards;
    line.rec += r.receptions;
    line.td += r.tds;
    line.passYds += r.passYards;
    line.passTd += r.passTds;
    given.set(k, line);
  }
  const POS: Pos[] = ["QB", "RB", "WR", "TE"];
  const cells: DefenceTable["cells"] = {};
  for (const [def, weekSet] of games) {
    const weeks = [...weekSet].sort((a, b) => a - b);
    const last4 = weeks.slice(-4);
    for (const pos of POS) {
      const sum = (ws: number[]) => {
        const s = zero();
        for (const w of ws) {
          const line = given.get(`${def}|${pos}|${w}`);
          if (line) for (const k of DEF_STATS) s[k] += line[k];
        }
        for (const k of DEF_STATS) s[k] = ws.length ? r1(s[k] / ws.length) : 0;
        return s;
      };
      cells[def] ??= {};
      cells[def][pos] = { games: weeks.length, season: sum(weeks), last4: sum(last4), rank: {}, ratio: {} };
    }
  }
  const teams = Object.keys(cells);
  for (const pos of POS) {
    for (const k of DEF_STATS) {
      const list = teams.map((t) => ({ t, c: cells[t][pos]! })).filter((x) => x.c.games > 0);
      // The league's average per team-game: every defense's games weighted equally.
      const totalGames = list.reduce((a, x) => a + x.c.games, 0);
      const league = totalGames ? list.reduce((a, x) => a + x.c.season[k] * x.c.games, 0) / totalGames : 0;
      list.sort((a, b) => b.c.season[k] - a.c.season[k] || a.t.localeCompare(b.t));
      list.forEach((x, i) => {
        x.c.rank[k] = i + 1;
        if (league > 0) x.c.ratio[k] = Math.round((x.c.season[k] / league) * 100) / 100;
      });
    }
  }
  return { throughWeek, teams: teams.length, cells };
}

/** Both, from the rows the usage reader keeps. */
export function propsUsage(stats: StatRow[], snaps: SnapRow[], throughWeek: number): PropsUsage {
  return { players: playerUsage(stats, snaps, throughWeek), defence: defenceTable(stats, throughWeek) };
}
