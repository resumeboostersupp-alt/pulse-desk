// e2e3 item F (owner yes 2026-12-25; register 2026-12-25-e2e3-board-cut-dollars): the bets board's 20,000-row cut ranks
// by dollars a day, on migration 0354's index. In-memory Postgres (PGLite) with every migration; no network.
//   node --experimental-strip-types --test src/lib/e2e3/board-cut.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { BOARD_SQL, MOVER_SQL, BOARD_ROW_LIMIT } = await import("../bets-board.server.ts");
const mod = (await import("../bets-board.server.ts")) as Record<string, unknown>;
const { dollarsDay } = await import("../bets-board.ts");

const soon = new Date(Date.now() + 72 * 3600_000).toISOString();

/** 20,000 thin Kalshi rows (10,000 contracts at 1 cent: $100 a day each) and five Polymarket rows with $5,000 a day. */
async function crowded() {
  const sql = await migratedDb();
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, exclusive, other, match_key, change_day, settles)
    select 'kalshi', 'KX-' || g, 'KXE-' || g, 'Q' || g, 'Yes', 'Economics', 0.01, 0.01, 0.02, 10000, 0, $1::timestamptz, 'https://x', false, '', '', 0.2, '' from generate_series(1, ${BOARD_ROW_LIMIT}) g`, [soon]);
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, exclusive, other, match_key, change_day, settles)
    select 'polymarket', 'PM-' || g, 'PME-' || g, 'P' || g, 'Yes', 'Economics', 0.5, 0.49, 0.51, 5000, 0, $1::timestamptz, 'https://x', false, '', '', 0.2, '' from generate_series(1, 5) g`, [soon]);
  return sql;
}

test("the cut keeps the rows with the most dollars traded, whichever exchange (before: five $5,000 Polymarket rows cut for $100 Kalshi rows)", async () => {
  const sql = await crowded();
  const rows = (await sql.query(BOARD_SQL)) as unknown as Array<{ venue: string; id: string }>;
  assert.equal(rows.length, BOARD_ROW_LIMIT);
  assert.equal(rows.filter((r) => r.venue === "polymarket").length, 5, "the five Polymarket rows hold $5,000 a day each against $100");
  assert.deepEqual(rows.slice(0, 5).map((r) => r.venue), Array(5).fill("polymarket"));
  // Today's movers read takes the same cut (each row here moved 20 points).
  const movers = (await sql.query(MOVER_SQL)) as unknown as Array<{ venue: string }>;
  assert.equal(movers.filter((r) => r.venue === "polymarket").length, 5);
  assert.equal(movers.length, BOARD_ROW_LIMIT);
});

test("the database's dollars a day is the board's dollarsDay, row for row (missing, negative, non-finite volume; price outside 0 to 1)", async () => {
  const expr = mod.DOLLARS_DAY_SQL as string | undefined;
  assert.ok(expr, "bets-board.server.ts exports DOLLARS_DAY_SQL");
  const sql = await migratedDb();
  const cases: Array<[string, number | null, number | null]> = [
    ["kalshi", 1000, 0.25], ["kalshi", 1000, null], ["kalshi", 1000, 1.5], ["kalshi", -5, 0.3], ["kalshi", null, 0.3], ["kalshi", Number.NaN, 0.3], ["kalshi", Number.POSITIVE_INFINITY, 0.3], ["kalshi", 1000, Number.NaN],
    ["polymarket", 2500, 0.1], ["polymarket", null, 0.4], ["polymarket", -1, 0.4], ["polymarket", Number.NaN, 0.4],
  ];
  for (const [venue, vol, price] of cases) {
    const lit = (x: number | null) => (x == null ? "null::float8" : Number.isNaN(x) ? "'NaN'::float8" : x === Number.POSITIVE_INFINITY ? "'infinity'::float8" : `${x}::float8`);
    const [r] = (await sql.query(`select ${expr} as dd from (select '${venue}'::text as venue, ${lit(vol)} as volume_day, ${lit(price)} as price) x`)) as unknown as Array<{ dd: number }>;
    const unit = price != null && Number.isFinite(price) && price >= 0 && price <= 1 ? price : null;
    const js = dollarsDay({ venue: venue as "kalshi" | "polymarket", volumeDay: vol == null ? 0 : vol, price: unit });
    assert.equal(Number(r.dd), js, `${venue} ${vol} ${price}`);
  }
});

test("the cut is an index walk on migration 0354's bets_volume_dollars, whose expression is DOLLARS_DAY_SQL's text", async () => {
  const expr = mod.DOLLARS_DAY_SQL as string;
  const file = readFileSync(new URL("../../../migrations/0354_e2e3_bets_dollars_day.sql", import.meta.url), "utf8");
  const inMigration = /on bets \((.*)\s+desc\);/.exec(file)?.[1];
  assert.equal(inMigration, expr);
  const sql = await crowded();
  await sql.query("analyze bets");
  await sql.query("set enable_seqscan = off");
  const plan = ((await sql.query(`explain ${BOARD_SQL}`)) as unknown as Array<{ "QUERY PLAN": string }>).map((r) => r["QUERY PLAN"]).join("\n");
  assert.match(plan, /bets_volume_dollars/);
  assert.doesNotMatch(plan, /\bSort\b/);
});
