// One reader per shared host across the lanes (ownerdec1), against an in-memory Postgres (PGlite) built from the real
// migration 0352, with the real request meter (net-meter.ts meteredFetch) in front of a fake outside host. No network.
//
//   node --experimental-strip-types --test src/lib/jobs/host-lease.test.ts
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { NetMeter, meteredFetch } from "../net-meter.ts";
import { leaseNote, leaseTablesReady, leasedHost, withHostLeases } from "./host-lease.server.ts";

const YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/SPY";
const COINBASE = "https://api.exchange.coinbase.com/products/BTC-USD/ticker";
const ONE_LANE = "https://www.nasdaqtrader.com/dynamic/symdir/nasdaqlisted.txt";

async function memoryDb(withLease = true): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  if (withLease) await pg.exec(readFileSync(new URL("../../../migrations/0352_ownerdec1_host_lease.sql", import.meta.url), "utf8"));
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

/** A fake outside host: answers after `ms`, records every start and the most requests in flight at once per host. */
function fakeHost(ms: (url: string) => number = () => 25) {
  const inFlight = new Map<string, number>();
  const most = new Map<string, number>();
  const starts: Array<{ host: string; lane: string; at: number }> = [];
  const fetchFn = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const host = new URL(url).host;
    const lane = new Headers(init?.headers).get("x-lane") ?? "?";
    starts.push({ host, lane, at: Date.now() });
    inFlight.set(host, (inFlight.get(host) ?? 0) + 1);
    most.set(host, Math.max(most.get(host) ?? 0, inFlight.get(host)!));
    return new Promise<Response>((resolve, reject) => {
      const done = () => inFlight.set(host, inFlight.get(host)! - 1);
      const timer = setTimeout(() => {
        done();
        resolve(new Response("{}", { status: 200 }));
      }, ms(url));
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        done();
        reject(init.signal!.reason);
      });
    });
  }) as typeof fetch;
  return { fetchFn, inFlight, most, starts };
}

const fast = { pollMs: () => 5 };

test("two lanes running together never overlap a request to one shared host, and take turns", async () => {
  const sql = await memoryDb();
  const host = fakeHost();
  const f = meteredFetch(host.fetchFn, new NetMeter());
  const lane = (name: string) =>
    withHostLeases(sql, `lane ${name}@test`, Date.now() + 60_000, () => Promise.all(Array.from({ length: 6 }, () => f(YAHOO, { headers: { "x-lane": name } }).then((r) => r.status))), fast);
  const [a, b] = await Promise.all([lane("grade"), lane("stocks")]);
  assert.deepEqual([...a.value, ...b.value], Array(12).fill(200), "every request answered");
  assert.equal(host.most.get("query1.finance.yahoo.com"), 1, "never two requests to Yahoo in flight at once");
  assert.equal(a.stats.requests + b.stats.requests, 12);
  // First come first served: neither lane sends all six before the other sends one.
  const order = host.starts.map((s) => s.lane);
  assert.ok(order.indexOf("stocks") < order.lastIndexOf("grade") && order.indexOf("grade") < order.lastIndexOf("stocks"), `turns interleave: ${order.join(" ")}`);
  const [row] = await sql<{ requests: number; takeovers: number; timeouts: number; released: boolean }>`select requests::int as requests, takeovers, timeouts, released from host_lease where host = 'query1.finance.yahoo.com'`;
  assert.deepEqual(row, { requests: 12, takeovers: 0, timeouts: 0, released: true });
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from host_lease_wait`)[0].n, 0, "the queue is empty afterwards");
  // audit20: the six parallel requests' wait behind each other is named apart from the wait across the lanes.
  assert.match(leaseNote(a.stats), /^host lock: 6 shared-host requests one at a time across lanes, waited \d+\.\d s in all \(longest \d+\.\d s\)(, \d+\.\d s more behind the run's own requests to the same host)?$/);
});

test("a host only one lane reaches, and every request outside a lane run, go out exactly as before", async () => {
  const sql = await memoryDb();
  const host = fakeHost();
  const f = meteredFetch(host.fetchFn, new NetMeter());
  assert.equal(leasedHost("www.nasdaqtrader.com"), false);
  assert.equal(leasedHost("query1.finance.yahoo.com"), true);
  const inLane = await withHostLeases(sql, "lane stocks@test", Date.now() + 60_000, () => Promise.all([f(ONE_LANE), f(ONE_LANE), f(ONE_LANE)]), fast);
  assert.equal(host.most.get("www.nasdaqtrader.com"), 3, "not queued: no other lane reaches it");
  assert.equal(inLane.stats.requests, 0);
  // Outside any lane run (a page, or the single collector with the lanes off): no lease, no queue.
  await Promise.all([f(YAHOO), f(YAHOO)]);
  assert.equal(host.most.get("query1.finance.yahoo.com"), 2);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from host_lease`)[0].n, 0);
});

