// e2e3 G2 (focus 2026-12-25): the Best buys 5-session grade path, record -> grader -> stored grade, against an in-memory
// Postgres (PGLite) with every migration; and the dry read gives the grade the grader then writes. No network.
//   node --experimental-strip-types --test src/lib/e2e3/best-grade.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { bestGradeDry, dryState } = await import("./best-grade-dry.server.ts");
const { gradeBestRecords } = await import("../screener-best.server.ts");
const { labelCloses, spyOn } = await import("../screener-forward.server.ts");

test("the dry state follows the grader's gates in order", () => {
  const o = { recorded: true, graded: false, horizonDay: "2026-12-30", stored: "2026-12-30", decided: 1, topN: 2, spy: [600, 606] as [number, number] };
  assert.equal(dryState(o), "would grade");
  assert.equal(dryState({ ...o, recorded: false }), "no record");
  assert.equal(dryState({ ...o, graded: true }), "already graded");
  assert.equal(dryState({ ...o, stored: "2026-12-29" }), "horizon close not stored");
  assert.equal(dryState({ ...o, decided: 0.5 }), "waits for 95% of the top");
  assert.equal(dryState({ ...o, decided: 0.5, stored: "2027-01-05" }), "would grade", "three sessions past the horizon the 95% wait ends");
  assert.equal(dryState({ ...o, spy: [600, null] }), "no SPY close");
});

test("the 12-22 session: the dry read waits before 12-30's close is stored, then gives exactly the grade the grader writes", async () => {
  const sql = await migratedDb();
  const day = "2026-12-22";
  const detail = { registerId: "2026-12-21-screener4-best-buys-forward", day, top: [["AAPL", "b", 0.9, 200, 1e9, "usual"], ["MSFT", "b", 0.8, 400, 1e9, "usual"]], pool: [["AAPL", 200], ["MSFT", 400], ["NVDA", 100]] };
  await sql.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('screener4-best-day', 'stocks', $1, now(), 2, $2::jsonb)`, [day, JSON.stringify(detail)]);
  const close = (s: string, d: string, c: number) => sql.query(`insert into closes_daily (symbol, day, close) values ($1, $2::date, $3)`, [s, d, c]);
  for (const [s, c] of [["SPY", 600], ["AAPL", 200], ["MSFT", 400], ["NVDA", 100]] as const) await close(s, day, c);
  const before = await bestGradeDry(sql, { day });
  assert.equal(before.horizonDay, "2026-12-30");
  assert.equal(before.state, "horizon close not stored");
  for (const [s, c] of [["SPY", 606], ["AAPL", 210], ["MSFT", 404], ["NVDA", 99]] as const) await close(s, "2026-12-30", c);
  const dry = await bestGradeDry(sql, { day });
  assert.equal(dry.state, "would grade");
  if (!("wouldGrade" in dry)) throw new Error("the dry read gives the record's inputs");
  assert.equal(dry.decided, 1);
  assert.deepEqual(dry.top?.map((t) => [t.symbol, t.closeOnDay, t.closeOnHorizon]), [["AAPL", 200, 210], ["MSFT", 400, 404]]);
  const [n0] = (await sql.query(`select count(*)::int as n from estimates where kind = 'screener4-best-5'`)) as unknown as Array<{ n: number }>;
  assert.equal(n0.n, 0, "the dry read writes nothing");
  // AAPL +5% and MSFT +1% against SPY's +1%: before costs +4% and 0%.
  assert.ok(dry.wouldGrade && Math.abs((dry.wouldGrade.meanBeforeCosts ?? 0) - 0.02) < 1e-9);
  const r = await gradeBestRecords(sql, { stored: "2026-12-30", until: Date.now() + 30_000, today: "2026-12-31", closesFor: (syms, a, b) => labelCloses(sql, syms, a, b), spyFor: (days) => spyOn(sql, days) });
  assert.equal(r.graded, 1);
  const [row] = (await sql.query(`select outcome from estimates where kind = 'screener4-best-5' and slot = $1`, [day])) as unknown as Array<{ outcome: { top: { n: number; mean: number; hits: number }; spy: number } }>;
  assert.equal(row.outcome.top.n, dry.wouldGrade!.n);
  assert.equal(row.outcome.top.mean, dry.wouldGrade!.mean);
  assert.equal(row.outcome.spy, dry.wouldGrade!.spy);
  const after = await bestGradeDry(sql, { day });
  assert.equal(after.state, "already graded");
});
