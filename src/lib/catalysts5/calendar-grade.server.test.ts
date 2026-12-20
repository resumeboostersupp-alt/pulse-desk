// jobs1 (2026-12-20): the catalysts5 forward grader waits for a close the nightly scan has not stored yet, and closes an
// event as not gradable only CLOSE_WAIT_SESSIONS sessions later. Over a migrated in-memory database (PGlite).
//
//   node --experimental-strip-types --test src/lib/catalysts5/calendar-grade.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "../test-pglite.ts";
import { FORWARD_KIND, closeWaitOver, gradeCalendarForward } from "./calendar.server.ts";

test("closeWaitOver: two more sessions must close after the event's after-session", () => {
  assert.equal(closeWaitOver("2026-12-16", "2026-12-17"), false);
  assert.equal(closeWaitOver("2026-12-16", "2026-12-18"), true);
  assert.equal(closeWaitOver("2026-12-18", "2026-12-21"), false, "the weekend is not a session");
  assert.equal(closeWaitOver("2026-12-18", "2026-12-22"), true);
});

test("a close not yet stored leaves the event open; it is graded when the close comes, or closed two sessions on", async () => {
  const sql = await migratedDb();
  // Event on 2026-12-15 (before = 12-14, after = 12-16), two daily rows; event on 2026-12-16 for NOCL, never a close.
  for (const [subject, slot] of [["AAPL", "2026-12-11:2026-12-15:earnings"], ["AAPL", "2026-12-14:2026-12-15:earnings"], ["NOCL", "2026-12-14:2026-12-16:earnings"]]) {
    await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${FORWARD_KIND}, ${subject}, ${slot}, '2026-12-16T21:30:00Z', 0.2, '{}'::jsonb)`;
  }
  await sql`insert into closes_daily (symbol, day, close) values ('AAPL', '2026-12-14', 100)`;
  assert.match(await gradeCalendarForward(sql, Date.parse("2026-12-17T22:00:00Z")), /0 events graded, 0 not gradable/);
  const open = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${FORWARD_KIND} and graded_at is null`;
  assert.equal(open[0].n, 3, "all left open for the nightly scan");
  await sql`insert into closes_daily (symbol, day, close) values ('AAPL', '2026-12-16', 130)`;
  assert.match(await gradeCalendarForward(sql, Date.parse("2026-12-18T22:00:00Z")), /1 events graded, 0 not gradable/);
  const aapl = await sql<{ slot: string; hit: boolean | null; outcome: { ungraded?: string } }>`select slot, hit, outcome from estimates where subject = 'AAPL' order by slot`;
  assert.equal(aapl[0].outcome.ungraded, "superseded by a later row before the event");
  assert.equal(aapl[1].hit, true, "100 to 130 is a 25%+ move");
  assert.match(await gradeCalendarForward(sql, Date.parse("2026-12-21T22:00:00Z")), /0 events graded, 1 not gradable/, "NOCL: two sessions after 12-17 with no close");
});
