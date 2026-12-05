// The Record and Screener SQL against an in-memory Postgres with every migration applied. No network.
//
//   node --experimental-strip-types --test src/lib/ledger-sql.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import { bandOf, brier } from "./events.ts";
import { crowdBandsDaily, crowdBandsLast, crowdPaired, kindCounts, screenTallySql } from "./ledger-sql.ts";

test("M5: crowd bands are bucketed in SQL exactly as bandOf() does, daily and last-before-close", async () => {
  const sql = await migratedDb();
  const rows: Array<[string, string, string, number, boolean | null, number | null]> = [
    // ticker, day written, made_at, quoted, hit, ours
    ["A", "2026-11-01", "2026-11-01T10:00:00Z", 0.05, false, 0.1],
    ["A", "2026-11-02", "2026-11-02T10:00:00Z", 0.12, false, 0.2],
    ["B", "2026-11-01", "2026-11-01T10:00:00Z", 0.3, true, null],
    ["B", "2026-11-02", "2026-11-02T10:00:00Z", 0.95, true, 0.9],
    ["C", "2026-11-01", "2026-11-01T10:00:00Z", 0.5, null, null],
    ["D", "2026-11-01", "2026-11-01T10:00:00Z", 1.0, true, null],
  ];
  for (const [t, day, made, q, hit, ours] of rows) {
    await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at, hit) values ('crowd', ${t}, ${day}, ${made}::timestamptz, '2026-11-05T00:00:00Z'::timestamptz, ${q}, ${JSON.stringify({ group: t === "A" ? "Climate" : "Economy", ours })}::jsonb, ${hit == null ? null : "2026-11-06T00:00:00Z"}::timestamptz, ${hit})`;
  }
  const daily = await crowdBandsDaily(sql);
  const expect = [0, 0, 0, 0, 0, 0];
  for (const r of rows) if (r[4] != null) expect[bandOf(r[3])] += 1;
  assert.deepEqual(daily.map((b) => b.n), expect);
  assert.equal(daily[5].yes, 2);
  const last = await crowdBandsLast(sql);
  // One row per settled contract: A at 0.12 (band 1), B at 0.95 (band 5), D at 1.0 (band 5).
  assert.deepEqual(last.map((b) => b.n), [0, 1, 0, 0, 0, 2]);
  const paired = await crowdPaired(sql);
  const weather = paired.find((p) => p.group === "Weather")!;
  assert.equal(weather.n, 2);
  assert.ok(Math.abs(weather.crowd - (brier(0.05, false) + brier(0.12, false)) / 2) < 1e-9);
  assert.ok(Math.abs(weather.ours - (brier(0.1, false) + brier(0.2, false)) / 2) < 1e-9);
  const counts = await kindCounts(sql);
  assert.deepEqual(counts, [{ kind: "crowd", graded: 5, hits: 3, voided: 0, waiting: 1 }]);
});

test("M4: every kind is counted, with voided rows apart", async () => {
  const sql = await migratedDb();
  await sql`insert into estimates (kind, subject, slot, due_at, detail, graded_at, hit) values ('exams', 'x', '1', now(), '{}'::jsonb, now(), null), ('exams', 'y', '1', now(), '{}'::jsonb, null, null), ('picks', 'z', '1', now(), '{}'::jsonb, now(), true)`;
  assert.deepEqual(await kindCounts(sql), [
    { kind: "exams", graded: 0, hits: 0, voided: 1, waiting: 1 },
    { kind: "picks", graded: 1, hits: 1, voided: 0, waiting: 0 },
  ]);
});

test("C4: a flag is graded on five consecutive stored sessions' own returns, compounded; a split does not look like a crash", async () => {
  const sql = await migratedDb();
  const days = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-09", "2026-11-10"];
  // S: flagged as a surge on day 0; +1% a day after, with a 2-for-1 split on day 3 (the raw close halves, ret1 does not).
  const closes = [100, 101, 102.01, 51.51, 52.03, 52.55, 53.07];
  for (let i = 0; i < days.length; i++) {
    await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('S', ${days[i]}::date, ${closes[i]}, ${i === 0 ? 0 : 0.01}, 0, 0, 0, ${i === 0}, false, false, false)`;
  }
  // T: has a gap (no row on the 4th), so its flag on day 0 cannot be graded on five consecutive sessions.
  for (const i of [0, 1, 3, 4, 5, 6]) {
    await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('T', ${days[i]}::date, 10, 0.02, 0, 0, 0, false, ${i === 0}, false, false)`;
  }
  const [g] = await sql.query<Record<string, number | null>>(screenTallySql(5));
  assert.equal(Number(g.surge_n), 1);
  assert.equal(Number(g.surge_up), 1, "the split day is not a fall");
  assert.ok(Math.abs(Number(g.surge_avg) - (1.01 ** 5 - 1)) < 1e-9);
  assert.equal(Number(g.plunge_n), 0, "a stock missing a session inside the window is not graded");
});
