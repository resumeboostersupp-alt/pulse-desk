// card2 beside card7: one card a game over all kinds. Our own NBA cards name teams by nickname only ("Bulls at Celtics"), the
// bookmakers' lists in full; both must come to the same game for every team, or a game could show two cards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { teamsFor } from "../bet-media/teams.ts";
import { nickOf } from "../card7/bets.ts";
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
