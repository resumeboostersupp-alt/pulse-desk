// snapdb (2026-12-14): the saved copies kept in the database (migration 0185) instead of commits to the repository,
// against an in-memory Postgres (PGlite) with every one of the site's migrations.
import { closeAfter } from "./test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const snap = await import("./saved-snapshots.server.ts");

async function memoryDb(): Promise<{ sql: Sql; skipped: string[] }> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../migrations/", import.meta.url);
  const skipped: string[] = [];
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) {
    try {
      await pg.exec(readFileSync(new URL(f, root), "utf8"));
    } catch {
      skipped.push(f);
    }
  }
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return { sql, skipped };
}

const db = await memoryDb();

const u10 = (savedAt: string, n = 1) => ({ savedAt, board: { day: "2026-12-14", rows: Array.from({ length: n }, (_, i) => ({ sym: `S${i}` })) }, growth: { lists: [{ id: "a", rows: [] }] } });
const exp = (savedAt: string, rows = 2) => ({ savedAt, board: { rows: Array.from({ length: rows }, (_, i) => ({ sym: `E${i}` })) }, unavailable: null });
const macro = (takenAt: string, v = 1) => ({ takenAt, series: { T10Y2Y: [{ d: "2026-12-12", v }], UNRATE: [{ d: "2026-11-01", v: 4.1 }] } });

test("the saved-snapshots migration applies", () => {
  assert.ok(!db.skipped.includes("0185_saved_snapshots.sql"), `skipped: ${db.skipped.join(", ")}`);
});

test("checkSnapshot refuses an empty or malformed copy of each part", () => {
  assert.equal(snap.checkSnapshot("under-10", u10("2026-12-14T13:45:00Z")), null);
  assert.match(snap.checkSnapshot("under-10", { savedAt: "2026-12-14T13:45:00Z", board: {}, growth: { lists: [] } }) ?? "", /lists/);
  assert.equal(snap.checkSnapshot("explosive", exp("2026-12-14T13:45:00Z")), null);
  assert.match(snap.checkSnapshot("explosive", exp("2026-12-14T13:45:00Z", 0)) ?? "", /rows/);
  assert.equal(snap.checkSnapshot("macro", macro("2026-12-14T13:00:00Z")), null);
  assert.match(snap.checkSnapshot("macro", { takenAt: "2026-12-14T13:00:00Z", series: {} }) ?? "", /series/);
  assert.match(snap.checkSnapshot("macro", { takenAt: "not a time", series: { A: [{ d: "2026-12-12", v: 1 }] } }) ?? "", /time/);
  assert.match(snap.checkSnapshot("under-10", null) ?? "", /object/);
});

test("storeSnapshot keeps each changed copy, skips an unchanged or older one, and the newest is read back", async () => {
  const first = await snap.storeSnapshot(db.sql, "under-10", u10("2026-12-14T13:45:00Z"), "live");
  assert.equal(first.stored, true);
  // Same content, later stamp: the live read stamps every answer, so only the content decides "unchanged".
  const same = await snap.storeSnapshot(db.sql, "under-10", u10("2026-12-14T17:15:00Z"), "live");
  assert.equal(same.stored, false);
  assert.match(same.why, /unchanged/);
  const older = await snap.storeSnapshot(db.sql, "under-10", u10("2026-12-13T22:15:00Z", 3), "kept copy");
  assert.equal(older.stored, false);
  assert.match(older.why, /older/);
  const changed = await snap.storeSnapshot(db.sql, "under-10", u10("2026-12-14T22:15:00Z", 2), "live");
  assert.equal(changed.stored, true);
  const bad = await snap.storeSnapshot(db.sql, "under-10", { savedAt: "2026-12-15T00:00:00Z" }, "live");
  assert.equal(bad.stored, false);
  const newest = await snap.readNewestSnapshot(db.sql, "under-10");
  assert.equal(newest?.savedAt, "2026-12-14T22:15:00.000Z");
  assert.equal((newest as { board: { rows: unknown[] } }).board.rows.length, 2);
  const [{ n }] = await db.sql<{ n: number }>`select count(*)::int as n from saved_snapshots where part = 'under-10'`;
  assert.equal(n, 2, "history: both changed copies are kept");
});

