// kpm3-a: one line at Kalshi for every server process, and each refusal kept with what came before it. An in-memory
// database and made-up answers; no request leaves this machine.
import "../../scripts/no-real-fetch.mjs";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { getJson, forgetRefusals, forgetTurns, isRefusal, pausedFor } from "./bets-guard.ts";
import { keptCounts, sumCounts, takeTurn } from "./exchange-pacer.ts";
import { lineWritten, LINE_PREFIX, logRefusal, noteDatabase, PAUSES_KEY, QUIET_AT, refusalKind, refusalPicture, REFUSAL_LOG_KEY, resetLine, sharePause, siteTurn, type LoggedRefusal, type Run, TURN_SQL } from "./exchange-queue.ts";
import { meteredFetch, NetMeter } from "./net-meter.ts";
import { aliasImports, migratedDb } from "./test-pglite.ts";

const K = "api.elections.kalshi.com";
const URL_ = `https://${K}/trade-api/v2/markets?limit=100&tickers=A,B`;
const runOf = (sql: { query: (t: string, p?: unknown[]) => Promise<unknown[]> }): Run => (t, p) => sql.query(t, p);
beforeEach(() => {
  resetLine();
  forgetTurns();
  forgetRefusals();
});

test("processes that ask at once get turns a gap apart, and none is given twice", async () => {
  const sql = await migratedDb();
  // Judged by the times the row gave out, not by this machine's clock: a busy machine reads its clock late.
  const slots: number[] = [];
  const run = runOf(sql);
  await run(TURN_SQL, [LINE_PREFIX + "warm", 1, 1000, "/warm", "warm"]);
  noteDatabase((async (text: string, params: unknown[]) => {
    const rows = (await run(text, params)) as Array<{ slot?: unknown }>;
    if (rows[0]?.slot != null) slots.push(Number(rows[0].slot));
    return rows;
  }) as typeof run);
  await Promise.all(Array.from({ length: 6 }, () => siteTurn(K, 400, 8000, "/markets?tickers")));
  slots.sort((a, b) => a - b);
  assert.equal(slots.length, 6);
  for (let i = 1; i < slots.length; i++) assert.ok(slots[i] - slots[i - 1] >= 399, `turn ${i} came ${slots[i] - slots[i - 1]} ms after the one before`);
  const [row] = await sql.query<{ value: { turns: Array<[number, string]> } }>(`select value from kv where key = $1`, [LINE_PREFIX + K]);
  const at = row.value.turns.map((t) => t[0]).sort((a, b) => a - b);
  assert.equal(at.length, 6);
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= 399, "the row's own times are a full gap apart");
});

test("a line longer than the wait gives no turn and is not made longer", async () => {
  const sql = await migratedDb();
  noteDatabase(runOf(sql));
  for (let i = 0; i < 3; i++) assert.equal((await siteTurn(K, 5000, 60_000, "/x")).kind, "turn");
  const read = async () => (await sql.query<{ value: { next: number } }>(`select value from kv where key = $1`, [LINE_PREFIX + K]))[0].value.next;
  const before = await read();
  assert.equal((await siteTurn(K, 5000, 1000, "/x")).kind, "full");
  assert.equal(await read(), before);
});

