// audit18 (audit track round 7 of 20, 2026-12-24): the carried items and audit17's ranked list, pinned on pure code,
// the stored notes' own words and an in-memory Postgres built from migrations 0352 and 0353. No request leaves the
// machine (scripts/no-real-fetch.mjs, also loaded by scripts/audit18-suite.test.mjs).
//
//   node --experimental-strip-types --test src/lib/audit18/audit18.test.ts
import "../../../scripts/no-real-fetch.mjs";
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { noteState, splitFailures, stepOfNote } from "../collector-budget.ts";
import { gatherReads, unreadNote, waitOf } from "../board-reads.ts";
import { laneVerdict, verdictWords, degradedClause } from "../jobs/lane-verdict.ts";
import { skippedFrom, judgeJobs } from "../jobs/jobs-health.ts";
import { NetMeter, meteredFetch } from "../net-meter.ts";
import { heldLongest, leaseNote, readTakeovers, tryLeaseFrom, withHostLeases, withLeaseStep } from "../jobs/host-lease.server.ts";
import { walkPair } from "../gap-math.ts";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");
const near = (a: number, b: number, what = "") => assert.ok(Math.abs(a - b) < 1e-9, `${what} ${a} is not ${b}`);

async function memoryDb(migrations = ["migrations/0352_ownerdec1_host_lease.sql", "migrations/0353_audit18_host_lease_takeover.sql"]): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  for (const m of migrations) await pg.exec(read(m));
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

// ------------------------------------------------------------------ carried: the crowd grader is "grade crowd"

test("the crowd grader's notes are the step 'grade crowd'; the daily ledger's crowd writer stays 'crowd'", () => {
  // Stored wordings (weak4 W5, audit17): before this round both were named "crowd".
  assert.equal(stepOfNote("crowd graded 0; stopped: Kalshi did not answer"), "grade crowd");
  assert.equal(stepOfNote("crowd graded 2, 1 void; stopped: Kalshi did not answer (Upstream 500)"), "grade crowd");
  assert.equal(stepOfNote("crowd graded 0; partial: Kalshi is cooling off after a refusal, the rest wait for the next run"), "grade crowd");
  assert.equal(stepOfNote("crowd 271; Kalshi could not be read for: Rates, Inflation, Jobs, Fuel, NBA, NFL"), "crowd");
  assert.deepEqual(splitFailures("via schedule · crowd graded 0; stopped: Kalshi did not answer (Upstream 500) (2.1 s)").fresh.map((f) => f.step), ["grade crowd"]);
  // The daily check's item id follows the step name (health-daily.ts: step-<name>).
  assert.match(read("src/lib/health-daily.ts"), /`step-\$\{step\.replace\(\/\[\^a-z0-9\]\+\/gi, "-"\)\.toLowerCase\(\)\}`/);
  // The other graders keep their names ("<x> graded N" -> "<x>").
  assert.equal(stepOfNote("props agree graded 3"), "props agree");
});

// ------------------------------------------------------------------ data: the crowd step names a wait as a wait