/**
 * audit25: runs two lanes of two Coinbase requests each and judges the published gap where it is kept: every grant of
 * the lease is written down on the database's own clock by a test-only trigger. The fake host's start times trail each
 * grant by a statement and a few awaits, which a loaded machine stretches by tens of ms either way; judged between two
 * such stretched starts the gap read short under load (preship failures at 9 s and more) though no rule was broken.
 * `delayMs(i)` holds the i-th request inside its turn before it leaves, as a loaded machine does.
 */
async function publishedGap(delayMs: (i: number) => number) {
  const sql = await memoryDb();
  await sql.query(`create table lease_grant (n serial primary key, at timestamptz not null)`);
  await sql.query(`create function lease_grant_log() returns trigger language plpgsql as $$ begin
      if tg_op = 'INSERT' or new.last_start is distinct from old.last_start then insert into lease_grant (at) values (new.last_start); end if;
      return new; end $$`);
  await sql.query(`create trigger lease_grant_log after insert or update on host_lease for each row execute function lease_grant_log()`);
  const host = fakeHost(() => 5);
  let k = 0;
  const late = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const ms = delayMs(k++);
    if (ms > 0) await new Promise((r) => setTimeout(r, ms));
    return host.fetchFn(input, init);
  }) as typeof fetch;
  const f = meteredFetch(late, new NetMeter());
  const lane = (name: string) => withHostLeases(sql, `lane ${name}@test`, Date.now() + 60_000, () => Promise.all([f(COINBASE), f(COINBASE)]), fast);
  await Promise.all([lane("grade"), lane("feeds")]);
  const at = host.starts.filter((s) => s.host === "api.exchange.coinbase.com").map((s) => s.at);
  assert.equal(at.length, 4);
  const grants = (await sql<{ ms: number }>`select (extract(epoch from at) * 1000)::float8 as ms from lease_grant order by n`).map((g) => g.ms);
  assert.equal(grants.length, 4, "one grant per request");
  // 1. On the database's clock, each grant came at least the published 250 ms after the one before (exact: the
  //    statement compares last_start + 250 ms with now()). Without the gap the grants come about 5 ms apart.
  for (let i = 1; i < grants.length; i++) assert.ok(grants[i] - grants[i - 1] >= 250, `grants ${(grants[i] - grants[i - 1]).toFixed(3)} ms apart`);
  // 2. Each request left only after its own grant and before the next one (1 ms for the two clocks' rounding), so no
  //    request started inside the gap the grants keep: each start is at least 250 ms after the grant before it.
  for (let i = 0; i < at.length; i++) {
    assert.ok(at[i] >= grants[i] - 1, `start ${i} came ${(grants[i] - at[i]).toFixed(3)} ms before its grant`);
    if (i + 1 < grants.length) assert.ok(at[i] <= grants[i + 1] + 1, `start ${i} came after the next grant`);
    if (i > 0) assert.ok(at[i] - grants[i - 1] >= 249, `start ${i} only ${(at[i] - grants[i - 1]).toFixed(3)} ms after the grant before it`);
  }
  assert.ok(at[3] - grants[0] >= 3 * 249, `three gaps took ${at[3] - grants[0]} ms`);
  return { at, grants };
}

test("the host's published gap holds across lanes (Coinbase: 250 ms between starts)", async () => {
  await publishedGap(() => 0);
});

test("audit25: a request that leaves late in its turn (a loaded machine) does not read as a short gap, and the gap still holds", async () => {
  // Requests 1 and 3 wait 200 ms inside their turn: between the fake host's starts the gap then reads about 50 ms (the
  // old start-to-start bound of 200 ms failed on it: research/audit25/failing-first.log), while every grant is still
  // 250 ms or more after the one before and no request leaves before its own grant.
  await publishedGap((i) => (i % 2 === 0 ? 200 : 0));
});

test("a request still in flight is aborted before its lease runs out, so the next lane never starts beside it", async () => {
  const sql = await memoryDb();
  const host = fakeHost((url) => (url.includes("slow") ? 60_000 : 10));
  const f = meteredFetch(host.fetchFn, new NetMeter());
  const opts = { ...fast, leaseMs: 400, abortMarginMs: 100 };
  const slow = withHostLeases(sql, "lane grade@test", Date.now() + 60_000, () => f(`${YAHOO}?slow=1`).then(() => "answered", (e: Error) => e.name), opts);
  await new Promise((r) => setTimeout(r, 20));
  const t0 = Date.now();
  const next = withHostLeases(sql, "lane stocks@test", Date.now() + 60_000, () => f(YAHOO).then((r) => r.status), opts);
  const [a, b] = await Promise.all([slow, next]);
  assert.equal(a.value, "TimeoutError", "the slow request was cut at its lease's end, less the margin");
  assert.equal(b.value, 200);
  assert.ok(Date.now() - t0 < 2_000);
  assert.equal(host.most.get("query1.finance.yahoo.com"), 1);
  const [row] = await sql<{ takeovers: number }>`select takeovers from host_lease where host = 'query1.finance.yahoo.com'`;
  assert.equal(row.takeovers, 0, "released, never taken over");
});

