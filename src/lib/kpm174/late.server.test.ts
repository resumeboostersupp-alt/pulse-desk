// kpm174 against an in-memory Postgres with every migration and a made-up exchange. No real request is made. What it must hold: off,
// nothing changes and nobody is asked; a pause is waited out to its end; a half hour with a late read never has more requests to an
// exchange than an ordinary one; nothing runs twice; and the stores that running records read stay as they were.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";

aliasImports();
const guard = await import("../bets-guard.ts"), { refreshBets, watchGaps } = await import("../bets.server.ts"), { newestAll, newestReads } = await import("../bets-board.server.ts");
const { setPlanSwitch } = await import("../reading-plan.server.ts"), { setCoinSwitch } = await import("../kpm158/live.server.ts"), { windowSlot } = await import("../jobs/lanes.ts");
const { claimJob, finishJob } = await import("../jobs/job-runs.ts");
const { countHalfHours, halfHourCheck, keepListNote, LATE_JOB, lateStatus, runLate, setLate } = await import("./late.server.ts");
const HOST = "api.elections.kalshi.com", MIN = 60_000, HOUR = 60 * MIN, iso = (t: number) => new Date(t).toISOString();
/** The process's clock, moved to minute 12 of the present half hour at the start of each test: that is when the clock's job calls. */
const clockNow = Date.now.bind(Date);
let moved = 0;
Date.now = () => clockNow() + moved;
const twelve = () => Math.floor(Date.now() / (30 * MIN)) * 30 * MIN + 12 * MIN + 5000;
const atTwelve = () => { moved = 0; moved = twelve() - clockNow(); };
const REFUSED = "bets stored 0 Kalshi (0 pages, partial) and 11360 Polymarket (550 most traded events); an exchange refused a request; 9 closed bets taken off in 13s · gaps not checked: Kalshi refused a request a short while ago";

async function ready(coins = 30, soon = 300): Promise<Sql> {
  const sql = await migratedDb(), now = Date.now();
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, seen_at)
    select 'kalshi', 'SOON-' || i, 'S' || i, 'Q', 'Yes', 'Politics', 0.5, 0.49, 0.51, 100, 900, $1::timestamptz + make_interval(mins => i), $2::timestamptz from generate_series(1, $3::int) i`, [iso(now), iso(now - 90 * MIN), soon]);
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, match_key, fee_rate, seen_at) values
    ('kalshi','PAIR-K','PK','June?','Yes','Politics',0.405,0.4,0.41,5000,9000,$1,'june|yes',0.07,$2), ('polymarket','900','900','June?','Yes','Politics',0.465,0.46,0.47,5000,9000,$1,'june|yes',0,$2)`, [iso(now + 900 * HOUR), iso(now - 90 * MIN)]);
  const rows: Record<string, number[]> = {};
  for (let i = 0; i < coins; i += 1) rows[`kalshi|COIN-${i}`] = [0.3 + i / 100, 0, 1, now + 12 * HOUR];
  await sql.query("insert into kv (key, value, at) values ('kpm158-coins', $1::jsonb, now()), ('cash-rate', '{\"rate\":0.04,\"asOf\":\"2026-11-30\"}'::jsonb, now())", [JSON.stringify({ at: iso(now), version: "coins-own-v1", coins: {}, rows, waiting: [], missed: 0, counts: {} })]);
  await setCoinSwitch(sql, "record", true);
  await setCoinSwitch(sql, "show", true);
  await setPlanSwitch(sql, true);
  return sql;
}
/** The exchanges' lane has run in this half hour and left `note`. */
async function laneRan(sql: Sql, note: string, began = twelve() - 4 * MIN) {
  const slot = windowSlot(twelve());
  for (const job of ["lane:bets", "kalshi-list-note"]) {
    await claimJob(sql, { job, slot, lane: "bets", holder: "t", leaseMs: MIN });
    await finishJob(sql, { job, slot, holder: "t", status: "degraded", ms: 1, note });
  }
  await sql.query("update job_runs set started_at = $1", [iso(began)]);
  await sql.query("insert into collector_runs (at, ok, ms, note) values ($1, true, 1, $2)", [iso(began + 2 * MIN), `via lane bets (watch) · ${note}`]);
}
/** A refusal as bets-guard and exchange-queue keep it: `ago` before now, its pause ending `left` ms from now. */
async function refusal(sql: Sql, left: number, status = 429, challenge = false) {
  const at = Date.now() + left - guard.COOL_MS;
  await sql.query("insert into kv (key, value, at) values ('exchange-refusals', $1::jsonb, now()), ('exchange-refusal-log', $2::jsonb, now())", [JSON.stringify({ [HOST]: { at, until: at + guard.COOL_MS } }), JSON.stringify([{ at: iso(at), host: HOST, status, challenge, path: "/markets?tickers", route: "page fn x", before: null }])]);
}
type Asked = { at: number; host: string; url: string };
async function withExchange<T>(run: (asked: Asked[]) => Promise<T>, status = 200): Promise<T> {
  const real = globalThis.fetch, asked: Asked[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    asked.push({ at: Date.now(), host: url.hostname, url: url.href });
    if (status !== 200) return new Response("{}", { status });
    const names = url.searchParams.get("tickers")?.split(",");
    if (names) return Response.json({ markets: names.map((ticker) => ({ ticker, status: ticker === "SOON-20" ? "finalized" : "active", yes_bid_dollars: "0.40", yes_ask_dollars: "0.44", yes_bid_size_fp: "10", yes_ask_size_fp: "10" })) });
    if (url.pathname.endsWith("/events") && url.hostname === HOST) return Response.json({ cursor: "", events: [{ event_ticker: "PK", series_ticker: "PK", title: "June?", category: "Politics", markets: [{ ticker: "PAIR-K", status: "active", yes_sub_title: "Yes", yes_bid_dollars: "0.40", yes_ask_dollars: "0.41", last_price_dollars: "0.4", volume_fp: "900", volume_24h_fp: "50", close_time: iso(Date.now() + 900 * HOUR) }] }] });
    if (url.searchParams.has("id")) return Response.json(url.searchParams.getAll("id").map((id) => ({ id, active: true, closed: false, bestBid: 0.46, bestAsk: 0.47, clobTokenIds: '["T1","N1"]', feesEnabled: false })));
    return Response.json([]);
  }) as typeof fetch;
  try { return await run(asked); } finally { globalThis.fetch = real; }
}
const clean = () => { atTwelve(); guard.forgetRefusals(); guard.forgetTurns(); };
const kalshi = (a: Asked[]) => a.filter((x) => x.host === HOST).length, poly = (a: Asked[]) => a.filter((x) => /polymarket/.test(x.host)).length;
const noLane = async (): Promise<never> => { throw new Error("the lane must not run"); };

