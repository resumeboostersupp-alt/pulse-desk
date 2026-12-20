// bets8: the poll store, the owner route's read and the forward rows against an in-memory Postgres (PGLite) with every
// migration applied.
//   node --experimental-strip-types --test src/lib/bets8.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";

aliasImports();
const { appendPolls, ownerRead, forwardRows, forwardRecords, OWNER_KEYS, BREAKDOWN_SQL } = await import("./bets8.server.ts");

const FEED = (at: number, polls: unknown[]) => JSON.stringify({ at, data: { polls, types: ["approval", "generic-ballot"] } });
const P = (pollster: string, end: string, approve: number) => ({ type: "approval", subject: "Donald Trump", pollster, end, sample: 1500, population: "rv", url: null, answers: [{ choice: "Approve", pct: approve }, { choice: "Disapprove", pct: 100 - approve - 3 }] });

test("appendPolls: each poll once with when it was first held, and the first read of a day's average kept", async () => {
  const sql = await migratedDb();
  assert.equal((await appendPolls(sql)).note, "no kept VoteHub read yet");
  const t1 = Date.parse("2026-12-20T06:00:00Z");
  await sql.query(`insert into kv (key, value, at) values ('feed:votehub-polls', $1::jsonb, now())`, [FEED(t1, [P("A", "2026-12-18", 42), P("B", "2026-12-15", 44)])]);
  const first = await appendPolls(sql);
  assert.equal(first.polls, 2);
  assert.equal(first.averages, 2);
  assert.equal(first.day, "2026-12-20");
  // The same read again: nothing new.
  assert.deepEqual([(await appendPolls(sql)).polls, (await appendPolls(sql)).averages], [0, 0]);
  // A later read the same day with a new poll: the poll is kept, the day's average is not rewritten.
  await sql.query(`update kv set value = $1::jsonb where key = 'feed:votehub-polls'`, [FEED(t1 + 6 * 3_600_000, [P("C", "2026-12-19", 38), P("A", "2026-12-18", 42), P("B", "2026-12-15", 44)])]);
  const later = await appendPolls(sql);
  assert.deepEqual([later.polls, later.averages], [1, 0]);
  // The next day: a new average from all three.
  await sql.query(`update kv set value = $1::jsonb where key = 'feed:votehub-polls'`, [FEED(t1 + 24 * 3_600_000, [P("C", "2026-12-19", 38), P("A", "2026-12-18", 42), P("B", "2026-12-15", 44)])]);
  assert.equal((await appendPolls(sql)).averages, 2);
  const days = (await sql.query(`select day::text as day, choice, pct, polls, newest::text as newest from poll_daily order by day, choice`)) as unknown as Array<Record<string, unknown>>;
  assert.deepEqual(days.map((d) => [d.day, d.choice, d.pct, d.polls, d.newest]), [
    ["2026-12-20", "Approve", 43, 2, "2026-12-18"],
    ["2026-12-20", "Disapprove", 54, 2, "2026-12-18"],
    ["2026-12-21", "Approve", 41.33, 3, "2026-12-19"],
    ["2026-12-21", "Disapprove", 55.67, 3, "2026-12-19"],
  ]);
  const seen = (await sql.query(`select pollster, first_seen from poll_reads order by pollster`)) as unknown as Array<{ pollster: string; first_seen: Date }>;
  assert.deepEqual(seen.map((s) => [s.pollster, new Date(s.first_seen).toISOString()]), [["A", "2026-12-20T06:00:00.000Z"], ["B", "2026-12-20T06:00:00.000Z"], ["C", "2026-12-20T12:00:00.000Z"]]);
});

test("ownerRead: the kept records by short name (the gate's cells counted unless full), and the graded breakdown", async () => {
  const sql = await migratedDb();
  await sql.query(`insert into kv (key, value, at) values ('bets5-verdict-record', '{"registerId":"x","byVenue":{"kalshi":{}}}'::jsonb, now()), ('bets7-history-v2', '{"judged":true,"cells":{"a":1,"b":2}}'::jsonb, now())`);
  await sql.query(`insert into bet_verdicts (venue, id, kind, side, at, closes_at, price, fee, cost, edge, graded_at, result) values
    ('kalshi', 'K1', 'history', 'yes', timestamptz '2026-12-10T00:00:00Z', timestamptz '2026-12-10T12:00:00Z', 0.3, 0.02, 0.32, 0.03, now(), 0.68),
    ('kalshi', 'K2', 'history', 'yes', timestamptz '2026-12-10T00:00:00Z', timestamptz '2026-12-10T12:00:00Z', 0.35, 0.02, 0.37, 0.03, now(), -0.37),
    ('kalshi', 'K3', 'history', 'yes', timestamptz '2026-12-10T00:00:00Z', timestamptz '2026-12-20T12:00:00Z', 0.35, 0.02, 0.37, 0.03, null, null)`);
  const r = (await ownerRead(sql, { keys: Object.keys(OWNER_KEYS), full: false, breakdown: true })) as { records: Record<string, { value: unknown }>; breakdown: Array<Record<string, unknown>>; totals: Record<string, unknown> };
  assert.deepEqual((r.records.bets5.value as { byVenue: unknown }).byVenue, { kalshi: {} });
  assert.equal((r.records.bets7.value as { cells: unknown }).cells, 2);
  assert.equal(r.records.bets8.value, null);
  assert.equal(r.breakdown.length, 1);
  assert.deepEqual([r.breakdown[0].venue, r.breakdown[0].kind, r.breakdown[0].band, r.breakdown[0].hours, r.breakdown[0].graded, r.breakdown[0].won], ["kalshi", "history", "25-50", "<1d", 2, 1]);
  assert.deepEqual([r.totals.written, r.totals.graded, r.totals.waiting], [3, 2, 0]);
  const full = (await ownerRead(sql, { keys: ["bets7"], full: true, breakdown: false })) as { records: Record<string, { value: unknown }>; breakdown?: unknown };
  assert.deepEqual((full.records.bets7.value as { cells: unknown }).cells, { a: 1, b: 2 });
  assert.equal(full.breakdown, undefined);
  assert.ok(BREAKDOWN_SQL.includes("graded_at is not null"));
});

