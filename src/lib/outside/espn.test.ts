import { test } from "node:test";
import assert from "node:assert/strict";
import {
  americanToChance, compact, fairPair, findGame, findGameByTitle, titleSides, gameDateInText, leagueOf, looksLikeGame, namesTeam, outcomeTeam,
  parseCoreOdds, parsePredictor, parseScoreboard, rulesAreGameWinner, startsNearClose, teamForLabel, type Game,
} from "./espn.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from site.api.espn.com .../football/nfl/scoreboard?dates=20261206 (2026-12-01).
const SCOREBOARD = `{"events": [{"id": "401873098", "date": "2026-12-06T18:00Z", "status": {"type": {"state": "pre"}}, "links": [{"href": "https://www.espn.com/nfl/game/_/gameId/401873098/lions-falcons"}], "competitions": [{"competitors": [{"homeAway": "home", "team": {"id": "1", "displayName": "Atlanta Falcons", "location": "Atlanta", "name": "Falcons", "abbreviation": "ATL", "shortDisplayName": "Falcons"}}, {"homeAway": "away", "team": {"id": "8", "displayName": "Detroit Lions", "location": "Detroit", "name": "Lions", "abbreviation": "DET", "shortDisplayName": "Lions"}}], "odds": [{"provider": {"name": "DraftKings"}, "moneyline": {"home": {"close": {"odds": "+216"}, "open": {"odds": "+154"}}, "away": {"close": {"odds": "-264"}, "open": {"odds": "-185"}}}}]}]},
{"id": "401873200", "date": "2026-12-06T21:25Z", "status": {"type": {"state": "pre"}}, "competitions": [{"competitors": [{"homeAway": "home", "team": {"id": "24", "displayName": "Los Angeles Chargers", "location": "Los Angeles", "name": "Chargers", "abbreviation": "LAC", "shortDisplayName": "Chargers"}}, {"homeAway": "away", "team": {"id": "14", "displayName": "Los Angeles Rams", "location": "Los Angeles", "name": "Rams", "abbreviation": "LAR", "shortDisplayName": "Rams"}}]}]}]}`;

// Trimmed from sports.core.api.espn.com .../events/401873098/competitions/401873098/predictor.
const PREDICTOR = `{"lastModified": "2026-12-01T10:00Z", "homeTeam": {"team": {"$ref": "http://sports.core.api.espn.com/v2/sports/football/leagues/nfl/seasons/2026/teams/1?lang=en&region=us"}, "statistics": [{"name": "gameProjection", "value": 19.231}, {"name": "teamChanceTie", "value": 0.154}]}, "awayTeam": {"team": {"$ref": "http://sports.core.api.espn.com/v2/sports/football/leagues/nfl/seasons/2026/teams/8?lang=en&region=us"}, "statistics": [{"name": "gameProjection", "value": 80.61399999999999}, {"name": "teamChanceTie", "value": 0.154}]}}`;

// Trimmed from the same game's .../odds.
const ODDS = `{"items": [{"provider": {"name": "DraftKings", "priority": 1}, "homeTeamOdds": {"moneyLine": 216, "open": {"moneyLine": {"american": "+154"}}, "current": {"moneyLine": {"american": "+216"}}}, "awayTeamOdds": {"moneyLine": -264, "open": {"moneyLine": {"american": "-185"}}, "current": {"moneyLine": {"american": "-264"}}}}]}`;

const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({
  venue: "kalshi", title: "Detroit at Atlanta", category: "Sports", closesAt: "2026-12-20T00:00:00Z",
  rules: "If the Detroit Lions win the Detroit at Atlanta professional football game originally scheduled for Dec 6, 2026, then the market resolves to Yes.",
  outcomes: [{ label: "Detroit", price: 0.76 }, { label: "Atlanta", price: 0.25 }], ...over,
});

const games = parseScoreboard(JSON.parse(SCOREBOARD));
const lions = games[0] as Game;

test("American odds turn into chances and pairs sum to one", () => {
  assert.equal(americanToChance("+100"), 0.5);
  assert.equal(americanToChance("EVEN"), 0.5);
  assert.ok(Math.abs((americanToChance("-200") ?? 0) - 2 / 3) < 1e-9);
  assert.ok(Math.abs((americanToChance(150) ?? 0) - 0.4) < 1e-9);
  assert.equal(americanToChance("-50"), null);
  assert.equal(americanToChance(null), null);
  const pair = fairPair("+216", "-264");
  assert.ok(pair);
  assert.ok(Math.abs(pair[0] + pair[1] - 1) < 1e-9);
  assert.ok(pair[0] > 0.30 && pair[0] < 0.31);
});