test("a kept time far in the future holds nobody for more than a minute", async () => {
  const sql = await migratedDb();
  noteDatabase(runOf(sql));
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now())`, [LINE_PREFIX + K, JSON.stringify({ next: Date.now() + 9e9, turns: "not a list" })]);
  const t = await siteTurn(K, 400, 61_000, "/x");
  // A row that is not a list of turns is not read: the process keeps its own pace.
  assert.equal(t.kind, "alone");
  await sql.query(`update kv set value = $2::jsonb where key = $1`, [LINE_PREFIX + K, JSON.stringify({ next: Date.now() + 9e9, turns: [] })]);
  const u = await siteTurn(K, 400, 61_000, "/x");
  assert.ok(u.kind === "turn" && u.wait <= 60_100);
});

test("one process's refusal stops the next request of another, which had not heard", async () => {
  const sql = await migratedDb();
  noteDatabase(runOf(sql));
  const now = Date.now();
  sharePause(K, now, now + 15 * 60_000);
  await lineWritten();
  assert.equal(pausedFor(URL_), false, "this process has not heard");
  assert.equal(await takeTurn(URL_, "other", 5000), false);
  assert.equal(pausedFor(URL_), true, "and now it has");
  const real = globalThis.fetch;
  let sent = 0;
  globalThis.fetch = (async () => (sent++, Response.json({}))) as typeof fetch;
  try {
    assert.deepEqual(await getJson(URL_), { status: 429, body: null, skipped: true });
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(sent, 0);
  // Its end is not moved by being heard of.
  const [row] = await sql.query<{ value: Record<string, { until: number }> }>(`select value from kv where key = $1`, [PAUSES_KEY]);
  assert.equal(row.value[K].until, now + 15 * 60_000);
});

test("a database that is asleep, slow or broken is not waited for: the process's own pace holds and the count says so", async () => {
  assert.equal((await siteTurn(K, 400, 5000, "/x")).kind, "alone", "never used");
  let asked = 0;
  noteDatabase(async () => (asked++, []), Date.now() - 120_000);
  assert.equal((await siteTurn(K, 400, 5000, "/x")).kind, "alone");
  assert.equal(asked, 0, "a sleeping database is not woken");
  noteDatabase(async () => { throw new Error("down"); });
  assert.equal(await takeTurn(URL_, "other", 5000), true);
  const k = sumCounts([keptCounts()], Date.now()).kalshi;
  assert.equal(k.day, 1);
  assert.equal(k.aloneDay, 1);
  noteDatabase(() => new Promise(() => undefined));
  const t0 = Date.now();
  assert.equal((await siteTurn(K, 400, 5000, "/x")).kind, "alone");
  assert.ok(Date.now() - t0 < 3000);
});

test("Polymarket and every other host never touch the line", async () => {
  let asked = 0;
  noteDatabase(async () => (asked++, []));
  assert.equal(await takeTurn("https://gamma-api.polymarket.com/markets", "other", 5000), true);
  assert.equal(await takeTurn("https://api.example.com/x", "other", 5000), true);
  assert.equal(asked, 0);
});

test("a refusal is kept with its status, words, who asked and the ten seconds before, and tells the others at once", async () => {
  const sql = await migratedDb();
  const run = runOf(sql);
  noteDatabase(run);
  // Another process: three turns just now and one long ago.
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now())`, [LINE_PREFIX + K, JSON.stringify({ next: 0, turns: [[Date.now() - 60_000, "old /x"], [Date.now() - 3000, "jobs:lane=bets /events?cursor&status"], [Date.now() - 2000, "jobs:lane=bets /events?cursor&status"]] })]);
  const real = globalThis.fetch;
  globalThis.fetch = meteredFetch((async () => new Response("<h1>Too  many</h1> requests", { status: 429, headers: { "retry-after": "45", server: "edge" } })) as typeof fetch, new NetMeter(), true);
  try {
    assert.equal((await getJson(URL_)).status, 429);
    for (let i = 0; i < 50 && !(await sql.query(`select 1 from kv where key = $1`, [REFUSAL_LOG_KEY])).length; i++) await new Promise((r) => setTimeout(r, 20));
    await lineWritten();
  } finally {
    globalThis.fetch = real;
  }
  const [row] = await sql.query<{ value: LoggedRefusal[] }>(`select value from kv where key = $1`, [REFUSAL_LOG_KEY]);
  assert.equal(row.value.length, 1);
  const r = row.value[0];
  assert.deepEqual([r.host, r.status, r.challenge, r.path, r.retryAfterSec, r.says, r.server, r.own10s], [K, 429, false, "/markets?tickers", 45, "Too many requests", "edge", 1]);
  assert.deepEqual(r.before, { "jobs:lane=bets /events?cursor&status": 2, "unknown /markets?tickers": 1 });
  const [p] = await sql.query<{ value: Record<string, { at: number; until: number }> }>(`select value from kv where key = $1`, [PAUSES_KEY]);
  assert.equal(p.value[K].until - p.value[K].at, 45_000, "for as long as Kalshi asked");
  assert.ok(!JSON.stringify(row.value).includes("A,B"), "no market is written down");
});

