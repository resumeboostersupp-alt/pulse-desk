// tests2 (register 2026-12-29-tests2-strict-buy-written-on-time): the record of the stock BUY we show.
import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedDb } from "../test-pglite.ts";

test("a session is written before 13:30 UTC on the next one, never after", async () => {
  const sql = await migratedDb();
  const { runStrict } = await import("../buys1/strict.server.ts");
  const { STRICT_KIND } = await import("../buys1/strict.ts");
  // Everything the rule reads for Tuesday 2027-01-05, as the pages keep it.
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('learn2-laggard-list', 'stocks', '2027-01-04', now(), 1, ${JSON.stringify({ rows: [["ZZZ"]] })}::jsonb)`;
  await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, liquidity, dollar_vol, dv_basis, in_scan, bars, reason) values
    ('HI', 'Hi Corp', 'listed', 'nyse', 'stock', 'mid', 100, '2027-01-05'::date, 1, 'liquid', 30000000, 'usual', false, 460, null),
    ('BIG', 'Big Corp', 'listed', 'nyse', 'stock', 'large', 100, '2027-01-05'::date, 1, 'liquid', 30000000, 'usual', true, 460, null)`;
  const days: string[] = [];
  for (let t = Date.parse("2026-01-02T00:00:00Z"); t <= Date.parse("2027-01-05T00:00:00Z"); t += 86_400_000) if (![0, 6].includes(new Date(t).getUTCDay())) days.push(new Date(t).toISOString().slice(0, 10));
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', x.d::date, 400 + x.i, 'test' from unnest(${days}::text[]) with ordinality as x(d, i)`;
  const rows = async () => (await sql<{ slot: string }>`select slot::text as slot from estimates where kind = ${STRICT_KIND}`).map((r) => r.slot);
  assert.match(await runStrict(sql, new Date("2027-01-06T15:10:00Z")), /2027-01-05 not written: the next session has opened/);
  assert.deepEqual(await rows(), []);
  assert.match(await runStrict(sql, new Date("2027-01-06T13:10:00Z")), /2027-01-05 written/);
  assert.deepEqual(await rows(), ["2027-01-05"]);
});
