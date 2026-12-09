// The revenue-continuation forward record against an in-memory Postgres with every migration applied. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import type { Sql } from "./db.ts";
import { FORWARD_KIND, forwardRow, forwardTally, gradeForward, mayWrite, mergeQuarters, notForwardWhy, type ForwardDetail, type ForwardOutcome } from "./revgrowth-forward.ts";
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

/** The kept SEC copy of a company (the shape company-fundamentals keeps): quarterly revenue, when it was read, and the day its newest period was filed. */
const secCopy = (sql: Sql, symbol: string, qs: Array<[string, number]>, readAt: string, filed: string | null = null) =>
  sql`insert into kv (key, value, at) values (${`sec-fundamentals:${symbol}`}, ${JSON.stringify({ at: Date.parse(readAt), ok: true, cik: "0000000042", data: { quarters: qs.map(([end, revenue]) => ({ end, revenue, cash: null, operatingCashFlow: null, totalDebt: null, grossProfit: null })), latest: { end: qs[qs.length - 1][0] }, filed } })}::jsonb, now())
    on conflict (key) do update set value = excluded.value`;
const SAME: Array<[string, number]> = [["2026-06-30", 15e6], ["2026-09-30", 17e6]];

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
  // The SEC copies, read last week, hold nothing newer than the cards' newest quarter.
  for (const s of ["GROW", "LUMP", "THIN"]) await secCopy(sql, s, SAME, "2026-12-05T00:00:00Z", "2026-11-05");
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
  await secCopy(sql, "GROW", SAME, "2026-12-05T00:00:00Z", "2026-11-05");
  await writeRevgrowthForward(sql, SCORED, new Date("2026-12-09T00:00:00Z"));
  // The card's figures never update; the SEC copy gains the next quarter, filed in February, after the row was written.
  await secCopy(sql, "GROW", [["2025-12-31", 12e6], ["2026-12-31", 20e6]], "2027-02-15T00:00:00Z", "2027-02-10");
  assert.match(await gradeRevgrowthForward(sql, new Date("2027-02-20T00:00:00Z")), /^revgrowth forward: 1 graded of 1 open$/);
  const [g] = await sql<{ outcome: ForwardOutcome }>`select outcome from estimates where kind = ${FORWARD_KIND} and subject = 'GROW'`;
  const o = (typeof g.outcome === "string" ? JSON.parse(g.outcome) : g.outcome) as Extract<ForwardOutcome, { grew: 0 | 1 }>;
  assert.equal(o.grew, 1);
  assert.ok(Math.abs(o.nextGrowth - (20 / 12 - 1)) < 1e-9);
});

// graderfix 2026-12-09
test("a row is written only while the next quarter is not on file with the SEC, and only against a fresh SEC copy", async () => {
  const sql = await migratedDb();
  const vals = [10e6, 11e6, 12e6, 13e6, 15e6, 17e6];
  const now = new Date("2026-12-09T00:00:00Z");
  // FILED: the card stopped at June (its source refused the site); the SEC already holds September, filed in November.
  await put(sql, "FILED", vals, ["2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30"]);
  await secCopy(sql, "FILED", [["2026-06-30", 17e6], ["2026-09-30", 20e6]], "2026-12-08T00:00:00Z", "2026-11-06");
  // OPEN: the SEC copy, read yesterday, holds nothing after the card's newest quarter.
  await put(sql, "OPEN", vals);
  await secCopy(sql, "OPEN", SAME, "2026-12-08T00:00:00Z", "2026-11-05");
  // UNREAD: no SEC copy yet. STALE: one read three weeks ago. FOREIGN: a filer with no quarterly figures at the SEC.
  await put(sql, "UNREAD", vals);
  await put(sql, "STALE", vals);
  await secCopy(sql, "STALE", SAME, "2026-11-15T00:00:00Z", "2026-11-05");
  await put(sql, "FOREIGN", vals);
  await sql`insert into kv (key, value, at) values ('sec-fundamentals:FOREIGN', ${JSON.stringify({ at: Date.parse("2026-12-08T00:00:00Z"), ok: true, cik: "0000000043", data: { quarters: [] } })}::jsonb, now())`;
  const note = await writeRevgrowthForward(sql, SCORED, now);
  // Before the fix: "5 new estimates of 5 companies", FILED's among them with its answer already public.
  assert.match(note, /^revgrowth forward: 2 new estimates of 5 companies; not written: /);
  assert.match(note, /1 next quarter already filed/);
  assert.match(note, /2 no fresh SEC copy to check against/);
  const rows = await sql<{ subject: string; detail: ForwardDetail }>`select subject, detail from estimates where kind = ${FORWARD_KIND} order by subject desc`;
  // FOREIGN is written: the SEC holds no quarterly figures for it, so its next quarter can only come through the card.
  assert.deepEqual(rows.map((r) => r.subject).sort(), ["FOREIGN", "OPEN"]);
  const d = typeof rows[0].detail === "string" ? (JSON.parse(rows[0].detail) as ForwardDetail) : rows[0].detail;
  assert.equal(d.writtenAt, now.toISOString());
  // UNREAD is written once its SEC copy arrives and still shows nothing newer.
  await secCopy(sql, "UNREAD", SAME, "2026-12-09T12:00:00Z", "2026-11-05");
  assert.match(await writeRevgrowthForward(sql, SCORED, new Date("2026-12-10T00:00:00Z")), /1 new estimate of 5 companies/);
  assert.deepEqual(mayWrite("2026-09-30", null, "2026-12-09"), { ok: false, why: "no fresh SEC copy to check against" });
  assert.deepEqual(mayWrite("2026-09-30", { readAt: "2026-12-08T00:00:00Z", status: "ok", newestEnd: "2026-09-27" }, "2026-12-09"), { ok: true }, "a 52-week year ends a few days off the calendar quarter");
});

