// cicd5 3 (2026-12-29): the last good build must run on the database the bad release has already changed, or Promote is
// no undo. Every migration since the additive rule (0261) is applied one at a time to a real database, and after each
// one everything the build before it used is still there and still takes that build's rows: the same columns and types,
// no new rule on an old table that could refuse a write.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { closeAfter } from "./test-pglite.ts";

const dir = new URL("../../migrations/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const FIRST = 261;
type Shape = { cols: Map<string, string>; needed: Map<string, string>; rules: Map<string, string> };

async function shape(pg: PGlite): Promise<Shape> {
  const cols = (await pg.query<{ k: string; t: string; need: boolean }>(`select table_name || '.' || column_name k, udt_name || coalesce(character_maximum_length::text, '') t,
    (is_nullable = 'NO' and column_default is null and is_identity = 'NO' and is_generated = 'NEVER') need from information_schema.columns where table_schema = 'public'`)).rows;
  const rules = (await pg.query<{ k: string; d: string }>(`select c.conrelid::regclass || ' ' || c.conname k, pg_get_constraintdef(c.oid) d from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname = 'public' and c.contype <> 'n'
    union all select tablename || ' ' || indexname, indexdef from pg_indexes where schemaname = 'public' and indexdef like 'CREATE UNIQUE%'
    union all select tgrelid::regclass || ' ' || tgname, pg_get_triggerdef(oid) from pg_trigger where not tgisinternal`)).rows;
  return { cols: new Map(cols.map((c) => [c.k, c.t])), needed: new Map(cols.filter((c) => c.need).map((c) => [c.k, c.t])), rules: new Map(rules.map((r) => [r.k, r.d])) };
}

/** What the build from before would trip over. */
function breaks(a: Shape, b: Shape): string[] {
  const out: string[] = [];
  const old = new Set([...a.cols.keys()].map((k) => k.split(".")[0]));
  for (const [k, t] of a.cols) if (b.cols.get(k) !== t) out.push(b.cols.has(k) ? `${k} changed from ${t} to ${b.cols.get(k)}` : `${k} is gone`);
  for (const k of b.needed.keys()) if (old.has(k.split(".")[0]) && !a.needed.has(k)) out.push(`${k} must now be given`);
  // A unique rule that is gone breaks the old build's "on conflict"; a new one can refuse its rows.
  for (const [k, d] of a.rules) if (b.rules.get(k) !== d) out.push(`rule ${k} is gone or changed`);
  for (const k of b.rules.keys()) if (old.has(k.split(" ")[0]) && !a.rules.has(k)) out.push(`new rule ${k} on an old table`);
  return out;
}

test("after every migration since 0261 the build before it still finds and writes everything it did", async () => {
  const pg = closeAfter(new PGlite());
  const later = files.filter((f) => Number(f.slice(0, 4)) >= FIRST);
  for (const f of files.filter((f) => !later.includes(f))) await pg.exec(readFileSync(new URL(f, dir), "utf8"));
  assert.ok(later.length >= 27, String(later.length));
  let was = await shape(pg);
  assert.ok(was.cols.size > 300, "a real schema");
  const bad: string[] = [];
  for (const f of later) {
    await pg.exec(readFileSync(new URL(f, dir), "utf8"));
    const is = await shape(pg);
    bad.push(...breaks(was, is).map((b) => `${f}: ${b}`));
    was = is;
  }
  assert.deepEqual(bad, []);
});

test("the comparison sees what would break the build before", async () => {
  const pg = closeAfter(new PGlite());
  await pg.exec("create table t (id int primary key, a text, b text not null default ''); create unique index t_a on t (a)");
  const was = await shape(pg);
  await pg.exec("alter table t drop column b; alter table t alter column a type varchar(3); alter table t add column c int not null; drop index t_a; alter table t add constraint short check (length(a) < 3)");
  assert.deepEqual(breaks(was, await shape(pg)).sort(), ["new rule t short on an old table", "rule t t_a is gone or changed", "t.a changed from text to varchar3", "t.b is gone", "t.c must now be given"]);
  const fine = await shape(pg);
  await pg.exec("alter table t add column d int; create table u (id int primary key)");
  assert.deepEqual(breaks(fine, await shape(pg)), []);
});
