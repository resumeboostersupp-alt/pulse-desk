// bets13: the coverage-spike grader (register 2026-12-08-coverage-spike-forward with
// 2026-12-22-bets13-coverage-spike-grader-readings). Pure rules on made-up records and closes, and the job against an
// in-memory Postgres with every migration.
//   node --experimental-strip-types --test src/lib/bets13/coverage-grade.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bhAdjust, cellPasses, COVERAGE_GRADE, COVERAGE_ID, COVERAGE_READINGS_ID, coverageTally, dayValue, gradeRecord, missedDays, normalCdf, nwT, sessionClose, sessionsFor, type CoverageRec } from "./coverage-grade.ts";
import { COVERAGE_RULE } from "../coverage.ts";
import { migratedDb } from "../test-pglite.ts";
import { runCoverageGrade } from "./coverage-grade.server.ts";

const register = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, unknown>> }).entries;

test("the entry and its readings are registered; the rule the records were written under is unchanged", () => {
  const ids = register.map((e) => e.id);
  assert.ok(ids.indexOf(COVERAGE_READINGS_ID) > ids.indexOf(COVERAGE_ID));
  const e = register[ids.indexOf(COVERAGE_ID)] as Record<string, string>;
  assert.match(e.test, /at least 3 flagged and at least 30 judged/);
  assert.match(e.passRule, /120 counted days/);
  assert.match(e.placebo, /200 draws, seed 20261208/);
  assert.deepEqual({ ...COVERAGE_RULE }, { lookbackDays: 30, minDays: 10, sdFloor: 1, z: 3, minStories: 3 });
  assert.equal(COVERAGE_GRADE.placeboVoidAbove, 20, "more than 10% of 200");
  assert.equal(COVERAGE_GRADE.q, 0.1);
});

test("sessions: a write after 16:00 New York enters at the next session's close; summer and winter", () => {
  assert.equal(new Date(sessionClose("2026-12-22")).toISOString(), "2026-12-22T21:00:00.000Z");
  assert.equal(new Date(sessionClose("2027-07-01")).toISOString(), "2027-07-01T20:00:00.000Z");
  const sessions = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-26", "2026-12-28", "2026-12-29", "2026-12-30"];
  assert.deepEqual(sessionsFor(Date.parse("2026-12-21T21:03:09Z"), sessions), { entry: "2026-12-22", exit1: "2026-12-23", exit5: "2026-12-29" });
  assert.deepEqual(sessionsFor(Date.parse("2026-12-20T21:02:16Z"), sessions), { entry: "2026-12-21", exit1: "2026-12-22", exit5: "2026-12-28" }, "a Sunday write enters Monday");
  assert.equal(sessionsFor(Date.parse("2026-12-30T22:00:00Z"), sessions), null);
});

test("a record's outcome, the day value and the counted-day thresholds", () => {
  const judged = Array.from({ length: 30 }, (_, i) => `S${i}`);
  const rec: CoverageRec = { day: "2026-12-21", madeAt: 0, spikes: ["S0", "S1", "S2"], judged: [...judged, "NOCLOSE"] };
  const closes = new Map(judged.map((s, i) => [s, new Map([["a", 100], ["b", i < 3 ? 110 : 99], ["c", i < 3 ? 90 : 101]])]));
  const out = gradeRecord(rec, { entry: "a", exit1: "b", exit5: "c" }, closes);
  assert.equal(out.missing1, 1);
  assert.equal(out.r1.S0, 0.1);
  assert.equal(out.r5.S0, -0.1, "signed, read as |r| by the cells");
  const v1 = dayValue(rec.judged, new Set(rec.spikes), out.r1) as number;
  assert.ok(Math.abs(v1 - (0.1 - (3 * 0.1 + 27 * 0.01) / 30)) < 1e-9);
  assert.ok((dayValue(rec.judged, new Set(rec.spikes), out.r5, true) as number) < 0, "the signed gap is reported, not judged");
  assert.equal(dayValue(judged.slice(0, 29), new Set(rec.spikes), out.r1), null, "fewer than 30 judged with closes");
  assert.equal(dayValue(judged, new Set(["S0", "S1"]), out.r1), null, "fewer than 3 flagged");
});

test("statistics: Newey-West, halves, BH and the normal tail", () => {
  assert.ok(Math.abs(normalCdf(1.96) - 0.975) < 1e-4);
  assert.deepEqual(bhAdjust([0.01, 0.04, 0.03]).map((x) => Math.round(x * 1000) / 1000), [0.03, 0.04, 0.04]);
  const xs = Array.from({ length: 40 }, (_, i) => 0.01 + (i % 2 ? 0.002 : -0.002));
  assert.ok((nwT(xs, 5).t as number) > 2);
  assert.ok(cellPasses(xs, 5));
  assert.ok(!cellPasses([...xs.slice(0, 20).map((x) => -x), ...xs.slice(20).map((x) => 3 * x)], 1), "a half at or below zero fails");
  assert.equal(missedDays(["2026-12-08", "2026-12-09", "2026-12-12"]), 2);
});

