// backlog stage B (2026-12-14, from tabs3): the Scoreboard reads a count for every forward test whose rows carry their
// register id, or whose register entry names the one estimates kind it writes. PGlite with every migration applied.
import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedDb } from "./test-pglite.ts";
import { estimateCounts, KIND_RECORDS } from "./board.server.ts";

test("estimate counts: rows by registerId, and the named kinds, written and graded", async () => {
  const sql = await migratedDb();
  const ins = (kind: string, slot: string, detail: object, graded: boolean) =>
    sql`insert into estimates (kind, subject, slot, due_at, detail, graded_at) values (${kind}, ${"all"}, ${slot}, now(), ${JSON.stringify(detail)}::jsonb, ${graded ? new Date().toISOString() : null}::timestamptz)`;
  await ins("explosive-direction-day", "2026-12-08", { registerId: "2026-12-07-explosive-direction-commodity-forward" }, true);
  await ins("explosive-direction-day", "2026-12-09", { registerId: "2026-12-07-explosive-direction-commodity-forward" }, false);
  await ins("swing-setups-day", "2026-12-08", { rows: [] }, true);
  await ins("swing-setups-day", "2026-12-09", { rows: [] }, false);
  await ins("swing-setups-day", "2026-12-10", { rows: [] }, false);
  await ins("coverage-spike-day", "2026-12-08", {}, false);
  await ins("some-other-kind", "2026-12-08", {}, true);
  const c = await estimateCounts(sql);
  assert.deepEqual([c["2026-12-07-explosive-direction-commodity-forward"].firings, c["2026-12-07-explosive-direction-commodity-forward"].graded], [2, 1]);
  assert.deepEqual([c["2026-12-08-swing-setups-forward"].firings, c["2026-12-08-swing-setups-forward"].graded, c["2026-12-08-swing-setups-forward"].unit], [3, 1, "sessions"]);
  // A kind graded into a separate record says so rather than showing 0 graded.
  assert.equal(c["2026-12-08-coverage-spike-forward"].firings, 1);
  assert.equal(c["2026-12-08-coverage-spike-forward"].graded, null);
  assert.match(c["2026-12-08-coverage-spike-forward"].note ?? "", /graded in a separate record/);
  assert.equal(Object.keys(c).length, 3, "kinds that are not named stay out");
  // Every mapped kind is a register entry that names it.
  const reg = JSON.parse((await import("node:fs")).readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string }> };
  for (const r of Object.values(KIND_RECORDS)) assert.ok(reg.entries.some((e) => e.id === r.registerId && JSON.stringify(e).includes(r.kind)), r.registerId);
});

test("the register-id expression index exists (migration 0113)", async () => {
  const sql = await migratedDb();
  const [ix] = await sql<{ def: string }>`select indexdef as def from pg_indexes where indexname = 'estimates_register_id'`;
  assert.match(ix?.def ?? "", /registerId/);
});
