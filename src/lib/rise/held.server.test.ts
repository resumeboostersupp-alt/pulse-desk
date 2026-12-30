// rise1: the counts of what is held by year, and of the stocks that are missing, on made-up rows.
import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedDb } from "../test-pglite.ts";
import { goneByYear, yearsHeld } from "./held.server.ts";

test("stocks trading on 1 July, those stopped since, and which the history holds; totals only", async () => {
  const sql = await migratedDb();
  const frame = async (pos: number, ticker: string, a: string, z: string, gone: boolean) => sql`insert into tiingo_frame (pos, ticker, exchange, venue, start_day, end_day, delisted) values (${pos}, ${ticker}, 'NYSE', 'listed', ${a}::date, ${z}::date, ${gone})`;
  await frame(0, "LIVE", "2005-01-03", "2026-12-20", false);
  await frame(1, "BRK-X", "2005-01-03", "2026-12-20", false);
  await frame(2, "GONE", "2005-01-03", "2013-05-01", true);
  await frame(3, "LATE", "2013-07-02", "2026-12-20", false);
  const held = (s: string, d: string) => sql`insert into marketstack_bars (symbol, first_day, last_day, n, body) values (${s}, ${d}::date, '2026-12-20', 1, '\\x00')`;
  await held("BRK.X", "2011-12-12"); await held("LATE", "2013-07-02");
  const r = await goneByYear(sql, 2011, 2014);
  assert.deepEqual(r.map((x) => [x.year, x.trading, x.stoppedSince, x.heldLiving, x.heldStopped]), [[2011, 3, 1, 0, 0], [2012, 3, 1, 1, 0], [2013, 2, 0, 1, 0], [2014, 3, 0, 2, 0]]);
  assert.ok(!/LIVE|GONE|BRK/.test(JSON.stringify(r)));
  await sql`insert into sec_filings (accession, cik, form, filed, items) values ('a1', '1', '8-K', '2019-02-01', '2.02,9.01'), ('a2', '1', '4', '2019-02-02', '')`;
  const y = await yearsHeld(sql);
  assert.deepEqual(y.filter((x) => x.error), [], "every store is read by its real columns");
  assert.deepEqual(y.find((x) => /item 2.02/.test(x.store))?.years, { 2019: [1, 1] });
  assert.deepEqual(y[0].years, { 2019: [2, 1] });
});
