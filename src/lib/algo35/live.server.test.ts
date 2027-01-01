// algo35 against an in-memory Postgres with every migration, a made-up exchange and a clock that stands still unless the test moves it. What it
// must hold: off, nobody is asked and no row changes; on, a lost half hour's pages are read once, from the same place in the list, never
// during a pause, never past the day's limit; and a lost half hour and the next ask together for no more than two ordinary ones.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";

const MIN = 60_000, HALF = 30 * MIN, iso = (t: number) => new Date(t).toISOString();
/** Minute 10 of a half hour of today, so rows that a statement dates by the database's own clock fit whatever day the test runs on. */
const START = Math.floor(Date.now() / HALF) * HALF + 10 * MIN;
let clock = START;
Date.now = () => clock;
// Nothing here waits for a turn or a pause between two pages.
const timer = globalThis.setTimeout;
globalThis.setTimeout = ((f: () => void, ms?: number, ...rest: unknown[]) => timer(f, (ms ?? 0) <= 500 ? 0 : ms, ...rest)) as unknown as typeof setTimeout;

aliasImports();
const guard = await import("../bets-guard.ts"), { PLANS } = await import("../exchange-pacer.ts");
const { claimJob, finishJob } = await import("../jobs/job-runs.ts"), { windowSlot } = await import("../jobs/lanes.ts"), { keepListNote } = await import("../kpm174/late.server.ts");
const { AGE_JOB, catchUp, CATCH_JOB, keepAge, lostStatus, setLost, standbyOn } = await import("./live.server.ts");
const HOST = "api.elections.kalshi.com";
Object.assign(PLANS[HOST], { ratePerSec: 1e6, shares: { lists: 1e6, grading: 1e6, live: 1e6, trades: 1e6, other: 1e6 } });
const OWN = "bets stored 3000 Kalshi (15 pages, partial) and 9 Polymarket (1 most traded events) in 13s", LOST = "bets stored 0 Kalshi (0 pages, partial) and 9 Polymarket (1 most traded events); an exchange refused a request in 13s";

