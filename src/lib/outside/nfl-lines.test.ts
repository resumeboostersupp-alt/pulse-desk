import { test } from "node:test";
import assert from "node:assert/strict";
import { buildNflRead, favouriteRate, findNflGame, nflTeamByName, parseGames } from "./nfl-lines.ts";
import nflLinesReader from "./nfl-lines.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv (2026-12-01): some columns
// dropped, nine finished games with a 5.5-point spread (one a tie), four with 6, and four of the coming weeks.
const CSV = `game_id,season,game_type,week,gameday,weekday,gametime,away_team,away_score,home_team,home_score,location,result,total,overtime,spread_line,total_line,away_moneyline,home_moneyline
2025_01_CIN_CLE,2025,REG,1,2025-09-07,Sunday,13:00,CIN,17,CLE,16,Home,-1,33,0,-5.5,47.5,-238,195
2025_02_LA_TEN,2025,REG,2,2025-09-14,Sunday,13:00,LA,33,TEN,19,Home,-14,52,0,-5.5,41.5,-250,205
2025_03_ATL_CAR,2025,REG,3,2025-09-21,Sunday,13:00,ATL,0,CAR,30,Home,30,30,0,-5.5,44.5,-225,185
2025_04_CAR_NE,2025,REG,4,2025-09-28,Sunday,13:00,CAR,13,NE,42,Home,29,55,0,5.5,42.5,215,-265
2025_06_CLE_PIT,2025,REG,6,2025-10-12,Sunday,13:00,CLE,9,PIT,23,Home,14,32,0,5.5,37.5,225,-278
2025_06_CHI_WAS,2025,REG,6,2025-10-13,Monday,20:15,CHI,25,WAS,24,Home,-1,49,0,5.5,49.5,210,-258
2025_07_PIT_CIN,2025,REG,7,2025-10-16,Thursday,20:15,PIT,31,CIN,33,Home,2,64,0,-5.5,45.5,-245,200
2025_08_NYJ_CIN,2025,REG,8,2025-10-26,Sunday,13:00,NYJ,39,CIN,38,Home,-1,77,0,5.5,43.5,210,-258
2025_01_ARI_NO,2025,REG,1,2025-09-07,Sunday,13:00,ARI,20,NO,13,Home,-7,33,0,-6,44.5,-270,220
2025_01_NYG_WAS,2025,REG,1,2025-09-07,Sunday,13:00,NYG,6,WAS,21,Home,15,27,0,6,45.5,240,-298
2025_02_CHI_DET,2025,REG,2,2025-09-14,Sunday,13:00,CHI,21,DET,52,Home,31,73,0,6,46.5,220,-270
2025_02_BUF_NYJ,2025,REG,2,2025-09-14,Sunday,13:00,BUF,30,NYJ,10,Home,-20,40,0,-6,47.5,-290,235
2002_10_ATL_PIT,2002,REG,10,2002-11-10,Sunday,13:00,ATL,34,PIT,34,Home,0,68,1,5.5,42.5,,
2026_13_KC_LA,2026,REG,13,2026-12-03,Thursday,20:15,KC,,LA,,Home,,,,-2.5,42.5,-128,108
2026_13_DET_ATL,2026,REG,13,2026-12-06,Sunday,13:00,DET,,ATL,,Home,,,,-5.5,54.5,-264,216
2026_14_TEN_DET,2026,REG,14,2026-12-13,Sunday,13:00,TEN,,DET,,Home,,,,12.5,54.5,585,-850
2026_15_DET_MIN,2026,REG,15,2026-12-20,Sunday,20:20,DET,,MIN,,Home,,,,,,,`;

const games = parseGames(CSV);
const NOW = Date.parse("2026-12-02T03:00:00Z");
// The shape bet-detail gives a Polymarket NFL moneyline: one outcome, the first-named team.
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "Lions vs. Falcons", category: "Sports", closesAt: "2026-12-06T18:00:00Z",
  rules: "In the upcoming NFL football game between Lions and Falcons, originally scheduled for Sunday, December 6, 2026 at 1:00 PM ET (as of creation of the first market related to the event): This market will resolve to \"Lions\" if Lions win the game. This market will resolve to \"Falcons\" if Falcons win the game. Overtime is included if played. If the game ends in a tie, this market will resolve 50-50.",
  outcomes: [{ label: "Lions", price: 0.695 }], ...over,
});

test("the games file parses, with kickoff in US Eastern time and empty fields as null", () => {
  assert.equal(games.length, 17);
  const g = games.find((x) => x.id === "2026_13_DET_ATL")!;
  assert.equal(g.day, "2026-12-06");
  assert.equal(new Date(g.kickoff).toISOString(), "2026-12-06T18:00:00.000Z");
  assert.equal(g.spread, -5.5);
  assert.equal(g.result, null);
  assert.equal(g.awayMl, -264);
  assert.equal(games.find((x) => x.id === "2026_15_DET_MIN")!.spread, null);
  assert.deepEqual(parseGames("not,a,games,file\n1,2,3,4"), []);
  assert.deepEqual(parseGames(""), []);
});

