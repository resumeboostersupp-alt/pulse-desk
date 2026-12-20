// bets7: the backtest job against an in-memory Postgres (PGLite) with every migration applied: the observation query
// (first mark per settled bet and hours band, before the cutoff), the once-only judgement, and the gate the boards read.
//   node --experimental-strip-types --test src/lib/bets7.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";

aliasImports();
const { runHistoryJob, historyGate, OBS_SQL, obsOf, GATE_KEY, JUDGED_KEY } = await import("./bets7.server.ts");

const JUDGE_TIME = Date.parse("2026-12-21T00:40:00Z");

async function seeded() {
  const sql = await migratedDb();
  // One Kalshi bet closing 2026-12-10T12:00Z, marked 30 h and 44 h before (1 to 3 days: the earlier one counts), 83.5 h
  // before (3 to 7 days) and 3 h before (under 6 h: out).
  const close = "2026-12-10T12:00:00Z";
  for (const [day, at] of [["2026-12-09", "2026-12-09T06:00:00Z"], ["2026-12-08", "2026-12-08T16:00:00Z"], ["2026-12-07", "2026-12-07T00:30:00Z"]] as const)
    await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at, marked_at, fee_rate) values ('kalshi', 'KXA-1', $1::date, 0.4, 0.39, 0.41, 'Sports', $2::timestamptz, $3::timestamptz, null)`, [day, close, at]);
  await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at, marked_at) values ('kalshi', 'KXA-1', date '2026-12-10', 0.4, 0.39, 0.41, 'Sports', $1::timestamptz, timestamptz '2026-12-10T09:00:00Z')`, [close]);
  // A bet marked with no write time (before migration 0016): left out; one marked after the cutoff: left out.
  await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at, marked_at) values ('kalshi', 'KXB-1', date '2026-12-05', 0.5, 0.49, 0.51, 'Sports', timestamptz '2026-12-08T00:00:00Z', null)`);
  await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at, marked_at) values ('polymarket', 'P9', date '2026-12-21', 0.5, 0.49, 0.51, 'Sports', timestamptz '2026-12-23T00:00:00Z', timestamptz '2026-12-21T00:10:00Z')`);
  // An unsettled bet and a voided one: left out.
  await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at, marked_at) values ('polymarket', 'P1', date '2026-12-09', 0.5, 0.49, 0.51, 'Sports', timestamptz '2026-12-12T00:00:00Z', timestamptz '2026-12-09T00:30:00Z')`);
  await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at, marked_at) values ('polymarket', 'P2', date '2026-12-09', 0.5, 0.49, 0.51, 'Sports', timestamptz '2026-12-12T00:00:00Z', timestamptz '2026-12-09T00:30:00Z')`);
  await sql.query(`insert into bet_results (venue, id, yes, checked_at) values ('kalshi', 'KXA-1', true, timestamptz '2026-12-10T14:00:00Z'), ('kalshi', 'KXB-1', false, now()), ('polymarket', 'P9', true, now()), ('polymarket', 'P2', null, now())`);
  await sql.query(`insert into bet_mark_events (venue, id, event_id) values ('kalshi', 'KXA-1', 'KXA')`);
  return sql;
}

test("the observation query: the first mark per settled bet and hours band, with a write time before the cutoff", async () => {
  const sql = await seeded();
  const obs = obsOf((await sql.query(OBS_SQL, ["2026-12-21T00:00:00Z"])) as unknown as Array<Record<string, unknown>>);
  assert.deepEqual(
    obs.map((o) => [o.venue, o.id, o.hb, new Date(o.markedAt).toISOString()]),
    [
      ["kalshi", "KXA-1", 1, "2026-12-08T16:00:00.000Z"],
      ["kalshi", "KXA-1", 2, "2026-12-07T00:30:00.000Z"],
    ],
  );
  assert.equal(obs[0].question, "KXA");
  assert.equal(obs[0].subject, "Sports");
  assert.equal(new Date(obs[0].checkedAt).toISOString(), "2026-12-10T14:00:00.000Z");
});

test("the job: nothing before the judge time; judged once; the gate keeps no cells unless a band passed", async () => {
  const sql = await seeded();
  const before = await runHistoryJob(sql, { now: Date.parse("2026-12-20T12:00:00Z") });
  assert.equal(before.ran, false);
  assert.equal(((await sql.query(`select count(*)::int as n from kv where key = any($1::text[])`, [[GATE_KEY, JUDGED_KEY]])) as unknown as Array<{ n: number }>)[0].n, 0);
  const first = await runHistoryJob(sql, { now: JUDGE_TIME });
  assert.equal(first.ran, true);
  assert.equal(first.judgedNow, true);
  assert.equal(first.observations, 2);
  const [j1] = (await sql.query(`select value::text as v from kv where key = $1`, [JUDGED_KEY])) as unknown as Array<{ v: string }>;
  const second = await runHistoryJob(sql, { now: JUDGE_TIME + 6 * 3_600_000 });
  assert.equal(second.judgedNow, false);
  const [j2] = (await sql.query(`select value::text as v from kv where key = $1`, [JUDGED_KEY])) as unknown as Array<{ v: string }>;
  assert.equal(j2.v, j1.v, "the judgement is never re-made");
  const gate = await historyGate(sql);
  assert.ok(gate);
  assert.equal(gate.judged, true);
  assert.deepEqual(gate.passed, []);
  assert.deepEqual(gate.cells, {});
  assert.match(second.note, /No hours band passed|too few|Void/);
});
