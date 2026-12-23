// audit13 item 1: the Kalshi grading backlog and the requests that crowd grading out. In-memory Postgres (PGLite) with
// every migration applied and a fake exchange; no network. Times are relative to the clock (runs the same 120 days on).
//   node --experimental-strip-types --test src/lib/audit13/grading.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readSettlements, settlePath, SETTLE_TICKERS_PER_ASK } from "../kalshi-grade-pace.ts";
import { count, forgetPacer, keptCounts, pathShape, sumCounts } from "../exchange-pacer.ts";

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600000).toISOString();
const listed = (path: string) => decodeURIComponent(new URL(`https://x${path}`).searchParams.get("tickers") ?? "").split(",").filter(Boolean);

test("readSettlements: 130 tickers in three requests of at most 60; a ticker left out of the reply is asked but unanswered", async () => {
  const paths: string[] = [];
  const tickers = Array.from({ length: 130 }, (_, i) => `T-${i}`);
  const read = await readSettlements(async (path) => {
    paths.push(path);
    return { markets: listed(path).filter((t) => t !== "T-7").map((ticker) => ({ ticker, result: "yes", status: "finalized" })) };
  }, [...tickers, "T-1"]);
  assert.equal(paths.length, 3);
  assert.deepEqual(paths.map((p) => listed(p).length), [SETTLE_TICKERS_PER_ASK, SETTLE_TICKERS_PER_ASK, 10]);
  assert.equal(read.requests, 3);
  assert.equal(read.asked.size, 130, "the repeated ticker is asked once");
  assert.equal(read.markets.size, 129);
  assert.ok(read.asked.has("T-7") && !read.markets.has("T-7"));
  assert.equal(read.error, null);
  assert.equal(settlePath(["A B", "C"]), "/markets?limit=100&tickers=A%20B,C");
});

test("readSettlements: stops at the first error and at the deadline, keeping what was answered", async () => {
  let n = 0;
  const refused = await readSettlements(async (path) => {
    n += 1;
    if (n === 2) throw new Error("Kalshi 429");
    return { markets: listed(path).map((ticker) => ({ ticker, result: "no" })) };
  }, Array.from({ length: 200 }, (_, i) => `R-${i}`));
  assert.equal(n, 2, "no third request after a refusal");
  assert.equal(refused.asked.size, 60);
  assert.match(String(refused.error), /Kalshi 429/);
  let clock = 0;
  const late = await readSettlements(async (path) => {
    clock += 10;
    return { markets: listed(path).map((ticker) => ({ ticker })) };
  }, Array.from({ length: 200 }, (_, i) => `L-${i}`), 15, () => clock);
  assert.equal(late.requests, 2);
  assert.equal(late.outOfTime, true);
});

test("the pacer counts each request's endpoint shape, ids taken out, and the health picture lists them by share", () => {
  forgetPacer();
  const K = "https://api.elections.kalshi.com/trade-api/v2";
  assert.equal(pathShape(`${K}/markets/KXFED-26DEC-T4.25`), "/markets/*");
  assert.equal(pathShape(`${K}/markets?limit=100&tickers=A,B`), "/markets?tickers");
  assert.equal(pathShape(`${K}/series/KXFED`), "/series/*");
  assert.equal(pathShape(`${K}/events?status=open&with_nested_markets=true&limit=200&cursor=abc`), "/events?cursor&status");
  assert.equal(pathShape(`${K}/markets/KX-1/orderbook?depth=25`), "/markets/*/orderbook");
  const now = Date.now();
  for (let i = 0; i < 5; i++) count("api.elections.kalshi.com", "other", "sent", now, "/markets/*");
  count("api.elections.kalshi.com", "other", "sent", now, "/series/*");
  count("api.elections.kalshi.com", "grading", "sent", now, "/markets?tickers");
  count("api.elections.kalshi.com", "grading", "refused", now);
  const out = sumCounts([keptCounts()], now + 1000);
  assert.equal(out.kalshi.day, 7, "the endpoint tallies are not counted as requests again");
  assert.deepEqual(out.kalshi.dayByShare, { lists: 0, grading: 1, live: 0, trades: 0, other: 6 });
  assert.deepEqual(out.kalshi.dayByPath, [
    { share: "other", path: "/markets/*", n: 5 },
    { share: "other", path: "/series/*", n: 1 },
    { share: "grading", path: "/markets?tickers", n: 1 },
  ]);
  assert.deepEqual(out.polymarket.dayByPath, []);
  forgetPacer();
});