test("scoreboard parses teams, link and moneyline", () => {
  assert.equal(games.length, 2);
  assert.equal(lions.home.displayName, "Atlanta Falcons");
  assert.equal(lions.away.abbreviation, "DET");
  assert.equal(lions.ml.home, "+216");
  assert.equal(lions.ml.awayOpen, "-185");
  assert.match(lions.link ?? "", /^https:\/\/www\.espn\.com\/nfl\/game/);
  assert.deepEqual(parseScoreboard({ nope: 1 }), []);
});

test("a game is found only when both teams are named in full", () => {
  assert.equal(findGame(games, "the Detroit Lions play the Atlanta Falcons on Sunday")?.id, "401873098");
  assert.equal(findGame(games, q({}).title + "\n" + q({}).rules), null);
  assert.equal(findGame(games, "Detroit at Atlanta"), null);
  assert.equal(findGame(games, "Lions vs. Falcons"), null);
  assert.equal(findGame(games, "Will the Detroit Lions win on Sunday?"), null);
  assert.ok(namesTeam("the Los Angeles Rams play", games[1].away));
  assert.ok(!namesTeam("the Rams play", games[1].away));
});

test("a title's two sides find a game only when each side is one team on the board", () => {
  assert.deepEqual(titleSides("Detroit at Atlanta"), ["Detroit", "Atlanta"]);
  assert.deepEqual(titleSides("Lions vs. Falcons?"), ["Lions", "Falcons"]);
  assert.equal(titleSides("Who will win the NFC?"), null);
  assert.equal(findGameByTitle(games, "Detroit at Atlanta")?.id, "401873098");
  assert.equal(findGameByTitle(games, "Lions vs. Falcons")?.id, "401873098");
  assert.equal(findGameByTitle(games, "Rams vs. Chargers")?.id, "401873200");
  // "Los Angeles" is two teams; "Detroit at Los Angeles" is not a game on this board.
  assert.equal(findGameByTitle(games, "Los Angeles vs. Los Angeles"), null);
  assert.equal(findGameByTitle(games, "Detroit at Los Angeles"), null);
  assert.equal(findGameByTitle(games, "Detroit at Chicago"), null);
});

test("outcome labels map to exactly one team", () => {
  assert.equal(teamForLabel("Detroit", lions)?.id, "8");
  assert.equal(teamForLabel("Falcons", lions)?.id, "1");
  assert.equal(teamForLabel("Atlanta Falcons", lions)?.id, "1");
  assert.equal(teamForLabel("Yes", lions), null);
  assert.equal(teamForLabel("Tie", lions), null);
  // Both Los Angeles teams: the city alone could be either, the Kalshi short form is not.
  assert.equal(teamForLabel("Los Angeles", games[1]), null);
  assert.equal(teamForLabel("Los Angeles R", games[1])?.id, "14");
  assert.deepEqual(outcomeTeam(q({}).outcomes, lions), { label: "Detroit", side: "away" });
  assert.equal(outcomeTeam([{ label: "Yes" }, { label: "No" }], lions), null);
});

test("predictor and core odds parse, and a team mix-up is refused", () => {
  const model = parsePredictor(JSON.parse(PREDICTOR), lions);
  assert.ok(model);
  assert.ok(Math.abs(model.away - 0.80614) < 1e-9);
  assert.ok(Math.abs(model.home - 0.19231) < 1e-9);
  assert.equal(model.asOf, "2026-12-01T10:00:00.000Z");
  const swapped: Game = { ...lions, home: lions.away, away: lions.home };
  assert.equal(parsePredictor(JSON.parse(PREDICTOR), swapped), null);
  const odds = parseCoreOdds(JSON.parse(ODDS));
  assert.deepEqual(odds, { home: "+216", away: "-264", homeOpen: "+154", awayOpen: "-185", provider: "DraftKings" });
  assert.equal(parseCoreOdds({ items: [] }), null);
});

test("league, game shape and date are read strictly", () => {
  assert.equal(leagueOf(q({}))?.key, "nfl");
  assert.equal(leagueOf(q({ rules: "NBA regular season game", title: "Celtics vs Knicks" }))?.key, "nba");
  assert.equal(leagueOf(q({ rules: "WNBA game", title: "Liberty vs Aces" }))?.key, "wnba");
  assert.equal(leagueOf(q({ rules: "an NFL game and an NBA game", title: "Parlay" })), null);
  assert.equal(leagueOf(q({ rules: "", title: "Detroit at Atlanta" })), null);
  assert.ok(looksLikeGame("Detroit at Atlanta"));
  assert.ok(looksLikeGame("Lions vs. Falcons"));
  assert.ok(!looksLikeGame("Detroit at Atlanta: total points"));
  assert.ok(!looksLikeGame("Lions vs. Falcons spread"));
  assert.ok(!looksLikeGame("Who will win the Super Bowl?"));
  assert.equal(gameDateInText(q({}).rules, "2026-12-20"), "2026-12-06");
  assert.equal(gameDateInText("scheduled for January 3", "2026-12-20"), "2027-01-03");
  assert.equal(gameDateInText("the team decided 5 times", "2026-12-20"), null);
  assert.equal(compact("2026-12-06", -1), "20261205");
  assert.equal(compact("2026-12-31", 1), "20270101");
});

