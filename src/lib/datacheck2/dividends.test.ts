// datacheck2 items 2 and 3, on the real schema (PGlite with every migration): Marketstack's repeated payment is kept
// in the store and marked, every reader takes it once; a payment over 25% of its month's close is judged by
// Marketstack's list. Rows are the shapes of the standing check's 2026-12-22 examples (BMW.XETRA 1.9 on 2021-05-13 and
// 05-14, JKHY 0.55 on 2024-05-24 and 05-28; AD 23 on 2025-08-20 against a 53.83 close, its special after a sale).
import "../../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";

test("a Marketstack payment stored on two ex-days is kept twice, marked once, and read once (failing first: each counted twice)", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  await sql`insert into marketstack_queue (symbol, ms_symbol, rank) values ('BMWYY', 'BMW.XETRA', 1), ('AD', 'AD', 2), ('WULF', 'WULF', 3)`;
  await sql`insert into marketstack_dividends (symbol, ex_day, amount, pay_day, record_day, declared_day) values
    ('BMW.XETRA', '2021-05-13', 1.9, '2021-05-17', null, null), ('BMW.XETRA', '2021-05-14', 1.9, null, null, null),
    ('BMW.XETRA', '2022-05-12', 5.8, '2022-05-16', null, null),
    ('AD', '2025-08-20', 23, '2025-08-25', '2025-08-21', '2025-08-07'), ('AD', '2025-08-21', 23, null, null, null),
    ('WULF', '2023-03-01', 0.01, null, null, null)`;
  const marked = await sql<{ ex_day: string; repeat_of: string | null }>`select ex_day::text as ex_day, repeat_of::text as repeat_of from marketstack_dividends_once where symbol = 'BMW.XETRA' order by ex_day`;
  // The earlier ex-day is kept; the later copy points at it. Nothing deleted.
  assert.deepEqual(marked.map((r) => [r.ex_day, r.repeat_of]), [["2021-05-13", null], ["2021-05-14", "2021-05-13"], ["2022-05-12", null]]);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from marketstack_dividends`)[0].n, 6);
  // JKHY 0.55 on 2024-05-24 and 05-28 (four days, over a weekend and a holiday): one payment. A weekly payer's
  // equal payments a week apart are two.
  await sql`insert into marketstack_dividends (symbol, ex_day, amount) values ('JKHY', '2024-05-24', 0.55), ('JKHY', '2024-05-28', 0.55), ('WK', '2024-05-01', 0.1), ('WK', '2024-05-08', 0.1)`;
  const two = await sql<{ symbol: string; ex_day: string; repeat_of: string | null }>`select symbol, ex_day::text as ex_day, repeat_of::text as repeat_of from marketstack_dividends_once where symbol in ('JKHY', 'WK') order by symbol, ex_day`;
  assert.deepEqual(two.map((r) => [r.symbol, r.ex_day, r.repeat_of]), [["JKHY", "2024-05-24", null], ["JKHY", "2024-05-28", "2024-05-24"], ["WK", "2024-05-01", null], ["WK", "2024-05-08", null]]);

  // The drawer's loader reads one row a payment.
  const { marketstackDividends } = await import("../marketstack.server.ts");
  const got = await marketstackDividends(sql, "BMW.XETRA", { research: true });
  const days = (got as { rows?: Array<{ exDay: string }> }).rows?.map((r) => r.exDay) ?? [];
  assert.deepEqual(days, ["2022-05-12", "2021-05-13"]);

  const { runFamily } = await import("../audit1/audit1.server.ts");
  await sql`insert into dividend_profiles (symbol, ok, payer, currency, events, months) values
    ('AD', true, true, 'USD', ${JSON.stringify([{ day: "2025-08-20", amount: 23 }])}::jsonb, ${JSON.stringify([{ m: "2025-08", close: 53.83 }])}::jsonb),
    ('WULF', true, true, 'USD', ${JSON.stringify([{ day: "2021-12-14", amount: 5 }])}::jsonb, ${JSON.stringify([{ m: "2021-12", close: 15.05 }])}::jsonb)`;
  const r = await runFamily(sql, "dividends");
  const by = Object.fromEntries(r.checks.map((c) => [c.id, c]));
  for (const c of r.checks) assert.equal(c.error, undefined, `${c.id}: ${c.error}`);
  assert.equal(by["ms-div-near-duplicate"].bad, 0, "BMW and AD read once each");
  assert.equal(by["div-event-yield"].bad, 2);
  assert.deepEqual(by["div-event-yield"].causes, { "Marketstack lists the same payment (a real special)": 1, "Marketstack lists no payment within 10 days": 1 });
});

test("a 3x step Marketstack's as-traded closes show too is a real move, not counted (ABVX 2025-07-23)", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  await sql`insert into marketstack_queue (symbol, ms_symbol, rank) values ('ABVX', 'ABVX', 1), ('KRSA', 'KRSA', 2)`;
  await sql`insert into closes_daily (symbol, day, close, source) values ('ABVX', '2025-07-22', 10, 'yahoo'), ('ABVX', '2025-07-23', 68.6, 'yahoo'), ('KRSA', '2026-03-31', 10.85, 'yahoo'), ('KRSA', '2026-04-01', 44.66, 'yahoo')`;
  // ABVX's closes are the standing check's 22:30Z example; its Marketstack closes are set by hand to the same move (not read).
  await sql`insert into marketstack_eod (symbol, day, close) values ('ABVX', '2025-07-22', 10.02), ('ABVX', '2025-07-23', 68.7)`;
  const { runFamily } = await import("../audit1/audit1.server.ts");
  const c = (await runFamily(sql, "prices")).checks.find((x) => x.id === "closes-step-no-cause")!;
  assert.equal(c.error, undefined);
  assert.equal(c.bad, 1, "KRSA only: no second store holds its two sessions");
  assert.equal((c.examples[0] as { symbol: string }).symbol, "KRSA");
});
