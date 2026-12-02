import { test } from "node:test";
import assert from "node:assert/strict";
import { buildHockeyRead, findNhlGame, outcomeSides, parseMoneyPuck, parseSchedule, teamByName, teamForms, type NhlGame } from "./hockey-model.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from https://api-web.nhle.com/v1/schedule/2026-12-02 (2026-12-01): four games over two days.
const SCHEDULE = `{"gameWeek": [{"date": "2026-12-02", "games": [{"id": 2026020445, "gameType": 2, "startTimeUTC": "2026-12-03T00:30:00Z", "gameState": "FUT", "awayTeam": {"abbrev": "TBL", "placeName": {"default": "Tampa Bay"}, "commonName": {"default": "Lightning"}}, "homeTeam": {"abbrev": "MTL", "placeName": {"default": "Montréal"}, "commonName": {"default": "Canadiens"}}}, {"id": 2026020446, "gameType": 2, "startTimeUTC": "2026-12-03T01:00:00Z", "gameState": "FUT", "awayTeam": {"abbrev": "PIT", "placeName": {"default": "Pittsburgh"}, "commonName": {"default": "Penguins"}}, "homeTeam": {"abbrev": "STL", "placeName": {"default": "St. Louis"}, "commonName": {"default": "Blues"}}}]}, {"date": "2026-12-03", "games": [{"id": 2026020451, "gameType": 2, "startTimeUTC": "2026-12-04T00:00:00Z", "gameState": "FUT", "awayTeam": {"abbrev": "SJS", "placeName": {"default": "San Jose"}, "commonName": {"default": "Sharks"}}, "homeTeam": {"abbrev": "NYR", "placeName": {"default": "New York"}, "commonName": {"default": "Rangers"}}}, {"id": 2026020452, "gameType": 2, "startTimeUTC": "2026-12-04T00:30:00Z", "gameState": "FUT", "awayTeam": {"abbrev": "NYI", "placeName": {"default": "New York"}, "commonName": {"default": "Islanders"}}, "homeTeam": {"abbrev": "PHI", "placeName": {"default": "Philadelphia", "fr": "Philadelphie"}, "commonName": {"default": "Flyers"}}}]}]}`;

// https://moneypuck.com/moneypuck/predictions/2026020451.csv (2026-12-01), whole file.
const CSV = `gameID,homeTeamCode,roadTeamCode,preGameHomeTeamWinInRegScore,preGameHomeTeamWinInOTScore,preGameHomeTeamWinOverallScore,preGameAwayTeamWinInRegScore,preGameAwayTeamWinInOTScore,preGameAwayTeamWinOverallScore,preGameMoneyPuckHomeWinPrediction,preGameBettingOddsHomeWinPrediction
2026020451,NYR,SJS,0.65507051557141871,0.099539044038961938,0.75460955961038068,0.14585139635065739,0.099539044038961938,0.24539044038961932,0.75460955961038068,0
`;

const games = parseSchedule(JSON.parse(SCHEDULE));
const NOW = Date.parse("2026-12-02T12:00:00Z");
// The shape bet-detail gives a Polymarket NHL moneyline: one outcome, the first-named team.
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "Sharks vs. Rangers", category: "Sports", closesAt: "2026-12-04T00:00:00Z",
  rules: "In the upcoming NHL game between Sharks and Rangers, originally scheduled for Thursday, December 3, 2026 at 7:00 PM ET (as of creation of the first market related to the event):\nIf the Sharks win, the market will resolve to \"Sharks\".\nIf the Rangers win, the market will resolve to \"Rangers\".\nThe result will be determined based on the final score including any overtime periods and shootouts.",
  outcomes: [{ label: "Sharks", price: 0.3 }], ...over,
});

test("schedule parses with each game's Eastern day", () => {
  assert.equal(games.length, 4);
  assert.deepEqual(games[0].home, { abbrev: "MTL", place: "Montréal", common: "Canadiens" });
  assert.equal(games[2].day, "2026-12-03");
  assert.deepEqual(parseSchedule({}), []);
  assert.deepEqual(parseSchedule(null), []);
});

test("team names are matched strictly: a shared city matches nothing", () => {
  const teams = games.flatMap((g) => [g.home, g.away]);
  assert.equal(teamByName("Rangers", teams)?.abbrev, "NYR");
  assert.equal(teamByName("San Jose Sharks", teams)?.abbrev, "SJS");
  assert.equal(teamByName("Montreal", teams)?.abbrev, "MTL");
  assert.equal(teamByName("St Louis", teams)?.abbrev, "STL");
  assert.equal(teamByName("New York", teams), null);
  assert.equal(teamByName("New York R", teams)?.abbrev, "NYR");
  assert.equal(teamByName("Ranger", teams), null);
  assert.ok(teamForms(games[2].home).includes("new york rangers"));
});

test("MoneyPuck's file parses and must add up", () => {
  const p = parseMoneyPuck(CSV);
  assert.ok(p);
  assert.equal(p.gameId, "2026020451");
  assert.equal(p.home, "NYR");
  assert.ok(Math.abs(p.homeAll - 0.7546) < 1e-4);
  assert.equal(p.bookHome, null);
  assert.equal(parseMoneyPuck("<html>Not found</html>"), null);
  assert.equal(parseMoneyPuck(CSV.replace("0.65507051557141871", "0.95")), null);
  assert.equal(parseMoneyPuck(""), null);
});

