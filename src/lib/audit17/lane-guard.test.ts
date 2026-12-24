// audit17 item 1 (coordinator, 2026-12-24 05:34Z: the lanes were switched off again): the 05:00Z bets lane ran past the
// host's 300 s limit and was stopped with a shared host's lease held, so the lease ran out under the next lane (one
// takeover). Fixed three ways, pinned here on an in-memory Postgres built from migration 0352 with the real request
// meter in front of a fake host: a lane leaves a step still running at its deadline, a lease is never longer than the
// run has left, and a run's end aborts its requests and lets every lease go. The re-enable check replays takeovers.
//
//   node --experimental-strip-types --test src/lib/audit17/lane-guard.test.ts
import "../../../scripts/no-real-fetch.mjs"; // no request leaves the machine (scripts/fetch-guard.test.mjs)
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { NetMeter, meteredFetch } from "../net-meter.ts";
import { ABORT_MARGIN_MS, LEASE_MS, leaseFor, leaseNote, releaseAllLeases, tryLeaseFrom, withHostLeases } from "../jobs/host-lease.server.ts";
import { reEnableAnswer, replayLaneRows, type StoredLaneRow } from "../jobs/lane-verdict.ts";
import { FUNCTION_MAX_MS, TICK_MS } from "../function-limits.ts";
import { LANE_MS } from "../jobs/lanes.ts";

const YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/SPY";
const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(read("migrations/0352_ownerdec1_host_lease.sql"));
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

/** A fake host that answers after `ms` and honours the request's abort signal. */
function slowHost(ms: number) {
  let aborted = 0;
  const fetchFn = ((_: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => resolve(new Response("{}", { status: 200 })), ms);
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        aborted++;
        reject(init.signal!.reason);
      });
    })) as typeof fetch;
  return { fetchFn, aborted: () => aborted };
}

