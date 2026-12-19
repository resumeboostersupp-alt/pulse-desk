import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { FIRST_CHECKED, judgeMigration, statements } from "./migration-safety-lib.mjs";

const rules = (sql, name = "0300_x.sql") => judgeMigration(name, sql).refused.map((f) => `${f.rule}:${f.table}`);

test("files before FIRST_CHECKED are not re-judged", () => {
  assert.equal(judgeMigration("0260_old.sql", "drop table bets;").checked, false);
  assert.equal(judgeMigration(`0${FIRST_CHECKED}_new.sql`, "drop table bets;").checked, true);
});

test("additive statements pass: a new table, its indexes, a nullable column, a constant default, functions", () => {
  const sql = `
    create table if not exists widgets (id bigserial primary key, at timestamptz not null default now(), note text);
    create index if not exists widgets_at on widgets (at);
    alter table widgets add constraint widgets_note check (note <> '');
    alter table bets add column if not exists grade text;
    alter table bets add column if not exists seen boolean not null default false;
    alter table bets add constraint bets_grade check (grade <> '') not valid;
    create or replace function f() returns void language plpgsql as $$ begin delete from widgets; drop table x; end $$;
    insert into kv (key, value) values ('a;b', '{}') on conflict do nothing;
    update bets set grade = 'x' where grade is null;
    comment on table widgets is 'drop table bets; truncate kv';
  `;
  assert.deepEqual(rules(sql), []);
});

test("removing or renaming is refused", () => {
  assert.deepEqual(rules("drop table if exists bets;"), ["drop:bets"]);
  assert.deepEqual(rules("drop index bets_seen;"), ["drop:bets_seen"]);
  assert.deepEqual(rules("alter table bets drop column grade;"), ["drop:bets"]);
  assert.deepEqual(rules("truncate table kv;"), ["truncate:kv"]);
  assert.deepEqual(rules("delete from kv where key like 'x%';"), ["delete:kv"]);
  assert.deepEqual(rules("alter table bets rename column a to b;"), ["rename:bets"]);
  assert.deepEqual(rules("alter table bets alter column grade type integer using grade::int;"), ["type:bets"]);
});

test("long locks on an existing table are refused; the same on a table the file creates passes", () => {
  assert.deepEqual(rules("create index bets_grade on bets (grade);"), ["index:bets"]);
  assert.deepEqual(rules("create unique index if not exists bets_u on public.bets (id);"), ["index:bets"]);
  assert.deepEqual(rules("alter table bets alter column grade set not null;"), ["not-null:bets"]);
  assert.deepEqual(rules("alter table bets add constraint g check (grade <> '');"), ["constraint:bets"]);
  assert.deepEqual(rules("alter table bets add column k uuid default gen_random_uuid();"), ["rewrite:bets"]);
  assert.deepEqual(rules("alter table bets add column t text generated always as (a || b) stored;"), ["rewrite:bets"]);
  assert.deepEqual(rules("lock table bets in exclusive mode;"), ["lock:bets"]);
  assert.deepEqual(rules("create table w (a int); create index w_a on w (a); alter table w alter column a set not null;"), []);
});

test("statements that cannot run inside the migrator's transaction are refused, comment or not", () => {
  const sql = "-- migration-safety: allow concurrently on bets: tried to excuse it\ncreate index concurrently bets_g on bets (grade);";
  assert.deepEqual(rules(sql), ["concurrently:bets"]);
  assert.deepEqual(rules("vacuum full bets;"), ["concurrently:*"]);
});

test("a comment naming the rule, the table and a reason lets one weighed statement through; a vague one does not", () => {
  const ok = "-- migration-safety: allow index on bets: 40k rows, built in about a second\ncreate index bets_grade on bets (grade);";
  const j = judgeMigration("0300_x.sql", ok);
  assert.deepEqual(j.refused, []);
  assert.equal(j.allowed[0].rule, "index");
  assert.deepEqual(rules("-- migration-safety: allow index on kv: small table, fine\ncreate index bets_grade on bets (grade);"), ["index:bets"]);
  assert.deepEqual(rules("-- migration-safety: allow index on bets: ok\ncreate index bets_grade on bets (grade);"), ["index:bets"]);
});

test("comments, strings and dollar bodies never split or trigger a statement", () => {
  assert.deepEqual(statements("select 1; -- drop table x;\nselect 'a;b'; /* truncate y; */ select $q$ ; $q$;"), ["select 1", "select ''", "select $$"]);
});

test("every migration file in the repository passes (what CI runs)", () => {
  const dir = new URL("../migrations/", import.meta.url);
  for (const n of readdirSync(dir).filter((x) => x.endsWith(".sql"))) {
    assert.deepEqual(judgeMigration(n, readFileSync(new URL(n, dir), "utf8")).refused, [], n);
  }
});
