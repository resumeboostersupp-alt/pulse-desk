// kpm1: the Kalshi side of the questions both exchanges list, re-read each half hour (pair-quotes.ts, .server.ts; register
// 2026-12-30-kpm1-matched-pair-quotes). In-memory Postgres (PGLite) with every migration and a fake exchange. No network.
//   node --experimental-strip-types --test src/lib/pair-quotes.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { asPairQuotes, giveWay, mergeQuotes, pairAges, PAIR_LIMITS, planBatches, readPairAnswer, sentInDay } from "./pair-quotes.ts";
import { laterReads, withHot } from "./bets-board.ts";

const NOW = Date.UTC(2026, 11, 30, 6, 1, 0);
const ago = (min: number, now = NOW) => new Date(now - min * 60_000).toISOString();
const leg = (ticker: string, k: number | null, p: number | null = 20) => ({ ticker, kalshiAt: k == null ? null : ago(k), polymarketAt: p == null ? null : ago(p) });

test("plan: stalest first, a market just read is left out, never past two requests a run or 100 a day", () => {
  assert.deepEqual(planBatches([leg("A", 60), leg("B", 5), leg("C", null), leg("D", 141)], [], NOW), [["C", "D", "A"]]);
  const many = Array.from({ length: 350 }, (_, i) => leg(`T${i}`, 60 + i));
  assert.deepEqual(planBatches(many, [], NOW).map((b) => b.length), [100, 100]);
  const used = (n: number) => Array.from({ length: n }, (_, i) => NOW - i * 60_000);
  assert.deepEqual(planBatches(many, used(99), NOW).map((b) => b.length), [100], "one request left of the day");
  assert.deepEqual(planBatches(many, used(100), NOW), []);
  assert.equal(sentInDay([NOW - 25 * 3600_000, NOW - 3600_000], NOW).length, 1, "a rolling day, not a calendar one");
  assert.ok(48 * PAIR_LIMITS.perRun <= PAIR_LIMITS.perDay);
  assert.deepEqual(planBatches([leg("bad id&x=1", 60)], [], NOW), []);
});

test("give way: a pause, a refusal of anyone in the last half hour, a busy hour, or its own cap", () => {
  const quiet = { hour: 300, lastRefusalAt: null };
  assert.equal(giveWay(quiet, false, [], NOW), null);
  assert.match(giveWay(quiet, true, [], NOW)!, /paused/);
  assert.match(giveWay({ hour: 300, lastRefusalAt: ago(29) }, false, [], NOW)!, /refused a request/);
  assert.equal(giveWay({ hour: 300, lastRefusalAt: ago(31) }, false, [], NOW), null);
  assert.match(giveWay({ hour: PAIR_LIMITS.busyHour, lastRefusalAt: null }, false, [], NOW)!, /in the last hour/);
  assert.match(giveWay(quiet, false, Array(100).fill(NOW - 1000), NOW)!, /are used/);
});

test("an answer: priced quotes carry the moment it came; a halted market, a crossed book and a market not asked for are no quote", () => {
  const r = readPairAnswer(["A", "B", "C", "D"], { markets: [
    { ticker: "A", status: "active", yes_bid_dollars: "0.40", yes_ask_dollars: "0.44", yes_bid_size_fp: "120.00", yes_ask_size_fp: "7.00" },
    { ticker: "B", status: "paused", yes_bid_dollars: "0.40", yes_ask_dollars: "0.44" },
    { ticker: "C", status: "active", yes_bid_dollars: "0.60", yes_ask_dollars: "0.44" },
    { ticker: "Z", status: "active", yes_bid_dollars: "0.40", yes_ask_dollars: "0.44" },
  ] }, NOW);
  assert.deepEqual(Object.keys(r.quotes), ["A"]);
  assert.deepEqual({ ...r.quotes.A, price: Math.round(r.quotes.A.price * 100) }, { at: ago(0), price: 42, bid: 0.4, ask: 0.44, bidSize: 120, askSize: 7 });
  assert.deepEqual([r.shut, r.answered], [["B"], 3]);
  assert.deepEqual(readPairAnswer(["A"], "<html>", NOW), { quotes: {}, shut: [], answered: 0 });
});

