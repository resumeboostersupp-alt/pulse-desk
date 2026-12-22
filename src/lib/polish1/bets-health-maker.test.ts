// polish1 item 7 (bets13, left): the bets health's waiting count mirrors gradeBets's queue, and gradeBets grades the
// Kalshi 91-99¢ maker test's markets too (maker_markets, bets.server.ts). A closed maker market with no result now counts
// as waiting, so a maker market the grader never settles shows on the health page like any other.
import assert from "node:assert/strict";
import { test } from "node:test";

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

test("a closed maker market with no result is counted as waiting on Kalshi; a settled one is not", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  await sql.query(`insert into maker_markets (ticker, series, event, first_placed, close_at) values ('KXMAKER-A', 'KXMAKER', 'KXMAKER-E', $1, $2), ('KXMAKER-B', 'KXMAKER', 'KXMAKER-E', $1, $2), ('KXMAKER-OPEN', 'KXMAKER', 'KXMAKER-E', $1, $3)`, [hoursAgo(40), hoursAgo(30), new Date(Date.now() + 86400_000).toISOString()]);
  await sql.query(`insert into bet_results (venue, id, yes, checked_at) values ('kalshi', 'KXMAKER-B', true, now())`);
  const { betsPicture } = await import("../bets-health.server.ts");
  const p = await betsPicture(sql);
  assert.equal(p.venues.kalshi.waiting, 1);
  assert.equal(p.venues.kalshi.waitingOnUs, 1, "never asked, due for 28 hours");
});
