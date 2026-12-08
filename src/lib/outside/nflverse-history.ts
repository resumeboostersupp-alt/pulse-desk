// Every team's usage game by game, reduced from the two nflverse files the player-usage reader already streams
// (snap_counts and stats_player_week; nflverse-usage.ts). The injury section (nfl-injury.ts) reads it to find the games
// a starter missed and what his teammates' shares were in them. Pure, and built from rows already read, so no file is
// read twice and no new host is asked.
//
// Facts about games already played: no projection here.
import type { Pos, SnapRow, StatRow } from "./nflverse-usage.ts";

/** One player's line in one team game: [offensive snap share 0..1, or null when the snap file has no row for him; targets; carries]. */
export type GameLine = [number | null, number, number];

/**
 * One team game. `s`: whether the snap file covers this team's game (it can trail the statistics file by a few days);
 * `tgt` and `car`: the team's targets and carries (QB, RB, WR and TE rows of the statistics file); `p`: by player key.
 */
export type TeamWeek = { w: number; s: boolean; tgt: number; car: number; p: Record<string, GameLine> };

export type HistPlayer = { name: string; pos: Pos };
export type TeamHistory = { weeks: TeamWeek[]; players: Record<string, HistPlayer> };

/** A lineman or defender: mean of his larger snap share (offense or defense) over games he took a snap in. */
export type OtherPlayer = { name: string; pos: string; g: number; share: number };
/** A non-skill snap row (linemen, defenders): the larger of his offense and defense share that game. */
export type OtherSnap = { name: string; pos: string; team: string; week: number; pct: number };

export type UsageHistory = {
  season: number;
  /** The latest week of the statistics file, and of the snap file. */
  throughWeek: number;
  snapWeek: number | null;
  teams: Record<string, TeamHistory>;
  /** Team -> name key -> season figures, for linemen and defenders (context lines only). */
  others: Record<string, Record<string, OtherPlayer>>;
};

/** The same rule as nflverse-usage.ts normName and nfl-role-news.ts nameKey: "Marvin Mims Jr." and "Marvin Mims" are one player. */
export const histKey = (name: string | null | undefined) =>
  String(name ?? "").toLowerCase().replace(/[.'’`,]/g, "").replace(/-/g, " ").replace(/\s+(jr|sr|ii|iii|iv|v)$/i, "").replace(/\s+/g, " ").trim();

const skill = (pos: string): Pos | null => {
  const p = pos.toUpperCase();
  if (p === "QB" || p === "WR" || p === "TE") return p;
  if (p === "RB" || p === "HB" || p === "FB") return "RB";
  return null;
};
const r3 = (x: number) => Math.round(x * 1000) / 1000;

/**
 * The per-team table. A player's key is the league's id (gsis, as the injury report and depth chart use) from the
 * statistics file; a snap row is joined to it by name and team (the two files share no id). A snap row with no
 * statistics row for that name and team all season keeps the key "n:<name>".
 */
export function historyOf(season: number, snaps: SnapRow[], stats: StatRow[], others: OtherSnap[] = []): UsageHistory | null {
  if (!stats.length && !snaps.length) return null;
  const teams: Record<string, TeamHistory> = {};
  const weekOf = (team: string, w: number): TeamWeek => {
    const t = (teams[team] ??= { weeks: [], players: {} });
    let tw = t.weeks.find((x) => x.w === w);
    if (!tw) t.weeks.push((tw = { w, s: false, tgt: 0, car: 0, p: {} }));
    return tw;
  };
  const idOf = new Map<string, string>();
  for (const r of stats) {
    const pos = skill(r.pos);
    if (!pos || !r.team) continue;
    idOf.set(`${histKey(r.name)}|${r.team}`, r.id);
    const tw = weekOf(r.team, r.week);
    tw.tgt += r.targets;
    tw.car += r.carries;
    tw.p[r.id] = [tw.p[r.id]?.[0] ?? null, (tw.p[r.id]?.[1] ?? 0) + r.targets, (tw.p[r.id]?.[2] ?? 0) + r.carries];
    teams[r.team].players[r.id] = { name: r.name, pos };
  }
  for (const r of snaps) {
    const pos = skill(r.pos);
    if (!pos || !r.team) continue;
    const key = idOf.get(`${histKey(r.name)}|${r.team}`) ?? `n:${histKey(r.name)}`;
    const tw = weekOf(r.team, r.week);
    tw.s = true;
    const line = tw.p[key] ?? [null, 0, 0];
    line[0] = r3(r.pct);
    tw.p[key] = line;
    teams[r.team].players[key] ??= { name: r.name, pos };
  }
  for (const t of Object.values(teams)) t.weeks.sort((a, b) => a.w - b.w);
  const sums = new Map<string, { name: string; pos: string; g: number; sum: number }>();
  for (const r of others) {
    if (!r.team || !(r.pct > 0)) continue;
    const k = `${r.team}|${histKey(r.name)}`;
    const s = sums.get(k) ?? { name: r.name, pos: r.pos, g: 0, sum: 0 };
    s.g += 1;
    s.sum += r.pct;
    sums.set(k, s);
  }
  const otherOut: UsageHistory["others"] = {};
  for (const [k, s] of sums) {
    const [team, key] = [k.slice(0, k.indexOf("|")), k.slice(k.indexOf("|") + 1)];
    (otherOut[team] ??= {})[key] = { name: s.name, pos: s.pos, g: s.g, share: r3(s.sum / s.g) };
  }
  return {
    season,
    throughWeek: stats.length ? Math.max(...stats.map((r) => r.week)) : Math.max(...snaps.map((r) => r.week)),
    snapWeek: snaps.length ? Math.max(...snaps.map((r) => r.week)) : null,
    teams,
    others: otherOut,
  };
}