test("no turn in time: the request is not sent and fails as a timeout (never retried); the wait is counted", async () => {
  const sql = await memoryDb();
  const host = fakeHost((url) => (url.includes("slow") ? 1_000 : 10));
  const f = meteredFetch(host.fetchFn, new NetMeter());
  const holding = withHostLeases(sql, "lane grade@test", Date.now() + 60_000, () => f(`${YAHOO}?slow=1`).then((r) => r.status), fast);
  await new Promise((r) => setTimeout(r, 30));
  const waiting = await withHostLeases(sql, "lane house@test", Date.now() + 60_000, () => f(YAHOO).then(() => "sent", (e: Error) => e.name), { ...fast, maxWaitMs: 200 });
  assert.equal(waiting.value, "TimeoutError");
  assert.equal(waiting.stats.timeouts, 1);
  assert.equal((await holding).value, 200);
  assert.equal(host.starts.length, 1, "the second request never left");
  const [row] = await sql<{ timeouts: number }>`select timeouts from host_lease where host = 'query1.finance.yahoo.com'`;
  assert.equal(row.timeouts, 1);
  assert.match(leaseNote(waiting.stats), /1 not sent: no turn in time/);
});

test("a lane does not run without the lease tables, and every collector run beside the lanes takes the lock", async () => {
  assert.equal(await leaseTablesReady(await memoryDb(false)), false);
  assert.equal(await leaseTablesReady(await memoryDb(true)), true);
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  const lane = read("./run-lane.server.ts");
  assert.match(lane, /leaseTablesReady\(sql\)\)\) return \{ \.\.\.base, note: "the host lock's tables are missing/);
  assert.ok(lane.indexOf("leaseTablesReady(sql)") < lane.indexOf("claimJob(sql, { job: `lane:${lane}`"), "checked before the lane claims its window");
  // audit17: each step inside the lease scope, waited for at most until the lane's hard end.
  assert.match(lane, /withHostLeases\(sql, holder, deadline, async \(\) => \{[\s\S]{0,600}?for \(let i = 0; i < order\.length; i\+\+\) \{\n\s+const name = order\[i\];\n\s+const late = await runUntil\(runOne\(name\), hardEnd\(deadline\) - Date\.now\(\)\);/);
  assert.match(read("./tail.server.ts"), /lanesOn \? \(await \(await import\("\.\/host-lease\.server\.ts"\)\)\.withHostLeases\(sql, holder/);
  assert.match(read("../../routes/api/tick.ts"), /withHostLeases\(sql, `collector grading@/);
});

test("health names a missing lock or a lease that ran out under a request while the lanes are on", async () => {
  const { judgeJobs } = await import("./jobs-health.ts");
  const base = { mode: { lanes: true, grading: "collector" as const }, last: [], week: [], grading: [], shadow: { windows: 0, wouldSkip: 0, firstSlot: null }, undeclared: [], paused: [] };
  assert.match(judgeJobs({ ...base, locks: null }, Date.now()).text, /the host lock's tables are missing \(migration 0352\), so no lane runs/);
  const row = { host: "query1.finance.yahoo.com", holder: "lane grade@x", held: false, requests: 120, waitedMs: 9_000, maxWaitMs: 800, timeouts: 0, takeovers: 1, since: "2026-12-23T06:00:00Z", lastStart: "2026-12-23T06:05:00Z" };
  const b = judgeJobs({ ...base, locks: [row] }, Date.now());
  assert.match(b.text, /a shared host's lease ran out under a request 1 time \(two lanes may have overlapped\)/);
  assert.deepEqual({ ...b.hostLocks, hosts: b.hostLocks!.hosts.length }, { rows: 1, requests: 120, takeovers: 1, timeouts: 0, hosts: 1 });
  // Lanes off: nothing to watch; an older caller that passes no locks reads as no rows.
  assert.doesNotMatch(judgeJobs({ ...base, mode: { lanes: false, grading: "collector" }, locks: null }, Date.now()).text, /host lock/);
  assert.equal(judgeJobs(base, Date.now()).hostLocks?.rows, 0);
});