test("merge and lay over: only a newer quote replaces one, whole, and a shut or very old one is dropped", () => {
  const q = (min: number, price = 0.5) => ({ at: ago(min), price, bid: price - 0.01, ask: price + 0.01, bidSize: 5, askSize: 6 });
  const m = mergeQuotes({ A: q(30, 0.3), B: q(5, 0.6), C: q(13 * 60), D: q(30) }, { A: q(1, 0.4), B: q(9, 0.7) }, ["D"], NOW);
  assert.deepEqual(Object.entries(m).map(([t, x]) => [t, x.price]), [["A", 0.4], ["B", 0.6]]);
  assert.deepEqual(asPairQuotes(JSON.stringify(m)), m);
  assert.deepEqual(asPairQuotes({ A: { price: 2, at: ago(1) }, B: { price: 0.5, at: "soon" } }), {});
  const row = (id: string, min: number) => ({ venue: "kalshi", id, price: 0.2, bid: 0.19, ask: 0.21, bidSize: 900, askSize: 900, seenAt: ago(min) });
  const laid = withHot([row("A", 141), row("B", 2), row("E", 141)], laterReads(new Map([["kalshi|A", { at: ago(3), price: 0.35, bid: 0.34, ask: 0.36 }], ["kalshi|E", { at: ago(3), price: 0.35, bid: 0.34, ask: 0.36 }]]), new Map(Object.entries(m).map(([t, x]) => [`kalshi|${t}`, x]))));
  assert.deepEqual([laid[0].price, laid[0].bidSize, laid[0].askSize, laid[0].seenAt], [0.4, 5, 6, ago(1)], "the later read, with its own sizes");
  assert.deepEqual([laid[1].price, laid[1].seenAt], [0.2, ago(2)], "the stored quote is newer: nothing changes");
  assert.deepEqual([laid[2].price, laid[2].bidSize], [0.35, 900], "a most-traded read has no sizes and leaves them");
});

test("ages: a question is comparable only when both sides are within the verdicts' limit", () => {
  const legs = [leg("A", 141), leg("B", 27), leg("C", 141, 358)];
  assert.deepEqual(pairAges(legs, {}, NOW), { pairs: 3, comparable: 1, kalshiOld: 2, polymarketOld: 1, kalshiMedianMin: 141, kalshiOldestMin: 141 });
  const fresh = { at: ago(0), price: 0.5, bid: null, ask: null, bidSize: null, askSize: null };
  assert.deepEqual(pairAges(legs, { A: fresh, C: fresh }, NOW), { pairs: 3, comparable: 2, kalshiOld: 0, polymarketOld: 1, kalshiMedianMin: 0, kalshiOldestMin: 27 });
});

// ------------------------------------------------------------------ the job

async function db() {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const guard = await import("./bets-guard.ts");
  guard.forgetTurns();
  guard.forgetRefusals();
  const job = await import("./pair-quotes.server.ts");
  const bet = (venue: string, id: string, key: string, seenMin: number, price = 0.4) =>
    sql.query(
      `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, closes_at, url, exclusive, match_key, seen_at)
       values ($1, $2, $2, 'Event ' || $3, 'Yes', 'Politics', $4::float8, $4::float8 - 0.01, $4::float8 + 0.01, 5000, now() + interval '20 days', '', false, $3, now() - make_interval(mins => $5::int))`,
      [venue, id, key, price, seenMin],
    );
  await bet("kalshi", "K-1", "one", 141);
  await bet("polymarket", "501", "one", 20);
  await bet("kalshi", "K-2", "two", 141);
  await bet("polymarket", "502", "two", 20);
  await bet("kalshi", "K-ALONE", "three", 141);
  await bet("kalshi", "K-TWICE", "four", 141);
  await bet("kalshi", "K-TWICE2", "four", 141);
  await bet("polymarket", "504", "four", 20);
  return { sql, job };
}
/** The job's window check takes the clock given; ages use the real one. */
const open = () => Date.UTC(2026, 11, 30, 6, 2, 0);

