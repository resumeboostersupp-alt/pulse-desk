// rt2: the clock's heartbeat on the site: the beat check, the levels, and the one kv row two chains share (PGLite).
//   node --experimental-strip-types --test src/lib/rt-clock-health.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import { cleanBeat, clockHealth, readClock, storeBeat, type ClockBeat } from "./rt-clock-health.ts";
import { healthItems } from "./site-health.ts";

const NOW = Date.parse("2026-12-19T21:09:00Z");
const MIN = 60_000;
const beat = (chain: "a" | "b", ageMin: number): ClockBeat => ({ v: 1, chain, runId: "123", startedAt: new Date(NOW - 200 * MIN).toISOString(), at: new Date(NOW - ageMin * MIN).toISOString(), nudges: 6, starts: [{ file: "collect.yml", due: "2026-12-19T21:07", at: "2026-12-19T21:08:10" }], watch: { checks: 100, restarted: [] }, apiCalls: 250 });

test("a beat is checked: chain a or b, a time near now, strings trimmed", () => {
  assert.ok(cleanBeat(beat("a", 0), NOW));
  assert.equal(cleanBeat({ ...beat("a", 0), chain: "c" }, NOW), null);
  assert.equal(cleanBeat({ ...beat("a", 0), at: new Date(NOW - 30 * MIN).toISOString() }, NOW), null);
  const c = cleanBeat({ ...beat("b", 0), runId: "1<script>" }, NOW)!;
  assert.equal(c.runId, "1script");
});

test("levels: green with a beat in 35 minutes, amber past it or with one chain silent, red past 65 minutes for both", () => {
  assert.equal(clockHealth(null, NOW).level, "amber");
  assert.equal(clockHealth({ a: beat("a", 2), b: beat("b", 3) }, NOW).level, "green");
  assert.equal(clockHealth({ a: beat("a", 2) }, NOW).level, "amber");
  assert.equal(clockHealth({ a: beat("a", 40), b: beat("b", 50) }, NOW).level, "amber");
  const red = clockHealth({ a: beat("a", 70), b: beat("b", 90) }, NOW);
  assert.equal(red.level, "red");
  assert.match(red.text, /stopped/);
  const items = healthItems({ checks: [], clock: red });
  assert.deepEqual(items.map((i) => [i.id, i.level]), [["job:clock", "red"]]);
});

test("the two chains share one kv row without overwriting each other", async () => {
  const db = await migratedDb();
  await storeBeat(db, beat("a", 1));
  await storeBeat(db, beat("b", 0));
  await storeBeat(db, { ...beat("a", 0), nudges: 7 });
  const row = await readClock(db);
  assert.equal(row?.a?.nudges, 7);
  assert.equal(row?.b?.chain, "b");
});