test("both parts off: nothing is asked, written or run, whatever the half hour looks like", async () => {
  clean();
  const sql = await ready(1, 1);
  await refusal(sql, 100);
  const before = JSON.stringify(await sql.query("select key, value from kv order by key"));
  await withExchange(async (asked) => {
    assert.deepEqual((await runLate(sql, { now: twelve(), lane: noLane })).note, "switched off");
    await laneRan(sql, REFUSED);
    assert.deepEqual((await runLate(sql, { now: twelve(), lane: noLane })).note, "switched off");
    assert.equal(asked.length, 0);
  });
  assert.equal(JSON.stringify(await sql.query("select key, value from kv order by key")), before);
  assert.deepEqual(await sql.query("select job from job_runs where job = $1", [LATE_JOB]), []);
  assert.equal((await setLate(sql, "both", true)).ok, false);
});

test("a late start: the lane is asked for once when none began, and never beside one that did", async () => {
  clean();
  const sql = await ready(1, 1);
  await setLate(sql, "start", true);
  let ran = 0;
  const lane = async () => { ran += 1; await laneRan(sql, REFUSED); return { ran: true, ok: true }; };
  assert.deepEqual([(await runLate(sql, { now: twelve(), lane })).what, ran], ["lane", 1]);
  assert.match((await runLate(sql, { now: twelve(), lane })).note, /has run/);
  assert.equal(ran, 1, "the second call of the half hour runs nothing");
  assert.match((await runLate(sql, { now: twelve() + 2 * MIN, lane })).note, /outside the lanes' window/);
  assert.equal(ran, 1);
});

test("after a pause: two requests at most, only once it is over, once a half hour; records' stores as before, visitors' lists newer", async () => {
  clean();
  const sql = await ready();
  await setLate(sql, "pause", true);
  await laneRan(sql, REFUSED);
  await refusal(sql, 1500);
  const until = Date.now() + 1500, records = [...(await newestReads(sql)).keys()], stored = JSON.stringify(await sql.query("select * from bets order by venue, id"));
  await withExchange(async (asked) => {
    const r = await runLate(sql, { now: twelve(), lane: noLane });
    assert.deepEqual([r.ran, r.what, r.requests, r.asked, r.prices], [true, "names", 2, 200, 199], r.note);
    assert.ok(asked.every((a) => a.at >= until), "not one request before the pause is over");
    const names = asked.flatMap((a) => new URL(a.url).searchParams.get("tickers")!.split(","));
    assert.ok(names.slice(0, 30).every((n) => n.startsWith("COIN-")) && /^SOON-1[01]$/.test(names[30]), `ours first, then the soonest to close that are not over yet: ${names[30]}`);
    assert.match((await runLate(sql, { now: twelve(), lane: noLane })).note, /already ran/);
    assert.equal(asked.length, 2);
  });
  assert.deepEqual([...(await newestReads(sql)).keys()], records, "what the records read has no new price");
  assert.equal(JSON.stringify(await sql.query("select * from bets order by venue, id")), stored);
  const all = await newestAll(sql);
  assert.deepEqual([all.get("kalshi|COIN-3")?.bid, all.has("kalshi|SOON-20")], [0.4, false]);
  assert.equal((await countHalfHours(sql, 1, twelve() + 12 * MIN)).at(-1)!.how, "read by name");
  clean();
});

test("requests counted: a half hour with a late read asks Kalshi and Polymarket no more than an ordinary half hour", async () => {
  // An ordinary half hour: the list refresh and the gap check, nothing refused. Then the same with Kalshi pausing, and the late read.
  const half = async (paused: boolean) => {
    clean();
    const sql = await ready();
    await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, seen_at) values
      ('kalshi','R-90','HIGH','How high?','Above 90','Politics',0.31,0.3,0.32,5000,9000,$1,$2), ('kalshi','R-100','HIGH','How high?','Above 100','Politics',0.39,0.38,0.4,5000,9000,$1,$2)`, [iso(Date.now() + 900 * HOUR), iso(Date.now() - 90 * MIN)]);
    await setLate(sql, "start", true);
    await setLate(sql, "pause", true);
    if (paused) await refusal(sql, 6000);
    return withExchange(async (asked) => {
      const note = `${await refreshBets(sql, true, Date.now() + 60_000)} · ${await watchGaps(sql)}`, lane = asked.length;
      await laneRan(sql, note);
      const late = await runLate(sql, { now: twelve(), lane: noLane });
      return { note, late, lane: kalshi(asked.slice(0, lane)), kalshi: kalshi(asked), poly: poly(asked) };
    });
  };
  await half(false); // a series' fee is asked once a process: before the two that are compared
  const usual = await half(false), after = await half(true);
  assert.match(usual.late.note, /not stopped by a refusal/);
  assert.equal(usual.kalshi, usual.lane, "an ordinary half hour gets no late read");
  assert.equal(after.lane, 0, `the paused run asked Kalshi nothing: ${after.note}`);
  assert.equal(after.late.requests, 2, after.late.note);
  assert.equal(after.kalshi, 2);
  assert.ok(after.kalshi <= usual.kalshi, `${after.kalshi} against ${usual.kalshi}`);
  assert.ok(after.poly <= usual.poly, `${after.poly} against ${usual.poly}`);
  clean();
});

test("the lane is still running at minute 12: the call waits for its list and check, not for its end; an ordinary half hour is not waited for", async () => {
  clean();
  const sql = await ready(1, 150), slot = windowSlot(twelve());
  await setLate(sql, "pause", true);
  await claimJob(sql, { job: "lane:bets", slot, lane: "bets", holder: "t", leaseMs: 5 * MIN });
  let looks = 0;
  const wait = async (n: number) => { looks += 1; moved += n; if (looks === 2) await keepListNote(sql, REFUSED.split(" · ")[0], REFUSED.split(" · ")[1]); };
  await withExchange(async (asked) => {
    assert.match((await runLate(sql, { now: twelve(), lane: noLane, wait })).note, /not refused of late/);
    assert.equal(looks, 0);
    await refusal(sql, 45_000);
    const now = Date.now(), r = await runLate(sql, { now, lane: noLane, wait });
    assert.deepEqual([r.what, r.requests, looks], ["names", 2, 3], r.note);
    assert.ok(asked.every((a) => a.at >= now + 45_000));
    assert.deepEqual(await sql.query("select status from job_runs where job = 'lane:bets'"), [{ status: "claimed" }]);
  });
  // A step that never says what it read ends the wait inside the run's own time.
  clean();
  const other = await ready(1, 1);
  await setLate(other, "pause", true);
  await claimJob(other, { job: "lane:bets", slot: windowSlot(twelve()), lane: "bets", holder: "t", leaseMs: 5 * MIN });
  await refusal(other, 10_000);
  const from = Date.now(), r = await runLate(other, { now: from, lane: noLane, wait: async (n) => { moved += n; } });
  assert.match(r.note, /still reading/);
  assert.ok(Date.now() - from < 255_000);
  clean();
});

test("no late read after a block or a challenge, past the run's own time, or while another pause runs; a new refusal ends it and is kept", async () => {
  const one = async (left: number, status: number, challenge: boolean, opts: { answer?: number; again?: boolean } = {}) => {
    clean();
    const sql = await ready(1, 150);
    await setLate(sql, "pause", true);
    await laneRan(sql, REFUSED);
    await refusal(sql, left, status, challenge);
    // `again`: while this call waits, another server is refused and shares its pause.
    const wait = opts.again ? async () => { const t = Date.now(); await sql.query("update kv set value = $1::jsonb where key = 'exchange-refusals'", [JSON.stringify({ [HOST]: { at: t, until: t + guard.COOL_MS } })]); } : undefined;
    return withExchange(async (asked) => { const r = await runLate(sql, { now: twelve(), lane: noLane, wait }); return { ...r, sent: asked.length, sql }; }, opts.answer);
  };
  for (const [status, challenge] of [[403, false], [451, false], [429, true]] as const) { const r = await one(200, status, challenge); assert.deepEqual([r.sent, r.ran], [0, false], `${status}`); assert.match(r.note, /not a plain request limit/); }
  const far = await one(280_000, 429, false);
  assert.deepEqual([far.sent, far.ran], [0, false]);
  assert.match(far.note, /after this run must be over/);
  const again = await one(300, 429, false, { again: true });
  assert.equal(again.sent, 0);
  assert.match(again.note, /pausing again/);
  const no = await one(100, 429, false, { answer: 429 });
  assert.equal(no.sent, 1, "the second request is not sent after a refusal");
  assert.match(no.note, /Kalshi refused/);
  const [kept] = (await no.sql.query("select value from kv where key = 'exchange-refusals'")) as Array<{ value: unknown }>, v = (typeof kept.value === "string" ? JSON.parse(kept.value) : kept.value) as Record<string, { until: number }>;
  assert.ok(v[HOST].until > Date.now() + 14 * MIN, "its own pause of 15 minutes is kept for everyone");
  clean();
});

test("the count over stored rows, its health row, and the status route: counts only", async () => {
  clean();
  const sql = await migratedDb(), now = Math.floor(Date.now() / (30 * MIN)) * 30 * MIN + 5 * MIN, start = (back: number) => now - 5 * MIN - back * 30 * MIN;
  const good = "bets stored 21957 Kalshi (14 pages, partial) and 8515 Polymarket (400 most traded events) in 29s";
  for (let b = 48; b >= 1; b -= 1) {
    if (b === 1) continue; // the last one: nothing began
    await sql.query("insert into collector_runs (at, ok, ms, note) values ($1, true, 1, $2)", [iso(start(b) + 11 * MIN), `via lane bets (watch) · no grading run to wait for · ${b === 2 || b === 20 ? REFUSED : good} · more`]);
    await sql.query("insert into collector_runs (at, ok, ms, note) values ($1, true, 1, $2)", [iso(start(b) + 9 * MIN), "via lane stocks (watch) · scan done"]);
  }
  const c = await halfHourCheck(sql, now);
  assert.deepEqual([c.ok, c.level, c.ageHours], [false, "amber", 1.6]);
  assert.match(c.text, /none for the last 2 half hours in a row .* not started\. Read in 4[45] of the last 4[78] half hours/);
  const s = await lateStatus(sql, now), text = JSON.stringify(s);
  assert.deepEqual([s.total.byCause["refusal, its time not kept"], s.total.longestInARow > 2, s.switches.start.on, s.switches.pause.on], [2, true, false, false]);
  assert.doesNotMatch(text, /"(price|bid|ask|yes|outcome)"/);
  await sql.query("insert into collector_runs (at, ok, ms, note) values ($1, true, 1, $2)", [iso(start(1) + 12 * MIN), `via lane bets (late start) · ${good}`]);
  assert.equal((await halfHourCheck(sql, now)).ok, true);
  assert.equal((await lateStatus(sql, now)).lateStarts, 1);
});
