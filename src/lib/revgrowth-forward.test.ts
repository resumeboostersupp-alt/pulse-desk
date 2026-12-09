// The revenue-continuation forward record against an in-memory Postgres with every migration applied. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import type { Sql } from "./db.ts";
import { FORWARD_KIND, forwardRow, forwardTally, gradeForward, mergeQuarters, type ForwardDetail, type ForwardOutcome } from "./revgrowth-forward.ts";
import { gradeRevgrowthForward, readRevgrowthForward, writeRevgrowthForward } from "./revgrowth-forward.server.ts";
import { revgrowthNotRun } from "./revgrowth-not-run.fixture.ts";
import type { RevgrowthModel } from "./revgrowth.ts";
import type { RevgrowthResults, Scored } from "./revgrowth-score.ts";

const MODEL: RevgrowthModel = {
  version: "2026-12-10",
  features: ["g0", "hinge", "g1", "g2", "runrate", "comp", "qoq", "streak", "vol", "size", "lumpy", "short"],
  scaler: { mean: new Array(12).fill(0), sd: new Array(12).fill(1) },
  a: [1.0, 1.5, -0.5, 0, 0, 2.0, -0.4, 0, 0.5, -0.5, 0, 0, 0],
  b: null, d: null, c: null, dRange: null,
};
const SCORED: RevgrowthResults = { family: "revgrowth-2026-12-08", status: "scored", scoredAt: "2026-12-10T00:00:00Z", headline: "Scored.", coverage: null, scored: { model: MODEL, forwardBaselines: { baseSmall: 0.62, growingSmall: 0.8, shrinkingSmall: 0.35 } } as unknown as Scored };
const ENDS = ["2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];
const quarters = (vals: number[]) => vals.map((v, i) => ({ end: ENDS[i], revenue: { lo: v, hi: v }, exact: true }));
const put = (sql: Sql, symbol: string, vals: number[], ends = ENDS) => sql`insert into kv (key, value, at) values (${`cheap-growth-figs:${symbol}`}, ${JSON.stringify({ readAt: "2026-12-01T00:00:00Z", status: "ok", figures: { quarters: vals.map((v, i) => ({ end: ends[i], revenue: { lo: v, hi: v }, exact: true })) } })}::jsonb, now()) on conflict (key) do update set value = excluded.value`;

test("nothing is written before a scored model exists", async () => {
  const sql = await migratedDb();
  await put(sql, "GROW", [10e6, 11e6, 12e6, 13e6, 15e6, 17e6]);
  assert.equal(revgrowthNotRun.status, "not run");
  assert.match(await writeRevgrowthForward(sql, revgrowthNotRun, new Date("2026-12-09T00:00:00Z")), /waits for the scored history model/);
  const [n] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${FORWARD_KIND}`;
  assert.equal(n.n, 0);
  assert.equal(forwardRow(quarters([10e6, 11e6, 12e6, 13e6, 15e6, 17e6]).map((q) => ({ end: q.end, val: q.revenue.lo })), null, null), null);
});

test("one row per company and reported quarter, graded when the next quarter is stored", async () => {
  const sql = await migratedDb();
  await put(sql, "GROW", [10e6, 11e6, 12e6, 13e6, 15e6, 17e6]);
  await put(sql, "LUMP", [2e6, 2e6, 2e6, 2e6, 2e6, 60e6]);
  await put(sql, "THIN", [10e6, 11e6, 12e6], ENDS.slice(3));
  const now = new Date("2026-12-09T00:00:00Z");
  assert.match(await writeRevgrowthForward(sql, SCORED, now), /2 new estimates of 2 companies/); // THIN has too few quarters: no row
  assert.match(await writeRevgrowthForward(sql, SCORED, now), /0 new estimates/); // once per quarter
  const rows = await sql<{ subject: string; slot: string; quoted: number | null; detail: ForwardDetail; due_at: string }>`select subject, slot, quoted, detail, due_at::text as due_at from estimates where kind = ${FORWARD_KIND} order by subject`;
  assert.deepEqual(rows.map((r) => [r.subject, r.slot]), [["GROW", "2026-09-30"], ["LUMP", "2026-09-30"]]);
  const grow = typeof rows[0].detail === "string" ? (JSON.parse(rows[0].detail) as ForwardDetail) : rows[0].detail;
  assert.equal(grow.cls, "ok");
  assert.ok((grow.pGrow as number) > 0.5 && rows[0].quoted === grow.pGrow);
  assert.equal(grow.base, 0.62);
  assert.equal(grow.persist, 0.8); // growing now: the "it grew, so it will again" rate
  const lump = typeof rows[1].detail === "string" ? (JSON.parse(rows[1].detail) as ForwardDetail) : rows[1].detail;
  assert.equal(lump.cls, "lumpy");
  assert.equal(lump.pGrow, null); // recorded with its class, never given a chance
  // Not due for months: an ordinary wait is never "overdue".
  assert.ok(rows[0].due_at > "2027-06-01");

  // Nothing newer stored: nothing graded.
  assert.match(await gradeRevgrowthForward(sql, now), /0 graded of 2 open/);
  // The next quarter arrives: 16M against 12M in the same quarter a year earlier.
  await put(sql, "GROW", [10e6, 11e6, 12e6, 13e6, 15e6, 17e6, 16e6], [...ENDS, "2026-12-31"]);
  assert.match(await gradeRevgrowthForward(sql, new Date("2027-02-20T00:00:00Z")), /1 graded of 2 open/);
  const [g] = await sql<{ hit: boolean | null; outcome: ForwardOutcome }>`select hit, outcome from estimates where kind = ${FORWARD_KIND} and subject = 'GROW'`;
  const o = (typeof g.outcome === "string" ? JSON.parse(g.outcome) : g.outcome) as Extract<ForwardOutcome, { grew: 0 | 1 }>;
  assert.equal(o.grew, 1);
  assert.equal(o.nextEnd, "2026-12-31");
  assert.ok(Math.abs(o.nextGrowth - (16 / 12 - 1)) < 1e-9);
  assert.equal(g.hit, true);
  // A company that never reports again is marked, not left open for ever.
  assert.match(await gradeRevgrowthForward(sql, new Date("2027-08-01T00:00:00Z")), /1 graded of 1 open/);
  const t = await readRevgrowthForward(sql);
  assert.equal(t.written, 2);
  assert.equal(t.graded, 1);
  assert.equal(t.noReport, 1);
  assert.equal(t.verdict, "NOT YET");
  assert.match(t.words, /^Live record: 1 graded at the next report, the chance on the right side of 50% in 100% \(judged at 400 graded over 4 months\)\.$/);
});

test("the tally judges only at the registered counts, against both baselines", () => {
  const mk = (p: number, grew: 0 | 1, month: string): { detail: ForwardDetail; outcome: ForwardOutcome } => ({ detail: { quarters: [], cls: "ok", growthNow: 0.2, pGrow: p, pPace: null, pYear: null, next: null, model: "m", base: 0.6, persist: 0.7 }, outcome: { grew, nextGrowth: 0, keptPace: null, nextEnd: "x", gradedOn: `${month}-15` } });
  // A sharp, calibrated forecaster over five months: passes.
  const good: Array<{ detail: ForwardDetail; outcome: ForwardOutcome }> = [];
  for (let i = 0; i < 500; i++) {
    const high = i % 2 === 0;
    const grew = (high ? i % 20 !== 0 : i % 20 === 1) ? 1 : 0; // 90% when it says 0.9, 10% when it says 0.1
    good.push(mk(high ? 0.9 : 0.1, grew as 0 | 1, `2027-0${(i % 5) + 1}`));
  }
  assert.equal(forwardTally(good).verdict, "PASS");
  assert.equal(forwardTally(good.slice(0, 300)).verdict, "NOT YET");
  // A forecaster that says 0.9 for everything while 60% grow: no better than the base rate.
  const flat = Array.from({ length: 500 }, (_, i) => mk(0.9, (i % 5 < 3 ? 1 : 0) as 0 | 1, `2027-0${(i % 5) + 1}`));
  assert.equal(forwardTally(flat).verdict, "NO BETTER THAN THE BASE RATE");
  assert.equal(gradeForward("2026-09-30", good[0].detail, [], "2026-12-01"), null);
});

test("grading folds in the SEC-filed quarters: the next report can arrive there while the card's source is stopped", async () => {
  const card = [{ end: "2026-06-30", revenue: { lo: 15e6, hi: 16e6 } }, { end: "2026-09-30", revenue: { lo: 17e6, hi: 17e6 } }];
  const sec = [{ end: "2026-06-28", revenue: { lo: 15.4e6, hi: 15.4e6 } }, { end: "2026-09-30", revenue: { lo: 17e6, hi: 17e6 } }, { end: "2026-12-31", revenue: { lo: 19e6, hi: 19e6 } }];
  const m = mergeQuarters(card, sec);
  assert.deepEqual(m.map((q) => [q.end, q.revenue!.lo, q.revenue!.hi]), [["2026-06-30", 15.4e6, 15.4e6], ["2026-09-30", 17e6, 17e6], ["2026-12-31", 19e6, 19e6]]);
  assert.deepEqual(mergeQuarters(card, null).length, 2);

  const sql = await migratedDb();
  await put(sql, "GROW", [10e6, 11e6, 12e6, 13e6, 15e6, 17e6]);
  await writeRevgrowthForward(sql, SCORED, new Date("2026-12-09T00:00:00Z"));
  // The card's figures never update; the SEC copy (the shape company-fundamentals keeps) gains the next quarter.
  const kept = { at: Date.parse("2027-02-15T00:00:00Z"), ok: true, cik: "0000000042", data: { quarters: [["2025-12-31", 12e6], ["2026-12-31", 20e6]].map(([end, revenue]) => ({ end, revenue, cash: null, operatingCashFlow: null, totalDebt: null, grossProfit: null })) } };
  await sql`insert into kv (key, value, at) values ('sec-fundamentals:GROW', ${JSON.stringify(kept)}::jsonb, now())`;
  assert.match(await gradeRevgrowthForward(sql, new Date("2027-02-20T00:00:00Z")), /1 graded of 1 open/);
  const [g] = await sql<{ outcome: ForwardOutcome }>`select outcome from estimates where kind = ${FORWARD_KIND} and subject = 'GROW'`;
  const o = (typeof g.outcome === "string" ? JSON.parse(g.outcome) : g.outcome) as Extract<ForwardOutcome, { grew: 0 | 1 }>;
  assert.equal(o.grew, 1);
  assert.ok(Math.abs(o.nextGrowth - (20 / 12 - 1)) < 1e-9);
});