test("forwardRows: a shown BUY resting on history becomes history-v2; a passed time-decay cell's side becomes decay", async () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  const row = { venue: "kalshi", id: "KX-1", eventId: "KX", event: "e", category: "Economics", price: 0.15, bid: 0.14, ask: 0.16, bidSize: 500, askSize: 500, feeRate: null, closesAt: new Date(now + 48 * 3_600_000).toISOString(), seenAt: new Date(now - 5 * 60_000).toISOString() };
  const shown = new Map([["kalshi|KX-1", { call: "BUY YES", kind: "history", reason: "history 1 to 3 days before the close: ...", edges: [{ kind: "history", side: "yes" as const, price: 0.16, fee: 0.01, cost: 0.17, edge: 0.03, oppositeCost: 0.87 }] }]]);
  const judged = { grid: { registerId: "2026-12-20-bets7-time-decay-backtest", passed: [{ venue: "kalshi", pb: 1, hb: 1, mean: 0.02 }] } };
  const out = forwardRows([row], shown, judged, now);
  assert.deepEqual(out.map((r) => [r.kind, r.side, r.cost, r.placebo_cost != null]), [["history-v2", "yes", 0.17, true], ["decay", "yes", out[1].cost, true]]);
  // A NO BET, another edge kind, or no judgement: nothing.
  assert.deepEqual(forwardRows([row], new Map([["kalshi|KX-1", { ...shown.get("kalshi|KX-1")!, call: "NO BET" }]]), null, now), []);
  assert.deepEqual(forwardRows([row], new Map([["kalshi|KX-1", { ...shown.get("kalshi|KX-1")!, kind: "fair" }]]), null, now), []);
  // The rows go into bet_verdicts beside the bets5 kinds and are counted by their own records only.
  const sql = await migratedDb();
  for (const r of out)
    await sql.query(`insert into bet_verdicts (venue, id, kind, side, closes_at, price, fee, cost, edge, placebo_cost, reason) values ($1, $2, $3, $4, $5::timestamptz, $6, $7, $8, $9, $10, $11)`, [r.venue, r.id, r.kind, r.side, r.closes_at, r.price, r.fee, r.cost, r.edge, r.placebo_cost, r.reason]);
  const rec = await forwardRecords(sql, [], now);
  assert.deepEqual([rec["history-v2"].written, rec.decay.written, rec["history-v2"].line], [1, 1, "forward record: none graded yet, judged 2027-06-30"]);
});

test("the bets7 job judges history v3 once into kv bets8-history-v3-judged and never again", async () => {
  const sql = await migratedDb();
  const { runHistoryJob } = await import("./bets7.server.ts");
  const at = Date.parse("2026-12-21T00:41:00Z");
  const first = await runHistoryJob(sql, { now: at });
  assert.match(first.note, /History v3 \(bets8\): No hours band passed after fees .*\(judged now\)$/);
  const [kept] = (await sql.query(`select value from kv where key = 'bets8-history-v3-judged'`)) as unknown as Array<{ value: { registerId: string; at: string } }>;
  assert.equal(kept.value.registerId, "2026-12-20-bets8-history-v3-backtest");
  const again = await runHistoryJob(sql, { now: at + 6 * 3_600_000 });
  assert.doesNotMatch(again.note, /judged now/);
  const [still] = (await sql.query(`select value from kv where key = 'bets8-history-v3-judged'`)) as unknown as Array<{ value: { at: string } }>;
  assert.equal(still.value.at, kept.value.at);
  // Before the judge time nothing is read or written.
  const sql2 = await migratedDb();
  await runHistoryJob(sql2, { now: Date.parse("2026-12-20T12:00:00Z") });
  assert.equal(((await sql2.query(`select count(*)::int as n from kv where key = 'bets8-history-v3-judged'`)) as unknown as Array<{ n: number }>)[0].n, 0);
});
