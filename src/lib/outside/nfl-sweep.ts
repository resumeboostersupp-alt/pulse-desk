// Free-data sweep, NFL tab (2026-12-06): ESPN's Total QBR per quarterback per game, from the nflverse release file
// espn_data/qbr_week_level.csv (github.com/nflverse/nflverse-data releases, no key; the site already reads snaps,
// player stats, Next Gen Stats, injuries and depth charts from nflverse). One CSV of every game since 2006, about
// 2.5 MB; only this season's regular-season rows are kept. Columns confirmed with one live request on 2026-12-05:
// season, season_type, game_id, game_week, team_abb, name_display, qbr_total, pts_added, qb_plays, epa_total,
// opp_abb, qualified, ... nflverse publishes under CC BY 4.0; QBR is ESPN's measure and is credited to ESPN.
// Facts about games already played; nothing here is a projection. Pure: no request here. Not used in any score.

import { parseCsv } from "./nflverse-usage.ts";
import { num } from "./feed-parse.ts";

export const QBR_URL = "https://github.com/nflverse/nflverse-data/releases/download/espn_data/qbr_week_level.csv";
export const QBR_PAGE = "https://github.com/nflverse/nflverse-data/releases/tag/espn_data";
export const QBR_CREDIT = "Total QBR is ESPN's measure; data via nflverse (CC BY 4.0).";

export type QbrGame = { name: string; team: string; opp: string; qbr: number; plays: number; epa: number | null; pointsAdded: number | null };
export type QbrSeason = { name: string; team: string; games: number; plays: number; qbr: number; epa: number | null };
export type QbrView = { season: number; week: number; latestWeek: QbrGame[]; season2date: QbrSeason[] };

/** The newest regular-season week's QBR per quarterback and each one's play-weighted season QBR (20+ plays a game counted). Pure. */
export function parseQbr(text: unknown, season?: number): QbrView | null {
  if (typeof text !== "string") return null;
  const rows = parseCsv(text);
  const head = rows.shift();
  if (!head) return null;
  const ix = (n: string) => head.indexOf(n);
  const need = ["season", "season_type", "game_week", "team_abb", "name_display", "qbr_total", "qb_plays", "opp_abb"];
  if (need.some((n) => ix(n) < 0)) return null;
  const games: Array<QbrGame & { season: number; week: number }> = [];
  for (const r of rows) {
    if (r[ix("season_type")] !== "Regular") continue;
    const s = num(r[ix("season")]);
    const w = num(r[ix("game_week")]);
    const q = num(r[ix("qbr_total")]);
    const p = num(r[ix("qb_plays")]);
    const name = (r[ix("name_display")] ?? "").trim();
    if (s == null || w == null || q == null || p == null || !name) continue;
    games.push({ season: s, week: w, name, team: r[ix("team_abb")] ?? "", opp: r[ix("opp_abb")] ?? "", qbr: q, plays: p, epa: ix("epa_total") >= 0 ? num(r[ix("epa_total")]) : null, pointsAdded: ix("pts_added") >= 0 ? num(r[ix("pts_added")]) : null });
  }
  if (!games.length) return null;
  const yr = season ?? Math.max(...games.map((g) => g.season));
  const mine = games.filter((g) => g.season === yr);
  if (!mine.length) return null;
  const week = Math.max(...mine.map((g) => g.week));
  const latestWeek = mine.filter((g) => g.week === week).map(({ season: _s, week: _w, ...g }) => g).sort((a, b) => b.qbr - a.qbr);
  const by = new Map<string, { name: string; team: string; games: number; plays: number; wsum: number; epa: number | null }>();
  for (const g of mine) {
    if (g.plays < 20) continue;
    const k = g.name;
    const cur = by.get(k) ?? { name: g.name, team: g.team, games: 0, plays: 0, wsum: 0, epa: 0 };
    cur.games++;
    cur.plays += g.plays;
    cur.wsum += g.qbr * g.plays;
    cur.epa = cur.epa != null && g.epa != null ? cur.epa + g.epa : null;
    if (g.week === week || !cur.team) cur.team = g.team;
    by.set(k, cur);
  }
  const season2date = [...by.values()]
    .filter((x) => x.games >= Math.min(4, Math.ceil(week / 3)))
    .map((x) => ({ name: x.name, team: x.team, games: x.games, plays: x.plays, qbr: Math.round((x.wsum / x.plays) * 10) / 10, epa: x.epa == null ? null : Math.round(x.epa * 10) / 10 }))
    .sort((a, b) => b.qbr - a.qbr);
  return { season: yr, week, latestWeek, season2date };
}
