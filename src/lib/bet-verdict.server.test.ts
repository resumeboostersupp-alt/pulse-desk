// bets5: the board's verdicts, the "Bets only" view and the forward record's job, against an in-memory Postgres (PGLite)
// with every migration applied. No network: the job and the board read the store only.
//   node --experimental-strip-types --test src/lib/bet-verdict.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { holdClockBefore } from "./test-clock.ts";

// These tests read open records before their judge date.
holdClockBefore("2027-04-15");

async function db() {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  return { sql };
}

/** A matched pair naming one source (kpm5: without one, no BUY is shown on it), with a locked gap (Kalshi Yes at 45¢ with 2,000 resting, Polymarket No at 48¢, fee 0) and a quiet market. */
async function seed(sql: import("./db.ts").Sql) {
  await sql.query(
    `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, bid_size, ask_size, volume_day, closes_at, url, exclusive, seen_at, match_key, fee_rate, settles)
     values ('kalshi', 'K-PAIR', 'KE', 'Will it rain in Paris on Friday?', 'Yes', 'Climate and Weather', 0.44, 0.43, 0.45, 2000, 2000, 5000, now() + interval '3 days', '', false, now() - interval '5 minutes', 'rain-paris-friday', 0.07, 'Meteo-France'),
            ('polymarket', 'P-PAIR', 'PE', 'Will it rain in Paris on Friday?', 'Yes', 'Weather', 0.525, 0.52, 0.53, null, null, 8000, now() + interval '3 days', '', false, now() - interval '6 minutes', 'rain-paris-friday', 0, 'Meteo-France'),
            ('kalshi', 'K-QUIET', 'QE', 'Will the Fed cut in March?', 'Yes', 'Economics', 0.3, 0.29, 0.31, 500, 500, 900, now() + interval '30 days', '', false, now() - interval '5 minutes', '', 0.07, '')`,
  );
}

test("the board: every row carries its verdict; Bets only keeps the buys, largest edge first, with counts", async () => {
  const { sql } = await db();
  await seed(sql);
  const { marketBoard } = await import("./bets-board.server.ts");
  const all = await marketBoard(sql as never, { venue: "kalshi" });
  const pair = all.rows.find((r) => r.id === "K-PAIR");
  const quiet = all.rows.find((r) => r.id === "K-QUIET");
  assert.ok(pair?.verdict && quiet?.verdict);
  assert.equal(pair.verdict.call, "BUY YES");
  assert.equal(pair.verdict.kind, "cross");
  // Kalshi's fee on 2,000 contracts at 45¢ rounds to $34.65 (1.7325¢ each); Polymarket lists no size, so 2,000 it is.
  assert.match(pair.verdict.reason, /^locked gap after fees 5\.3¢ a pair \(5\.6%\) for 2,000 contracts \(Polymarket lists no size\)/);
  assert.match(pair.verdict.record, /^not tested yet/);
  assert.equal(quiet.verdict.call, "NO BET");
  assert.equal(all.bets?.total, 1);
  assert.equal(all.bets?.on, false);
  const only = await marketBoard(sql as never, { venue: "kalshi", bets: true });
  assert.deepEqual(only.rows.map((r) => r.id), ["K-PAIR"]);
  assert.equal(only.query.sort, "edge");
  assert.equal(only.bets?.on, true);
  // The Polymarket side of the same pair reads BUY NO there.
  const pm = await marketBoard(sql as never, { venue: "polymarket" });
  assert.equal(pm.rows.find((r) => r.id === "P-PAIR")?.verdict?.call, "BUY NO");
});

test("the question cards: each card names its best buy among its outcomes, and Bets only keeps those questions", async () => {
  const { sql } = await db();
  await seed(sql);
  const { valueBoard } = await import("./bet-value.server.ts");
  const v = await valueBoard(sql as never, { venue: "kalshi" });
  const card = v.cards.find((c) => c.eventId === "KE");
  assert.ok(card);
  assert.equal(v.verdicts?.[card.key]?.call, "BUY YES");
  const quiet = v.cards.find((c) => c.eventId === "QE");
  assert.ok(quiet);
  assert.equal(v.verdicts?.[quiet.key]?.call, "NO BET");
  assert.equal(v.bets?.total, 1);
  const only = await valueBoard(sql as never, { venue: "kalshi", bets: true });
  assert.deepEqual(only.cards.map((c) => c.eventId), ["KE"]);
});