async function withKalshi<T>(answer: (url: string) => Response, work: (asked: string[]) => Promise<T>): Promise<T> {
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL) => {
    asked.push(decodeURIComponent(String(input)));
    return answer(asked[asked.length - 1]);
  }) as typeof fetch;
  try {
    return await work(asked);
  } finally {
    globalThis.fetch = real;
  }
}
const both = () => Response.json({ markets: ["K-1", "K-2"].map((ticker) => ({ ticker, status: "active", yes_bid_dollars: "0.60", yes_ask_dollars: "0.62", yes_bid_size_fp: "50", yes_ask_size_fp: "60" })) });

test("job: off asks nothing; dry asks and reports but keeps nothing; on lays newer quotes over the board and writes no other table; off again shows the stored ones", async () => {
  const { sql, job } = await db();
  const { displayBoard } = await import("./bets-board.server.ts");
  await withKalshi(both, async (asked) => {
    const off = await job.runPairQuotes(sql, { now: open() });
    assert.deepEqual([off.ran, off.on, asked.length], [false, false, 0]);
    assert.match(off.note, /switched off/);
    const late = await job.runPairQuotes(sql, { now: Date.UTC(2026, 11, 30, 6, 15), dry: true });
    assert.deepEqual([late.ran, asked.length], [false, 0], "outside the database window");

    const dry = await job.runPairQuotes(sql, { now: open(), dry: true });
    assert.equal(dry.ran, true, dry.note);
    assert.deepEqual([dry.asked, dry.answered, dry.priced, dry.requests, dry.requestsDay], [2, 2, 2, 1, 1]);
    assert.deepEqual([dry.before?.comparable, dry.after?.comparable, dry.after?.pairs], [0, 2, 2]);
    assert.equal(asked.length, 1, "both tickers in one request");
    assert.match(asked[0], /kalshi\.com.*\/markets\?limit=100&tickers=K-1,K-2$/, "only questions with one listing on each exchange");
    assert.deepEqual(await job.readPairQuotes(sql), {}, "a dry run keeps no quote");

    const set = await job.setPairSwitch(sql, true);
    assert.equal((await job.setPairSwitch(sql, true)).since, set.since, "turning it on twice keeps the first time");
    const guard = await import("./bets-guard.ts");
    guard.forgetTurns();
    const t0 = Date.now();
    const on = await job.runPairQuotes(sql, { now: open() });
    assert.deepEqual([on.priced, on.requestsDay], [2, 2], "the dry run's request counts against the day too");
    const again = await job.runPairQuotes(sql, { now: open() });
    assert.equal(again.requests, 0, "just read: not asked again");
    const row = (await displayBoard(sql)).rows.find((r) => r.id === "K-1")!;
    assert.deepEqual([Math.round((row.price ?? 0) * 100), row.bidSize], [61, 50]);
    assert.ok(Date.parse(row.seenAt!) >= t0, "its true read time");
    // What the other records read is as it was.
    const [stored] = await sql<{ price: number }>`select price from bets where id = 'K-1'`;
    assert.equal(Number(stored.price), 0.4);
    assert.equal((await sql`select 1 from bet_snaps`).length, 0);

    await job.setPairSwitch(sql, false);
    assert.deepEqual(await job.readPairQuotes(sql), {});
  });
});

