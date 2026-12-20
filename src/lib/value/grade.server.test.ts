// value1 amendment 2026-12-20-value1-value-score-forward-december-marks: the grader marks the December 2026 record's
// names once (kv value1-count-marks:2026-12), never re-marks a name, and reports the marks beside the judgement. An
// in-memory database with every migration applied; no host is asked.
//
//   node --experimental-strip-types --test src/lib/value/grade.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { keepMarks, runValueGrade, MARKS_KEY, VERDICT_KEY } = await import("./grade.server.ts");

const DAY = 86_400_000;
const keep = (sql: Awaited<ReturnType<typeof migratedDb>>, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = now()`;
const copy = (shares: number, asOf: string, dil: number, at: number) => ({ at, ok: true, data: { shares: { value: shares, asOf, basis: "cover page" }, quarters: [{ end: "2026-09-30", dilutedShares: dil, netIncome: null, epsDiluted: null }], years: [], ttm: { end: "2026-09-30" } } });

test("the December record's names are marked once: wrong, right and unknown, kept, never re-marked; the verdict carries the reads", async () => {
  const sql = await migratedDb();
  // Relative to the clock so the test never ages out; the formation day itself is the register's month.
  const now = new Date();
  const formedAt = "2026-12-15T21:00:00.000Z";
  const rec = {
    registerId: "2026-12-14-value1-value-score-forward", day: "2026-12-15", month: "2026-12", horizonDay: "2099-12-31", n: 4,
    top: ["AAA", "FOXA"], cheapestByValuation: ["FOXA", "NONE"],
    names: [["AAA", "passes", 90, 80, 10, "XLK"], ["FOXA", "passes", 88, 99, 50, "XLC"], ["SPL", "unclear", 50, 40, 20, "XLK"], ["NONE", "trap", 40, 95, 5, null]],
  };
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail) values ('value1-month', 'stocks', '2026-12', ${formedAt}::timestamptz, '2099-12-31T23:00:00Z'::timestamptz, 4, ${JSON.stringify(rec)}::jsonb)`;
  const before = Date.parse(formedAt) - DAY;
  await keep(sql, "sec-fundamentals:AAA", copy(100e6, "2026-11-01", 101e6, before));
  await keep(sql, "sec-fundamentals:FOXA", copy(1, "2026-11-01", 450e6, before));
  // SPL: 50M shares, then a 2-for-1 on 2026-12-01 (price_adjustments factor 0.5); the diluted average agrees.
  await keep(sql, "sec-fundamentals:SPL", copy(50e6, "2026-11-01", 50e6, Date.parse(formedAt) + 3 * DAY));
  await sql`insert into price_adjustments (symbol, kind, effective, factor) values ('SPL', 'split', '2026-12-01', 0.5)`.catch(() => undefined);
  const k = await keepMarks(sql, now, Date.now() + 30_000);
  assert.ok(k?.done);
  assert.deepEqual(Object.keys(k!.wrong), ["FOXA"]);
  assert.deepEqual(k!.right.sort(), ["AAA", "SPL"]);
  assert.deepEqual(Object.keys(k!.unknown), ["NONE"]);
  assert.equal(k!.reRead, 1, "SPL's copy was read after the record was written");
  // A later copy change does not re-mark: the kept marks are final once done.
  await keep(sql, "sec-fundamentals:FOXA", copy(450e6, "2026-11-01", 450e6, Date.now()));
  const again = await keepMarks(sql, now, Date.now() + 30_000);
  assert.deepEqual(Object.keys(again!.wrong), ["FOXA"]);
  // The grader's run reports the marks (counts only) and keeps the reads beside the judgement.
  const run = await runValueGrade(sql, { now, budgetMs: 30_000 });
  assert.equal(run.waiting, 1);
  assert.deepEqual(run.marks, { month: "2026-12", taken: true, wrong: 1, right: 2, unknown: 1, reRead: 1 });
  assert.match(run.note, /December marks taken: 1 on a wrong share count, 2 right, 1 unknown/);
  const [v] = await sql<{ value: { december: { registerId: string; marks: { wrongNames: string[] }; wrongDropped: unknown; withoutDecember: { cohorts: number } } } }>`select value from kv where key = ${VERDICT_KEY}`;
  assert.equal(v.value.december.registerId, "2026-12-20-value1-value-score-forward-december-marks");
  assert.deepEqual(v.value.december.marks.wrongNames, ["FOXA"]);
  assert.equal(v.value.december.wrongDropped, null, "not graded yet");
  assert.equal(v.value.december.withoutDecember.cohorts, 0);
  const [m] = await sql<{ n: number }>`select count(*)::int as n from kv where key = ${MARKS_KEY}`;
  assert.equal(m.n, 1);
});