test("the crowd step's unread Kalshi groups: a wait inside the step is named as the wait, a fault by its reason", async () => {
  const cool = () => Promise.reject(new Error("Upstream cooling off after a refusal"));
  const full = () => Promise.reject(new Error("Upstream queue is full"));
  const many = () => Promise.reject(new Error("Upstream 429"));
  const broke = () => Promise.reject(new Error("Upstream 500 from https://api.elections.kalshi.com/trade-api/v2/markets?x=1"));
  const ok = () => Promise.resolve([1]);
  // Every unread group was a wait: a step cut short (degraded), not a failure.
  const waits = await gatherReads<number>([{ name: "Rates", read: cool }, { name: "Jobs", read: full }, { name: "NBA", read: many }, { name: "NFL", read: ok }]);
  assert.deepEqual(waits.unread, ["Rates", "Jobs", "NBA"]);
  const w = unreadNote("Kalshi", waits.unread, false, waits.why);
  assert.equal(w, "partial: Kalshi was cooling off after a refusal, and Kalshi's queue was full, and Kalshi asked us to wait (429); not read this run: Rates, Jobs, NBA");
  assert.equal(noteState(`crowd 240; ${w}`), "degraded");
  // A fault beside a wait still fails, and each group says why (the URL is never kept).
  const mixed = await gatherReads<number>([{ name: "Rates", read: cool }, { name: "Jobs", read: broke }]);
  const m = unreadNote("Kalshi", mixed.unread, false, mixed.why);
  assert.equal(m, "Kalshi could not be read for: Rates (cooling off after a refusal), Jobs (Upstream 500 from)");
  assert.equal(noteState(`crowd 240; ${m}`), "failed");
  assert.doesNotMatch(m, /https?:/);
  // Unchanged: no reasons kept (a read that returned null) and the pause at the step's end.
  const nulls = await gatherReads<number>([{ name: "Fuel", read: () => Promise.resolve(null) }]);
  assert.equal(unreadNote("Kalshi", nulls.unread, false, nulls.why), "Kalshi could not be read for: Fuel");
  assert.equal(unreadNote("Kalshi", ["Jobs"], true, waits.why), "partial: Kalshi is cooling off after a refusal; not read this run: Jobs");
  assert.equal(unreadNote("Kalshi", [], false, waits.why), "");
  assert.equal(waitOf("Upstream 503"), null);
  // Wired: the board's named reads throw their own error, and the crowd step passes the reasons on.
  const market = read("src/lib/market.functions.ts");
  assert.match(market, /const events = await openEventsOrThrow\(series\);/);
  assert.match(market, /\{ name: "NBA", read: \(\) => kalshiMarketsOrThrow\("series_ticker=KXNBAGAME"\) \}/);
  assert.match(market, /unreadWhy: new Map\(\[\.\.\.macroReads\.why, \.\.\.sportReads\.why\]\)/);
  assert.match(read("src/lib/ledger.server.ts"), /unreadNote\("Kalshi", unread, pausedFor\("https:\/\/api\.elections\.kalshi\.com\/trade-api\/v2\/markets"\), unreadWhy\)/);
});

// ------------------------------------------------------------------ data: the lane summary names its degraded step

test("a lane degraded by a step's own note names that step and why in its summary; skippedFrom is not misled", () => {
  // The 04:30Z feeds window of 2026-12-24: degraded, nothing named.
  const steps = [
    { name: "warm feeds", note: "warm feeds partial: 1 of 4 due jobs read; 3 wait for the next run", ran: true },
    { name: "sources5", note: "sources5 12 read", ran: true },
    { name: "halts", note: "halts: www.nasdaqtrader.com paused since 2026-12-01T10:00 (answered 403); not asked again until the pause is cleared by hand", ran: true },
  ];
  const v = laneVerdict(steps);
  assert.equal(v.status, "degraded");
  assert.deepEqual(v.stoppedShort!.map((s) => s.step), ["warm feeds", "halts"]);
  const words = verdictWords(v);
  assert.match(words, /^none skipped; stopped short: warm feeds \(warm feeds partial: 1 of 4 due jobs read\), halts \(halts: www\.nasdaqtrader\.com paused since 2026-12-01T10:00 \(answered 403\)\)$/);
  assert.deepEqual(skippedFrom(`20 steps; ${words}`), []);
  // A reason holding "skipped:" is not read as the lane's skip list.
  assert.equal(degradedClause("plays skipped: only 812 stocks loaded"), "plays skipped only 812 stocks loaded");
  // Cut short, held and failed steps keep their own lists, not this one.
  const bets = laneVerdict([{ name: "bets", note: "bets 120 stored; bet outside skipped: out of time (2 s left)", ran: true }]);
  assert.deepEqual(bets.stoppedShort, []);
  assert.equal(laneVerdict([{ name: "x", note: "x 3 stored", ran: true }]).status, "ok");
});

// ------------------------------------------------------------------ edges: a takeover names both holders (0353)