test("kpm156: listings with an outside chance take the places left in the same request, and their quotes go only to the visitors' store", async () => {
  const { sql, job } = await db();
  const [{ setSwitch }, { setPlanSwitch, readPlanQuotes }, { CHANCE_SWITCH_KEY }] = await Promise.all([import("./kpm156/reading.server.ts"), import("./reading-plan.server.ts"), import("./kpm156/reading.ts")]);
  await sql.query(`insert into bet_outside (venue, event_id, read) values ('kalshi', 'K-ALONE', $1::jsonb)`, [JSON.stringify({ state: "same", rows: [{ relation: "same", pairs: [{ outcomeId: "K-ALONE" }] }] })]);
  await job.setPairSwitch(sql, true);
  await setPlanSwitch(sql, true);
  await setSwitch(sql, CHANCE_SWITCH_KEY, true);
  const all = () => Response.json({ markets: ["K-1", "K-2", "K-ALONE"].map((ticker) => ({ ticker, status: "active", yes_bid_dollars: "0.60", yes_ask_dollars: "0.62" })) });
  await withKalshi(all, async (asked) => {
    const run = await job.runPairQuotes(sql, { now: open() });
    assert.equal(asked.length, 1, "no request more");
    assert.match(asked[0], /tickers=K-1,K-2,K-ALONE$/);
    assert.deepEqual([run.asked, run.answered, run.priced], [2, 2, 2], "the matched questions are counted as before");
    assert.match(run.note, /1 of 1 others with an outside chance priced/);
  });
  assert.deepEqual(Object.keys(await job.readPairQuotes(sql)).sort(), ["K-1", "K-2"]);
  assert.deepEqual(Object.keys(await readPlanQuotes(sql)), ["K-ALONE"]);
  assert.equal((await sql`select 1 from bet_snaps`).length, 0);
});

test("job: a refusal stops it at once, and the next run asks nothing", async () => {
  const { sql, job } = await db();
  await job.setPairSwitch(sql, true);
  await withKalshi(() => new Response("slow down", { status: 429 }), async (asked) => {
    const r = await job.runPairQuotes(sql, { now: open() });
    assert.deepEqual([r.ok, r.refused, r.requests, r.priced], [false, true, 1, 0]);
    const next = await job.runPairQuotes(sql, { now: open() });
    assert.equal(asked.length, 1);
    assert.match(next.note, /gave way/);
  });
  const { forgetRefusals, forgetTurns } = await import("./bets-guard.ts");
  forgetRefusals();
  forgetTurns();
});

test("job: at its own cap it asks nothing, and a run holding the lease keeps a second one out", async () => {
  const { sql, job } = await db();
  await job.setPairSwitch(sql, true);
  await withKalshi(both, async (asked) => {
    await sql.query(`insert into kv (key, value, at) values ('bets-pair-lease', '{"holder":"other"}'::jsonb, now())`);
    assert.match((await job.runPairQuotes(sql, { now: open() })).note, /another run/);
    await sql.query(`delete from kv where key = 'bets-pair-lease'`);
    await sql.query(`insert into kv (key, value, at) values ('bets-pair-state', $1::jsonb, now())`, [JSON.stringify({ sent: Array(100).fill(Date.now() - 60_000) })]);
    assert.match((await job.runPairQuotes(sql, { now: open() })).note, /are used/);
    const s = await job.runPairQuotes(sql, { now: open(), status: true });
    assert.deepEqual([s.ran, s.requestsDay, s.after?.pairs], [false, 100, 2]);
    assert.equal(asked.length, 0);
  });
});

test("wiring: registered before use, run after the hot quotes and before grading, and it makes a kept board stale", async () => {
  const entries = JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")).entries as Array<{ id: string }>;
  assert.ok(entries.some((e) => e.id === "2026-12-30-kpm1-matched-pair-quotes"));
  const yml = readFileSync(new URL("../../.github/workflows/bets-grade.yml", import.meta.url), "utf8");
  const at = (mode: string) => yml.indexOf(`mode=${mode}"`);
  assert.ok(at("bets-hot") > 0 && at("bets-hot") < at("pair-quotes") && at("pair-quotes") < at("bets-grade"));
  const { aliasImports } = await import("./test-pglite.ts");
  aliasImports();
  const { VALUE_BASIS_KEYS } = await import("./bet-value.server.ts");
  assert.ok((VALUE_BASIS_KEYS as readonly string[]).includes("bets-pair-quotes"));
});
