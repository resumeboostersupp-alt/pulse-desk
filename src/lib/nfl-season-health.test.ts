// nfl2 (2026-12-20): the daily health check says when the NFL box scores fall behind the schedule. They stayed at week
// 12 for three weeks (2026-12-01 to 12-20) with nothing red anywhere.
//   node --experimental-strip-types --test src/lib/nfl-season-health.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { judgeDaily, type DailyFacts } from "./health-daily.ts";
import { judgeNflSeason, nflSeasonFacts } from "./nfl-season-health.ts";

// The state found on 2026-12-20: the file through week 12 (newest game 2026-11-30), weeks 13 to 15 final in the schedule.
const NOW = Date.parse("2026-12-20T13:40:00Z");
const hours = (h: number) => NOW - h * 3600_000;
const season = { year: 2026, builtAt: "2026-12-01T12:53:23.131Z", throughWeek: 12, newestKickoff: null, from: "file" as const, games: [{ id: "401873000" }, { id: "401873001", gameId: "2026_12_CAR_TB" }] };
const schedule = [
  { id: "2026_12_CAR_TB", season: 2026, played: true, kickoff: Date.parse("2026-12-01T01:15:00Z") },
  { id: "2026_13_KC_LA", season: 2026, played: true, kickoff: Date.parse("2026-12-04T01:15:00Z") },
  { id: "2026_15_SEA_PHI", season: 2026, played: true, kickoff: hours(20) },
  { id: "2026_15_CIN_CAR", season: 2026, played: false, kickoff: hours(-1) },
  { id: "2025_18_X_Y", season: 2025, played: true, kickoff: Date.parse("2026-01-04T18:00:00Z") },
];

function bare(): DailyFacts {
  return {
    now: NOW,
    collector: { lastFinishedAgeMin: 5, runs: [], started: 0, tickMs: 60_000 },
    stores: { screenDay: null, screenCount: null, universe: null, cryptoAgeMin: null, stockLastDay: null, entriesForSession: null, playsAsOf: null, lastFullMonth: "2026-11", hoursIntoMonth: 1, spikesDay: null, challengeDay: null },
    forward: [],
    sources: { watch: null, watchAgeHours: null, pauses: [], keysSet: [], keysSetBefore: null },
    results: { files: [], registerIds: [], ledgerIds: [], macroTakenAt: null },
    tabs: [],
  };
}

test("the daily check turns red when finished games are missing from the NFL box scores", () => {
  const f = bare();
  f.nflSeason = nflSeasonFacts(season, schedule);
  const item = judgeDaily(f).items.find((i) => i.id === "nfl-season");
  assert.ok(item, "an nfl-season item");
  assert.equal(item.level, "red");
  assert.match(item.text, /1 finished game is missing, the oldest from 16 days ago \(2026_13_KC_LA\)/);
});

test("a game finished under two days ago is not yet late; the unplayed game and last season's are not missing", () => {
  const f = nflSeasonFacts(season, schedule);
  assert.deepEqual(f.missing.map((m) => m.id), ["2026_13_KC_LA", "2026_15_SEA_PHI"]);
  const caughtUp = nflSeasonFacts({ ...season, throughWeek: 15, games: [...season.games, { id: "401873100", gameId: "2026_13_KC_LA" }] }, schedule);
  const item = judgeNflSeason(caughtUp, NOW);
  assert.equal(item.level, "green", item.text);
  assert.match(item.text, /through week 15/);
});

test("found by ESPN's game id as well as nflverse's; no stored schedule is green with a note, never red", () => {
  const f = nflSeasonFacts({ ...season, games: [{ id: "2026_13_KC_LA" }] }, schedule.slice(1, 2));
  assert.equal(f.missing.length, 0);
  const none = judgeNflSeason(nflSeasonFacts(season, null), NOW);
  assert.equal(none.level, "green");
  assert.match(none.text, /Not compared/);
});