test("a lease takeover writes its own row naming the taker and the holder whose lease ran out; the lanes check reads it", async () => {
  const sql = await memoryDb();
  await sql.query(`insert into host_lease (host, holder, until, last_start, released, requests, updated_at) values ('query1.finance.yahoo.com', 'lane bets watch@1', now() - interval '2 seconds', now() - interval '32 seconds', false, 1, now())`);
  const got = await tryLeaseFrom(sql, "query1.finance.yahoo.com", "lane stocks watch@2", 30_000);
  assert.deepEqual(got, { ok: true, takenFrom: "lane bets watch@1" });
  const log = await readTakeovers(sql);
  assert.equal(log.length, 1);
  assert.equal(log[0].host, "query1.finance.yahoo.com");
  assert.equal(log[0].taker, "lane stocks watch@2");
  assert.equal(log[0].takenFrom, "lane bets watch@1");
  assert.ok(log[0].lateByS != null && log[0].lateByS >= 1.5 && log[0].lateByS < 30, `late by ${log[0].lateByS} s`);
  // A released lease taken again is not a takeover and writes nothing.
  await sql.query(`update host_lease set released = true, until = now(), last_start = now() - interval '10 seconds'`);
  assert.equal((await tryLeaseFrom(sql, "query1.finance.yahoo.com", "lane feeds watch@3", 30_000)).takenFrom, null);
  assert.equal((await readTakeovers(sql)).length, 1);
  // Before migration 0353 the lease is taken as before, and the log reads empty.
  const old = await memoryDb(["migrations/0352_ownerdec1_host_lease.sql"]);
  await old.query(`insert into host_lease (host, holder, until, last_start, released, requests, updated_at) values ('query1.finance.yahoo.com', 'lane bets watch@1', now() - interval '2 seconds', now() - interval '32 seconds', false, 1, now())`);
  assert.deepEqual(await tryLeaseFrom(old, "query1.finance.yahoo.com", "lane stocks watch@2", 30_000), { ok: true, takenFrom: "lane bets watch@1" });
  assert.deepEqual(await readTakeovers(old), []);
  // The migration is additive: one table and its index, no change to host_lease.
  const mig = read("migrations/0353_audit18_host_lease_takeover.sql");
  assert.doesNotMatch(mig.replace(/--.*$/gm, ""), /\b(alter|drop|delete|update|truncate)\b/i);
  assert.match(read("src/lib/jobs/lanes-check.server.ts"), /readTakeovers\(sql, 20\)/);
});

// ------------------------------------------------------------------ grading: which step held a shared host

