// rise1: the counts of what is held by year, and of the stocks that are missing, on made-up rows.
import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedDb } from "../test-pglite.ts";
import { costOfAll, goneByYear, yearsHeld } from "./held.server.ts";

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

test("the cost of all gone companies: totals only, tickers in use again apart", async () => {
  const sql = await migratedDb();
  const frame = (pos: number, t: string, a: string, z: string, gone: boolean) => sql`insert into tiingo_frame (pos, ticker, exchange, venue, start_day, end_day, delisted) values (${pos}, ${t}, 'NYSE', 'listed', ${a}::date, ${z}::date, ${gone})`;
  await frame(0, "OLDA", "2000-01-03", "2020-12-31", true);
  await frame(1, "OLDB", "2014-01-02", "2014-12-31", true);
  await frame(2, "LONGAGO", "2000-01-03", "2009-12-31", true);
  await frame(3, "HERE", "2000-01-03", "2026-12-20", false);
  await sql`insert into marketstack_tickers (symbol, mic, name, has_eod, us) values ('OLDA', 'XNYS', 'Old A', true, true), ('OLDB', 'XNYS', 'New B', true, true)`;
  await sql`insert into marketstack_bars (symbol, first_day, last_day, n, body) values ('OLDB', '2022-01-03', '2026-12-20', 1000, '\\x00')`;
  const r = (await costOfAll(sql)) as Record<string, unknown>;
  assert.deepEqual([r.gone, r.listed, r.reused, r.askable, r.all_requests, r.askable_requests], [2, 2, 1, 1, 4, 3]);
  assert.ok(!/OLDA|OLDB/.test(JSON.stringify(r)));
});
