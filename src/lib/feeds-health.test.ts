// Platform health round 2026-12-08 (FEEDS): the feed cadence check (feed-cadence.ts), the collector's measured week
// (collector-stats.ts), the two-minute bets picture behind /api/health (bets-picture-cache.server.ts), and the new
// database audit reads run against the real schema.
//
//   node --experimental-strip-types --test src/lib/feeds-health.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { feedsSentence, judgeFeed, judgeFeeds, FEED_ROWS_SQL } from "./feed-cadence.ts";
import { collectorStats, stepName, COLLECTOR_ROWS_SQL } from "./collector-stats.ts";
import { cachedBetsPicture, PICTURE_TTL_MS } from "./bets-picture-cache.server.ts";
import { judgeDatabase } from "./db-audit.server.ts";
import { memory } from "./__fixtures__/free-feeds/kit.ts";
import { ruleForFamily } from "./retention.ts";

const NOW = Date.parse("2026-12-08T15:00:00Z");
const H = 3600_000;

test("feed cadence: late is past twice the feed's own refresh time; paused, failing and empty are told apart", () => {
  const row = (key: string, v: Record<string, unknown>) => ({ key, value: v });
  assert.equal(judgeFeed(row("feed:a", { at: NOW - 3 * H, every: 2 * H }), NOW).state, "ok", "1.5x cadence is on time");
  const late = judgeFeed(row("feed:b", { at: NOW - 5 * H, every: 2 * H }), NOW);
  assert.equal(late.state, "late");
  assert.match(late.text, /last read 5 hours ago, past twice its 2 hours cadence/);
  assert.equal(judgeFeed(row("feed:c", { at: NOW - H, every: 6 * H, pausedAt: NOW - 2 * H }), NOW).state, "paused");
  assert.equal(judgeFeed(row("feed:c2", { at: NOW - H, every: 6 * H, pausedAt: NOW - 25 * H }), NOW).state, "ok", "a pause ends after a day");
  assert.equal(judgeFeed(row("feed:d", { at: NOW - H, every: 6 * H, failures: 3 }), NOW).state, "failing");
  assert.equal(judgeFeed(row("feed:e", { at: NOW - H, every: 6 * H, emptyReads: 4 }), NOW).state, "empty");
  assert.equal(judgeFeed(row("feed:f", { at: NOW - H }), NOW).state, "unknown", "a copy from before 2026-12-08 has no cadence");
  assert.equal(judgeFeed(row("feed:g", { every: H, failures: 5 }), NOW).state, "failing");
  assert.equal(judgeFeed({ key: "feed:h", value: JSON.stringify({ at: NOW - 10 * H, every: H }) }, NOW).state, "late", "a JSON string value is read too");
  const v = judgeFeeds([row("feed:a", { at: NOW - 3 * H, every: 2 * H }), row("feed:b", { at: NOW - 5 * H, every: 2 * H }), row("feed:z", { at: NOW - 30 * H, every: 2 * H }), row("other:x", { at: 0 }), row("hazards:pause:x.gov", { at: 1 })], NOW);
  // Feeds round 3 (2026-12-08): the counts cover the WARMED feeds of feed-classes.ts only; a copy no reader rule names
  // is counted apart, and a warmed feed with no copy at all is late ("never read yet").
  assert.equal(v.unlisted, 3, "only kept feed copies: no other keys, no host pauses");
  assert.ok(v.total > 50 && v.counts.late === v.total, "every warmed feed without a copy is late");
  assert.ok(!v.problems.some((p) => /^feed:[abz]$/.test(p.key)), "unlisted copies are not in the warmed problems");
  assert.match(feedsSentence(v), /^Of \d+ feeds the collector keeps warm: 0 on time, \d+ late \(past twice their cadence\)\. 3 kept copies are not named by any reader rule\.$/);
});

