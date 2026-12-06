// node --experimental-strip-types --test src/lib/db-audit.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { GROWTH_SQL, GROWTH_TABLES, KV_PREFIXES_SQL, judgeDatabase } from "./db-audit.server.ts";

const healthy = {
  server: [{ bytes: 191463424 }],
  dbStats: [{ cache_hit_pct: "99.60" }],
  bloat: [{ table: "bets", dead: 26495, live: 145946, dead_pct: "15.4" }],
  connections: [{ state: "idle", n: 9 }],
  statementsSlowest: [{ query: "with fields as (...)", calls: 11, mean_ms: "1393.2" }],
};

test("the 2026-12-06 audit's own figures read as healthy", () => {
  const v = judgeDatabase(healthy);
  assert.equal(v.ok, true, v.problems.join("; "));
  assert.equal(v.sizeMb, 191);
  assert.equal(v.cacheHitPct, 99.6);
});

test("bloat, a cold cache, a stuck transaction and a slow repeated statement each fail it", () => {
  const v = judgeDatabase({
    ...healthy,
    dbStats: [{ cache_hit_pct: "90.1" }],
    bloat: [{ table: "bets", dead: 60000, dead_pct: "29.1" }],
    connections: [{ state: "idle in transaction", n: 1 }],
    statementsSlowest: [{ query: "select slow", calls: 40, mean_ms: "4100" }],
  });
  assert.equal(v.ok, false);
  assert.equal(v.problems.length, 4);
});

test("an unreadable size is a problem, not a pass", () => {
  assert.equal(judgeDatabase({ server: { error: "x" } }).ok, false);
});

test("the growth and kv-prefix reads run against the real schema (every table and time column exists)", async () => {
  const { migratedDb } = await import("./test-pglite.ts");
  const sql = await migratedDb();
  await sql.query(`insert into kv (key, value, at) values ('short-interest:2026-11-13', '{}'::jsonb, now()), ('short-interest:2026-10-30', '{}'::jsonb, now()), ('plays', '[]'::jsonb, now())`);
  await sql.query(`insert into gap_checks (at, found, beat_cash) values (now(), 0, 0), (now() - interval '3 days', 1, 0)`);
  const growth = await sql.query<{ table: string; day1: number; day7: number; oldest: string | null }>(GROWTH_SQL);
  assert.deepEqual(growth.map((r) => r.table), GROWTH_TABLES.map(([t]) => t));
  const gaps = growth.find((r) => r.table === "gap_checks")!;
  assert.deepEqual([gaps.day1, gaps.day7], [1, 2]);
  assert.ok(gaps.oldest);
  const prefixes = await sql.query<{ prefix: string; keys: number }>(KV_PREFIXES_SQL);
  assert.equal(prefixes.find((p) => p.prefix === "short-interest")?.keys, 2);
});

test("migration 0026 (second speed pass) applies on the full schema twice without error, removes nothing, and its indexes exist", async () => {
  const { readFileSync } = await import("node:fs");
  const { migratedDb } = await import("./test-pglite.ts");
  const sql = await migratedDb();
  const text = readFileSync(new URL("../../migrations/0026_query_speed_2.sql", import.meta.url), "utf8");
  assert.doesNotMatch(text.replace(/--.*$/gm, ""), /\b(delete|drop|truncate|update)\b/i, "the migration removes and changes nothing");
  // Applied again on top of the schema migratedDb already built (which ran it once): idempotent.
  const statements = text.replace(/--.*$/gm, "").split(";").map((x) => x.trim()).filter(Boolean);
  for (let round = 0; round < 2; round++) for (const statement of statements) await sql.query(statement);
  const names = (await sql.query<{ indexname: string }>("select indexname from pg_indexes where schemaname = 'public'")).map((r) => r.indexname);
  for (const n of ["outside_seen_day", "outside_seen_event"]) assert.ok(names.includes(n), n);
});