test("review: titles about something other than who wins are refused", () => {
  for (const t of ["Will the Knicks vs Bulls game go to overtime?", "Lions vs. Falcons: will Goff throw 2+ TDs?", "Will the Lions at Falcons game end in a tie?", "Lions vs. Falcons: who leads at halftime?", "Will the Lions cover against the Falcons?"]) {
    assert.ok(!looksLikeGame(t), t);
  }
  assert.ok(looksLikeGame("Will the Detroit Lions beat the Atlanta Falcons?"));
});

// Audit 2026-12-02 (live Polymarket sample): a part-game or margin question must never get the full-game chance.
test("audit: Polymarket part-game markets and award fields are not a game winner", () => {
  for (const t of [
    "Pacers vs. Cavaliers: 1H Moneyline",
    "Chiefs vs. Rams: 1Q Moneyline",
    "Chiefs vs. Rams: 2Q Moneyline",
    "Chiefs vs. Rams: 2H Moneyline",
    "Pacers vs. Cavaliers: Race to 10",
    "Ohio State Buckeyes vs. Michigan Wolverines: 1H Moneyline",
    "Dallas at Seattle: Regulation Winner",
    "NHL Vezina Trophy Winner",
    "Pro Football: 2026-27 AP Offensive Rookie of the Year Winner",
  ]) {
    assert.ok(!looksLikeGame(t), t);
  }
  for (const t of ["Pacers vs. Cavaliers", "Chiefs vs. Rams", "76ers vs. Knicks", "Detroit at Atlanta", "Will the Detroit Lions beat the Atlanta Falcons?"]) {
    assert.ok(looksLikeGame(t), t);
  }
});

test("audit: rules that settle on a margin, a total or part of the game are not a game winner", () => {
  // Real Polymarket rules (2026-12-01) and Kalshi-style spread wording.
  assert.ok(rulesAreGameWinner('In the upcoming NBA game between Pacers and Cavaliers, originally scheduled for Tuesday, December 1, 2026 at 7:00 PM ET: If the Pacers win, the market will resolve to "Pacers".'));
  assert.ok(rulesAreGameWinner(q({}).rules));
  assert.ok(rulesAreGameWinner("If Dallas wins the Dallas at Seattle professional hockey game, including overtime and shootout, then the market resolves to Yes."));
  for (const rules of [
    'This market will resolve to "Cavaliers" if the Cavaliers win the game by 6 or more points.',
    'This market will resolve to "Pacers" if the Pacers are winning at halftime.',
    "If Detroit wins the Detroit at Atlanta professional football game by more than 3.5 points, then the market resolves to Yes.",
    "If Detroit and Atlanta score more than 45.5 points combined, then the market resolves to Yes.",
    "If Dallas wins in regulation time, then the market resolves to Yes.",
    "This market will resolve to the team that leads after the first quarter.",
  ]) {
    assert.ok(!rulesAreGameWinner(rules), rules);
  }
});

test("audit: a Kalshi sub-title in brackets still finds the game", () => {
  assert.deepEqual(titleSides("Detroit at Atlanta (DET at ATL (Dec 6))"), ["Detroit", "Atlanta"]);
  assert.equal(findGameByTitle(games, "Detroit at Atlanta (DET at ATL (Dec 6))")?.id, "401873098");
  assert.equal(gameDateInText("Detroit at Atlanta (DET at ATL (Dec 6))", "2026-12-20"), "2026-12-06");
});

test("audit: with no stated date, only a game starting near the close is accepted (teams meeting twice)", () => {
  // Dallas at Seattle on Dec 1 (02:40Z Dec 2) and again on Dec 3 (03:00Z Dec 4).
  const first = { ...lions, date: "2026-12-02T02:40Z" };
  const second = { ...lions, date: "2026-12-04T03:00Z" };
  assert.ok(startsNearClose(first, "2026-12-02T02:40:00Z"));
  assert.ok(!startsNearClose(first, "2026-12-04T03:00:00Z"));
  assert.ok(startsNearClose(second, "2026-12-04T03:00:00Z"));
  // A Kalshi question closing two weeks after the game must state its date.
  assert.ok(!startsNearClose(second, "2026-12-18T00:00:00Z"));
  assert.ok(!startsNearClose(second, null));
});