test("the log keeps the newest and stays short", async () => {
  const sql = await migratedDb();
  noteDatabase(runOf(sql));
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now())`, [REFUSAL_LOG_KEY, JSON.stringify(Array.from({ length: 120 }, (_, i) => ({ n: i })))]);
  logRefusal({ host: K, status: 429, challenge: false, path: "/x", retryAfterSec: null });
  await lineWritten();
  const [row] = await sql.query<{ value: Array<{ n?: number; path?: string }> }>(`select value from kv where key = $1`, [REFUSAL_LOG_KEY]);
  assert.equal(row.value.length, 120);
  assert.equal(row.value[0].n, 1);
  assert.equal(row.value.at(-1)!.path, "/x");
  assert.equal((row.value.at(-1) as unknown as LoggedRefusal).before, null, "no line row: not known, never nought");
});

test("a limit and a block are told apart, and a limit met while the site was quiet is counted", () => {
  assert.deepEqual([429, 418, 403, 451].map((s) => refusalKind(s, false)), ["limit", "limit", "block", "block"]);
  assert.equal(refusalKind(429, true), "block", "a bot check is no pace matter, whatever its status");
  assert.deepEqual([429, 418, 403, 451, 404, 500, 200].map(isRefusal), [true, true, true, true, false, false, false]);
  const now = Date.now();
  const r = (ago: number, status: number, before: Record<string, number> | null): LoggedRefusal => ({ at: new Date(now - ago).toISOString(), host: K, status, challenge: false, path: "/markets", route: "tick", retryAfterSec: null, says: "", server: "", own10s: 1, before });
  const p = refusalPicture([r(3600_000, 429, { a: QUIET_AT }), r(2 * 86_400_000, 429, { a: QUIET_AT, b: 1 }), r(3 * 86_400_000, 429, null), r(4 * 86_400_000, 403, { a: 1 }), r(9 * 86_400_000, 429, { a: 1 }), "junk", { ...r(1, 429, null), host: "other.example" }], now);
  assert.deepEqual([p.day, p.week, p.limits, p.blocks, p.known, p.quiet, p.last.length], [1, 4, 3, 1, 2, 1, 5]);
});

test("a closed-market request holds a hundred, and a fee nobody trades on is read every four weeks", async () => {
  aliasImports();
  const { gradeBets, KALSHI_GRADE_BATCH, seriesFeeDue } = await import("./bets.server.ts");
  assert.equal(KALSHI_GRADE_BATCH, 100);
  const sql = await migratedDb();
  await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, closes_at) select 'kalshi', 'KXT-' || g, current_date - 1, 0.5, 0.49, 0.51, now() - interval '5 hours' from generate_series(1, 250) g`);
  const real = globalThis.fetch;
  const asked: number[] = [];
  globalThis.fetch = (async (u: string) => {
    const tickers = (new URL(String(u)).searchParams.get("tickers") ?? "").split(",");
    asked.push(tickers.length);
    return Response.json({ markets: tickers.map((ticker) => ({ ticker, status: "finalized", result: "yes" })) });
  }) as typeof fetch;
  try {
    assert.match(await gradeBets(sql as never, Date.now() + 25_000), /graded 250 of 250/);
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(asked, [100, 100, 50]);
  const now = Date.now();
  const ago = (d: number) => new Date(now - d * 86_400_000).toISOString();
  assert.deepEqual([seriesFeeDue(undefined, 0, now), seriesFeeDue(ago(8), 5, now), seriesFeeDue(ago(6), 5, now), seriesFeeDue(ago(8), 0, now), seriesFeeDue(ago(29), 0, now), seriesFeeDue("not a date", 0, now)], [true, true, false, false, true, true]);
});

