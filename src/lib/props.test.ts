import assert from "node:assert/strict";
import { test } from "node:test";
import { parseProp, parsePropEvent, propChance } from "./props.ts";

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