test("the job: writes each buy once (a cross pair from its Kalshi listing only), grades it from both legs' results, keeps the record", async () => {
  const { sql } = await db();
  await seed(sql);
  const { runVerdictJob } = await import("./bet-verdict-job.server.ts");
  const first = await runVerdictJob(sql);
  assert.equal(first.ran, true);
  assert.equal(first.buys, 2, first.note); // both listings of the pair read a buy
  assert.equal(first.written, 1, first.note); // written once, from Kalshi
  const again = await runVerdictJob(sql);
  assert.equal(again.written, 0, "never written twice");
  const [row] = await sql<{ kind: string; side: string; other_venue: string; other_id: string; other_side: string; cost: number; other_cost: number; contracts: number }>`select kind, side, other_venue, other_id, other_side, cost, other_cost, contracts from bet_verdicts`;
  assert.deepEqual([row.kind, row.side, row.other_venue, row.other_id, row.other_side, row.contracts], ["cross", "yes", "polymarket", "P-PAIR", "no", 2000]);
  // algo28: when each of the two prices was read is kept with the row, as the listings had it.
  const [read] = await sql<{ here: boolean; there: boolean }>`select v.quote_at = k.seen_at as here, v.other_quote_at = p.seen_at as there from bet_verdicts v join bets k on k.id = v.id join bets p on p.id = v.other_id`;
  assert.deepEqual(read, { here: true, there: true });
  // Only one leg settled: it waits.
  await sql.query(`insert into bet_results (venue, id, yes) values ('kalshi', 'K-PAIR', true)`);
  assert.equal((await runVerdictJob(sql)).graded, 0);
  // Both settled the same way: Yes here won, No there lost: the pair paid $1 less both costs.
  await sql.query(`insert into bet_results (venue, id, yes) values ('polymarket', 'P-PAIR', true)`);
  const graded = await runVerdictJob(sql);
  assert.equal(graded.graded, 1, graded.note);
  const [g] = await sql<{ result: number; voided: boolean }>`select result, voided from bet_verdicts`;
  assert.ok(Math.abs(g.result - (1 - Number(row.cost) - Number(row.other_cost))) < 1e-9);
  assert.equal(g.voided, false);
  const [kv] = await sql<{ value: { registerId: string; judged: boolean; written: number; cells: Record<string, { graded: number; state: string }> } }>`select value from kv where key = 'bets5-verdict-record'`;
  assert.equal(kv.value.registerId, "2026-12-14-bets5-verdict-forward");
  assert.equal(kv.value.judged, false);
  assert.equal(kv.value.written, 1);
  assert.equal(kv.value.cells.cross.graded, 1);
  assert.equal(kv.value.cells.cross.state, "collecting");
  // The board's record line now reads the rule's own count (a new context after five minutes).
  const { ownRecord } = await import("./bet-verdict.server.ts");
  const own = await ownRecord(sql as never);
  assert.equal(own?.cross?.graded, 1);
});

test("grading: a void leg voids the row; single sides and their placebo are graded at their own costs", async () => {
  const { gradeRow } = await import("./bet-verdict-job.server.ts");
  assert.deepEqual(gradeRow({ kind: "cross", side: "yes", cost: 0.47, other_side: "no", other_cost: 0.48, placebo_cost: null }, true, null), { result: null, placebo: null, voided: true });
  assert.equal(gradeRow({ kind: "cross", side: "yes", cost: 0.47, other_side: "no", other_cost: 0.48, placebo_cost: null }, true, undefined), null);
  const h = gradeRow({ kind: "history", side: "no", cost: 0.25, other_side: null, other_cost: null, placebo_cost: 0.8 }, false, undefined);
  assert.ok(h);
  assert.ok(Math.abs((h.result as number) - 0.75) < 1e-9);
  assert.ok(Math.abs((h.placebo as number) - -0.8) < 1e-9);
});

