// learn5 stage b: the best-buy formula's forward record (2026-12-20-learn5-best-buy-formula): written once a session
// from the live Best buys pool less the likely-laggard list, scored with the run's weights, graded 20 and 60 sessions on
// against SPY after costs; judged once. Made-up stores; no outside host.
//
//   node --experimental-strip-types --test src/lib/learn/learn5-formula.server.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedDb } from "../test-pglite.ts";
import { FORMULA_MIN_SESSIONS, formulaCellOf, formulaRecordOf, gradeFormula, judgeFormula, type FormulaOutcome } from "./learn5.ts";
import { neweyWestT } from "../signals/forward.ts";

test("the record: fewer than 20 pool names writes nothing; the top ten by chance rank plus the weighted strong flag", () => {
  const pool = Array.from({ length: 25 }, (_, i) => ({ sym: `S${String(i).padStart(2, "0")}`, chance: i / 100, strong: i === 0 ? 1 : 0, insiders: 0, close: 10 }));
  assert.equal(formulaRecordOf("2027-01-05", pool.slice(0, 19), { wS: 1, wI: 0 }, 0), null);
  const d = formulaRecordOf("2027-01-05", pool, { wS: 1, wI: 0 }, 3)!;
  assert.equal(d.top.length, 10);
  // S00 has the lowest chance (rank 0) but is strong (+1): it ties the top chance (rank 1) and loses on chance
  assert.deepEqual(d.top.slice(0, 3).map((r) => r[0]), ["S24", "S00", "S23"]);
  assert.equal(d.pool.length, 25);
  assert.equal(d.vetoed, 3);
  const closes = new Map(d.pool.map(([s]) => [s, [10, 11] as [number, number]]));
  const out = gradeFormula(d, 20, "2027-02-03", closes, [500, 500])!;
  assert.equal(out.top.n, 10);
  assert.ok(Math.abs(out.top.mean! - (0.1 - 0.005)) < 1e-12);
  assert.equal(out.placebo.n, 10);
  assert.equal(gradeFormula(d, 20, "2027-02-03", closes, [null, 500]), null);
});

test("judged as registered: too few under 40 sessions; a pass needs 20-session t of 2 with Holm and a 60-session mean above 0", () => {
  const o = (h: number, m: number, k: number): FormulaOutcome => ({ registerId: "x", day: `d${k}`, horizon: h, horizonDay: "", spy: 0, top: { n: 10, mean: m, meanBeforeCosts: m, hits: m > 0 ? 6 : 4 }, placebo: { n: 10, mean: (k % 2 ? 1 : -1) * 0.001 }, unlabelled: 0, names: [] });
  const few = { "20": formulaCellOf(Array.from({ length: FORMULA_MIN_SESSIONS - 1 }, (_, k) => o(20, 0.02, k)), 20, neweyWestT), "60": formulaCellOf([], 60, neweyWestT) };
  assert.equal(judgeFormula(few, "2027-09-30").verdict, "too few to tell");
  const good20 = Array.from({ length: 60 }, (_, k) => o(20, 0.02 + (k % 3) * 0.002, k));
  const pos60 = Array.from({ length: 40 }, (_, k) => o(60, 0.01 + (k % 2) * 0.001, k));
  const neg60 = Array.from({ length: 40 }, (_, k) => o(60, -0.01 - (k % 2) * 0.001, k));
  assert.equal(judgeFormula({ "20": formulaCellOf(good20, 20, neweyWestT), "60": formulaCellOf(pos60, 60, neweyWestT) }, "2027-05-01").verdict, "passed");
  assert.equal(judgeFormula({ "20": formulaCellOf(good20, 20, neweyWestT), "60": formulaCellOf(neg60, 60, neweyWestT) }, "2027-05-01").verdict, "did not pass");
});

test("the forward record: written once from the live pool less the laggard list, graded at 20 and 60 sessions, card kept", async () => {
  const sql = await migratedDb();
  const { writeFormula, gradeFormulaRecords, livePool } = await import("./learn5-formula.server.ts");
  const { writePacks } = await import("../screener-every.server.ts");
  const { packCloses, spyOn } = await import("../screener-forward.server.ts");
  const { sessionAfter } = await import("../signals/forward.ts");
  const day = "2027-01-05";
  const syms = Array.from({ length: 24 }, (_, i) => `T${String(i).padStart(2, "0")}`);
  for (const [i, s] of syms.entries()) {
    await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, liquidity, dollar_vol, insider_buys, in_scan, reason) values
      (${s}, ${s}, 'listed', 'nyse', 'stock', 'mid', 10, ${day}::date, ${i === 0 ? 2 : 1}, 'liquid', 5000000, null, false, null)`;
  }
  // no model ratings yet, then no laggard list yet: nothing written
  assert.match(await writeFormula(sql), /no model ratings stored yet/);
  const rows = syms.map((s, i) => [s, 0.3 + i / 100, 3, 3, 10]);
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('learn1-wl-day', 'stocks', ${day}, now(), 24, ${JSON.stringify({ rows })}::jsonb)`;
  assert.match(await writeFormula(sql), /no likely-laggard list stored yet/);
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('learn2-laggard-list', 'stocks', '2027-01-04', now(), 2, ${JSON.stringify({ rows: [["T23"], ["T22"]] })}::jsonb)`;
  const live = await livePool(sql, day);
  assert.equal(live.vetoed, 2);
  assert.equal(live.pool.length, 22);
  assert.equal(live.pool.find((x) => x.sym === "T00")?.strong, 1);
  assert.match(await writeFormula(sql), /2027-01-05 written \(10 names, pool 22, 2 left out as likely laggards\)/);
  assert.match(await writeFormula(sql), /already written/, "once a session");
  const [d] = await sql<{ detail: { top: Array<[string]> } }>`select detail from estimates where kind = 'learn5-formula-day'`;
  assert.ok(!d.detail.top.some((r) => r[0] === "T23" || r[0] === "T22"), "the vetoed names are never picked");
  const hs = [20, 60].map((h) => sessionAfter(day, h));
  const days = [day, ...hs];
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', x.d::date, 500, 'test' from unnest(${days}::text[]) as x(d)`;
  await writePacks(sql, syms.map((s) => ({ symbol: s, pack: { d: days, c: [10, 11, 12], v: [1, 1, 1] }, longRead: day, reseed: false })));
  const deps = { stored: hs[1], until: Date.now() + 30_000, today: "2027-06-01", closesFor: (s: readonly string[], a: string, b: string) => packCloses(sql, s, a, b), spyFor: (x: readonly string[]) => spyOn(sql, x) };
  const g = await gradeFormulaRecords(sql, deps);
  assert.equal(g.graded, 2);
  assert.equal(g.card.cells["20"].sessions, 1);
  assert.ok(Math.abs(g.card.cells["20"].mean! - (0.1 - 0.005)) < 1e-12);
  assert.ok(Math.abs(g.card.cells["60"].mean! - (0.2 - 0.005)) < 1e-12);
  assert.equal(g.card.verdict, null);
  assert.equal((await gradeFormulaRecords(sql, deps)).graded, 0, "each outcome written once");
});