function bigDays(n: number, gap: number) {
  return Array.from({ length: n }, (_, d) => {
    const judged = Array.from({ length: 40 }, (_, i) => `S${i}`);
    const day = new Date(Date.UTC(2027, 0, 1) + d * 86400_000).toISOString().slice(0, 10);
    const rec: CoverageRec = { day, madeAt: 0, spikes: ["S0", "S1", "S2", "S3"], judged };
    const wob = (i: number) => 0.01 + ((i * 7 + d * 3) % 5) * 0.001;
    const r = Object.fromEntries(judged.map((s, i) => [s, i < 4 ? wob(i) + gap : wob(i)]));
    return { rec, out: { entry: day, exit1: day, exit5: day, r1: r, r5: r, missing1: 0, missing5: 0 } };
  });
}

test("the tally: collecting below 120 counted days; judged at 120 with the placebo and BH; TOO FEW TO TELL on the last day", () => {
  const few = coverageTally(bigDays(10, 0.02).map((g) => g.rec), bigDays(10, 0.02), Date.UTC(2027, 1, 1), null);
  assert.equal(few.status, "collecting");
  assert.equal(few.cells[0].counted, 10);
  assert.equal(few.cells[0].verdict, "collecting");
  const days = bigDays(120, 0.02);
  const judged = coverageTally(days.map((g) => g.rec), days, Date.UTC(2027, 5, 1), 0);
  assert.equal(judged.status, "judged");
  assert.equal(judged.cells[0].verdict, "PASS", JSON.stringify(judged.cells[0]));
  assert.ok((judged.cells[0].placeboPasses as number) <= 20);
  const none = bigDays(120, 0);
  assert.notEqual(coverageTally(none.map((g) => g.rec), none, Date.UTC(2027, 5, 1), null).cells[0].verdict, "PASS");
  const last = coverageTally(bigDays(5, 0.02).map((g) => g.rec), bigDays(5, 0.02), Date.parse(`${COVERAGE_GRADE.judgeOn}T00:00:00Z`), null);
  assert.equal(last.cells[1].verdict, "TOO FEW TO TELL");
});

test("the job: grades a record once its 5th session is stored and two days have passed; dry=1 writes nothing", async () => {
  const sql = await migratedDb();
  const sessions = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28", "2026-12-29", "2026-12-30"];
  for (const d of sessions) await sql.query(`insert into closes_daily (symbol, day, close) values ('SPY', $1::date, 600)`, [d]);
  for (const d of sessions) await sql.query(`insert into closes_daily (symbol, day, close) values ('AAA', $1::date, $2)`, [d, d === "2026-12-22" ? 10 : 11]);
  await sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail) values ('coverage-spike-day', 'all', '2026-12-21', '2026-12-21T21:03:09Z', '2026-12-30T21:03:09Z', 1, $1::jsonb)`, [JSON.stringify({ test: COVERAGE_ID, day: "2026-12-21", spikes: [{ symbol: "AAA", z: 4, n24: 5 }], judged: ["AAA", "BBB"] })]);
  const early = await runCoverageGrade(sql, { now: Date.parse("2026-12-30T12:00:00Z") });
  assert.equal(early.graded, 0, "exit 12-30 + 2 days not reached");
  const dry = await runCoverageGrade(sql, { dry: true, now: Date.parse("2027-01-02T12:00:00Z") });
  assert.equal(dry.graded, 1);
  const [still] = (await sql.query(`select graded_at from estimates where kind = 'coverage-spike-day'`)) as Array<{ graded_at: unknown }>;
  assert.equal(still.graded_at, null, "dry writes nothing");
  const run = await runCoverageGrade(sql, { now: Date.parse("2027-01-02T12:00:00Z") });
  assert.equal(run.graded, 1, run.note);
  const [row] = (await sql.query(`select outcome from estimates where kind = 'coverage-spike-day'`)) as Array<{ outcome: { entry: string; exit5: string; r1: Record<string, number>; missing1: number } }>;
  assert.equal(row.outcome.entry, "2026-12-22");
  assert.equal(row.outcome.exit5, "2026-12-30", "five sessions on, over the holiday");
  assert.equal(row.outcome.r1.AAA, 0.1);
  assert.equal(row.outcome.missing1, 1, "BBB has no closes");
  const again = await runCoverageGrade(sql, { now: Date.parse("2027-01-03T12:00:00Z") });
  assert.equal(again.graded, 0, "never re-graded");
  const [k] = (await sql.query(`select value from kv where key = 'coverage-spike-tally'`)) as Array<{ value: { graded: number; status: string } }>;
  assert.equal(k.value.graded, 1);
  assert.equal(k.value.status, "collecting");
});
