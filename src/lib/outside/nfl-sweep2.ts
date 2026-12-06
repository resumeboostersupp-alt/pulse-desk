// Free-data sweep 2 (2026-12-06), NFL tab. Pure parser, no request here.
//
// ESPN Football Power Index (site.web.api.espn.com/apis/fitt/v3/sports/football/nfl/powerindex, no key): each team's
// FPI (expected points margin against an average team), its offence, defence and special-teams parts, record, and
// ESPN's simulated chances to make the playoffs, win the division, reach each round and win the Super Bowl. Values
// are read by name from the reply's own column lists, not by position. Shape confirmed with one live request on
// 2026-12-05. An unofficial ESPN feed (the site already reads ESPN's scoreboard); FPI is ESPN's model, credited.
// Context only; not used in any score.

import { num } from "./feed-parse.ts";

export const FPI_URL = "https://site.web.api.espn.com/apis/fitt/v3/sports/football/nfl/powerindex?region=us&lang=en";
export const FPI_PAGE = "https://www.espn.com/nfl/fpi";
export const FPI_CREDIT = "Football Power Index and projections: ESPN.";

export type FpiTeam = {
  abbr: string;
  name: string;
  fpi: number | null;
  rank: number | null;
  off: number | null;
  def: number | null;
  st: number | null;
  w: number | null;
  l: number | null;
  t: number | null;
  projW: number | null;
  projL: number | null;
  /** Chances in percent. */
  playoffs: number | null;
  division: number | null;
  divRound: number | null;
  confGame: number | null;
  superBowl: number | null;
  champion: number | null;
};
export type FpiView = { season: number | null; updated: string | null; teams: FpiTeam[] };

/** Every team's FPI and projections, best FPI first. Null when no team parses. Pure. */
export function parseFpi(json: unknown): FpiView | null {
  const j = json as { categories?: unknown; teams?: unknown; lastUpdated?: unknown; currentSeason?: { year?: unknown } } | null;
  if (!j || !Array.isArray(j.categories) || !Array.isArray(j.teams)) return null;
  const cols = new Map<string, string[]>();
  for (const c of j.categories as Array<{ name?: unknown; names?: unknown }>) if (typeof c.name === "string" && Array.isArray(c.names)) cols.set(c.name, c.names as string[]);
  const teams: FpiTeam[] = [];
  for (const t of j.teams as Array<{ team?: Record<string, unknown>; categories?: Array<{ name?: unknown; values?: unknown }> }>) {
    const get = (cat: string, name: string) => {
      const i = cols.get(cat)?.indexOf(name) ?? -1;
      const vals = t.categories?.find((c) => c.name === cat)?.values;
      return i >= 0 && Array.isArray(vals) ? num(vals[i]) : null;
    };
    const abbr = typeof t.team?.abbreviation === "string" ? t.team.abbreviation : null;
    if (!abbr) continue;
    const r1 = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);
    teams.push({
      abbr,
      name: String(t.team?.displayName ?? abbr),
      fpi: get("fpi", "fpi"),
      rank: get("fpi", "fpirank"),
      off: get("fpi", "epaoffense"),
      def: get("fpi", "epadefense"),
      st: get("fpi", "epaspecialteams"),
      w: get("fpi", "numwins"),
      l: get("fpi", "numlosses"),
      t: get("fpi", "numties"),
      projW: r1(get("projections", "projectedw")),
      projL: r1(get("projections", "projectedl")),
      playoffs: r1(get("projections", "probmakeplayoffs")),
      division: r1(get("projections", "probwindiv")),
      divRound: r1(get("projections", "probmakedivplayoffs")),
      confGame: r1(get("projections", "probmakeconfchamp")),
      superBowl: r1(get("projections", "probmaketitlegame")),
      champion: r1(get("projections", "probwintitle")),
    });
  }
  if (!teams.length) return null;
  teams.sort((a, b) => (b.fpi ?? -99) - (a.fpi ?? -99));
  return { season: num(j.currentSeason?.year), updated: typeof j.lastUpdated === "string" ? j.lastUpdated : null, teams };
}
