// node --experimental-strip-types --test src/lib/early-read.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addressOpens, startEarly, takeEarly } from "./early-read.ts";

test("only an address that opens the named sub-tab of the tab starts a read", () => {
  assert.equal(addressOpens("?v=since", "today", ["since", "all"]), true);
  assert.equal(addressOpens("?tab=today&v=all", "today", ["since", "all"]), true);
  assert.equal(addressOpens("", "today", ["since"]), false, "Today's first sub-tab reads as before");
  assert.equal(addressOpens("?tab=markets&v=since", "today", ["since"]), false);
  assert.equal(addressOpens("?v=now", "today", ["since"]), false);
});

test("an early read is taken once, and not after its limit", async () => {
  let runs = 0;
  const t0 = 1_000_000;
  startEarly("k1", async () => ++runs, t0);
  startEarly("k1", async () => ++runs, t0);
  assert.equal(runs, 1, "a second start of a kept key does nothing");
  assert.equal(await takeEarly<number>("k1", 30_000, t0 + 1_000), 1);
  assert.equal(takeEarly("k1", 30_000, t0 + 2_000), null, "taken once");
  startEarly("k2", async () => 2, t0);
  assert.equal(takeEarly("k2", 30_000, t0 + 31_000), null, "too old: the panel asks afresh");
});

test("a failed early read is not an unhandled rejection before it is taken", async () => {
  startEarly("k3", () => Promise.reject(new Error("down")), 0);
  await new Promise((r) => setTimeout(r, 10));
  await assert.rejects(takeEarly("k3", 30_000, 1)!, /down/);
});

test("Since starts both of its own reads at script load and its panel takes them", () => {
  const src = readFileSync(new URL("../components/today-digest.tsx", import.meta.url), "utf8");
  assert.match(src, /addressOpens\(window\.location\.search, "today", \["since", "all"\]\)/);
  assert.match(src, /startEarly\("today:bets"/);
  assert.match(src, /startEarly\("today:board"/);
  assert.match(src, /takeEarly<[^>]+>\("today:board"\) \?\? askBoard\(\)/);
  assert.match(src, /takeEarly<.+>\("today:bets"\) \?\? askBets\(\)/);
});