const CALLER = Symbol.for("pulse-desk.net-meter.caller");
test("a page never waits more than two seconds for its turn, nor half a second for the row; a job keeps its own patience", async () => {
  const sql = await migratedDb();
  const g = globalThis as unknown as Record<symbol, unknown>;
  const real = g[CALLER];
  const timed = async (url: string, max: number) => {
    const t = performance.now();
    const went = await takeTurn(url, "other", max);
    return { went, ms: performance.now() - t };
  };
  try {
    // Somebody else holds the next eight turns: 3.2 seconds of line.
    noteDatabase(runOf(sql));
    const line = (ahead: number) => sql.query(`insert into kv (key, value, at) values ($1, jsonb_build_object('next', extract(epoch from clock_timestamp()) * 1000 + $2::float8, 'turns', '[]'::jsonb), now()) on conflict (key) do update set value = excluded.value`, [LINE_PREFIX + K, ahead]);
    g[CALLER] = () => "page fn abc";
    await line(60_000);
    const page = await timed(URL_, 8000);
    assert.equal(page.went, false, "it is not sent, and the page shows what is stored");
    assert.ok(page.ms < 2500, `${page.ms}`);
    // A row that never answers costs a page half a second; then the request goes at its own process's pace.
    forgetTurns();
    noteDatabase(() => new Promise(() => undefined));
    const mute = await timed(URL_, 8000);
    assert.equal(mute.went, true);
    assert.ok(mute.ms < 1400, `${mute.ms}`);
    // Its own process's line counts too: a page's ninth request at once is not sent.
    forgetTurns();
    resetLine();
    const burst = await Promise.all(Array.from({ length: 9 }, () => timed(URL_, 8000)));
    assert.ok(burst.every((b) => b.ms < 2500));
    assert.equal(burst.filter((b) => b.went).length, 6);
    // A job waits as long as it said it would.
    g[CALLER] = () => "jobs:mode=bets-grade";
    forgetTurns();
    noteDatabase(runOf(sql));
    await line(2600);
    const job = await timed(URL_, 8000);
    assert.ok(job.went && job.ms > 2000, `${job.ms}`);
  } finally {
    g[CALLER] = real;
  }
});

test("the busiest ten minutes counted, all started at one moment, still end inside every run's time", () => {
  // 0.403 requests a second over ten minutes (2026-12-30 09:30Z) is 242 requests. Here they start together, each process
  // asking its next one when the last is answered: the lists' run, the three grading calls, the hot quotes, the matched
  // questions, and eight pages with six each. The line is TURN_SQL's own rule: the next free moment, then 400 ms on.
  const ANSWER = 300;
  const grading = [3, 4, 4];
  const small = [2, 2, ...Array.from({ length: 8 }, () => 6)];
  const lists = 242 - [...grading, ...small].reduce((a, b) => a + b, 0);
  let next = 0;
  const jobs = [{ name: "lists", left: lists, at: 0 }, { name: "grading", left: grading.reduce((a, b) => a + b, 0), at: 0 }, ...small.map((left, i) => ({ name: `small ${i}`, left, at: 0 }))];
  const end: Record<string, number> = {};
  while (jobs.some((j) => j.left > 0)) {
    const j = jobs.filter((x) => x.left > 0).sort((a, b) => a.at - b.at)[0];
    const turn = Math.max(next, j.at);
    next = turn + 400;
    j.at = turn + ANSWER;
    if (--j.left === 0) end[j.name] = j.at / 1000;
  }
  assert.ok(next / 1000 < 100, `the line is empty after ${next / 1000} s of 600`);
  // One grading call may take 50 s (GRADE_JOB_MS); the three together must end before :07, five minutes after :02.
  assert.ok(end.grading < 50, `${end.grading}`);
  assert.ok(end.lists < 120, `${end.lists}`);
});
