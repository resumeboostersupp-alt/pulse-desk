// cicd3 drill (d): the backup restore drill's rules, and a real restore of a small export into PGlite (an in-memory
// Postgres: a throwaway target by construction).
import { closeAfter } from "../src/lib/test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { drillMarkdown, drillVerdict, insertSql, isThrowawayUrl, restoreTable } from "./backup-drill-lib.mjs";

test("only the runner's own Postgres is a restore target", () => {
  for (const ok of ["postgres://postgres@localhost:5432/postgres", "postgresql://u@127.0.0.1/db", "postgres://[::1]:5432/x"]) assert.ok(isThrowawayUrl(ok), ok);
  for (const bad of ["postgres://u:p@ep-cool-name.us-east-2.aws.neon.tech/neondb", "postgres://localhost.evil.example/x", "https://localhost/x", "", null, "not a url"]) assert.equal(isThrowawayUrl(bad), false, String(bad));
});

test("inserts name their columns and refuse an odd identifier", () => {
  assert.equal(insertSql("bet_marks", ["venue", "id"]), 'insert into "bet_marks" ("venue", "id") overriding system value select "venue", "id" from json_populate_recordset(null::"bet_marks", $1::json)');
  assert.throws(() => insertSql("x; drop table y", ["a"]), /identifier/);
});

test("a real restore: every exported row lands, generated columns are rebuilt, a dropped column is reported", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = closeAfter(new PGlite());
  await db.exec("create table bet_marks (seq bigint generated always as identity, venue text not null, id text not null, day date not null, mid numeric, meta jsonb, twice numeric generated always as (mid * 2) stored, primary key (venue, id, day))");
  const query = (text, params) => db.query(text, params);
  const dir = mkdtempSync(join(tmpdir(), "drill-"));
  const rows = Array.from({ length: 2_345 }, (_, i) => ({ seq: 1000 + i, venue: i % 2 ? "kalshi" : "polymarket", id: `m${i}`, day: "2026-12-14", mid: i / 100, meta: { n: i, s: "a \"quoted\" \\ value" }, twice: 999 }));
  writeFileSync(join(dir, "bet_marks.ndjson.gz"), gzipSync(rows.map((r) => JSON.stringify(r)).join("\n") + "\n"));
  const r = await restoreTable(query, "bet_marks", join(dir, "bet_marks.ndjson.gz"));
  assert.equal(r.lines, 2_345);
  assert.deepEqual(r.unknown, []);
  const { rows: got } = await db.query("select count(*)::int as n, sum(twice)::float8 as t, max((meta->>'n')::int) as m from bet_marks");
  assert.equal(got[0].n, 2_345);
  assert.equal(got[0].m, 2_344);
  assert.equal((await db.query("select max(seq)::int as s from bet_marks")).rows[0].s, 3_344, "an identity column keeps the exported value");
  assert.ok(Math.abs(got[0].t - rows.reduce((a, x) => a + x.mid * 2, 0)) < 1e-6, "generated column rebuilt from the data, not the exported 999");
  const { rows: s } = await db.query("select meta->>'s' as s from bet_marks where id = 'm7'");
  assert.equal(s[0].s, 'a "quoted" \\ value', "quotes and backslashes survive");
  // An export with a column the schema no longer has: reported, so the verdict fails.
  writeFileSync(join(dir, "old.ndjson.gz"), gzipSync(JSON.stringify({ venue: "k", id: "x", day: "2026-12-14", gone: 1 }) + "\n"));
  const r2 = await restoreTable(query, "bet_marks", join(dir, "old.ndjson.gz"));
  assert.deepEqual(r2.unknown, ["gone"]);
  await assert.rejects(restoreTable(query, "no_such_table", join(dir, "old.ndjson.gz")), /does not exist/);
  await db.close();
});

test("the verdict: every row restored and none missing passes; a short, failed or stale backup fails", () => {
  const now = Date.now();
  const fresh = new Date(now - 2 * 86_400_000).toISOString();
  const list = { tables: [{ table: "a", rows: 10 }, { table: "b", rows: 5 }] };
  const ok = drillVerdict(list, { a: { lines: 10, restored: 10, unknown: [] }, b: { lines: 6, restored: 6, unknown: [] } }, fresh, now);
  assert.equal(ok.ok, true, "one row written while the export ran is fine");
  const cases = [
    [{ a: { lines: 9, restored: 9, unknown: [] }, b: { lines: 5, restored: 5, unknown: [] } }, fresh, /1 rows missing/],
    [{ a: { lines: 10, restored: 8, unknown: [] }, b: { lines: 5, restored: 5, unknown: [] } }, fresh, /10 rows exported, 8 restored/],
    [{ a: { lines: 10, restored: 10, unknown: [] } }, fresh, /not in the archive/],
    [{ a: { lines: null, restored: null, unknown: [], error: "boom" }, b: { lines: 5, restored: 5, unknown: [] } }, fresh, /restore failed: boom/],
    [{ a: { lines: 10, restored: 10, unknown: ["gone"] }, b: { lines: 5, restored: 5, unknown: [] } }, fresh, /schema lacks: gone/],
  ];
  for (const [got, at, why] of cases) {
    const v = drillVerdict(list, got, at, now);
    assert.equal(v.ok, false);
    assert.match(v.rows.flatMap((r) => r.problems).join("; "), why);
  }
  const stale = drillVerdict(list, { a: { lines: 10, restored: 10, unknown: [] }, b: { lines: 5, restored: 5, unknown: [] } }, new Date(now - 12 * 86_400_000).toISOString(), now);
  assert.equal(stale.ok, false);
  assert.match(stale.overall.join(), /12 days old/);
  assert.equal(drillVerdict(null, {}, fresh, now).ok, false, "no list, no pass");
  assert.match(drillMarkdown(ok, "https://github.com/o/r/actions/runs/1"), /^# Backup restore drill: PASSED[\s\S]*\| a \| 10 \| 10 \| 10 \| ok \|/);
});
