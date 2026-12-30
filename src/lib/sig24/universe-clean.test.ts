// sig24: wrong closes copied into the Screener's packs are counted, replaced by the site's own stored close, and can be put back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readPacks, writePacks } from "../screener-every.server.ts";
import { migratedDb } from "../test-pglite.ts";
import { cleanUniverse, undoUniverse } from "./universe-clean.server.ts";

const DAYS = ["2026-03-02", "2026-03-03", "2026-03-04", "2026-03-05", "2026-03-06", "2026-03-09"];
const good = DAYS.map((_, i) => 100 + i);
type Db = Parameters<typeof cleanUniverse>[0];
const until = () => Date.now() + 60_000;

async function store(): Promise<Db> {
  const sql = (await migratedDb()) as Db;
  const wrong = good.map((c, i) => (i === 2 || i === 3 ? c * 0.86 : c));
  const v = DAYS.map(() => 500);
  await writePacks(sql, [
    { symbol: "BADM", pack: { d: DAYS, c: wrong, v, ms: 4 }, longRead: null, reseed: false },
    { symbol: "NOMS", pack: { d: DAYS, c: wrong, v }, longRead: null, reseed: false },
    { symbol: "ONLY", pack: { d: DAYS, c: wrong, v, ms: 4 }, longRead: null, reseed: false },
  ]);
  for (const s of ["BADM", "NOMS"]) for (const [i, d] of DAYS.entries()) await sql`insert into closes_daily (symbol, day, close, adj_factor, source) values (${s}, ${d}::date, ${good[i]}, 1, 'yahoo-spark')`;
  // A copy of the same provider's closes cannot judge them.
  for (const [i, d] of DAYS.entries()) await sql`insert into closes_daily (symbol, day, close, adj_factor, source) values ('ONLY', ${d}::date, ${good[i]}, 1, 'marketstack-eod')`;
  return sql;
}
const closes = async (sql: Db, s: string) => (await readPacks(sql, [s])).get(s)!.pack;

test("dry counts and stores nothing; a run puts the stored close in; undo gives the old one back", async () => {
  const sql = await store();
  const was = await closes(sql, "BADM");
  const dry = await cleanUniverse(sql, { run: null, until: until() });
  assert.deepEqual([dry.packs, dry.copied, dry.wrongListings, dry.wrongDays, dry.fixed, dry.unjudged, dry.next], [3, 2, 1, 2, 2, { listings: 1, days: 6 }, null]);
  assert.deepEqual(await closes(sql, "BADM"), was);
  assert.equal((await sql`select 1 as x from universe_fixes`).length, 0);

  await cleanUniverse(sql, { run: "try-1", until: until() });
  const now = await closes(sql, "BADM");
  assert.deepEqual([now.d, now.c, now.v[2], now.v[1], now.ms], [DAYS, good, null, 500, 4], "another listing's volume goes with its price");
  assert.notDeepEqual((await closes(sql, "ONLY")).c, good, "nothing to judge it with: left as it was, and counted");
  assert.notDeepEqual((await closes(sql, "NOMS")).c, good, "a pack that took nothing from Marketstack is not read");
  assert.equal((await cleanUniverse(sql, { run: "try-2", until: until() })).wrongDays, 0);

  assert.deepEqual(await undoUniverse(sql, "try-1"), { ok: true, run: "try-1", back: 2, moved: 0 });
  assert.deepEqual(await closes(sql, "BADM"), was);
});

test("a close read again since the run is not put back to the old one", async () => {
  const sql = await store();
  await cleanUniverse(sql, { run: "try-1", until: until() });
  const p = await closes(sql, "BADM");
  await writePacks(sql, [{ symbol: "BADM", pack: { ...p, c: p.c.map((c, i) => (i === 2 ? 102.5 : c)) }, longRead: null, reseed: false }]);
  assert.deepEqual(await undoUniverse(sql, "try-1"), { ok: true, run: "try-1", back: 1, moved: 1 });
  assert.equal((await closes(sql, "BADM")).c[2], 102.5);
});

test("a close after 2026-12-10 is counted and never changed: running tests are graded from these packs", async () => {
  const sql = (await migratedDb()) as Db;
  const d = ["2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21"];
  await writePacks(sql, [{ symbol: "LATE", pack: { d, c: [10, 11, 20, 13], v: d.map(() => 5), ms: 1 }, longRead: null, reseed: false }]);
  for (const [i, x] of d.entries()) await sql`insert into closes_daily (symbol, day, close, adj_factor, source) values ('LATE', ${x}::date, ${10 + i}, 1, 'yahoo-spark')`;
  const r = await cleanUniverse(sql, { run: "try-1", until: until() });
  assert.deepEqual([r.wrongDays, r.fixed, (await closes(sql, "LATE")).c], [1, 0, [10, 11, 20, 13]]);
});

test("a slice stops at its time and says where to go on", async () => {
  const sql = await store();
  const a = await cleanUniverse(sql, { run: null, until: 0 });
  assert.equal(a.next, "ONLY");
  assert.equal((await cleanUniverse(sql, { run: null, after: a.next!, until: until() })).next, null);
});
