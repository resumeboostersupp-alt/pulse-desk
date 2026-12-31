// card2 beside card7: one card a game over all kinds. Our own NBA cards name teams by nickname only ("Bulls at Celtics"), the
// bookmakers' lists in full; both must come to the same game for every team, or a game could show two cards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { teamsFor } from "../bet-media/teams.ts";
import { nickOf } from "../card7/bets.ts";
import { nickOf as nflNick } from "../card8/cards.ts";
import { mlbTeam, nickOf as mlbNick } from "../card10/bets.ts";
import { START } from "../card10/fit.ts";
import { MLB_KINDS, NFL_KINDS } from "../kpm157/kinds.ts";
import { TEAMS } from "../nfl-data.ts";
import { gameOfCard } from "./cards.ts";
import { lineGame } from "./games.ts";

const NBA_NAMES = ["Atlanta Hawks", "Boston Celtics", "Brooklyn Nets", "Charlotte Hornets", "Chicago Bulls", "Cleveland Cavaliers", "Dallas Mavericks", "Denver Nuggets", "Detroit Pistons", "Golden State Warriors", "Houston Rockets", "Indiana Pacers", "Los Angeles Clippers", "Los Angeles Lakers", "Memphis Grizzlies", "Miami Heat", "Milwaukee Bucks", "Minnesota Timberwolves", "New Orleans Pelicans", "New York Knicks", "Oklahoma City Thunder", "Orlando Magic", "Philadelphia 76ers", "Phoenix Suns", "Portland Trail Blazers", "Sacramento Kings", "San Antonio Spurs", "Toronto Raptors", "Utah Jazz", "Washington Wizards"];

test("every NBA team: our card's game and the bookmakers' game are the same one", () => {
  const start = "2027-01-13T00:10:00Z", bad: string[] = [];
  assert.equal(NBA_NAMES.length, 30);
  NBA_NAMES.forEach((home, i) => {
    const away = NBA_NAMES[(i + 7) % 30], abbr = (n: string) => teamsFor(n).filter((t) => t.league === "NBA")[0]?.abbr ?? "?";
    const line = lineGame({ league: "NBA", home, away, start });
    for (const kind of ["nba-winner", "nba-spread", "nba-total"] as const) {
      const card = gameOfCard({ kind, event: `${nickOf(abbr(away))} at ${nickOf(abbr(home))}`, startsAt: start });
      if (!line || card !== line) bad.push(`${away} at ${home}, ${kind}: ${card} against ${line}`);
    }
  });
  assert.deepEqual(bad, []);
});

const NFL_NAMES = "Arizona Cardinals,Atlanta Falcons,Baltimore Ravens,Buffalo Bills,Carolina Panthers,Chicago Bears,Cincinnati Bengals,Cleveland Browns,Dallas Cowboys,Denver Broncos,Detroit Lions,Green Bay Packers,Houston Texans,Indianapolis Colts,Jacksonville Jaguars,Kansas City Chiefs,Las Vegas Raiders,Los Angeles Chargers,Los Angeles Rams,Miami Dolphins,Minnesota Vikings,New England Patriots,New Orleans Saints,New York Giants,New York Jets,Philadelphia Eagles,Pittsburgh Steelers,San Francisco 49ers,Seattle Seahawks,Tampa Bay Buccaneers,Tennessee Titans,Washington Commanders".split(",");
test("every NFL team: a football card, once opened, comes to the bookmakers' game", () => {
  // The short names are nflverse's, which the football record uses (LA for the Rams).
  const start = "2027-01-10T18:00:00Z", bad: string[] = [], nicks = TEAMS.map((t) => nflNick(t.abbr));
  assert.deepEqual([NFL_NAMES.length, new Set(nicks).size, nicks.includes(null)], [32, 32, false]);
  NFL_NAMES.forEach((home, i) => {
    const away = NFL_NAMES[(i + 7) % 32], nick = (n: string) => nicks.find((k) => n.endsWith(` ${k}`)) ?? "?", line = lineGame({ league: "NFL", home, away, start });
    for (const { kind } of NFL_KINDS) { const card = gameOfCard({ kind, event: `${nick(away)} at ${nick(home)}`, startsAt: start }); if (!line || card !== line) bad.push(`${away} at ${home}, ${kind}: ${card} against ${line}`); }
  });
  assert.deepEqual(bad, []);
});

const MLB_NAMES = "Arizona Diamondbacks,Athletics,Atlanta Braves,Baltimore Orioles,Boston Red Sox,Chicago Cubs,Chicago White Sox,Cincinnati Reds,Cleveland Guardians,Colorado Rockies,Detroit Tigers,Houston Astros,Kansas City Royals,Los Angeles Angels,Los Angeles Dodgers,Miami Marlins,Milwaukee Brewers,Minnesota Twins,New York Mets,New York Yankees,Philadelphia Phillies,Pittsburgh Pirates,San Diego Padres,San Francisco Giants,Seattle Mariners,St. Louis Cardinals,Tampa Bay Rays,Texas Rangers,Toronto Blue Jays,Washington Nationals".split(",");
/** As Kalshi writes the city, where two teams share one. */
const MLB_CITY: Record<string, string> = { "Chicago Cubs": "Chicago C", "Chicago White Sox": "Chicago WS", "Los Angeles Angels": "Los Angeles A", "Los Angeles Dodgers": "Los Angeles D", "New York Mets": "New York M", "New York Yankees": "New York Y", Athletics: "A's" };
test("every MLB team, by nickname, by city and by both: one team, and a baseball card, once opened, comes to the bookmakers' game", () => {
  const start = "2027-06-12T23:10:00Z", bad: string[] = [], abbrs = MLB_NAMES.map((n) => mlbTeam(n));
  assert.deepEqual([new Set(abbrs).size, abbrs.includes(null), abbrs.filter((a) => !START.teams[a!])], [30, false, []]);
  MLB_NAMES.forEach((home, i) => {
    const nick = mlbNick(abbrs[i]!)!, city = MLB_CITY[home] ?? home.slice(0, home.length - nick.length - 1), k = (i + 7) % 30, away = MLB_NAMES[k];
    for (const name of [nick, city]) if (mlbTeam(name) !== abbrs[i]) bad.push(`${name}: ${mlbTeam(name)}, not ${abbrs[i]}`);
    const line = lineGame({ league: "MLB", home, away, start });
    // The second game of the same day comes to the same game: together they get one card at most.
    for (const { kind } of MLB_KINDS) for (const at of [start, "2027-06-12T17:05:00Z"]) { const card = gameOfCard({ kind, event: `${mlbNick(abbrs[k]!)} at ${nick}`, startsAt: at }); if (!line || card !== line) bad.push(`${away} at ${home}, ${kind}: ${card} against ${line}`); }
  });
  assert.deepEqual(bad, []);
});
