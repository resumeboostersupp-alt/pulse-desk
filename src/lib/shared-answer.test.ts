// Live check 49279023696 (2026-12-14) went red on commodities/overview and futures/all and context: "still loading after
// 15 s". The card rule builds those cards (first test). The wait was the server: loadCommoditiesShared and
// loadMacroShared kept one answer for two minutes, then made the next page wait for a whole new read of a dozen
// outside feeds (12 to 15 s when two live checks ran at once; 49278990828, the same build a few seconds earlier, read
// them in 4 to 8 s). Now a page gets the kept answer at once while a fresh one is read behind it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cardsBuiltOn } from "./page-views.ts";
import { sharedAnswer } from "./shared-answer.ts";

test("futures/all and futures/context build the macro card; commodities' overview has no card to wait for", () => {
  const futures = ["sentiment", "bigmove", "context", "macro", "sweep2", "more"];
  assert.ok(cardsBuiltOn("futures", futures, "all").includes("macro"));
  assert.ok(cardsBuiltOn("futures", futures, "context").includes("macro"));
  assert.ok(!cardsBuiltOn("futures", futures, "prices").includes("macro"));
});

const tick = () => new Promise((r) => setTimeout(r, 0));

test("a page never waits for a refresh once an answer is kept; a failed refresh keeps the old answer", async () => {
  let now = 0;
  let n = 0;
  const pending: Array<(v: string) => void> = [];
  const fails: Array<(e: Error) => void> = [];
  const load = () => new Promise<string>((res, rej) => { n++; pending.push(res); fails.push(rej); });
  const get = sharedAnswer(load, 120_000, () => now);
  const first = get();
  assert.equal(n, 1);
  pending[0]("one");
  assert.equal(await first, "one");
  now = 60_000;
  assert.equal(await get(), "one");
  assert.equal(n, 1, "fresh: no new read");
  now = 130_000;
  const stale = get();
  assert.equal(n, 2, "stale: a new read starts");
  assert.equal(await stale, "one", "but the page gets the kept answer at once");
  get();
  assert.equal(n, 2, "one refresh at a time");
  pending[1]("two");
  await tick();
  assert.equal(await get(), "two");
  now = 300_000;
  assert.equal(await get(), "two");
  fails[2](new Error("host down"));
  await tick();
  now = 300_001;
  assert.equal(await get(), "two", "a failed refresh keeps the old answer");
  assert.equal(n, 4, "and the next page asks again");
});

test("with nothing kept, the first page waits for the read; a failed first read is not kept", async () => {
  let n = 0;
  const get = sharedAnswer(async () => { n++; if (n === 1) throw new Error("cold"); return "ok"; }, 120_000, () => 0);
  await assert.rejects(get());
  assert.equal(await get(), "ok");
  assert.equal(n, 2);
});

test("a read that never ends is given up after ten fresh spans", async () => {
  let now = 0;
  let n = 0;
  const get = sharedAnswer(() => { n++; return n === 1 ? Promise.resolve("one") : new Promise<string>(() => {}); }, 100, () => now);
  assert.equal(await get(), "one");
  now = 200;
  await get();
  assert.equal(n, 2);
  now = 900;
  await get();
  assert.equal(n, 2, "still waiting on the open read");
  now = 1300;
  assert.equal(await get(), "one");
  assert.equal(n, 3, "the lost read is replaced");
});

test("both page loaders use it", () => {
  for (const f of ["commodities.server.ts", "macro-markets.server.ts"]) {
    assert.match(readFileSync(new URL(`./${f}`, import.meta.url), "utf8"), /sharedAnswer\(/, f);
  }
});