test("a row already written whose next quarter was filed first is closed as not forward, with what happened kept apart", async () => {
  const sql = await migratedDb();
  const vals = [10e6, 11e6, 12e6, 13e6, 15e6, 17e6];
  // Rows as the live record wrote them before this fix: from the stopped card copy (newest quarter June), on 2026-12-09.
  for (const s of ["LATE", "SAMEDAY", "NODATE", "FWD"]) await put(sql, s, vals, ["2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30"]);
  const row = (s: string) => sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail) values (${FORWARD_KIND}, ${s}, '2026-06-30', '2026-12-09T03:00:00Z', '2027-04-18T00:00:00Z', 0.7, ${JSON.stringify({ quarters: [["2025-09-30", 12e6], ["2025-12-31", 13e6], ["2026-03-31", 15e6], ["2026-06-30", 17e6]], cls: "ok", growthNow: 0.5, pGrow: 0.7, pPace: null, pYear: null, next: null, model: "m", base: 0.62, persist: 0.8 })}::jsonb)`;
  for (const s of ["LATE", "SAMEDAY", "NODATE", "FWD"]) await row(s);
  const sep: Array<[string, number]> = [["2025-09-30", 12e6], ["2026-09-30", 20e6]];
  await secCopy(sql, "LATE", sep, "2026-12-10T00:00:00Z", "2026-11-06"); // filed a month before the row
  await secCopy(sql, "SAMEDAY", sep, "2026-12-10T00:00:00Z", "2026-12-09"); // filed the day the row was written: cannot be shown to be after
  await secCopy(sql, "NODATE", sep, "2026-12-10T00:00:00Z", null); // no filing day kept
  await secCopy(sql, "FWD", sep, "2026-12-12T00:00:00Z", "2026-12-11"); // a late filer: filed two days after the row
  const note = await gradeRevgrowthForward(sql, new Date("2026-12-12T12:00:00Z"));
  assert.match(note, /4 graded of 4 open \(3 closed as not forward: the next quarter was on file before the estimate\)/);
  const out = new Map((await sql<{ subject: string; hit: boolean | null; outcome: unknown }>`select subject, hit, outcome from estimates where kind = ${FORWARD_KIND}`).map((r) => [r.subject, { hit: r.hit, o: (typeof r.outcome === "string" ? JSON.parse(r.outcome) : r.outcome) as Record<string, unknown> }]));
  assert.equal(out.get("FWD")!.o.grew, 1);
  assert.equal(out.get("FWD")!.hit, true);
  for (const s of ["LATE", "SAMEDAY", "NODATE"]) {
    assert.equal(out.get(s)!.o.notForward, true, s);
    assert.equal(out.get(s)!.hit, null, "no hit is recorded for a row that is not a forward test");
    assert.equal((out.get(s)!.o.seen as { grew: number }).grew, 1, "what happened is kept, apart");
  }
  assert.equal(out.get("LATE")!.o.filed, "2026-11-06");
  assert.match(String(out.get("NODATE")!.o.why), /filing day is not on file/);
  // Before the fix all four counted as graded forward rows. Now one does.
  const t = await readRevgrowthForward(sql);
  assert.equal(t.written, 4);
  assert.equal(t.graded, 1);
  assert.equal(t.notForward, 3);
  // The pure rule: a quarter that had not ended when the row was written, or one in the card's own figures, is forward.
  assert.equal(notForwardWhy("2026-12-31", "2026-12-09", false, null), null);
  assert.equal(notForwardWhy("2026-09-30", "2026-12-09", true, null), null);
  assert.ok(notForwardWhy("2026-09-30", "2026-12-09", false, { filedEnd: "2026-12-31", filed: "2026-12-01" }), "a later period filed before the row: this one was too");
});

test("a next quarter with no year-ago quarter is closed at the give-up day instead of staying open for ever", () => {
  const detail: ForwardDetail = { quarters: [["2026-06-30", 15e6], ["2026-09-30", 17e6]], cls: "ok", growthNow: null, pGrow: 0.6, pPace: null, pYear: null, next: null, model: "m", base: null, persist: null };
  const now = [{ end: "2026-09-30", val: 17e6 }, { end: "2026-12-31", val: 19e6 }];
  assert.equal(gradeForward("2026-09-30", detail, now, "2027-03-01"), null, "still waiting for the year-ago figure");
  assert.deepEqual(gradeForward("2026-09-30", detail, now, "2027-08-01"), { noYearAgo: true, nextEnd: "2026-12-31", gradedOn: "2027-08-01" });
  const t = forwardTally([{ detail, outcome: { noYearAgo: true, nextEnd: "2026-12-31", gradedOn: "2027-08-01" } }]);
  assert.equal(t.graded, 0);
  assert.equal(t.noYearAgo, 1);
});
