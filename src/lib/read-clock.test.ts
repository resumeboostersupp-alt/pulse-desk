// sources3 (2026-12-20): release windows and market-hours refresh times (read-clock.ts), and their wiring into the
// feed loaders and the collector's warm step.
//
//   node --experimental-strip-types --test src/lib/read-clock.test.ts
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { READ_CLOCKS, RELEASE_EVERY_MS, readClockFor, readEveryMs, releaseWindowOpen } from "./read-clock.ts";
import { FEED_RULES, warmJobs } from "./feed-classes.ts";
import { dueJobs } from "./feed-warm.server.ts";
import { loadFeed } from "./feed-cache.server.ts";
import { ratesSections, RATES_PREFIX } from "./rates-extra.server.ts";
import { memory } from "./__fixtures__/free-feeds/kit.ts";

const MIN = 60_000;
const H = 60 * MIN;
// Instants are fixed moments (each test says which New York time they are), so the tests never expire.
const WED_1037_EST = Date.parse("2026-12-16T15:37:00Z"); // Wednesday 10:37 a.m. EST
const WED_1029_EST = Date.parse("2026-12-16T15:29:00Z");
const WED_1300_EST = Date.parse("2026-12-16T18:00:00Z"); // window of 150 minutes from 10:30 has closed
const WED_1037_EDT = Date.parse("2026-07-15T14:37:00Z"); // Wednesday 10:37 a.m. EDT
const THANKSGIVING_1037 = Date.parse("2026-11-26T15:37:00Z"); // NYSE holiday, a Thursday
const THU_1037_EST = Date.parse("2026-12-17T15:37:00Z");
const SAT_NOON = Date.parse("2026-12-19T17:00:00Z");
const TUE_1000_EST = Date.parse("2026-12-15T15:00:00Z");

test("a release window opens at the publisher's New York time, for its window, on its weekday only", () => {
  assert.equal(readEveryMs("feed:commod-eia-petroleum", 6 * H, WED_1037_EST), RELEASE_EVERY_MS);
  assert.equal(readEveryMs("feed:commod-eia-petroleum", 6 * H, WED_1037_EDT), RELEASE_EVERY_MS, "summer time is New York time too");
  assert.equal(readEveryMs("feed:commod-eia-petroleum", 6 * H, WED_1029_EST), 6 * H, "not before the posting");
  assert.equal(readEveryMs("feed:commod-eia-petroleum", 6 * H, WED_1300_EST), 6 * H, "not after the window");
  assert.equal(readEveryMs("feed:commod-eia-petroleum", 6 * H, THU_1037_EST), 6 * H, "not on another weekday");
  assert.equal(readEveryMs("feed:commod-eia-gas", 6 * H, THU_1037_EST), RELEASE_EVERY_MS);
  assert.equal(readEveryMs("feed:commod-eia-gas", 6 * H, THANKSGIVING_1037), 6 * H, "a holiday-moved release is read on the feed's own time");
  assert.equal(readEveryMs("feed:commod-cftc", 12 * H, Date.parse("2026-12-18T20:37:00Z")), RELEASE_EVERY_MS, "COT: Friday 3:37 p.m. EST");
  assert.equal(readEveryMs("rates-extra:nyfed-secured", 2 * H, Date.parse("2026-12-15T13:07:00Z")), RELEASE_EVERY_MS, "SOFR: Tuesday 8:07 a.m. EST");
});

test("a market clock shortens the refresh time only while its market trades", () => {
  assert.equal(readEveryMs("feed:commod-curve", 2 * H, TUE_1000_EST), RELEASE_EVERY_MS);
  assert.equal(readEveryMs("feed:macro-fin-curve", 2 * H, TUE_1000_EST), RELEASE_EVERY_MS);
  assert.equal(readEveryMs("feed:commod-prices", 30 * MIN, TUE_1000_EST), 10 * MIN);
  assert.equal(readEveryMs("feed:commod-curve", 2 * H, SAT_NOON), 2 * H, "CME is shut on Saturday");
  assert.equal(readEveryMs("feed:commod-prices", 30 * MIN, Date.parse("2026-12-15T22:30:00Z")), 30 * MIN, "CME's daily 5-6 p.m. ET pause");
});