test("the parts do not mix; macro is stamped by takenAt", async () => {
  assert.equal(await snap.readNewestSnapshot(db.sql, "explosive"), null);
  assert.equal((await snap.storeSnapshot(db.sql, "macro", macro("2026-12-14T12:41:00Z"), "actions runner")).stored, true);
  const m = await snap.readNewestSnapshot(db.sql, "macro");
  assert.equal(m?.takenAt, "2026-12-14T12:41:00.000Z");
  assert.deepEqual((m as { series: Record<string, unknown[]> }).series.UNRATE, [{ d: "2026-11-01", v: 4.1 }]);
});

test("newestSavedCopy answers the newer of the stored copy and the collector's kv kept copy", async () => {
  await snap.storeSnapshot(db.sql, "explosive", exp("2026-12-14T13:55:00Z"), "live");
  await db.sql`insert into kv (key, value, at) values ('saved-copy:explosive', ${JSON.stringify(exp("2026-12-14T19:00:00Z", 5))}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  const a = await snap.newestSavedCopy(db.sql, "explosive");
  assert.equal(a?.savedAt, "2026-12-14T19:00:00Z");
  assert.equal(a?.from, "kept copy");
  await snap.storeSnapshot(db.sql, "explosive", exp("2026-12-14T23:40:00Z", 3), "live");
  const b = await snap.newestSavedCopy(db.sql, "explosive");
  assert.equal(b?.savedAt, "2026-12-14T23:40:00.000Z");
  assert.equal(b?.from, "saved copy");
});

test("macroCopy prefers the database copy only when it is newer than the file built into the site", () => {
  const file = macro("2026-12-14T13:03:00Z");
  assert.equal(snap.newerMacro(file, null).from, "file");
  assert.equal(snap.newerMacro(file, { ...macro("2026-12-15T12:40:00Z", 2) }).from, "database");
  assert.equal(snap.newerMacro(file, { ...macro("2026-12-10T12:40:00Z", 2) }).from, "file");
  assert.equal(snap.newerMacro(file, { takenAt: "2026-12-16T12:40:00Z", series: {} } as never).from, "file", "a malformed copy never wins");
});

test("runSaveSnapshot stores the live read, else the kept copy, and says which", async () => {
  const live = await snap.runSaveSnapshot(db.sql, "explosive", { readLive: async () => exp("2026-12-15T13:55:00Z", 4) });
  assert.equal(live.stored, true);
  assert.equal(live.source, "live");
  const kept = await snap.runSaveSnapshot(db.sql, "under-10", { readLive: async () => null });
  // The kv kept copy of under-10 is absent here, so nothing is stored and the reason says so.
  assert.equal(kept.stored, false);
  assert.match(kept.why, /no good copy/);
  const boom = await snap.runSaveSnapshot(db.sql, "explosive", { readLive: async () => { throw new Error("db timeout"); } });
  assert.equal(boom.source, "kept copy");
});

test("tabs30: a macro copy stamped with the stored copy's own time stores nothing and says how old the stored one is", async () => {
  // Relative to the clock, so the clock-ahead run reads the same: a copy taken three days ago.
  const taken = new Date(Date.now() - 72 * 3_600_000).toISOString();
  await db.sql`delete from saved_snapshots where part = 'macro'`; // the earlier tests' copies are dated in 2026-12
  const first = await snap.storeSnapshot(db.sql, "macro", macro(taken), "actions runner");
  assert.equal(first.stored, true);
  // The runner keeps takenAt when any series did not answer, so the next run sends the same time with new points.
  const again = await snap.storeSnapshot(db.sql, "macro", macro(taken, 2), "actions runner");
  assert.deepEqual([again.stored, again.nothingNew, again.stale], [false, true, true]);
  assert.ok(again.ageHours! >= 71 && again.ageHours! <= 73, String(again.ageHours));
  assert.match(again.why, /^nothing new stored: .*own time .*did not answer.*past its 48 h rhythm/);
  assert.doesNotMatch(again.why, /unchanged/);
});