test("collector week: starved runs, killed runs and step times are read from the notes", () => {
  const rows = [
    { ms: 0, ok: true, note: "started" },
    { ms: 150_000, ok: true, note: "via schedule · prices 247 (0.3 s) · growth any read 11, 1791 due (33 s) · crowd 95 (28 s)" },
    { ms: 0, ok: true, note: "started" },
    { ms: 196_000, ok: true, note: "via schedule · prices 240 (0.4 s) · growth any read 9, 1700 due (31 s) · options skipped: out of time (4.1 s left) · scan wide skipped: out of time (2.0 s left)" },
    { ms: 0, ok: true, note: "started" },
    { ms: "170000", ok: false, note: "via collect route · prices failed: boom (1.2 s)" },
    { ms: 0, ok: true, note: "started" },
  ];
  const s = collectorStats(rows);
  assert.equal(s.runs, 3);
  assert.equal(s.started, 4);
  assert.equal(s.unfinished, 1, "one start with no finished row");
  assert.equal(s.starved, 1);
  assert.equal(s.starvedPct, 33.3);
  assert.equal(s.failed, 1);
  assert.deepEqual(s.skipped, [{ step: "options", times: 1 }, { step: "scan wide", times: 1 }]);
  assert.equal(s.runMs.max, 196_000);
  const growth = s.steps.find((x) => x.step === "growth any read")!;
  assert.deepEqual([growth.runs, growth.medianS, growth.maxS, growth.totalS], [2, 32, 33, 64]); // dataaudit9 L1: the median of 31 and 33 (was the upper one)
  assert.equal(stepName("after hours pre for 2026-12-08: 455 of 778 read (22 s)"), "after hours pre for");
  assert.equal(stepName("keyless feeds partial: FINRA weekly read (12 s)"), "keyless feeds");
});

test("the database verdict: a starved week (over 5% of 50+ runs) or a killed run is a problem", () => {
  const base = { server: [{ bytes: 275_922_944 }], dbStats: [{ cache_hit_pct: "99.49" }] };
  assert.equal(judgeDatabase({ ...base, collectorStats: { runs: 1000, starved: 30, starvedPct: 3, unfinished: 0 } }).ok, true);
  const bad = judgeDatabase({ ...base, collectorStats: { runs: 1000, starved: 60, starvedPct: 6, unfinished: 2 } });
  assert.equal(bad.ok, false);
  assert.equal(bad.problems.length, 2);
});

test("the bets picture behind /api/health is kept two minutes, never with an error, and read fresh after", async () => {
  const sql = await memory();
  let loads = 0;
  const picture = (error: string | null) => ({ at: "2026-12-08T15:00:00Z", today: "2026-12-08", hoursIntoDay: 15, error }) as never;
  const ok = async () => (loads++, picture(null));
  await cachedBetsPicture(sql, ok, NOW);
  await cachedBetsPicture(sql, ok, NOW + 60_000);
  assert.equal(loads, 1, "kept inside two minutes");
  await cachedBetsPicture(sql, ok, NOW + PICTURE_TTL_MS + 1);
  assert.equal(loads, 2, "read fresh after");
  const sql2 = await memory();
  let failing = 0;
  const broken = async () => (failing++, picture("The database did not answer."));
  await cachedBetsPicture(sql2, broken, NOW);
  await cachedBetsPicture(sql2, broken, NOW + 1000);
  assert.equal(failing, 2, "a picture with an error is never kept");
});

test("the audit's new reads run on the real schema; the two families listed amber now carry keep rules", async () => {
  const { migratedDb } = await import("./test-pglite.ts");
  const sql = await migratedDb();
  await sql.query(`insert into kv (key, value, at) values ('feed:x', '{"at": 1, "every": 3600000, "data": [1, 2, 3]}'::jsonb, now()), ('other', '{}'::jsonb, now()), ('hazards:quakes', '{"v": 1, "at": 2, "every": 60000, "data": {}}'::jsonb, now()), ('hazards:pause:x.gov', '{"at": 3}'::jsonb, now())`);
  const feeds = await sql.query<{ key: string; value: Record<string, unknown> }>(FEED_ROWS_SQL);
  assert.deepEqual(feeds.map((f) => f.key), ["feed:x", "hazards:quakes"]);
  const value = typeof feeds[0].value === "string" ? JSON.parse(feeds[0].value) : feeds[0].value;
  assert.deepEqual([value.at, value.every, value.data], [1, 3_600_000, undefined], "the feed's data is never read");
  await sql.query(`insert into collector_runs (ok, ms, note) values (true, 0, 'started'), (true, 1000, 'via schedule · prices 1 (0.1 s)')`);
  const runs = await sql.query(COLLECTOR_ROWS_SQL);
  assert.equal(collectorStats(runs as never).runs, 1);
  assert.equal(ruleForFamily("sec-history:")?.kind, "keep");
  assert.equal(ruleForFamily("catalysts:")?.kind, "keep");
});