test("a clock never lengthens a refresh time, and an unlisted key keeps its own", () => {
  assert.equal(readEveryMs("feed:commod-eia-petroleum", 5 * MIN, WED_1037_EST), 5 * MIN);
  assert.equal(readEveryMs("feed:nws-alerts", 10 * MIN, WED_1037_EST), 10 * MIN);
  assert.equal(readClockFor("feed:nws-alerts"), null);
  for (const c of READ_CLOCKS) for (const r of c.releases ?? []) {
    assert.ok(r.windowMin > 0 && r.windowMin <= 240, `${c.key}: a window of at most four hours`);
    assert.ok(r.schedule.length > 20, `${c.key}: the publisher's schedule is cited`);
    assert.equal(releaseWindowOpen(r, SAT_NOON), false, `${c.key}: no release posts on a Saturday`);
  }
});

test("every clock names a kept feed with a rule, or a rates section", () => {
  const warmed = new Set(FEED_RULES.filter((r) => r.cls !== "retired" && !r.prefix).map((r) => r.key));
  const sections = new Set(Object.values(ratesSections).map((s) => `${RATES_PREFIX}:${s.id}`));
  for (const c of READ_CLOCKS) assert.ok(warmed.has(c.key) && (!c.key.startsWith(`${RATES_PREFIX}:`) || sections.has(c.key)), c.key);
  assert.equal(new Set(READ_CLOCKS.map((c) => c.key)).size, READ_CLOCKS.length, "one clock a key");
});

test("the warm step calls a feed's job inside its release window, and not outside it", () => {
  const rows = FEED_RULES.filter((r) => r.cls === "warmed" && r.job === "commodities").map((r) => ({ key: r.key, value: { at: THU_1037_EST - (r.key === "feed:commod-eia-gas" ? H : MIN) } }));
  assert.equal(warmJobs().get("commodities")!.find((r) => r.key === "feed:commod-eia-gas")!.everyMs, 6 * H, "without a moment, the rules stand");
  const inside = dueJobs(rows, "feeds", THU_1037_EST, warmJobs(THU_1037_EST)).find((d) => d.job === "commodities");
  assert.ok(inside && inside.keys.includes("feed:commod-eia-gas"));
  const before = THU_1037_EST - 2 * H;
  const earlier = rows.map((r) => ({ key: r.key, value: { at: before - (r.key === "feed:commod-eia-gas" ? H : MIN) } }));
  const outside = dueJobs(earlier, "feeds", before, warmJobs(before)).find((d) => d.job === "commodities");
  assert.ok(!outside || !outside.keys.includes("feed:commod-eia-gas"), "an hour-old copy is not due before the posting");
});

test("loadFeed reads a kept feed inside its window, keeps its own refresh time as its cadence, and leaves a paused host paused", async () => {
  const sql = await memory();
  const put = (value: unknown) => (sql as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown>)`insert into kv (key, value) values (${"feed:commod-eia-gas"}, ${JSON.stringify(value)}::jsonb) on conflict (key) do update set value = excluded.value`;
  let reads = 0;
  const spec = { key: "feed:commod-eia-gas", source: "test", refreshMs: 6 * H, read: async () => ({ n: ++reads }) };
  await put({ at: THU_1037_EST - H, data: { n: 0 }, every: 6 * H });
  const v = await loadFeed(spec, { sql, now: THU_1037_EST });
  assert.equal(reads, 1, "an hour-old copy is read again seven minutes after the posting");
  assert.deepEqual(v.data, { n: 1 });
  const [kept] = (await (sql as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<Array<{ value: { every: number } }>>)`select value from kv where key = ${"feed:commod-eia-gas"}`);
  assert.equal(kept.value.every, 6 * H, "the kept cadence is the feed's own");
  await loadFeed(spec, { sql, now: THU_1037_EST + 5 * MIN });
  assert.equal(reads, 1, "a copy five minutes old is fresh even in the window");
  await put({ at: THU_1037_EST - 2 * H, data: { n: 0 }, every: 6 * H });
  await loadFeed(spec, { sql, now: THU_1037_EST - 2 * H + 30 * MIN });
  assert.equal(reads, 1, "outside the window the feed's own six hours stand");
  await put({ at: THU_1037_EST - H, data: { n: 0 }, pausedAt: THU_1037_EST - 3 * H, status: 403 });
  await loadFeed(spec, { sql, now: THU_1037_EST });
  assert.equal(reads, 1, "a refusal's day-long pause is never shortened");
});
