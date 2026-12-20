// nfl2-qb (register 2026-12-20-nfl2-qb-starter-from-play-by-play, owner 2026-12-20: "Yes, amend and fix"): a finished
// game's quarterback is the side's main passer in nflverse's play-by-play, not the schedule's named starter.
//   node --experimental-strip-types --test src/lib/nfl2-qb.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { walk, type Game } from "./nfl-game-model.ts";
import { startersOf } from "./nfl-data.ts";
import { nflSeason } from "./nfl-season.ts";

const MAYE = { id: "00-0039851", name: "Drake Maye" };
const DEVITO = { id: "00-0038476", name: "Tommy DeVito" };
const game = (id: string, week: number, day: string, home: string, away: string, homeQb: { id: string; name: string } | null, awayQb: { id: string; name: string } | null, score: [number, number] | null): Game => ({
  id, season: 2026, type: "REG", week, day, kickoff: Date.parse(`${day}T18:00:00Z`), home, away, homeScore: score?.[0] ?? null, awayScore: score?.[1] ?? null,
  neutral: false, awayRest: 7, homeRest: 7, awayMl: null, homeMl: null, spread: null, total: null, awaySpreadOdds: null, homeSpreadOdds: null,
  roof: "outdoors", homeQb, awayQb, stadiumId: "", stadium: "", div: false,
});

// The real wrong side: the schedule names Drake Maye for New England at the Chargers in week 12 (2026_12_NE_LAC), but
// Maye threw no pass and Tommy DeVito threw 22; DeVito is the named starter again in week 13 (2026_13_BUF_NE).
const games = [
  game("2026_12_NE_LAC", 12, "2026-11-29", "LAC", "NE", null, MAYE, [24, 17]),
  game("2026_13_BUF_NE", 13, "2026-12-06", "NE", "BUF", DEVITO, null, [20, 23]),
];
const flag = (rows: ReturnType<typeof walk>["rows"]) => rows.find((r) => r.game.id === "2026_13_BUF_NE")!.f.qbChangeHome;

test("the schedule's named starter alone flags a quarterback change New England did not have", () => {
  assert.equal(flag(walk(games, []).rows), 1, "the uncorrected reading, kept for the side-by-side report");
});

test("with the play-by-play starter, DeVito in week 13 is no change from DeVito in week 12", () => {
  const starters = startersOf(nflSeason);
  assert.deepEqual(starters.get("2026_12_NE_LAC")?.away, DEVITO, "the season record names DeVito for NE in 2026_12_NE_LAC");
  const { rows, state } = walk(games, [], new Map(), starters);
  assert.equal(flag(rows), 0);
  assert.equal(state.lastQb.get("NE")?.id, DEVITO.id);
});

test("a game not yet played keeps its registered input (named starter or depth chart); a side with no record keeps the schedule's", () => {
  const upcoming = [...games, game("2026_14_NE_KC", 14, "2026-12-13", "KC", "NE", null, MAYE, null)];
  const starters = new Map([["2026_14_NE_KC", { away: DEVITO }], ["2026_12_NE_LAC", { away: DEVITO }]]);
  const row = walk(upcoming, [], new Map(), starters).rows.find((r) => r.game.id === "2026_14_NE_KC")!;
  assert.equal(row.f.qbChangeAway, 1, "Maye named for the next game is a change from DeVito");
  const none = walk(games, [], new Map(), new Map()).rows;
  assert.equal(flag(none), 1, "no season record: the schedule's names, as before");
});
