// buys10: the two copies of a company's filed figures, compared. node --experimental-strip-types --test src/lib/buys10/figures-check.server.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedDb } from "../test-pglite.ts";
import { compareCompany, figuresCheck, type Kept } from "./figures-check.server.ts";
import { HISTORY_KEYS, type HistoryRow } from "../filings/history.ts";

const row = (filed: string, end: string, at: string, v: Partial<Record<(typeof HISTORY_KEYS)[number], number>>): HistoryRow => [filed, end, at, HISTORY_KEYS.map((k) => v[k] ?? null)];
const rows = [row("2024-02-20", "2023-12-31", "2024-02-10", { ttm_rev: 900, equity: 50_000 }), row("2025-02-20", "2024-12-31", "2025-02-10", { ttm_rev: 1e6, ttm_ni: 1e5, shares_out: 5e6, equity: 60_000 })];
const kept = { data: { ttm: { end: "2024-12-31", revenue: 1.002e6, netIncome: 2e5, operatingCashFlow: 1 }, latest: { end: "2024-12-31", equity: 60_000 }, shares: { value: 5e6, asOf: "2025-02-10" } }, value: { years: [{ end: "2023-12-31", revenue: 900, netIncome: null, equity: 50_000 }] } } as unknown as Kept;

test("only figures both copies hold for the same period are compared; half of one percent apart is the same", () => {
  const p = compareCompany(rows, kept);
  assert.deepEqual(p.map((x) => [x.figure, x.same]), [["sales, twelve months", true], ["profit, twelve months", false], ["equity", true], ["shares", true], ["sales, past year", true], ["equity, past year", true]]);
});

test("the read-only route's answer", async () => {
  const sql = await migratedDb();
  await sql`insert into filing_companies (cik, symbol) values ('1', 'BRK.B'), ('2', 'NONE')`;
  for (const cik of ["1", "2"]) await sql`insert into filing_history (cik, version, days, rows) values (${cik}, 'fh1', 2, ${JSON.stringify(rows)}::jsonb)`;
  await sql`insert into kv (key, value, at) values ('sec-fundamentals:BRK-B', ${JSON.stringify(kept)}::jsonb, now())`;
  const r = await figuresCheck(sql, [{ s: "BRK-B", cap: 1 }], 1);
  assert.deepEqual([r.held, r.asked, r.companies, r.clean], [2, 2, 1, 0]);
  assert.deepEqual(r.largest, [{ symbol: "BRK.B", compared: 6, same: 5 }]);
  assert.equal((r.differ as unknown[]).length, 1);
});