/** A list of 40 pages; the walk stands at page 20. `perDay`: requests on each of the last seven days and nothing in the last 24 hours but `today`. */
async function ready(perDay = 7000, today = 100): Promise<Sql> {
  clock = START;
  guard.forgetRefusals();
  guard.forgetTurns();
  const sql = await migratedDb(), day = Math.floor(START / 86_400_000) * 86_400_000;
  await sql.query("insert into kv (key, value, at) values ('bets-cursor', '\"20\"'::jsonb, now()), ('bets-pass', $1::jsonb, now())", [JSON.stringify(iso(START - 120 * MIN))]);
  for (let i = 1; i <= 7; i += 1) await sql.query("insert into api_tally_callers (host, caller, hour, requests, refusals) values ($1, 'jobs:lane=bets', $2, $3, 0)", [HOST, iso(day - i * 86_400_000), perDay]);
  await sql.query("insert into api_tally_callers (host, caller, hour, requests, refusals) values ($1, 'page', $2, $3, 0)", [HOST, iso(Math.floor(START / 3_600_000) * 3_600_000), today]);
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, volume_day, closes_at, seen_at) select 'kalshi', 'M' || p, 'E' || p, 'Q', 'Yes', 'Politics', 0.5, 10, $1::timestamptz, $2::timestamptz from generate_series(0, 39) p`, [iso(START + 900 * 60 * MIN), iso(START - 100 * MIN)]);
  return sql;
}
/** A run of the exchanges' lane `back` half hours ago (0: this one) that left `note`. */
async function ran(sql: Sql, back: number, note: string) {
  const was = clock, at = START - back * HALF;
  clock = at;
  await claimJob(sql, { job: "lane:bets", slot: windowSlot(at), lane: "bets", holder: "t", leaseMs: MIN });
  await finishJob(sql, { job: "lane:bets", slot: windowSlot(at), holder: "t", status: "ok", ms: 1, note: "" });
  await keepListNote(sql, note, "gaps checked", at);
  await sql.query("update job_runs set started_at = $1 where slot = $2", [iso(at), windowSlot(at)]);
  clock = was;
}
/** Runs at every half hour of the last day but those in `lost`. */
async function dayOf(sql: Sql, lost: readonly number[]) { for (let b = 47; b >= 1; b -= 1) await ran(sql, b, lost.includes(b) ? LOST : OWN); }
async function withExchange(run: () => Promise<void>, refuseFrom = Infinity, pages = 40): Promise<string[]> {
  const real = globalThis.fetch, asked: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input)), p = Number(url.searchParams.get("cursor") ?? 0);
    assert.equal(url.hostname, HOST, "Kalshi alone");
    assert.equal(url.pathname, "/trade-api/v2/events");
    asked.push(String(p));
    if (asked.length >= refuseFrom) return new Response("{}", { status: 429 });
    return Response.json({ cursor: p + 1 < pages ? String(p + 1) : "", events: [{ event_ticker: `E${p}`, series_ticker: "E", title: "Q", category: "Politics", markets: [{ ticker: `M${p}`, status: "active", yes_sub_title: "Yes", yes_bid_dollars: "0.40", yes_ask_dollars: "0.44", last_price_dollars: "0.42", volume_fp: "900", volume_24h_fp: "50", close_time: iso(START + 900 * 60 * MIN) }] }] });
  }) as typeof fetch;
  try { await run(); } finally { globalThis.fetch = real; }
  return asked;
}
const rows = async (sql: Sql, text: string, p: unknown[] = []) => (await sql.query(text, p)) as Array<Record<string, unknown>>;
const fresh = async (sql: Sql) => Number((await rows(sql, "select count(*)::int as n from bets where seen_at > $1::timestamptz", [iso(START - MIN)]))[0].n);
const cursor = async (sql: Sql) => String((await rows(sql, "select value from kv where key = 'bets-cursor'"))[0].value).replace(/"/g, "");

test("off: nobody is asked, nothing is stored, and the run's note is as before", async () => {
  const sql = await ready();
  await dayOf(sql, [1]);
  const before = await rows(sql, "select count(*)::int as n from job_runs");
  assert.deepEqual(await withExchange(async () => assert.equal(await catchUp(sql, OWN, 90_000), "")), []);
  assert.deepEqual(await rows(sql, "select count(*)::int as n from job_runs"), before);
  assert.equal(await cursor(sql), "20");
  assert.equal(await standbyOn(sql), false);
});

test("on: one lost half hour is made good once, from where the walk stood, and then never again", async () => {
  const sql = await ready();
  await dayOf(sql, [1]);
  assert.equal((await setLost(sql, "catch-up", true)).ok, true);
  let asked = await withExchange(async () => assert.match(await catchUp(sql, OWN, 90_000), /^catch-up: 15 more pages of Kalshi's list, 15 prices$/));
  assert.deepEqual(asked, Array.from({ length: 15 }, (_, i) => String(20 + i)));
  assert.equal(await fresh(sql), 15);
  assert.equal(await cursor(sql), "35");
  asked = await withExchange(async () => void (await catchUp(sql, OWN, 90_000)));
  assert.equal(asked.length, 0, "not twice in one half hour");
  await ran(sql, 0, OWN);
  clock = START + HALF;
  asked = await withExchange(async () => assert.equal(await catchUp(sql, OWN, 90_000), ""));
  assert.equal(asked.length, 0, "and not in the next");
  const s = await lostStatus(sql);
  assert.equal(s.lastCatchUps.length, 1);
  assert.deepEqual(Object.values(s.lastCatchUps[0].for), [15]);
});

test("two lost in a row are made good over the next two runs; a day without a loss asks nothing", async () => {
  const sql = await ready();
  await dayOf(sql, [1, 2]);
  await setLost(sql, "catch-up", true);
  const first = await withExchange(async () => void (await catchUp(sql, OWN, 90_000)));
  await ran(sql, 0, OWN);
  clock = START + HALF;
  guard.forgetTurns();
  const second = await withExchange(async () => void (await catchUp(sql, OWN, 90_000)));
  // The list ends at page 39: the walk stops there and the next ordinary run begins at the top.
  assert.deepEqual([first.length, second], [15, ["35", "36", "37", "38", "39"]]);
  assert.equal(await cursor(sql), "");
  const quiet = await ready();
  await dayOf(quiet, []);
  await setLost(quiet, "catch-up", true);
  assert.equal((await withExchange(async () => assert.equal(await catchUp(quiet, OWN, 90_000), ""))).length, 0);
});

test("a pause, a refused or empty run, too little time and the day's limit each stop it before one request", async () => {
  const sql = await ready(7000, 7000);
  await dayOf(sql, [1]);
  await setLost(sql, "catch-up", true);
  const none = async (note: string, left: number, why: RegExp) => assert.equal((await withExchange(async () => assert.match(await catchUp(sql, note, left), why))).length, 0);
  await none(OWN, 90_000, /limit/);
  await sql.query("delete from api_tally_callers where caller = 'page'");
  await sql.query("update api_tally_callers set requests = 10 where hour >= $1::timestamptz", [iso(START - 86_400_000)]);
  await none(LOST, 90_000, /no page of its own/);
  await none("bets stored 900 Kalshi (4 pages, partial) and 9 Polymarket (1 most traded events); an exchange refused a request in 13s", 90_000, /asked us to wait/);
  await none(OWN, 20_000, /too little time/);
  await sql.query("insert into kv (key, value, at) values ('exchange-refusals', $1::jsonb, now())", [JSON.stringify({ [HOST]: { at: START - 5 * MIN, until: START + 10 * MIN } })]);
  await none(OWN, 90_000, /asked us to wait/);
  assert.equal(await cursor(sql), "20");
});

test("a refusal ends the catch-up at once: what was read is kept, the place too, the pause holds, and only the rest is still owed", async () => {
  const sql = await ready();
  await dayOf(sql, [1]);
  await setLost(sql, "catch-up", true);
  const asked = await withExchange(async () => assert.match(await catchUp(sql, OWN, 90_000), /5 more pages.*until Kalshi asked us to wait/), 6);
  assert.equal(asked.length, 6);
  assert.equal(await cursor(sql), "25");
  assert.ok(guard.pausedFor(`https://${HOST}/trade-api/v2/markets`), "the 15 minutes are kept");
  const made = (await rows(sql, "select detail from job_runs where job = $1", [CATCH_JOB]))[0].detail as { made: Record<string, number> };
  assert.deepEqual(Object.values(made.made), [5]);
});

