// DRatings (dratings.com, no key) for MLB: its own model's win chance for every upcoming game, in the same page
// format as its NBA page (parsed in basketball-model.ts). At most two requests per question. In the off-season the
// page lists no games and this reader says nothing.
//
// Checked 2026-12-01: FanGraphs and Baseball-Reference both answered a plain request, but neither publishes a
// per-game win chance in a page a script can read (FanGraphs' playoff odds are a whole-season figure drawn in the
// browser), so DRatings is used. ESPN's reader (espn.ts) covers ESPN's own MLB figures. This is a rating model, not
// a market, so no chance is set: the figures are context.
import type { OutsideQuestion, OutsideReader } from "./types.ts";
import { leagueOf, looksLikeGame, rulesAreGameWinner, titleSides } from "./espn.ts";
import { buildTeamModelRead, findTeamGame, leagueTeam, loadDRatingsDay, questionDay, type LeagueTeam } from "./basketball-model.ts";

export const MLB_TEAMS: LeagueTeam[] = [
  ["ARI", "Arizona", "Diamondbacks"], ["ATH", "Athletics", "Athletics"], ["ATL", "Atlanta", "Braves"], ["BAL", "Baltimore", "Orioles"],
  ["BOS", "Boston", "Red Sox"], ["CHC", "Chicago", "Cubs"], ["CWS", "Chicago", "White Sox"], ["CIN", "Cincinnati", "Reds"],
  ["CLE", "Cleveland", "Guardians"], ["COL", "Colorado", "Rockies"], ["DET", "Detroit", "Tigers"], ["HOU", "Houston", "Astros"],
  ["KC", "Kansas City", "Royals"], ["LAA", "Los Angeles", "Angels"], ["LAD", "Los Angeles", "Dodgers"], ["MIA", "Miami", "Marlins"],
  ["MIL", "Milwaukee", "Brewers"], ["MIN", "Minnesota", "Twins"], ["NYM", "New York", "Mets"], ["NYY", "New York", "Yankees"],
  ["PHI", "Philadelphia", "Phillies"], ["PIT", "Pittsburgh", "Pirates"], ["SD", "San Diego", "Padres"], ["SF", "San Francisco", "Giants"],
  ["SEA", "Seattle", "Mariners"], ["STL", "St. Louis", "Cardinals"], ["TB", "Tampa Bay", "Rays"], ["TEX", "Texas", "Rangers"],
  ["TOR", "Toronto", "Blue Jays"], ["WSH", "Washington", "Nationals"],
].map(([abbr, place, nick]) => ({
  abbr,
  // The Athletics have no city in their name for now; "Athletics" is both, and "A's" and the old "Oakland Athletics" are kept.
  place: abbr === "ATH" ? "Athletics" : place,
  nick,
  aka: abbr === "ATH" ? ["Athletics", "Oakland Athletics", "Las Vegas Athletics", "Sacramento Athletics", "As"] : abbr === "LAA" ? ["Los Angeles Angels of Anaheim", "Anaheim Angels"] : undefined,
}));

const NOT_MLB = /\b(NCAA|college|spring training|exhibition|all-star|home run derby|world baseball classic|WBC|KBO|NPB|minor league|triple-a)\b/i;

/** Whether a question is, on its words alone, about who wins one MLB game. */
export function isMlbGame(q: OutsideQuestion): boolean {
  const text = `${q.title ?? ""}\n${q.rules ?? ""}`;
  return /sport|baseball|mlb/i.test(q.category ?? "") && leagueOf(q)?.key === "mlb" && !NOT_MLB.test(text) && looksLikeGame(q.title ?? "") && !!titleSides(q.title ?? "") && rulesAreGameWinner(q.rules ?? "");
}

export const baseballModelReader: OutsideReader = async (question, now) => {
  try {
    if (!isMlbGame(question)) return [];
    const sides = titleSides(question.title ?? "") as [string, string];
    if (!leagueTeam(sides[0], MLB_TEAMS) || !leagueTeam(sides[1], MLB_TEAMS)) return [];
    const { day, stated } = questionDay(question, now);
    const got = await loadDRatingsDay("mlb-baseball-predictions", day, now);
    if (!got) return [];
    const m = findTeamGame(question, got.page, MLB_TEAMS, now, stated);
    if (!m) return [];
    const read = buildTeamModelRead({ q: question, m, teams: MLB_TEAMS, id: "dratings-mlb", source: "DRatings (MLB model)", league: "MLB", now });
    return read ? [{ ...read, detail: `${read.detail} A baseball game turns a great deal on the starting pitchers; a late change of starter may not be in the figure.` }] : [];
  } catch {
    return [];
  }
};

export default baseballModelReader;
