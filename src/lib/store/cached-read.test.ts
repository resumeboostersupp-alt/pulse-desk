// The shared cached read (pipeline2): worked out at most once per max age for the whole site, with its as-of time;
// a stale copy is worked out again; a failed compute is never kept; concurrent callers in one instance share one compute.
//
//   node --experimental-strip-types --test src/lib/store/cached-read.test.ts
import { closeAfter } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { cachedRead, clearReadMemory, READ_CACHE_PREFIX } from "./cached-read.server.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

async function kvOnly(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec("create table kv (key text primary key, value jsonb not null, at timestamptz not null default now())");
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

const T0 = Date.parse("2026-12-19T23:00:00Z");
const MIN = 60_000;

test("one compute per max age across instances; the copy carries the time it was worked out; stale is worked out again", async () => {
  const sql = await kvOnly();
  let runs = 0;
  const compute = async () => ({ n: ++runs });
  clearReadMemory();
  const a = await cachedRead(sql, "counts", 30 * MIN, compute, T0);
  assert.deepEqual([a.value, a.asOf, a.fromCache], [{ n: 1 }, "2026-12-19T23:00:00.000Z", false]);
  // Same instance, a minute on: memory.
  assert.deepEqual((await cachedRead(sql, "counts", 30 * MIN, compute, T0 + MIN)).value, { n: 1 });
  // Another instance (no memory): the kv copy, with the first compute's time.
  clearReadMemory();
  const b = await cachedRead(sql, "counts", 30 * MIN, compute, T0 + 20 * MIN);
  assert.deepEqual([b.value, b.asOf, b.fromCache], [{ n: 1 }, "2026-12-19T23:00:00.000Z", true]);
  assert.equal(runs, 1);
  // Past the max age: worked out again, and the kv copy replaced.
  clearReadMemory();
  const c = await cachedRead(sql, "counts", 30 * MIN, compute, T0 + 31 * MIN);
  assert.deepEqual([c.value, c.fromCache], [{ n: 2 }, false]);
  const [row] = await sql<{ value: { at: number; value: { n: number } } }>`select value from kv where key = ${READ_CACHE_PREFIX + "counts"}`;
  assert.deepEqual([row.value.at, row.value.value], [T0 + 31 * MIN, { n: 2 }]);
});

test("a failed compute reaches the caller and is never kept; concurrent callers share one compute", async () => {
  const sql = await kvOnly();
  clearReadMemory();
  await assert.rejects(cachedRead(sql, "bad", MIN, async () => { throw new Error("no table"); }, T0), /no table/);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from kv`)[0].n, 0);
  let runs = 0;
  const slow = async () => { runs++; await new Promise((r) => setTimeout(r, 20)); return runs; };
  const got = await Promise.all([cachedRead(sql, "slow", MIN, slow, T0), cachedRead(sql, "slow", MIN, slow, T0), cachedRead(sql, "slow", MIN, slow, T0)]);
  assert.equal(runs, 1);
  assert.deepEqual(got.map((g) => g.value), [1, 1, 1]);
});

test("memory only: no kv row; the oldest copy goes past the cap", async () => {
  const sql = await kvOnly();
  clearReadMemory();
  const { MEMORY_KEYS_MAX } = await import("./cached-read.server.ts");
  let runs = 0;
  for (let i = 0; i <= MEMORY_KEYS_MAX; i++) await cachedRead(sql, `page:${i}`, MIN, async () => ++runs, T0, { memoryOnly: true });
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from kv`)[0].n, 0);
  assert.equal((await cachedRead(sql, `page:${MEMORY_KEYS_MAX}`, MIN, async () => ++runs, T0, { memoryOnly: true })).fromCache, true);
  const before = runs;
  assert.equal((await cachedRead(sql, "page:0", MIN, async () => ++runs, T0, { memoryOnly: true })).fromCache, false, "the first key was dropped at the cap");
  assert.equal(runs, before + 1);
});
