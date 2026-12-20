// The collector's run lease against an in-memory Postgres (PGlite). No network.
//
//   node --experimental-strip-types --test src/lib/run-lock.test.ts
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { claimRun, finishRun, holderName, RUN_LOCK_KEY } from "./run-lock.ts";

async function memoryDb(): Promise<{ sql: Sql; exec: (q: string) => Promise<unknown> }> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return { sql, exec: (q) => pg.exec(q) };
}

test("H5: only one of two callers arriving together runs; a finished run frees a forced run but not a due one", async () => {
  const { sql, exec } = await memoryDb();
  const [a, b] = await Promise.all([claimRun(sql, { holder: "tick-a", dueMinutes: 14 }), claimRun(sql, { holder: "tick-b", dueMinutes: 14 })]);
  assert.equal(Number(a) + Number(b), 1, "exactly one claim wins");
  // While it runs, nobody else starts, forced or not.
  assert.equal(await claimRun(sql, { holder: "collect", dueMinutes: 0 }), false);
  const winner = a ? "tick-a" : "tick-b";
  await finishRun(sql, "someone-else");
  assert.equal(await claimRun(sql, { holder: "collect", dueMinutes: 0 }), false, "another holder cannot finish this run");
  await finishRun(sql, winner);
  // Finished: a forced run (/api/collect) may start at once; a tick still waits out its 14 minutes.
  assert.equal(await claimRun(sql, { holder: "tick-c", dueMinutes: 14 }), false);
  assert.equal(await claimRun(sql, { holder: "collect", dueMinutes: 0 }), true);
  const [row] = await sql<{ holder: string }>`select value->>'holder' as holder from kv where key = ${RUN_LOCK_KEY}`;
  assert.equal(row.holder, "collect");
  // A run killed by the host never finishes; after the stale time the lease is free again.
  await exec(`update kv set at = now() - interval '8 minutes'`);
  assert.equal(await claimRun(sql, { holder: "tick-d", dueMinutes: 14 }), false, "stale but not yet due");
  await exec(`update kv set at = now() - interval '15 minutes'`);
  assert.equal(await claimRun(sql, { holder: "tick-d", dueMinutes: 14 }), true);
  const [n] = await sql<{ n: number }>`select count(*)::int as n from kv`;
  assert.equal(n.n, 1, "one row, overwritten, never deleted");
});

test("holder names carry the source and never odd characters", () => {
  assert.match(holderName("open page<script>", 5), /^open pagescript@5-\d+$/);
});
