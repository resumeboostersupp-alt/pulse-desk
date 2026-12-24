// weak5 W2: the counts-only story-ticks read (/api/bets14?mode=story-ticks&dry=1) on an in-memory Postgres (no network).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;
const { storyTicksDry, storyTicksSummary, freeOf } = await import("./story-ticks.server.ts");
const { MODEL } = await import("../bets14/stance-edge.ts");

const H = 3_600_000;
// A fixed hour boundary relative to the clock, so the test holds on any day and under the clock-ahead runner.
const now = Math.floor(Date.now() / H) * H + 30 * 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

async function seeded() {
  const sql = await migratedDb();
  const story = async (id: string, atMs: number) => {
    await sql.query(`insert into sent_links (venue, event_id, news_id, first_seen) values ('kalshi', $1, 'n1', $2::timestamptz)`, [`${id}-E`, iso(atMs)]);
    await sql.query(`insert into sent_bet_stance (venue, event_id, outcome_id, news_id, model, claim_version, stance, run_id, scored_at) values ('kalshi', $1, $2, 'n1', $3, 1, 'yes', 'r', $4::timestamptz)`, [`${id}-E`, id, MODEL, iso(atMs)]);
  };
  const tick = (id: string, atMs: number, two = true, pair = "") =>
    sql.query(`insert into bet_ticks (venue, id, at, bid, ask, bid_size, ask_size, pair) values ('kalshi', $1, $2::timestamptz, $3, 0.5, 1, 1, $4)`, [id, iso(atMs), two ? 0.4 : null, pair]);
  await story("S1", now - 5 * H);
  await story("S2", now - 5 * H);
  await story("S3", now - 20 * 60_000); // its hour is not over: not counted as an entry unit yet
  const run1 = now - 5 * H + 10 * 60_000;
  const run2 = now - 3 * H;
  await tick("S1", run1);
  await tick("S2", run1, false);
  await tick("S1", run2);
  await tick("S2", run2); // two-sided, but 2 h after the story: not within the hour
  await tick("OTHER", run1); // no story names it
  await tick("S1", run1 + 1, true, "PAIR-1"); // a pair quote: not a free-place quote
  return sql;
}

test("per hour: story-market quotes, runs and the most in one run; entry units quoted within the hour", async () => {
  const sql = await seeded();
  const r = await storyTicksDry(sql, { kalshi: freeOf(70), polymarket: freeOf(70) }, now);
  assert.equal(r.venues.kalshi.ticks, 4);
  assert.equal(r.venues.kalshi.runs, 2);
  assert.equal(r.venues.kalshi.perRunMax, 2);
  assert.equal(r.venues.kalshi.ceiling, 60, "30 free places in each of 2 runs");
  assert.equal(r.venues.kalshi.units, 2, "S3's hour is not over");
  assert.equal(r.venues.kalshi.quoted, 1, "S1 only: S2's quote within the hour was one-sided");
  assert.equal(r.hours.length, 2);
  assert.deepEqual(r.hours.map((h) => h.twoSided), [1, 2]);
  assert.match(r.note, /^dry run: nothing asked or written; last 26 h; kalshi: 4 story-market quotes in 2 runs \(at most 2 in one run; ceiling 60 at today's 30 free places a run\); 1 of 2 story markets quoted two-sided within an hour of their first story\./);
  assert.equal(((await sql.query(`select count(*)::int as n from bet_ticks`)) as Array<{ n: number }>)[0].n, 6, "nothing written");
});

test("no stored quotes: the note says so; free places never go below zero", () => {
  assert.match(storyTicksSummary([], [], {}).note, /no story-market quotes stored/);
  assert.equal(freeOf(120), 0);
  assert.equal(freeOf(70), 30);
});

test("the route serves it as a dry count only, after the window check, behind the secret", () => {
  const route = readFileSync(new URL("../../routes/api/bets14.ts", import.meta.url), "utf8");
  assert.match(route, /mode === "story-ticks" && url\.searchParams\.get\("dry"\) !== "1"/);
  assert.ok(route.indexOf("tickWindowOpen") < route.indexOf("storyTicksDry"), "the window is checked first");
  assert.ok(route.indexOf("Bearer ${secret}") < route.indexOf("storyTicksDry"));
});
