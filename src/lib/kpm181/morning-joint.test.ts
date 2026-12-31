// kpm181 (register 2026-12-31-kpm181-weather-morning-joint-history): the kept result answers the entry's own conditions, and the
// ledger says what the result says. No clock, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LEDGER } from "../test-ledger.ts";

const ID = "2026-12-31-kpm181-weather-morning-joint-history";
type Gain = { n: number; gain: number; t: number };
type Cut = { all: Gain; halves: Gain[]; byStation: Record<string, Gain> };
const file = (p: string) => JSON.parse(readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8"));
const R = file("research/kpm181/result.json") as { registerId: string; stationDays: number; brier: Record<string, number>; missF: Record<string, number>; gains: Record<string, Cut>; conditions: Record<string, boolean>; clearlyWins: boolean };

test("the five conditions, worked out again from the kept figures, give the kept answer: no", () => {
  assert.equal(R.registerId, ID);
  const ll = R.gains["new over present, log loss"], b = R.gains["new over present, Brier"], hour = R.gains["new over present at the same hour, Brier (an estimate)"].all;
  const good = (c: Cut) => c.all.t >= 3 && c.halves.every((h) => h.gain > 0);
  const again = [good(ll) && good(b), Object.values(ll.byStation).filter((s) => s.gain > 0).length >= 7, R.brier.new < R.brier["blend alone"], hour.gain > 0 && hour.t >= 2, R.stationDays >= 2500];
  assert.deepEqual(again, Object.values(R.conditions));
  assert.deepEqual(again, [false, false, true, false, true]);
  assert.equal(R.clearlyWins, false);
  assert.equal(Object.values(ll.byStation).reduce((a, s) => a + s.n, 0), R.stationDays);
});

test("no look-ahead was proved before the score", () => {
  assert.deepEqual(file("research/kpm181/proof.json"), { units: 300, equal: 300, controlChanged: 300 });
});

test("the ledger says no, with the figures of the result", async () => {
  const row = await LEDGER[ID].read({} as never);
  assert.equal(row.verdict, "did not pass");
  for (const s of [R.stationDays.toLocaleString("en-US"), R.missF.new.toFixed(1), R.missF.present.toFixed(1)]) assert.ok(row.said?.includes(s), s);
});
