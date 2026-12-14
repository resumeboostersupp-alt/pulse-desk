// dataaudit10 store tests (PGlite): each was run on integrator 5da8014d first and failed there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const AH = await import("./after-hours.server.ts");

test("D3: after-hours snapshots the register never grades are closed once due, so the Track record stops calling them overdue", async () => {
  const sql = await migratedDb();
  for (const slot of ["1800", "2000", "0400", "0800", "0925"]) {
    await sql`insert into estimates (kind, subject, slot, due_at, detail) values ('after-hours-snap', 'all', ${`2026-12-08T${slot}`}, '2026-12-08T22:00:00Z', '{"rows":{}}'::jsonb)`;
  }
  await AH.gradeAfterHours(sql, { now: new Date("2026-12-09T23:00:00Z"), fetchImpl: (async () => new Response("{}", { status: 404 })) as typeof fetch, gapMs: 0, budgetMs: 0 });
  const rows = await sql<{ slot: string; graded: boolean }>`select slot, graded_at is not null as graded from estimates where kind = 'after-hours-snap' order by slot`;
  const closed = rows.filter((r) => r.graded).map((r) => r.slot.slice(11)).sort();
  assert.deepEqual(closed.filter((s) => s !== "2000" && s !== "0925"), ["0400", "0800", "1800"]);
});