test("the record: collecting before the judge date; judged once after it by the registered bar", async () => {
  const { verdictRecord } = await import("./bet-verdict.ts");
  const rows = Array.from({ length: 120 }, (_, i) => {
    const day = `2027-0${1 + (i % 5)}-${String(1 + (i % 25)).padStart(2, "0")}`;
    return { kind: "fair" as const, result: i % 3 === 0 ? -0.2 : 0.25, placebo: -0.1, edge: 0.05, closeDay: day, closesAt: `${day}T20:00:00.000Z` };
  });
  const before = verdictRecord(rows, Date.parse("2027-01-15T00:00:00Z"));
  assert.equal(before.cells.fair.state, "collecting");
  assert.equal(before.judged, false);
  const after = verdictRecord(rows, Date.parse("2027-07-01T00:00:00Z"));
  assert.equal(after.judged, true);
  assert.equal(after.cells.fair.state, "passed", JSON.stringify(after.cells.fair));
  assert.equal(after.cells.cross.state, "too few to tell");
  // A placebo just as positive voids the cell.
  const voided = verdictRecord(rows.map((r) => ({ ...r, placebo: r.result })), Date.parse("2027-07-01T00:00:00Z"));
  assert.equal(voided.cells.fair.state, "void");
});

test("the question list: each question carries its best buy among its outcomes, else NO BET", async () => {
  const { sql } = await db();
  await seed(sql);
  const { attachQuestionVerdicts } = await import("./bets-board.server.ts");
  const rows: Array<{ venue: string; key: string; top: Array<{ id: string }>; verdict?: { call: string; outcome: string | null } | null }> = [
    { venue: "kalshi", key: "e:KE", top: [{ id: "K-PAIR" }] },
    { venue: "kalshi", key: "b:K-QUIET", top: [{ id: "K-QUIET" }] },
    { venue: "kalshi", key: "b:K-GONE", top: [{ id: "K-GONE" }] },
  ];
  await attachQuestionVerdicts(sql as never, rows as never);
  assert.equal(rows[0].verdict?.call, "BUY YES");
  assert.equal(rows[1].verdict?.call, "NO BET");
  assert.equal(rows[2].verdict, null, "a question not in the stored list gets no verdict");
});

test("tabs28: a page of questions answers without its verdicts when the board is not at hand, never half-marked, and gets the same ones next", async () => {
  const { sql } = await db();
  await seed(sql);
  const { attachMarksAtHand, attachQuestionVerdicts, questionMarks, storedBoard } = await import("./bets-board.server.ts");
  const page = () => [
    { venue: "kalshi", key: "e:KE", top: [{ id: "K-PAIR" }] },
    { venue: "kalshi", key: "b:K-GONE", top: [{ id: "K-GONE" }] },
  ];
  const cold = page();
  assert.equal(await attachMarksAtHand(sql as never, cold as never), false);
  assert.deepEqual(cold, page(), "left as they were");
  const marks = await questionMarks(sql as never, cold as never);
  const whole = page() as Array<ReturnType<typeof page>[number] & { verdict?: unknown }>;
  await attachQuestionVerdicts(sql as never, whole as never);
  assert.deepEqual(marks["kalshi|e:KE"].verdict, whole[0].verdict);
  assert.equal(marks["kalshi|b:K-GONE"].verdict, null);
  await storedBoard(sql as never);
  const warm = page() as Array<ReturnType<typeof page>[number] & { verdict?: { call: string } | null }>;
  assert.equal(await attachMarksAtHand(sql as never, warm as never, Date.now(), 10_000), true);
  assert.equal(warm[0].verdict?.call, "BUY YES");
  const slow = page();
  assert.equal(await attachMarksAtHand(sql as never, slow as never, Date.now() + 10 * 60_000), false, "a board past its time is not at hand");
});