test("a run's host lock note names the step that held a shared host longest; runs with no named step read as before", async () => {
  const sql = await memoryDb();
  const fetchFn = ((_: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
    const t = setTimeout(() => resolve(new Response("{}", { status: 200 })), 40);
    init?.signal?.addEventListener("abort", () => (clearTimeout(t), reject(init.signal!.reason)));
  })) as typeof fetch;
  const f = meteredFetch(fetchFn, new NetMeter());
  const y = "https://api.exchange.coinbase.com/products/BTC-USD/ticker";
  const r = await withHostLeases(sql, "collector grading@test", Date.now() + 60_000, async () => {
    await withLeaseStep("grade picks", async () => {
      for (let i = 0; i < 2; i++) await f(y).then((x) => x.text());
    });
    await withLeaseStep("grade crowd", () => f(y).then((x) => x.text()));
    return "done";
  }, { pollMs: () => 5, hosts: new Set(["api.exchange.coinbase.com"]) });
  const held = heldLongest(r.stats);
  assert.deepEqual(held.map((h) => [h.step, h.host, h.requests]), [["grade picks", "api.exchange.coinbase.com", 2], ["grade crowd", "api.exchange.coinbase.com", 1]]);
  assert.ok(held[0].heldMs >= 60, `held ${held[0].heldMs} ms`);
  // A slow runner can add "x s behind its own" when the step's own requests queue; the shape is the same.
  assert.match(leaseNote(r.stats), /held longest: grade picks on api\.exchange\.coinbase\.com \d+\.\d s \(2 requests, waited \d+\.\d s(?:, \d+\.\d s behind its own)?\); grade crowd on api\.exchange\.coinbase\.com \d+\.\d s \(1 request, waited/);
  // Without a step name the note is word for word as before (host-lease.test.ts pins its end).
  assert.doesNotMatch(leaseNote({ requests: 6, waitedMs: 0, maxWaitMs: 0, timeouts: 0, errors: 0 }), /held longest/);
  // Wired: the single collector names each step, the lanes name theirs, the grading run's note reaches the shadow row and health.
  assert.match(read("src/lib/ledger.server.ts"), /const note = await withLeaseStep\(name, \(\) => work\(plan\.until\)\);/);
  assert.match(read("src/lib/jobs/run-lane.server.ts"), /leases\.withLeaseStep\(name, \(\) => \(name === BETS_STEP/);
  assert.match(read("src/routes/api/tick.ts"), /recordShadowGrading\(sql, result\.report\.steps, started, lock\)/);
  const out = judgeJobs({ mode: { lanes: true, grading: "collector" }, last: [], week: [], grading: [], shadow: { windows: 3, wouldSkip: 0, firstSlot: "2026-12-23T07:30:00Z", lastLock: "host lock: 55 shared-host requests one at a time across lanes, held longest: grade picks on query1.finance.yahoo.com 9.0 s (20 requests, waited 4.1 s)" }, undeclared: [], paused: [] }, Date.parse("2026-12-24T08:00:00Z"));
  assert.match(String(out.shadow.lastLock), /held longest: grade picks on query1\.finance\.yahoo\.com/);
});

// ------------------------------------------------------------------ formulas: the cross walk's fees at the walked size

test("the cross-pair walk costs each leg as one order of the walked size: Kalshi's round-up once a leg, not once a stretch", () => {
  // Kalshi yes down five 1-cent levels of 20 each; Polymarket no in one level of 100: five stretches.
  const kalshi = { levels: [0.4, 0.41, 0.42, 0.43, 0.44].map((price) => ({ price, size: 20 })), rate: 0.07, roundUp: true };
  const poly = { levels: [{ price: 0.5, size: 100 }], rate: 0.05, roundUp: false };
  const walk = walkPair(kalshi, poly);
  assert.equal(walk.pairs, 100);
  const raw = 0.07 * [0.4, 0.41, 0.42, 0.43, 0.44].reduce((s, p) => s + p * (1 - p) * 20, 0);
  const kFee = Math.ceil(raw * 100 - 1e-9) / 100;
  const pFee = 0.05 * 0.5 * 0.5 * 100;
  near(walk.fees, kFee + pFee, "fees");
  // Before: each stretch rounded up on its own (five round-ups).
  const perStretch = [0.4, 0.41, 0.42, 0.43, 0.44].reduce((s, p) => s + Math.ceil(0.07 * p * (1 - p) * 20 * 100 - 1e-9) / 100, 0);
  assert.ok(perStretch > kFee, `${perStretch} vs ${kFee}`);
  near(walk.profit, 100 - (20 * (0.4 + 0.41 + 0.42 + 0.43 + 0.44) + 50) - (kFee + pFee), "profit");
  // The last step's totals are the walk's (atStake reads along them).
  near(walk.steps.at(-1)!.outlay, walk.outlay);
  // A stretch its own round-up used to eat is taken when the order's fee already covers it: one contract at a 2c gap.
  const thin = walkPair({ levels: [{ price: 0.49, size: 1 }, { price: 0.49, size: 1 }], rate: 0.07, roundUp: true }, { levels: [{ price: 0.49, size: 1 }, { price: 0.49, size: 1 }], rate: 0.07, roundUp: true });
  // 0.07 × 0.2499 = 0.0175 a contract a leg: two contracts in one order are 0.035, rounded to 0.04 a leg.
  assert.equal(thin.pairs, 0, "a 2c gap on 0.49 + 0.49 is eaten by the two legs' fees at any size");
  const wide = walkPair({ levels: [{ price: 0.45, size: 1 }, { price: 0.45, size: 3 }], rate: 0.07, roundUp: true }, { levels: [{ price: 0.5, size: 4 }], rate: 0.07, roundUp: true });
  // Four pairs at 0.95: the Kalshi round-ups fall on two orders of four (0.07 × 0.2475 × 4 = 0.0693 -> 0.07; 0.07 × 0.25 × 4 = 0.07).
  assert.equal(wide.pairs, 4);
  near(wide.fees, 0.07 + 0.07, "wide fees");
});

test("the live cross check's one-contract figure uses the list's published fee rule (Kalshi rounded up to the cent)", async () => {
  const { legFee, crossLegs } = await import("../bets-strategy.ts");
  // A 2c gap: Kalshi yes at 45c, Polymarket no at 53c (a market with no listed fee).
  const before = 0.02 - (0.07 * 0.45 * 0.55 + 0 * 0.53 * 0.47);
  const after = 0.02 - (legFee("kalshi", 0.45, 0.07) + legFee("polymarket", 0.53, 0));
  assert.ok(before > 0.002, `before: +${(before * 100).toFixed(2)}c`);
  near(after, 0, "after");
  // The same figure the stored list gives on the same prices (crossLegs).
  near(crossLegs(0.44, 0.45, 0.07, 0.47, 0.48, 0).net, after, "list");
  const src = read("src/lib/bets.server.ts");
  assert.match(src, /const fees = legFee\("kalshi", kalshiPrice, a\.rate\) \+ legFee\("polymarket", polyPrice, b\.rate\);/);
  assert.doesNotMatch(src, /a\.rate \* kalshiPrice \* \(1 - kalshiPrice\)/);
});

// ------------------------------------------------------------------ coordinator 08:04Z: takeovers with no lane stopped

test("a holder taking back its own run-out lease is not a takeover; another holder's is, and is logged", async () => {
  const { tryLeaseFrom: take } = await import("../jobs/host-lease.server.ts");
  const sql = await memoryDb();
  await sql.query(`insert into host_lease (host, holder, until, last_start, released, requests, updated_at) values ('query1.finance.yahoo.com', 'collector grading@1', now() - interval '1 second', now() - interval '31 seconds', false, 1, now())`);
  assert.deepEqual(await take(sql, "query1.finance.yahoo.com", "collector grading@1", 30_000), { ok: true, takenFrom: null });
  const [a] = await sql<{ takeovers: number }>`select takeovers from host_lease`;
  assert.equal(a.takeovers, 0, "its own lease: no second reader was ever in flight");
  assert.deepEqual(await readTakeovers(sql), []);
  await sql.query(`update host_lease set until = now() - interval '1 second', last_start = now() - interval '31 seconds'`);
  await sql.query(`delete from host_lease_wait`); // the first holder has left the queue (it ran out, it is not waiting)
  assert.equal((await take(sql, "query1.finance.yahoo.com", "lane stocks@2", 30_000)).takenFrom, "collector grading@1");
  const [b] = await sql<{ takeovers: number }>`select takeovers from host_lease`;
  assert.equal(b.takeovers, 1);
  assert.equal((await readTakeovers(sql)).length, 1);
});

test("a release says whether it landed before the lease ran out; a failed release write is retried", async () => {
  const { releaseLease, releaseWithRetry, tryLeaseFrom: take } = await import("../jobs/host-lease.server.ts");
  const sql = await memoryDb();
  assert.equal((await take(sql, "api.exchange.coinbase.com", "h1", 30_000)).ok, true);
  assert.equal(await releaseLease(sql, "api.exchange.coinbase.com", "h1", 0), "in time");
  await sql.query(`update host_lease set released = false, holder = 'h2', until = now() - interval '1 second'`);
  assert.equal(await releaseLease(sql, "api.exchange.coinbase.com", "h2", 0), "late");
  assert.equal(await releaseLease(sql, "api.exchange.coinbase.com", "h2", 0), "none");
  // A write that fails once, then lands.
  await sql.query(`update host_lease set released = false, holder = 'h3', until = now() + interval '30 seconds'`);
  let fails = 1;
  const flaky = Object.assign(((...a: unknown[]) => (sql as unknown as (...x: unknown[]) => unknown)(...a)) as unknown as Sql, { query: (t: string, p?: unknown[]) => (fails-- > 0 ? Promise.reject(new Error("fetch failed")) : sql.query(t, p ?? [])) });
  const stats = { requests: 0, waitedMs: 0, maxWaitMs: 0, timeouts: 0, errors: 0 } as import("../jobs/host-lease.server.ts").LeaseStats;
  await releaseWithRetry(flaky, "api.exchange.coinbase.com", "h3", 0, stats, [1, 1]);
  assert.equal(stats.releaseRetries, 1);
  const [row] = await sql<{ released: boolean }>`select released from host_lease`;
  assert.equal(row.released, true);
  // A write that never lands is counted (the run's end lets the lease go: releaseAllLeases).
  const dead = Object.assign(sql, {}) as Sql;
  const never = { ...dead, query: () => Promise.reject(new Error("down")) } as unknown as Sql;
  await releaseWithRetry(never, "api.exchange.coinbase.com", "h3", 0, stats, [1, 1]);
  assert.equal(stats.releaseFailed, 1);
  assert.match(leaseNote({ ...stats, requests: 2, lateReleases: 1 }), /1 release landed after the lease ran out, 1 release write retried, 1 release never landed/);
});

test("a lease try whose answer was lost lets the lease go before trying again: the next lane sees no takeover", async () => {
  const sql = await memoryDb();
  let lose = 1;
  const lossy = Object.assign(((...a: unknown[]) => (sql as unknown as (...x: unknown[]) => unknown)(...a)) as unknown as Sql, {
    query: async (t: string, p?: unknown[]) => {
      const out = await sql.query(t, p ?? []);
      // The lease statement runs in the database, and its answer is lost on the way back, once.
      if (/insert into host_lease as l/.test(t) && lose-- > 0) throw new Error("fetch failed");
      return out;
    },
  });
  const fetchFn = (() => Promise.resolve(new Response("{}", { status: 200 }))) as typeof fetch;
  const f = meteredFetch(fetchFn, new NetMeter());
  const hosts = new Set(["api.exchange.coinbase.com"]);
  const a = await withHostLeases(lossy, "lane feeds@1", Date.now() + 30_000, () => f("https://api.exchange.coinbase.com/x").then((r) => r.status), { pollMs: () => 5, hosts });
  assert.equal(a.value, 200);
  assert.equal(a.stats.errors, 1);
  assert.equal(a.stats.takeovers ?? 0, 0);
  const [row] = await sql<{ takeovers: number; released: boolean }>`select takeovers, released from host_lease`;
  assert.deepEqual([row.takeovers, row.released], [0, true]);
});

test("the re-enable check answers no on any takeover logged since the given time, naming both holders", async () => {
  const { withLoggedTakeovers } = await import("../jobs/lanes-check.server.ts");
  const ok = { ok: true, text: "no lane window would fail" };
  const log = [{ at: "2026-12-24T07:40:00.000Z", host: "query1.finance.yahoo.com", taker: "lane stocks watch@2", takenFrom: "collector grading@1" }];
  assert.equal(withLoggedTakeovers(ok, log, null).ok, true);
  assert.equal(withLoggedTakeovers(ok, log, "2026-12-24T08:00:00Z").ok, true, "before since: already known");
  const no = withLoggedTakeovers(ok, log, "2026-12-24T07:12:25Z");
  assert.equal(no.ok, false);
  assert.match(no.text, /1 lease takeover logged since 2026-12-24T07:12:25Z \(query1\.finance\.yahoo\.com: lane stocks watch@2 took it from collector grading@1\)/);
});

test("the 07:30Z window's six takeovers were the 05:00Z bets lane's stale leases: replayed as stale, and a stale lease is not counted", async () => {
  const { replayLaneRows, reEnableAnswer, staleEntry } = await import("../jobs/lane-verdict.ts");
  // The stored notes, as read at 08:30Z on 2026-12-24 (lanes-check, windows=3).
  const slot = "2026-12-24T07:30:00Z";
  const rows = [
    { job: "lane:bets", lane: "bets", slot, status: "degraded", ms: 55700, attempt: 0, killed: false, startedAt: "2026-12-24T07:38:18.729Z", note: "17 steps; none skipped; cut short: bets (bet news); host lock: 44 shared-host requests one at a time across lanes, waited 8.0 s in all (longest 1.0 s), 4 leases taken over unreleased (api.weather.gov from lane bets watch@1798088890750-552658; api.hyperliquid.xyz from lane bets watch@1798088890750-552658; www.deribit.com from lane bets watch@1798088890750-552658; bitbo.io from lane bets watch@1798088890750-552658)" },
    { job: "lane:feeds", lane: "feeds", slot, status: "degraded", ms: 48200, attempt: 0, killed: false, startedAt: "2026-12-24T07:38:18.731Z", note: "26 steps; none skipped; host lock: 105 shared-host requests one at a time across lanes, waited 2.0 s in all (longest 0.3 s), 1 lease taken over unreleased (www.okx.com from lane bets watch@1798088890750-552658)" },
    { job: "lane:grade", lane: "grade", slot, status: "ok", ms: 3400, attempt: 0, killed: false, startedAt: "2026-12-24T07:38:18.700Z", note: "20 steps; none skipped; host lock: 47 shared-host requests one at a time across lanes, waited 11.6 s in all (longest 0.8 s), 1 lease taken over unreleased (api.exchange.coinbase.com from lane bets watch@1798088890750-552658)" },
  ];
  // 1798088890750 ms = 2026-12-24T05:08:10.750Z: the 05:00Z bets lane, stopped by the host.
  assert.equal(new Date(1798088890750).toISOString(), "2026-12-24T05:08:10.750Z");
  assert.equal(staleEntry("www.okx.com from lane bets watch@1798088890750-552658", slot), true);
  assert.equal(staleEntry(`www.okx.com from lane bets watch@${Date.parse(slot) + 500_000}-1`, slot), false, "a holder of this window: a real takeover");
  const checks = replayLaneRows(rows);
  assert.ok(checks.every((c) => !c.takeovers && !c.wouldBackOff), JSON.stringify(checks.map((c) => c.takeovers)));
  assert.deepEqual(checks.map((c) => c.staleTaken?.count), [4, 1, 1]);
  // Before: "the back-off rule would still fire ... (a lease taken over: api.weather.gov from lane bets watch@...)".
  assert.equal(reEnableAnswer(checks, { guardSince: "2026-12-24T07:12:25Z", leases: { takeovers: 7, baseline: 7 } }).ok, true);
  // A takeover from a holder of the same window still answers no.
  const live = replayLaneRows([{ ...rows[1], note: rows[1].note.replace("@1798088890750-552658", `@${Date.parse(slot) + 480_000}-9`) }]);
  assert.equal(live[0].wouldBackOff, true);
  // The counter: a lease run out over STALE_LEASE_S before is taken without a takeover, and logged as stale.
  const { STALE_LEASE_S, tryLeaseFrom: take } = await import("../jobs/host-lease.server.ts");
  assert.equal(STALE_LEASE_S, 30);
  const sql = await memoryDb();
  await sql.query(`insert into host_lease (host, holder, until, last_start, released, requests, updated_at) values ('www.okx.com', 'lane bets watch@1798088890750-552658', now() - interval '2 hours', now() - interval '2 hours', false, 1, now())`);
  assert.deepEqual(await take(sql, "www.okx.com", "lane feeds watch@2", 30_000), { ok: true, takenFrom: null, staleFrom: "lane bets watch@1798088890750-552658" });
  const [row] = await sql<{ takeovers: number }>`select takeovers from host_lease`;
  assert.equal(row.takeovers, 0);
  const log = await readTakeovers(sql);
  assert.deepEqual(log.map((r) => [r.stale, r.takenFrom]), [[true, "lane bets watch@1798088890750-552658"]]);
  const { withLoggedTakeovers } = await import("../jobs/lanes-check.server.ts");
  assert.equal(withLoggedTakeovers({ ok: true, text: "x" }, log, "2000-01-01T00:00:00Z").ok, true, "a stale lease does not answer no");
  assert.match(leaseNote({ requests: 1, waitedMs: 0, maxWaitMs: 0, timeouts: 0, errors: 0, staleTaken: 1, staleFrom: ["www.okx.com from lane bets watch@1"] }), /1 stale lease let go of a stopped run, not a takeover \(www\.okx\.com from lane bets watch@1\)/);
});
