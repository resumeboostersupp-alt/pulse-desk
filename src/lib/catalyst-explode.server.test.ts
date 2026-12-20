// "Most likely to explode next" over a seeded in-memory database: the list from the stored calendar and size rows, the
// forward record written once per session after 16:30 New York, graded once per report from its last row.
//
//   node --experimental-strip-types --test src/lib/catalyst-explode.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import { kvSet } from "./company-fundamentals.server.ts";
import { explodeList, explodeTally, explodeView, gradeExplodeForward, recordExplodeForward } from "./catalyst-explode.server.ts";
import { EXPLODE_KIND } from "./catalyst-explode.ts";
import type { Sql } from "./db.ts";

const MON_AFTER_CLOSE = Date.parse("2026-12-14T22:00:00Z"); // 17:00 New York, Monday
const MON_BEFORE = Date.parse("2026-12-14T20:00:00Z"); // 15:00 New York

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  await kvSet(sql, "catalysts-next", { at: "2026-12-14T21:00:00Z", day: "2026-12-14", recs: { AAPL: { e: ["2026-12-16", "a", 1] }, MSFT: { e: ["2026-12-15", "b", 1] }, LATE: { e: ["2027-03-01", "b", 1] } }, read: ["AAPL", "MSFT"], refused: false });
  // catalyst-size rows: [typical, m, vol, implied, impliedExpiry, score, close, volDay]
  await kvSet(sql, "catalyst-size", { day: "2026-12-14", asOf: "2026-12-14", rows: { AAPL: [0.12, 8, 0.02, 0.05, "2026-12-18", 0.1, 200, "2026-12-14"], MSFT: [0.03, 8, 0.01, null, null, 0.03, 400, "2026-12-14"] } });
  const days: string[] = [];
  for (let d = Date.parse("2026-06-01T00:00:00Z"); d <= Date.parse("2026-12-14T00:00:00Z"); d += 86_400_000) {
    const day = new Date(d).toISOString().slice(0, 10);
    const wd = new Date(d).getUTCDay();
    if (wd !== 0 && wd !== 6) days.push(day);
  }
  for (const [s, base] of [["AAPL", 200], ["MSFT", 400]] as const) {
    for (let i = 0; i < days.length; i++) await sql`insert into closes_daily (symbol, day, close) values (${s}, ${days[i]}::date, ${base * (1 + 0.01 * Math.sin(i))})`;
  }
  return sql;
}

test("the list: stocks with a report in the next 20 sessions, scored and ranked; one beyond 20 sessions is left out", async () => {
  const sql = await seeded();
  const { rows, day } = await explodeList(sql, MON_AFTER_CLOSE);
  assert.equal(day, "2026-12-14");
  assert.deepEqual(rows.map((r) => r.symbol), ["AAPL", "MSFT"], "AAPL's larger past report moves rank it first");
  assert.equal(rows[0].rank, 1);
  assert.equal(rows[0].topFifth, true);
  assert.equal(rows[0].bucket, "$10+");
  assert.equal(rows[0].sessionsAway, 2);
  assert.ok(rows[0].closes.length > 120);
  assert.equal(rows[0].daysToCover, null, "no stored short interest");
  const view = await explodeView(sql, MON_AFTER_CLOSE);
  assert.equal(view.rows.length, 2);
  assert.match(view.rows[0].why, /Earnings report in 2 sessions \(2026-12-16, after the close\)/);
  assert.ok(view.rows[0].wrong.length >= 1);
  assert.deepEqual(view.just, [], "nothing identified in the empty news store");
  assert.equal(view.tally?.rows, 0);
});

test("the forward record: nothing before 16:30, one row per stock after it, never twice; graded once from the last row", async () => {
  const sql = await seeded();
  assert.match(await recordExplodeForward(sql, MON_BEFORE), /waits/);
  assert.match(await recordExplodeForward(sql, MON_AFTER_CLOSE), /2 rows written for 2026-12-14/);
  assert.match(await recordExplodeForward(sql, MON_AFTER_CLOSE + 60_000), /already written/);
  // Tuesday: MSFT reported before the open on the 15th; AAPL's row of Tuesday supersedes Monday's.
  await sql`insert into closes_daily (symbol, day, close) values ('AAPL', '2026-12-15', 200), ('MSFT', '2026-12-15', 520)`;
  await kvSet(sql, "catalysts-next", { at: "2026-12-15T21:00:00Z", day: "2026-12-15", recs: { AAPL: { e: ["2026-12-16", "a", 1] } }, read: ["AAPL"], refused: false });
  assert.match(await recordExplodeForward(sql, MON_AFTER_CLOSE + 86_400_000), /1 rows written for 2026-12-15/);
  await sql`insert into closes_daily (symbol, day, close) values ('AAPL', '2026-12-16', 210), ('MSFT', '2026-12-16', 530), ('AAPL', '2026-12-17', 270)`;
  const note = await gradeExplodeForward(sql, Date.parse("2026-12-18T22:00:00Z"));
  assert.match(note, /2 reports graded/);
  const rows = await sql<{ subject: string; slot: string; hit: boolean | null; outcome: { move?: number; ungraded?: string } }>`select subject, slot, hit, outcome from estimates where kind = ${EXPLODE_KIND} order by subject, slot`;
  const aapl = rows.filter((r) => r.subject === "AAPL");
  assert.equal(aapl[0].outcome.ungraded, "superseded by a later row before the report");
  assert.equal(aapl[1].hit, true, "200 on the 15th to 270 on the 17th is a 25%+ move");
  const msft = rows.find((r) => r.subject === "MSFT")!;
  assert.equal(msft.hit, true, "MSFT reported before the open on the 15th: the window is the 14th close to the 16th close");
  const t = await explodeTally(sql);
  assert.equal(t.graded, 2);
  assert.equal(t.reports, 2);
  assert.equal(t.firstDay, "2026-12-14");
});

test("jobs1: a close not yet stored (the nightly scan writes it) leaves the report open; two sessions later it is closed as not gradable", async () => {
  const sql = await seeded();
  assert.match(await recordExplodeForward(sql, MON_AFTER_CLOSE), /2 rows written for 2026-12-14/);
  // Thursday evening: both reports are past, but no close after them is stored yet.
  assert.match(await gradeExplodeForward(sql, Date.parse("2026-12-17T22:00:00Z")), /0 reports graded, 0 not gradable/);
  const open = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${EXPLODE_KIND} and graded_at is null`;
  assert.equal(open[0].n, 2, "left open for the nightly scan");
  // The closes arrive: graded under the same rule.
  await sql`insert into closes_daily (symbol, day, close) values ('MSFT', '2026-12-16', 530)`;
  assert.match(await gradeExplodeForward(sql, Date.parse("2026-12-18T22:00:00Z")), /1 reports graded/);
  // AAPL's close never comes: two sessions after its window it is closed as not gradable.
  assert.match(await gradeExplodeForward(sql, Date.parse("2026-12-21T22:00:00Z")), /0 reports graded, 1 not gradable/);
});
