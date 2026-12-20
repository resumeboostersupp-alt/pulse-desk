// The lanes' run records and host_state against an in-memory Postgres (PGlite), built from the real migrations 0047 and
// 0048. No network.
//
//   node --experimental-strip-types --test src/lib/jobs/job-runs.test.ts
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { claimJob, finishJob, inBackoff, noteRefusals, pausedHosts, readCursor, recentFailures, skipJob } from "./job-runs.ts";

async function memoryDb(): Promise<{ sql: Sql; exec: (q: string) => Promise<unknown> }> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  for (const f of ["0047_job_runs.sql", "0048_host_state.sql"]) await pg.exec(readFileSync(new URL(`../../../migrations/${f}`, import.meta.url), "utf8"));
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return { sql, exec: (q) => pg.exec(q) };
}

const SLOT = "2026-12-08T12:00:00.000Z";

test("a job-slot is claimed once: two callers together, one wins; a finished slot never runs again; a stopped one does", async () => {
  const { sql, exec } = await memoryDb();
  const c = (holder: string) => claimJob(sql, { job: "lane:stocks", slot: SLOT, lane: "stocks", holder, leaseMs: 360_000 });
  const [a, b] = await Promise.all([c("a"), c("b")]);
  assert.equal(Number(a) + Number(b), 1);
  assert.equal(await c("c"), false, "held");
  const winner = a ? "a" : "b";
  await finishJob(sql, { job: "lane:stocks", slot: SLOT, holder: "someone else", status: "ok", ms: 1, note: "x" });
  const [still] = await sql<{ status: string }>`select status from job_runs where job = 'lane:stocks'`;
  assert.equal(still.status, "claimed", "only the holder finishes");
  await finishJob(sql, { job: "lane:stocks", slot: SLOT, holder: winner, status: "degraded", ms: 120_400, note: "40 steps; skipped: plays", hosts: { "query1.finance.yahoo.com": { requests: 12, refusals: 0 } } });
  assert.equal(await c("d"), false, "a finished slot is not run twice");
  const [row] = await sql<{ status: string; ms: number; hosts: unknown }>`select status, ms, hosts from job_runs where job = 'lane:stocks'`;
  assert.equal(row.status, "degraded");
  assert.equal(row.ms, 120400);
  assert.deepEqual(row.hosts, { "query1.finance.yahoo.com": { requests: 12, refusals: 0 } });
  // A claim the host stopped (lease passed, never finished) may be taken again.
  assert.equal(await claimJob(sql, { job: "lane:feeds", slot: SLOT, lane: "feeds", holder: "e", leaseMs: 360_000 }), true);
  assert.equal(await claimJob(sql, { job: "lane:feeds", slot: SLOT, lane: "feeds", holder: "f", leaseMs: 360_000 }), false);
  await exec(`update job_runs set lease_until = now() - interval '1 second' where job = 'lane:feeds'`);
  assert.equal(await claimJob(sql, { job: "lane:feeds", slot: SLOT, lane: "feeds", holder: "f", leaseMs: 360_000 }), true);
  // The next window is a new slot.
  assert.equal(await claimJob(sql, { job: "lane:stocks", slot: "2026-12-08T12:30:00.000Z", lane: "stocks", holder: "g", leaseMs: 360_000 }), true);
});

test("backoff: retried next window after one thrown run, then waits 1 and 3 windows; skipped rows do not reset it", async () => {
  const { sql } = await memoryDb();
  const at = (i: number) => new Date(Date.parse(SLOT) + i * 1_800_000).toISOString();
  const run = async (i: number, attempt: number) => {
    await claimJob(sql, { job: "halts", slot: at(i), lane: "stocks", holder: `h${i}`, leaseMs: 60_000 });
    await finishJob(sql, { job: "halts", slot: at(i), holder: `h${i}`, status: attempt ? "failed" : "ok", ms: 5, note: attempt ? "halts failed: boom" : "halts 3", attempt });
  };
  await run(0, 1);
  let last = (await recentFailures(sql, ["halts"], at(1))).get("halts");
  assert.deepEqual(last, { attempt: 1, slot: at(0) });
  assert.equal(inBackoff(last, at(1)), false, "one failure: retried the next window");
  await run(1, 2);
  last = (await recentFailures(sql, ["halts"], at(2))).get("halts");
  assert.equal(inBackoff(last, at(2)), true, "two in a row: sits one window out");
  await skipJob(sql, { job: "halts", slot: at(2), lane: "stocks", note: "halts skipped: waiting", attempt: 2 });
  last = (await recentFailures(sql, ["halts"], at(3))).get("halts");
  assert.deepEqual(last, { attempt: 2, slot: at(1) }, "the skipped row is not a run");
  assert.equal(inBackoff(last, at(3)), false);
  await run(3, 3);
  last = (await recentFailures(sql, ["halts"], at(4))).get("halts");
  assert.equal(inBackoff(last, at(4)), true);
  assert.equal(inBackoff(last, at(6)), true);
  assert.equal(inBackoff(last, at(7)), false, "three in a row: three windows out, then retried");
  await run(7, 0);
  assert.equal(inBackoff((await recentFailures(sql, ["halts"], at(8))).get("halts"), at(8)), false);
});

test("cursor: the newest kept cursor of a job", async () => {
  const { sql } = await memoryDb();
  assert.equal(await readCursor(sql, "kalshi walk"), null);
  await claimJob(sql, { job: "kalshi walk", slot: SLOT, lane: "bets", holder: "a", leaseMs: 60_000 });
  await finishJob(sql, { job: "kalshi walk", slot: SLOT, holder: "a", status: "degraded", ms: 1, note: "partial", cursor: { page: "abc" } });
  assert.deepEqual(await readCursor(sql, "kalshi walk"), { page: "abc" });
});

test("host_state: a ban or challenge pauses a day, a rate limit an hour; counts add up within the day", async () => {
  const { sql } = await memoryDb();
  await noteRefusals(sql, [
    { host: "www.example-ban.gov", owner: "feeds", status: 403, challenge: false, count: 1 },
    { host: "api.example-rate.com", owner: "stocks", status: 429, challenge: false, count: 2 },
    { host: "nothing.example", owner: null, status: 429, challenge: false, count: 0 },
  ]);
  await noteRefusals(sql, [{ host: "api.example-rate.com", owner: "stocks", status: 429, challenge: false, count: 1 }]);
  const rows = await sql<{ host: string; hours: number; refusals_day: number; owner_lane: string }>`select host, extract(epoch from (paused_until - now())) / 3600 as hours, refusals_day, owner_lane from host_state order by host`;
  assert.equal(rows.length, 2);
  const rate = rows.find((r) => r.host === "api.example-rate.com")!;
  const ban = rows.find((r) => r.host === "www.example-ban.gov")!;
  assert.ok(Math.abs(Number(ban.hours) - 24) < 0.1);
  assert.ok(Math.abs(Number(rate.hours) - 1) < 0.1);
  assert.equal(rate.refusals_day, 3);
  assert.equal(rate.owner_lane, "stocks");
  const paused = await pausedHosts(sql);
  assert.deepEqual([...paused.keys()].sort(), ["api.example-rate.com", "www.example-ban.gov"]);
});