test("the run-lane module: a step still running at the deadline is left, and the deadline is well under the host's limit", async () => {
  const lane = read("src/lib/jobs/run-lane.server.ts");
  const guard = read("src/lib/jobs/lane-guard.ts");
  assert.match(lane, /const late = await runUntil\(runOne\(name\), hardEnd\(deadline\) - Date\.now\(\)\);/);
  assert.match(lane, /left running at the lane's deadline so the lane could finish and release its leases/);
  assert.match(lane, /left running at the deadline: \$\{lateSteps\.join\(", "\)\}/);
  // The deadline, its grace and the closing writes fit under the limit: 270 s + 5 s leaves 25 s.
  const { LANE_STEP_GRACE_MS } = { LANE_STEP_GRACE_MS: Number(/export const LANE_STEP_GRACE_MS = ([\d_]+);/.exec(guard)![1].replace(/_/g, "")) };
  assert.equal(LANE_MS, TICK_MS);
  assert.ok(FUNCTION_MAX_MS - (LANE_MS + LANE_STEP_GRACE_MS) >= 20_000, `only ${FUNCTION_MAX_MS - LANE_MS - LANE_STEP_GRACE_MS} ms left for the closing writes`);
});

test("runUntil: a step that ends in time is waited for; one still running is reported late and left", async () => {
  const { runUntil } = await import("../jobs/lane-guard.ts");
  assert.equal(await runUntil(new Promise((r) => setTimeout(r, 10)), 200), false);
  assert.equal(await runUntil(Promise.reject(new Error("x")), 200), false, "a thrown step is the step's own result, not lateness");
  const t0 = Date.now();
  assert.equal(await runUntil(new Promise((r) => setTimeout(r, 2_000)), 50), true);
  assert.ok(Date.now() - t0 < 1_000);
});

test("no lease is taken for longer than the run has left; with too little left the request is not sent", () => {
  assert.equal(leaseFor(30_000, 120_000, 3_000), 30_000);
  assert.equal(leaseFor(30_000, 10_000, 3_000), 13_000, "aborted 3 s before the lease: at the run's deadline");
  assert.equal(leaseFor(30_000, 500, 3_000), null);
  assert.equal(leaseFor(400, 10_000, 100), 400, "short test leases keep their length");
  // The release (one database write) has 8 s after the abort; a request may run 22 s of its 30 s lease.
  assert.deepEqual([LEASE_MS, ABORT_MARGIN_MS], [30_000, 8_000]);
});

test("a run near its deadline aborts its request at the deadline, and its end lets every lease go: no takeover after it", async () => {
  const sql = await memoryDb();
  const host = slowHost(60_000);
  const f = meteredFetch(host.fetchFn, new NetMeter());
  const t0 = Date.now();
  const a = await withHostLeases(sql, "lane bets@test", Date.now() + 1_500, () => f(YAHOO).then(() => "answered", (e: Error) => e.name), { pollMs: () => 5 });
  assert.equal(a.value, "TimeoutError", "cut at the run's deadline, not at the 30 s lease");
  assert.ok(Date.now() - t0 < 5_000, `took ${Date.now() - t0} ms`);
  const [row] = await sql<{ released: boolean; holder: string }>`select released, holder from host_lease where host = 'query1.finance.yahoo.com'`;
  assert.equal(row.released, true);
  const b = await withHostLeases(sql, "lane stocks@test", Date.now() + 30_000, () => f(YAHOO.replace("SPY", "QQQ")).then(() => "x", (e: Error) => e.name), { pollMs: () => 5, leaseMs: 400, abortMarginMs: 100 });
  assert.equal(b.value, "TimeoutError");
  assert.equal(b.stats.takeovers ?? 0, 0);
  const [after] = await sql<{ takeovers: number }>`select takeovers from host_lease where host = 'query1.finance.yahoo.com'`;
  assert.equal(after.takeovers, 0);
});

test("a run that ends while a step still sends: its request is aborted and its lease let go at once", async () => {
  const sql = await memoryDb();
  const host = slowHost(60_000);
  const f = meteredFetch(host.fetchFn, new NetMeter());
  let orphan: Promise<string> | null = null;
  // The lane's own work returns while the step's request is still out (a step left at the deadline).
  await withHostLeases(sql, "lane bets@test", Date.now() + 60_000, async () => {
    orphan = f(YAHOO).then(() => "answered", (e: Error) => e.name);
    await new Promise((r) => setTimeout(r, 100));
  }, { pollMs: () => 5 });
  assert.equal(await orphan!, "AbortError");
  assert.equal(host.aborted(), 1);
  const [row] = await sql<{ released: boolean }>`select released from host_lease where host = 'query1.finance.yahoo.com'`;
  assert.equal(row.released, true);
});

test("a lease taken over unreleased says from whom; the lane note names it; release-all lets go of a holder's leases", async () => {
  const sql = await memoryDb();
  // The stopped lane: its lease row left unreleased and already run out (as the host leaves it).
  await sql.query(`insert into host_lease (host, holder, until, last_start, released, requests, updated_at) values ('query1.finance.yahoo.com', 'lane bets watch@1', now() - interval '1 second', now() - interval '31 seconds', false, 1, now())`);
  const got = await tryLeaseFrom(sql, "query1.finance.yahoo.com", "lane stocks watch@2", 30_000);
  assert.deepEqual(got, { ok: true, takenFrom: "lane bets watch@1" });
  const [row] = await sql<{ takeovers: number }>`select takeovers from host_lease where host = 'query1.finance.yahoo.com'`;
  assert.equal(row.takeovers, 1);
  assert.equal(await releaseAllLeases(sql, "lane stocks watch@2"), 1);
  const again = await tryLeaseFrom(sql, "query1.finance.yahoo.com", "lane feeds watch@3", 30_000);
  assert.equal(again.takenFrom, null, "a released lease is not a takeover");
  assert.match(leaseNote({ requests: 3, waitedMs: 0, maxWaitMs: 0, timeouts: 0, errors: 0, takeovers: 1, takenFrom: ["query1.finance.yahoo.com from lane bets watch@1"] }), /1 lease taken over unreleased \(query1\.finance\.yahoo\.com from lane bets watch@1\)/);
});

test("the re-enable check replays takeovers: a window whose note names one would switch the lanes off; a stopped window shows its timeline", () => {
  const slot = "2026-12-24T05:00:00Z";
  const at = (s: number) => new Date(Date.parse("2026-12-24T05:06:00Z") + s * 1000).toISOString();
  const rows: StoredLaneRow[] = [
    { job: "lane:bets", lane: "bets", slot, status: "claimed", ms: null, note: null, attempt: 0, killed: true, startedAt: at(0) },
    { job: "bet media", lane: "bets", slot, status: "ok", ms: 4000, note: "bet media 12", attempt: 0, killed: false, startedAt: at(151) },
    { job: "bets", lane: "bets", slot, status: "claimed", ms: null, note: null, attempt: 0, killed: true, startedAt: at(156) },
    { job: "lane:stocks", lane: "stocks", slot, status: "degraded", ms: 103200, note: "57 steps; none skipped; host lock: 28 shared-host requests one at a time across lanes, waited 1.2 s in all (longest 0.2 s), 1 lease taken over unreleased (query1.finance.yahoo.com from lane bets watch@1798088890751-1)", attempt: 0, killed: false, startedAt: at(2) },
  ];
  const checks = replayLaneRows(rows);
  const bets = checks.find((c) => c.lane === "bets")!;
  assert.deepEqual(bets.stopped?.timeline.map((t) => [t.step, t.startS, t.status]), [["bet media", 151, "ok"], ["bets", 156, "stopped by the host"]]);
  const stocks = checks.find((c) => c.lane === "stocks")!;
  assert.deepEqual(stocks.takeovers, { count: 1, from: "query1.finance.yahoo.com from lane bets watch@1798088890751-1" });
  assert.equal(stocks.wouldBackOff, true);
  const a = reEnableAnswer(checks);
  assert.equal(a.ok, false);
  assert.match(a.text, /stocks 2026-12-24T05:00:00Z \(a lease taken over: query1\.finance\.yahoo\.com from lane bets/);
  // Without the takeover, the same windows pass and the stop is named.
  const clean = replayLaneRows(rows.map((r) => (r.job === "lane:stocks" ? { ...r, note: "57 steps; none skipped" } : r)));
  const guard = "2026-12-24T06:15:00Z";
  assert.equal(reEnableAnswer(clean).ok, false, "the stopped bets window answers no until replayed under the guard");
  assert.equal(reEnableAnswer(clean, { guardSince: guard }).ok, true);
  // host_lease's counts never reset: the 05:00Z takeover (1) is the baseline; one more answers no.
  assert.equal(reEnableAnswer(clean, { guardSince: guard, leases: { takeovers: 1 } }).ok, false);
  assert.match(reEnableAnswer(clean, { guardSince: guard, leases: { takeovers: 1 } }).text, /^1 lease takeover across the lanes on record \(give takeovers=<the count last read>/);
  const ok = reEnableAnswer(clean, { guardSince: guard, leases: { takeovers: 1, baseline: 1 } });
  assert.equal(ok.ok, true);
  assert.match(ok.text, /; no new lease takeover \(1 on record\)$/);
  assert.deepEqual(reEnableAnswer(clean, { guardSince: guard, leases: { takeovers: 2, baseline: 1 } }), { ok: false, text: "1 lease takeover across the lanes since the count of 1" });
  const check = read("src/lib/jobs/lanes-check.server.ts");
  assert.match(check, /from host_lease where takeovers > 0 or timeouts > 0/);
  assert.match(check, /reEnableAnswer\(checks, \{ guardSince, leases: takeovers == null \? null : \{ takeovers, baseline \} \}\)/);
  assert.match(read("src/routes/api/collect.ts"), /since: params\.get\("since"\), takeovers: params\.get\("takeovers"\) == null \? null : Number\(params\.get\("takeovers"\)\)/);
});
