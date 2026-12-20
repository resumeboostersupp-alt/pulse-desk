// Options lean read from stored OCC days, against an in-memory Postgres (PGlite). No network.
//   node --experimental-strip-types --test src/lib/options-lean.server.test.ts
import { closeAfter } from "./test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { readEvidence, readLeans } from "./options-lean.server.ts";

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

async function storeDay(sql: Sql, day: string, v: Record<string, [number, number]>) {
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at) values ('options-day', 'occ', ${day}, ${`${day}T21:00:00Z`}::timestamptz, ${Object.keys(v).length}::float8, ${JSON.stringify({ day, v })}::jsonb, now())`;
}

test("each symbol's lean and own average come from the stored days, oldest first, in one read", async () => {
  const sql = await memoryDb();
  // 25 sessions: AAA 50% calls every day, then 80% on the last; BRK-B stored as BRKB; ZZZ absent on the last day.
  for (let i = 1; i <= 25; i++) {
    const day = `2026-11-${String(i).padStart(2, "0")}`;
    const last = i === 25;
    await storeDay(sql, day, { AAA: last ? [800, 200] : [500, 500], BRKB: [300, 700], ...(last ? {} : { ZZZ: [60, 60] }) });
  }
  const leans = await readLeans(sql, ["aaa", "BRK-B", "ZZZ", "NOPE", "bad symbol!"]);
  assert.deepEqual(Object.keys(leans).sort(), ["AAA", "BRK-B", "NOPE", "ZZZ"]);
  assert.equal(leans.AAA.day, "2026-11-25");
  assert.equal(leans.AAA.callShare, 0.8);
  assert.equal(leans.AAA.word, "leans calls");
  assert.equal(leans.AAA.usualShare, 0.5);
  assert.equal(leans.AAA.usualSessions, 20);
  assert.equal(leans.AAA.againstUsual, "more calls than usual");
  assert.equal(leans["BRK-B"].word, "leans puts");
  assert.equal(leans.ZZZ.word, "no options record");
  assert.equal(leans.NOPE.callShare, null);
});

test("evidence reads the forward tally when kept, and never throws without one", async () => {
  const sql = await memoryDb();
  const none = await readEvidence(sql);
  assert.equal(none.forward, null);
  assert.ok(none.published.length === 2);
  await sql`insert into kv (key, value) values ('options-tally', ${JSON.stringify({ key: "k", arms: [{ arm: "call", status: "collecting", graded: 4 }, { arm: "put", status: "collecting", graded: 1 }] })}::jsonb)`;
  const ev = await readEvidence(sql);
  assert.equal(ev.forward?.length, 2);
  assert.match(ev.status, /still collecting/);
  assert.equal(ev.callsPassed || ev.putsPassed, (ev.history?.cells ?? []).some((c) => c.usable) && !ev.history?.void && !ev.history?.tooFew);
});