test("team names: nickname, city, full name and Kalshi's short forms; a shared city matches nothing", () => {
  assert.equal(nflTeamByName("Lions")?.abbr, "DET");
  assert.equal(nflTeamByName("Kansas City Chiefs")?.abbr, "KC");
  assert.equal(nflTeamByName("49ers")?.abbr, "SF");
  assert.equal(nflTeamByName("Los Angeles"), null);
  assert.equal(nflTeamByName("New York"), null);
  assert.equal(nflTeamByName("New York G")?.abbr, "NYG");
  assert.equal(nflTeamByName("Los Angeles R")?.abbr, "LA");
  assert.equal(nflTeamByName("Lion"), null);
  // "LA" is nflverse's code for the Rams, but a title's "LA" could be either Los Angeles team.
  assert.equal(nflTeamByName("LA"), null);
  assert.equal(nflTeamByName("LAC")?.abbr, "LAC");
});

test("the favourite's base rate counts a tie as half and widens the band only when short of games", () => {
  assert.deepEqual(favouriteRate(games, 5.5, 9), { lo: 5.5, hi: 5.5, games: 9, won: 4, tied: 1, from: 2002, to: 2025 });
  assert.deepEqual(favouriteRate(games, -5.5, 10), { lo: 5, hi: 6, games: 13, won: 8, tied: 1, from: 2002, to: 2025 });
  assert.equal(favouriteRate(games, 5.5, 100), null);
  assert.equal(favouriteRate(games, 0), null);
});

test("a Polymarket NFL moneyline finds its game and reads as context only", () => {
  const g = findNflGame(q(), games, NOW);
  assert.equal(g?.id, "2026_13_DET_ATL");
  const read = buildNflRead(q(), g!, games, NOW)!;
  assert.equal(read.id, "nflverse-line");
  assert.equal(read.chance, undefined);
  assert.equal(read.chanceFor, undefined);
  assert.match(read.value, /Detroit Lions favoured by 5\.5 points/);
  assert.match(read.detail, /base rate/);
  assert.match(read.detail, /Polymarket prices Lions at 69\.5¢/);
  assert.match(read.detail, /work out to Detroit Lions 7\d%/);
  assert.ok(read.url.startsWith("https://github.com/nflverse/"));
});

test("Kalshi's city titles match; a stated date must be the game's date", () => {
  const k = q({ venue: "kalshi", title: "Kansas City at Los Angeles R", rules: "If Kansas City wins the NFL game scheduled for Dec 3, 2026, the market resolves to Yes.", closesAt: "2026-12-17T00:00:00Z", outcomes: [{ label: "Kansas City", price: 0.55 }] });
  assert.equal(findNflGame(k, games, NOW)?.id, "2026_13_KC_LA");
  assert.equal(findNflGame({ ...k, rules: k.rules.replace("Dec 3", "Dec 10") }, games, NOW), null);
});

test("titles and rules that must not match", () => {
  for (const title of ["Lions vs. Falcons: Spread -5.5", "Lions vs. Falcons: O/U 54.5", "Lions vs. Falcons: 1H Moneyline", "Pro Football: 2027 Champion", "Will Jared Goff throw 2+ touchdowns vs. Falcons?"]) {
    assert.equal(findNflGame(q({ title }), games, NOW), null, title);
  }
  // A college game between same-named schools, a margin in the rules, a game already under way.
  assert.equal(findNflGame(q({ rules: "NCAA college football: Lions vs Falcons on December 6, 2026." }), games, NOW), null);
  assert.equal(findNflGame(q({ rules: q().rules + " Lions must win by more than 5.5 points." }), games, NOW), null);
  assert.equal(findNflGame(q(), games, Date.parse("2026-12-06T18:05:00Z")), null);
  // Los Angeles alone could be either team.
  assert.equal(findNflGame(q({ title: "Chiefs vs. Los Angeles", rules: "NFL game on December 3, 2026." }), games, NOW), null);
});

test("the reader stays silent off-topic and never throws", async () => {
  assert.deepEqual(await nflLinesReader(q({ category: "Politics" }), NOW), []);
  assert.deepEqual(await nflLinesReader(q({ title: "Lions vs. Falcons: Spread -5.5" }), NOW), []);
  assert.deepEqual(await nflLinesReader({ venue: "polymarket", title: "", category: "", closesAt: null, rules: "", outcomes: [] }, NOW), []);
});
