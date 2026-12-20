import { closeAfter } from "./test-pglite.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { inReclaimSlot, reclaimNote, LOCK_WAIT_MS } from "./reclaim.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

async function db(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`create table kv (key text primary key, value jsonb not null, at timestamptz not null default now()); create table marketstack_tickers (symbol text, mic text);`);
  const sql = (async () => {
    throw new Error("not used");
  }) as unknown as Sql;
  sql.query = (async (text: string, params: unknown[] = []) => (await pg.query(text, params)).rows) as Sql["query"];
  return sql;
}

test("the reclaim slot: minutes 5 to 9 of each half hour only", () => {
  const at = (h: number, m: number) => Date.UTC(2026, 11, 21, h, m, 30);
  assert.deepEqual([at(2, 4), at(2, 5), at(2, 9), at(2, 10), at(2, 35), at(2, 40)].map(inReclaimSlot), [false, true, true, false, true, false]);
  assert.equal(reclaimNote({ beforeBytes: 64_300_000, afterBytes: 24_100_000, ms: 3_200 }), "64.3 MB before, 24.1 MB after (40.2 MB returned), the lock held 3.2 s");
});

test("reclaimTickers: refuses outside its slot; runs once in one session with the lock and time limits; a failure is kept and may be tried again; a success is never repeated", async () => {
  const sql = await db();
  const { reclaimTickers } = await import("./reclaim.server.ts");
  const sent: string[][] = [];
  const ok = async (s: readonly string[]) => void sent.push([...s]);
  const out = await reclaimTickers(sql, { now: Date.UTC(2026, 11, 21, 2, 15), rewrite: ok });
  assert.equal(out.ran, false);
  assert.equal(sent.length, 0);
  const failed = await reclaimTickers(sql, { now: Date.UTC(2026, 11, 21, 2, 6), rewrite: async () => { throw new Error("canceling statement due to lock timeout"); } });
  assert.equal(failed.ok, false);
  assert.match(failed.note, /^failed, nothing changed: canceling statement due to lock timeout/);
  const done = await reclaimTickers(sql, { now: Date.UTC(2026, 11, 21, 2, 36), rewrite: ok });
  assert.equal(done.ok, true);
  assert.deepEqual(sent, [[`set lock_timeout = '${LOCK_WAIT_MS}ms'`, "set statement_timeout = '60000ms'", "vacuum (full, analyze) marketstack_tickers"]]);
  assert.ok(done.beforeBytes != null && done.afterBytes != null);
  const again = await reclaimTickers(sql, { now: Date.UTC(2026, 11, 21, 3, 6), rewrite: ok });
  assert.equal(again.ran, false);
  assert.match(again.note, /^already done/);
  assert.equal(sent.length, 1);
});
