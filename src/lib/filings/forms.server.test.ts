// earn7: the count of stored papers by kind and year, on a made-up store. No request leaves here.
import { migratedDb } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { formsByYear } from "./forms.server.ts";

test("papers by kind and year: amendments with their form, 424B together, an 8-K under each item once, and which were opened", async () => {
  const sql = await migratedDb(); assert.deepEqual((await formsByYear(sql)).what, {});
  const add = async (n: number, cik: string, form: string, items: string, filed: string, status: string | null = null) => {
    const a = `0000000001-26-${String(n).padStart(6, "0")}`; await sql`insert into sec_filings (cik, accession, form, filed, items) values (${cik}, ${a}, ${form}, ${filed}::date, ${items})`;
    if (status) await sql`insert into filing_queue (accession, cik, form, kind, filed, items, pass, status) values (${a}, ${cik}, ${form}, 'pr', ${filed}::date, ${items}, 1, ${status})`;
  };
  await add(1, "1", "S-3", "", "2025-02-01"); await add(2, "1", "S-3/A", "", "2025-03-01"); await add(3, "2", "424B5", "", "2025-03-01"); await add(4, "2", "424B3", "", "2026-03-01");
  await add(5, "1", "8-K", "2.02,9.01", "2026-01-05", "done"); await add(6, "2", "8-K", "2.02, 2.02", "2026-01-06", "due"); await add(7, "3", "8-K", "", "2026-01-06");
  const { what } = await formsByYear(sql);
  assert.deepEqual(what, { "424B": { 2025: { papers: 1, companies: 1, opened: 0 }, 2026: { papers: 1, companies: 1, opened: 0 } }, "8-K 2.02": { 2026: { papers: 2, companies: 2, opened: 1 } }, "8-K 9.01": { 2026: { papers: 1, companies: 1, opened: 1 } }, "S-3": { 2025: { papers: 2, companies: 1, opened: 0 } } });
});
