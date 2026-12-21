// ratings2 (2026-12-21): the second audit of the buy ratings and the Screener. Each test pins one fault found in the code
// or on live rows, failing first. The live regression and the wide record's guard are in ratings2-hot.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import type { Sql } from "./db.ts";

aliasImports();

type Put = { s: string; verdict: number | null; inScan?: boolean; bars?: number; liquidity?: string; dv?: number; kind?: string; day: string };
const put = (sql: Sql, o: Put) => sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, bars, verdict, reading, liquidity, dollar_vol, in_scan) values
  (${o.s}, ${o.s}, 'listed', 'nyse', ${o.kind ?? "stock"}, 'mid', 10, ${o.day}::date, ${o.bars ?? (o.inScan ? 1 : 250)}, ${o.verdict}, ${o.verdict == null ? null : o.verdict > 0 ? "buy" : "none"}, ${o.liquidity ?? "liquid"}, ${o.dv ?? 5_000_000}, ${o.inScan ?? false})
  on conflict (symbol) do update set verdict = excluded.verdict, reading = excluded.reading, day = excluded.day`;

test("R2 the Opportunities and Best buys records are not written from a session only half read", async () => {
  const sql = await migratedDb();
  const { writeOpps } = await import("./screener-opps.server.ts");
  const { writeBest } = await import("./screener-best.server.ts");
  const { sessionCloseMs } = await import("./nyse-calendar.ts");
  const day = "2026-12-22";
  const at = sessionCloseMs(day)! + 9 * 3600_000;
  const n = async () => Number((await sql<{ n: number }>`select count(*)::int as n from estimates`)[0].n);
  // Nothing read (SPY missing): the opportunities row used to be written with 0 BUYs, for good.
  for (let i = 0; i < 6; i++) await put(sql, { s: `W${i}`, verdict: null, day });
  for (let i = 0; i < 6; i++) await put(sql, { s: `S${i}`, verdict: null, inScan: true, day: "2026-12-21" });
  assert.match(await writeOpps(sql, day, at), /opportunities record waits/);
  // The smaller listings are read, the $1B+ stocks still show the session before: half a universe is not a session.
  for (let i = 0; i < 6; i++) await put(sql, { s: `W${i}`, verdict: 1, day });
  assert.match(await writeOpps(sql, day, at), /waits: .*0 of 6 of the \$1B\+ stocks/);
  assert.match(await writeBest(sql, day, at), /best buys report card waits/);
  assert.equal(await n(), 0);
  for (let i = 0; i < 6; i++) await put(sql, { s: `S${i}`, verdict: i ? -6 : 2, inScan: true, day });
  assert.match(await writeOpps(sql, day, at), /opportunities record written \(7 BUYs\)/);
  assert.match(await writeBest(sql, day, at), /best buys report card written \(7 names, pool 7\)/);
  assert.equal(await n(), 2);
});
