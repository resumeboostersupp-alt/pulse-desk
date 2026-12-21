// bets9 against an in-memory Postgres (PGLite) with every migration applied. No network.
//   node --experimental-strip-types --test src/lib/bets9.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";

aliasImports();
const { ownerRead } = await import("./bets8.server.ts");

test("item 2: the owner route counts each kind's rows as written, graded, open, waiting for its result or for the other leg", async () => {
  const sql = await migratedDb();
  await sql.query(`insert into bet_verdicts (venue, id, kind, side, closes_at, price, fee, cost, edge, other_venue, other_id, other_side, other_cost, graded_at, result) values
    ('kalshi', 'K1', 'history', 'yes', now() - interval '3 days', 0.3, 0.02, 0.32, 0.03, null, null, null, null, now(), 0.68),
    ('kalshi', 'K2', 'fair', 'no', now() + interval '20 days', 0.4, 0.02, 0.42, 0.05, null, null, null, null, null, null),
    ('kalshi', 'K3', 'fair', 'yes', now() - interval '2 days', 0.4, 0.02, 0.42, 0.05, null, null, null, null, null, null),
    ('kalshi', 'K4', 'cross', 'yes', now() - interval '2 days', 0.4, 0.02, 0.42, 0.05, 'polymarket', 'P4', 'no', 0.55, null, null)`);
  await sql.query(`insert into bet_results (venue, id, yes) values ('kalshi', 'K4', true)`);
  const r = (await ownerRead(sql, { keys: [], full: false, breakdown: true })) as { byKind: Array<Record<string, unknown>> };
  const of = (kind: string) => r.byKind.find((x) => x.kind === kind)!;
  assert.deepEqual([of("history").written, of("history").graded, of("history").open], [1, 1, 0]);
  assert.deepEqual([of("fair").written, of("fair").open, of("fair").waiting_result], [2, 1, 1]);
  assert.deepEqual([of("cross").written, of("cross").waiting_result, of("cross").waiting_other_leg], [1, 0, 1]);
});

test("item 2: the report card's bets rows say how many of each kind are written, still open and waiting for a result", async () => {
  const sql = await migratedDb();
  await sql.query(`insert into bet_verdicts (venue, id, kind, side, closes_at, price, fee, cost, edge) values
    ('polymarket', 'F1', 'fair', 'no', now() + interval '20 days', 0.4, 0.02, 0.42, 0.05),
    ('polymarket', 'F2', 'fair', 'yes', now() - interval '2 days', 0.4, 0.02, 0.42, 0.05)`);
  const { buildReportCard } = await import("./learn/report-card.server.ts");
  const card = await buildReportCard(sql, new Date());
  const row = (id: string) => card.rows.find((r) => r.id === id)!;
  assert.deepEqual(row("bets-polymarket-fair").pending, { written: 2, open: 1, waiting: 1 });
  assert.match(row("bets-polymarket-fair").line, /^Too few graded yet: 0 close days graded\. 2 written: 1 still open, 1 closed and waiting for a result\.$/);
  assert.match(row("bets-kalshi-cross").line, /None written yet: no market has shown this kind of BUY\.$/);
});
