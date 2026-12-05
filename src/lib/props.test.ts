import assert from "node:assert/strict";
import { test } from "node:test";
import { logFor, notStarted, parseProp, parsePropEvent, propChance, type PlayerLog } from "./props.ts";

test("a prop title gives the player and the total to reach", () => {
  assert.deepEqual(parseProp("Jonathan Taylor: 155+"), { name: "Jonathan Taylor", threshold: 155 });
  assert.deepEqual(parseProp("LeQuint Allen Jr.: 10+ receiving yards"), { name: "LeQuint Allen Jr.", threshold: 10 });
  assert.equal(parseProp("Will it rain?"), null);
});

test("an event ticker gives the game's date and teams", () => {
  assert.deepEqual(parsePropEvent("KXNFLRSHYDS-26NOV29NYGIND"), { day: "2026-11-29", teams: "NYGIND" });
  assert.equal(parsePropEvent("KXNFLRSHYDS"), null);
});

test("a higher total is never more likely than a lower one", () => {
  const games = [42, 88, 61, 105, 73, 55, 97, 64];
  let prev = 1;
  for (const threshold of [20, 40, 60, 80, 100, 140]) {
    const p = propChance(games, threshold, 0.6)!;
    assert.ok(p <= prev + 1e-9 && p > 0 && p < 1, `${threshold}: ${p}`);
    prev = p;
  }
  assert.ok(propChance(games, 20, 0.6)! > 0.9);
  assert.ok(propChance(games, 140, 0.6)! < 0.1);
});

test("a total near his average is close to even money", () => {
  const p = propChance([60, 70, 80, 65, 75, 72, 68, 70], 71, 0.6)!;
  assert.ok(p > 0.3 && p < 0.7, String(p));
});

test("fewer than three games gives no number", () => {
  assert.equal(propChance([50, 60], 40, 0.6), null);
});

test("M11: a game is dropped from the board once its kickoff has passed, even from a kept copy", () => {
  const board = { contracts: 3, games: [{ when: "2026-12-05T18:00:00Z", key: "a" }, { when: "2026-12-05T21:25:00Z", key: "b" }, { when: null, key: "c" }] };
  const now = Date.parse("2026-12-05T18:05:00Z");
  assert.deepEqual(notStarted(board, now).games.map((g) => g.key), ["b", "c"]);
  assert.equal(notStarted(board, Date.parse("2026-12-05T17:00:00Z")), board, "nothing kicked off: the same board");
});

test("L8: two players with one name are not merged; the one playing in this game is used", () => {
  const g = (team: string, rec: number) => ({ team, rush: 0, recyds: 10 * rec, rec });
  const byPid = new Map<string, PlayerLog>([
    ["1", [g("KC", 5), g("KC", 6)]],
    ["2", [g("DAL", 1)]],
    ["3", [g("JAX", 2)]],
  ]);
  const pidsByName = new Map([["mike williams", ["1", "2"]], ["solo guy", ["3"]]]);
  const spell = (abbr: string) => (abbr === "JAX" ? ["JAC", "JAX"] : [abbr]);
  assert.deepEqual(logFor(byPid, pidsByName, "Mike Williams", "KCDEN", spell).map((x) => x.rec), [5, 6]);
  assert.deepEqual(logFor(byPid, pidsByName, "Mike Williams", "NYGDAL", spell).map((x) => x.rec), [1]);
  // Neither plays in this game: no history rather than a merged one.
  assert.deepEqual(logFor(byPid, pidsByName, "Mike Williams", "NEMIA", spell), []);
  // A single player is found whatever the teams, as before.
  assert.deepEqual(logFor(byPid, pidsByName, "Solo Guy", "JACTEN", spell).map((x) => x.rec), [2]);
});