test("the limit is the average of the seven whole days before, kept at the first switch-on and never raised", async () => {
  const sql = await ready(6500);
  assert.equal((await setLost(sql, "catch-up", true) as { requestsADayAtMost: number }).requestsADayAtMost, 6500);
  await sql.query("update api_tally_callers set requests = 90000");
  await setLost(sql, "catch-up", false);
  assert.equal((await setLost(sql, "catch-up", true) as { requestsADayAtMost: number }).requestsADayAtMost, 6500);
  assert.equal((await setLost(sql, "else", true)).ok, false);
  const empty = await migratedDb();
  assert.equal((await setLost(empty, "catch-up", true)).ok, false, "without a count there is no limit, so it stays off");
  assert.equal((await lostStatus(empty)).switches.catchUp.on, false);
  assert.equal((await setLost(empty, "stand-in", true)).ok, true);
  assert.equal(await standbyOn(empty), true);
});

test("one reading a half hour of the prices' age, without a switch and without a request", async () => {
  const sql = await ready();
  assert.equal((await withExchange(async () => { await keepAge(sql, OWN); await keepAge(sql, OWN); await keepAge(sql, "bets fresh"); })).length, 0);
  const got = await rows(sql, "select rows, detail from job_runs where job = $1", [AGE_JOB]);
  assert.deepEqual(got, [{ rows: 40, detail: { half: 100, nine: 100 } }]);
  const s = await lostStatus(sql, START + 15 * MIN);
  assert.deepEqual([s.days.at(0)?.half, s.days.at(0)?.readings], [100, 1]);
});