test("a Polymarket NHL moneyline finds its game and reads as context only", () => {
  const g = findNhlGame(q(), games, NOW) as NhlGame;
  assert.equal(g?.id, "2026020451");
  assert.deepEqual(outcomeSides(q(), g), [{ label: "Sharks", side: "away", price: 0.3 }]);
  const read = buildHockeyRead(q(), g, parseMoneyPuck(CSV)!, "2026-12-01T00:05:00.000Z");
  assert.ok(read);
  assert.equal(read.id, "moneypuck");
  assert.equal(read.chance, undefined);
  assert.equal(read.chanceFor, undefined);
  assert.equal(read.value, "San Jose Sharks 25%, New York Rangers 75% (overtime and shootout included)");
  assert.match(read.detail, /San Jose Sharks 15% and New York Rangers 66% in regulation time, with a 20% chance the game is tied after 60 minutes/);
  assert.match(read.detail, /Polymarket prices Sharks at 30¢, 5\.5 points above MoneyPuck's 25%/);
  // A file for another game is refused.
  assert.equal(buildHockeyRead(q(), games[3], parseMoneyPuck(CSV)!, "x"), null);
  // Kalshi's form, with the date in its rules and a later close.
  const kalshi = q({ venue: "kalshi", title: "San Jose at New York R", closesAt: "2026-12-18T00:00:00Z", rules: "If San Jose wins the San Jose at New York R professional hockey game originally scheduled for Dec 3, 2026, the market resolves to Yes.", outcomes: [{ label: "New York R", price: 0.74 }, { label: "San Jose", price: 0.27 }] });
  assert.equal(findNhlGame(kalshi, games, NOW)?.id, "2026020451");
});

test("titles and shapes that must NOT match", () => {
  const no = (over: Partial<OutsideQuestion>, why: string, now = NOW) => assert.equal(findNhlGame(q(over), games, now), null, why);
  no({ title: "Sharks vs. Rangers: O/U 5.5" }, "total");
  no({ title: "Sharks vs. Rangers: Puck Line -1.5" }, "puck line");
  no({ title: "Sharks vs. Rangers: 1P Moneyline" }, "first period");
  no({ title: "NHL: 2027 Champion" }, "season");
  no({ title: "Islanders vs. Rangers" }, "teams that do not meet this week");
  no({ title: "New York vs. Flyers" }, "New York is two teams");
  no({ rules: "In the upcoming NBA game between Kings and Rangers", title: "Kings vs. Rangers" }, "other sport");
  no({ rules: "In the upcoming game between Sharks and Rangers" }, "hockey not named");
  no({ rules: q().rules.replace("December 3, 2026", "December 9, 2026") }, "another date");
  no({}, "already started", Date.parse("2026-12-04T00:01:00Z"));
  // A question with no date must close at the start time, or two meetings in a week could be mixed up.
  no({ rules: "In the upcoming NHL game between Sharks and Rangers", closesAt: "2026-12-07T00:00:00Z" }, "no date, far close");
  assert.equal(findNhlGame(q({ rules: "In the upcoming NHL game between Sharks and Rangers" }), games, NOW)?.id, "2026020451");
});

test("rules that settle on a margin, a total or a period get no read; regulation wording is read strictly", async () => {
  const { rulesKind } = await import("./hockey-model.ts");
  const g = findNhlGame(q(), games, NOW) as NhlGame;
  const p = parseMoneyPuck(CSV)!;
  // Polymarket's own spread rules (2026-12-01), under a plain game title: no read.
  const spread = q({ rules: q().rules + " This market will resolve to \"Sharks\" if the Sharks win the game by 2 or more goals." });
  assert.equal(rulesKind(spread.rules), null);
  assert.equal(buildHockeyRead(spread, g, p, "x"), null);
  assert.equal(rulesKind("This market will resolve to Over if the Sharks and Rangers combine to score 6 or more goals."), null);
  assert.equal(rulesKind("Resolves Yes if the Sharks lead after the first period."), null);
  assert.equal(rulesKind("Resolves Yes if the Sharks win by 2 or more goals in regulation."), null);
  assert.equal(rulesKind("Resolves to the team that wins in regulation time; a tie after 60 minutes resolves to Tie."), "regulation");
  assert.equal(rulesKind("If the game is tied after regulation, overtime and shootouts count toward the result."), "game");
  assert.equal(rulesKind(q().rules), "game");
  // An outcome that names neither team (an over/under) gets no read.
  assert.equal(buildHockeyRead(q({ outcomes: [{ label: "Over", price: 0.5 }] }), g, p, "x"), null);
  // Regulation framing uses the regulation figures.
  const reg = q({ rules: "Resolves to the team that wins in regulation time; a tie after 60 minutes resolves to Tie. NHL, December 3, 2026.", outcomes: [{ label: "Sharks", price: 0.2 }, { label: "Tie", price: 0.22 }, { label: "Rangers", price: 0.6 }] });
  const r = buildHockeyRead(reg, g, p, "x")!;
  assert.match(r.value, /San Jose Sharks 15%, New York Rangers 66%, tied after 60 minutes 20%/);
  assert.match(r.detail, /Polymarket prices Rangers at 60¢, 5\.5 points below MoneyPuck's 66%/);
});
