// audit16 grading: health's "waiting on us" counts the same records the grading queue takes (gradeBets): the bets a
// family member tracks and the written best bets' legs were in the queue but not in the count; the backlog route and
// health agree on them. No network.
//
//   node --experimental-strip-types --test src/lib/audit16/grading.test.ts
import "../../../scripts/no-real-fetch.mjs"; // no request leaves the machine (scripts/fetch-guard.test.mjs)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/** The tables a union of "select … from <table>" pieces reads, in order of first appearance. */
const tablesOf = (text: string) => [...new Set([...text.matchAll(/union all select [^;]*?\bfrom (\w+)/g)].map((m) => m[1]))].sort();

test("the queue, health's count and the backlog route take their bets from the same records", async () => {
  const src = readFileSync(new URL("../bets.server.ts", import.meta.url), "utf8");
  const queue = src.slice(src.indexOf("const lateSql = overdueSql("), src.indexOf("where not exists (", src.indexOf("const lateSql = overdueSql(")));
  const { BEST_BET_LEGS_SQL } = await import("../bets-guard.ts");
  const { aliasImports } = await import("../test-pglite.ts");
  aliasImports();
  const { waitingSql } = await import("../bets-health.server.ts");
  const { backlogSql } = await import("../audit13/grading-backlog.server.ts");
  const q = tablesOf(queue);
  assert.deepEqual(q, ["bet_ref_flags", "bet_refs", "bet_shown", "bet_verdicts", "coin_chances", "estimates", "game_line_marks", "maker_markets", "outside_marks", "tracked_bets"], "gradeBets's queue sources (bet_marks leads the union)");
  assert.deepEqual(tablesOf(waitingSql()), q, "health counts what the queue takes");
  assert.deepEqual(tablesOf(backlogSql()).filter((t) => t !== "bet_marks"), q, "the backlog route lists what the queue takes");
  assert.ok(queue.includes("jsonb_to_recordset(coalesce(e.detail->'legs', '[]'::jsonb)") && BEST_BET_LEGS_SQL(200).includes("jsonb_to_recordset(coalesce(e.detail->'legs', '[]'::jsonb)"), "the best bets' legs read the same way");
});

test("a tracked bet and a best bet's legs past their close and never graded count as waiting on us, and the backlog route agrees", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
  await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, closes_at) values ('kalshi', 'K-MARK', current_date - 1, 0.5, 0.49, 0.51, $1)`, [hoursAgo(30)]);
  await sql.query(`insert into tracked_bets (person, venue, id, side, closes_at) values ('family', 'kalshi', 'K-TRACKED', 'yes', $1)`, [hoursAgo(20)]);
  await sql.query(`insert into estimates (kind, subject, slot, quoted, detail, due_at) values ('best-bet', 'x', 's1', 0.5, $1::jsonb, $2)`, [JSON.stringify({ legs: [{ venue: "kalshi", id: "K-LEG" }], other: { venue: "polymarket", id: "P-OTHER" } }), hoursAgo(12)]);
  // Graded already: not waiting.
  await sql.query(`insert into tracked_bets (person, venue, id, side, closes_at) values ('family', 'kalshi', 'K-DONE', 'no', $1)`, [hoursAgo(20)]);
  await sql.query(`insert into bet_results (venue, id, yes) values ('kalshi', 'K-DONE', true)`);
  const { waitingSql } = await import("../bets-health.server.ts");
  const health = (await sql.query(waitingSql())) as Array<{ venue: string; on_us: number }>;
  assert.equal(Number(health.find((h) => h.venue === "kalshi")?.on_us), 3, "the mark, the tracked bet and the best bet's Kalshi leg (before audit16: 1)");
  assert.equal(Number(health.find((h) => h.venue === "polymarket")?.on_us), 1, "the best bet's other listing");
  const { readBacklog } = await import("../audit13/grading-backlog.server.ts");
  const b = await readBacklog(sql, {});
  for (const c of b.counts) assert.equal(c.health?.agrees, true, `${c.venue}: ${JSON.stringify(c.health)}`);
  assert.deepEqual(b.rows.map((r) => r.id).sort(), ["K-LEG", "K-MARK", "K-TRACKED", "P-OTHER"]);
});

test("dayPathed says how much of the day's requests the endpoint shapes cover (a process's counts from before the shapes carry none)", async () => {
  const { count, keptCounts, sumCounts, forgetPacer } = await import("../exchange-pacer.ts");
  forgetPacer();
  const now = Date.now();
  for (let i = 0; i < 3; i++) count("api.elections.kalshi.com", "other", "sent", now, "/series/*");
  const shaped = keptCounts();
  // An older process's row: requests with no shapes (written before audit13).
  const old = { buckets: { [String(Math.floor((now - 3600_000) / 600_000) * 600_000)]: { kalshi: { other: 9 } } }, retry: {} };
  const out = sumCounts([shaped, old as never], now + 1000);
  assert.equal(out.kalshi.day, 12);
  assert.equal(out.kalshi.dayPathed, 3, "3 of 12: the shapes are not yet a day's picture");
  assert.equal(out.polymarket.dayPathed, 0);
  forgetPacer();
});
