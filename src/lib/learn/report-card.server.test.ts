// learn5 item 1: the report card job against an in-memory database with every migration applied. It reads each
// rating's own graded rows (here: the Signal card's sessions and Kalshi history BUYs), keeps one kv row, and leaves
// every other rating at "too few graded yet" with its count. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const C = await import("./report-card.server.ts");

test("the card: graded records read, kept once in kv, too few elsewhere", async () => {
  const sql = await migratedDb();
  for (let i = 0; i < 45; i++) {
    const day = `2027-0${1 + Math.floor(i / 28)}-${String(1 + (i % 28)).padStart(2, "0")}`;
    const names = Array.from({ length: 14 }, (_, k) => [`S${k}`, k < 12 ? "buy" : "sell", k % 2 ? 0.02 : -0.005]);
    await sql`insert into estimates (kind, subject, slot, due_at, graded_at, detail, outcome) values ('signals1-day', 'stocks', ${day}, now(), now(), ${JSON.stringify({ day })}::jsonb, ${JSON.stringify({ day, names })}::jsonb)`;
  }
  for (let d = 0; d < 22; d++) for (let k = 0; k < 6; k++) {
    const won = k < 2;
    await sql`insert into bet_verdicts (venue, id, kind, side, closes_at, price, fee, cost, edge, graded_at, result) values ('kalshi', ${`M${d}-${k}`}, 'history', 'yes', ${`2026-11-${String(d + 1).padStart(2, "0")}T20:00:00Z`}::timestamptz, 0.45, 0.01, 0.46, 0.05, now(), ${(won ? 1 : 0) - 0.46})`;
  }
  const run = await C.runReportCard(sql, new Date("2027-03-15T23:05:00Z"));
  assert.equal(run.ok, true);
  const card = (await C.readReportCard(sql))!;
  const row = (id: string) => card.rows.find((r) => r.id === id)!;
  const buy = row("stocks-indicator-buy");
  assert.equal(buy.tooFew, false);
  assert.deepEqual([buy.sessions, buy.names], [45, 540]);
  // algo14: the entry says "never a hit rate" while it is open; the counts stand.
  assert.equal(buy.hitRate, null);
  assert.match(buy.line, /not tested yet, so no hit rate is shown/);
  // the SELL side is graded in its favour (the sign flipped) and has too few names (90 of 500)
  assert.equal(row("stocks-indicator-sell").tooFew, true);
  assert.match(row("stocks-indicator-sell").line, /Too few graded yet: 45 sessions, 90 names graded/);
  const k = row("bets-kalshi-history");
  assert.equal(k.tooFew, false);
  assert.equal(k.names, 132);
  assert.deepEqual([k.hitRate, k.mean, k.implied, k.calibration], [null, null, null, null], "tests1: an open bets test shows counts only");
  assert.equal(row("bets-polymarket-history").tooFew, true);
  assert.equal(row("stocks-model-buy").sessions, 0);
  assert.equal(row("stocks-best").tooFew, true);
  assert.equal(card.rows.every((r) => r.verdict === "running"), true);
  await sql`insert into kv (key, value, at) values ('signals1-forward-verdict', ${JSON.stringify({ verdict: "did not pass" })}::jsonb, now())`;
  const judged = (await C.buildReportCard(sql, new Date("2027-07-01T23:05:00Z"))).rows.find((r) => r.id === "stocks-indicator-buy")!;
  assert.ok(Math.abs(judged.hitRate! - 0.5) < 1e-9);
});