async function grading() {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const server = await import("../bets.server.ts");
  const guard = await import("../bets-guard.ts");
  guard.forgetTurns();
  guard.forgetRefusals();
  const mark = (venue: string, id: string, closes: string) =>
    sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, closes_at) values ($1, $2, current_date - 1, 0.6, 0.59, 0.61, $3)`, [venue, id, closes]);
  const check = (venue: string, id: string, asked: string, verdict: string) =>
    sql.query(`insert into bet_grade_checks (venue, id, asked_at, verdict) values ($1, $2, $3, $4)`, [venue, id, asked, verdict]);
  return { sql, server, mark, check };
}

function fakeKalshi(asked: string[]) {
  return (async (input: string | URL) => {
    const url = decodeURIComponent(String(input));
    asked.push(url);
    if (url.includes("kalshi.com")) return Response.json({ markets: [] });
    if (url.includes("polymarket.com")) return Response.json([]);
    throw new Error(`no network in this test (${url})`);
  }) as typeof fetch;
}

test("gradeBets: a never-asked bet that closed 20 days ago is asked before newer ones once it waits on this site (was newest first)", async () => {
  const { sql, server, mark } = await grading();
  await mark("kalshi", "K-OLD-20D", hoursAgo(20 * 24));
  for (const i of [1, 2, 3]) await mark("kalshi", `K-NEW-${i}`, hoursAgo(3.5));
  await mark("kalshi", "K-JUST-DUE", hoursAgo(2.2)); // due, not yet on us: keeps the old newest-first order behind
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = fakeKalshi(asked);
  try {
    await server.gradeBets(sql, Date.now() + 20000, { perVenue: 1 });
  } finally {
    globalThis.fetch = real;
  }
  const k = asked.filter((u) => u.includes("kalshi.com"));
  assert.equal(k.length, 1);
  assert.ok(k[0].includes("K-OLD-20D"), `the oldest bet waiting on us goes first: ${k[0]}`);
});

test("gradeBets: past the late-first places, the rest keep never-asked-first, newest close first", async () => {
  const { sql, server, mark } = await grading();
  await mark("kalshi", "K-A", hoursAgo(2.2));
  await mark("kalshi", "K-B", hoursAgo(2.5));
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = fakeKalshi(asked);
  try {
    await server.gradeBets(sql, Date.now() + 20000, { perVenue: 1 });
  } finally {
    globalThis.fetch = real;
  }
  assert.ok(asked.find((u) => u.includes("kalshi.com"))?.includes("K-A"), "neither waits on us yet: newest close first, as before");
});

test("the backlog list: every bet health counts as on us, with its records' closes and why the queue does or does not take it", async () => {
  const { sql, mark, check } = await grading();
  const { readBacklog } = await import("./grading-backlog.server.ts");
  await mark("kalshi", "K-NEVER", hoursAgo(30)); // never asked: in the queue
  await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, closes_at) values ('kalshi', 'K-MOVED', current_date - 3, 0.6, 0.59, 0.61, $1)`, [hoursAgo(48)]); // an earlier mark's close passed ...
  await mark("kalshi", "K-MOVED", new Date(Date.now() + 5 * 86400_000).toISOString()); // ... the latest is ahead
  await mark("kalshi", "K-STALE", hoursAgo(30));
  await check("kalshi", "K-STALE", hoursAgo(3), "pending"); // pending asked 3 h ago: overdue, due now
  await mark("kalshi", "K-EX", hoursAgo(30));
  await check("kalshi", "K-EX", hoursAgo(0.5), "pending"); // on the exchange: not listed
  await sql.query(`insert into bet_results (venue, id, yes) values ('kalshi', 'K-DONE', true)`);
  await mark("kalshi", "K-DONE", hoursAgo(30)); // graded: not listed
  const b = await readBacklog(sql, { venue: "kalshi" });
  const by = Object.fromEntries(b.rows.map((r) => [r.id, r]));
  assert.deepEqual(Object.keys(by).sort(), ["K-MOVED", "K-NEVER", "K-STALE"]);
  assert.equal(by["K-NEVER"].queue, "in the queue");
  assert.equal(by["K-MOVED"].queue, "latest close ahead");
  assert.ok(by["K-MOVED"].latestClose! > by["K-MOVED"].earliestClose!);
  assert.equal(by["K-STALE"].queue, "in the queue");
  assert.equal(by["K-STALE"].verdict, "pending");
  assert.deepEqual(by["K-NEVER"].records, ["bet_marks"]);
  assert.equal(b.counts[0].onUs, 3);
  assert.deepEqual(b.counts[0].byQueue, { "in the queue": 2, "latest close ahead": 1 });
  assert.equal(b.rows[0].id, "K-MOVED", "oldest close first");
  // audit14: /api/health counts by the latest close, as the queue takes a bet, so the one whose latest close is ahead
  // is not "on us": health's count is the backlog's rows less its "latest close ahead" ones.
  const { betsPicture } = await import("../bets-health.server.ts");
  const picture = await betsPicture(sql);
  assert.equal(picture.venues.kalshi.waitingOnUs, 2);
  assert.equal(picture.venues.kalshi.waitingOnUs, b.counts[0].onUs - (b.counts[0].byQueue["latest close ahead"] ?? 0));
});

test("series fees: kalshiRates asks Kalshi only for series the kv store does not hold", async () => {
  const { sql, server } = await grading();
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now())`, [server.SERIES_FEES_KEY, JSON.stringify({ KXA: { r: 0.035, t: "quadratic", m: 0.5, at: hoursAgo(1) }, KXB: { r: null, t: "flat", m: null, at: hoursAgo(1) } })]);
  server.forgetSeriesRates();
  assert.equal(await server.seedSeriesRates(sql), 2);
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL) => {
    asked.push(String(input));
    return Response.json({ series: { fee_type: "quadratic", fee_multiplier: 1 } });
  }) as typeof fetch;
  try {
    const rates = await server.kalshiRates(["KXA-1", "KXB-2", "KXC-3"]);
    assert.equal(rates.get("KXA-1"), 0.035);
    assert.equal(rates.get("KXB-2"), 0.07, "a series kept as not costed uses the standard rate without asking");
  } finally {
    globalThis.fetch = real;
    server.forgetSeriesRates();
  }
  assert.equal(asked.length, 1);
  assert.match(asked[0], /\/series\/KXC$/);
});
