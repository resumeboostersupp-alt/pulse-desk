// earn10: the count of company names on a made-up store. Counts only, nothing written, 2023 and 2024 never read. No request leaves here.
import { migratedDb } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Sql } from "../db.ts";
import { namesHeld, openYear } from "./who-names.server.ts";

const NOW = Date.parse("2026-12-31T12:00:00Z");
async function report(sql: Sql, n: number, cik: string, filed: string, added: string[], kind = "periodic", status = "done") {
  const a = `0000000001-26-${String(n).padStart(6, "0")}`;
  await sql`insert into filing_queue (accession, cik, form, kind, filed, pass, status) values (${a}, ${cik}, '10-Q', ${kind}, ${filed}::date, 1, ${status})`;
  await sql`insert into filing_changes (accession, section, prior_accession, added, removed) values (${a}, 'Q2', 'x', ${JSON.stringify(added)}::jsonb, ${JSON.stringify(["We compete with Walmart Inc."])}::jsonb)`;
}
test("which years may be read", () => {
  assert.deepEqual([2018, 2019, 2022, 2023, 2024, 2025, 2026, 2027, Number.NaN].map((y) => openYear(y, NOW)), [false, true, true, false, false, true, true, false, false]);
});
test("names are counted for one year, part by part, without a word of a sentence and without a write", async () => {
  const sql = await migratedDb();
  await sql`insert into filing_companies (cik, symbol) values ('7', 'AAPL'), ('8', 'MSFT')`;
  await report(sql, 1, "7", "2026-05-01", ["We compete with Microsoft Corporation in software.", "Nothing is named here."]);
  await report(sql, 2, "8", "2026-05-02", ["Walmart accounted for 12% of our sales.", "Microsoft Corporation grew."]);
  await report(sql, 3, "7", "2024-05-01", ["We compete with Microsoft Corporation in 2024."]);
  await report(sql, 4, "7", "2026-08-01", ["We compete with Microsoft Corporation."], "pr");
  await report(sql, 5, "7", "2026-08-01", ["We compete with Microsoft Corporation."], "periodic", "due");
  await report(sql, 6, "8", "2026-08-03", []);
  const kv = async () => (await sql<{ n: number }>`select count(*)::int as n from kv`)[0]?.n, before = await kv();
  const h = await namesHeld(sql, { year: 2026, now: NOW, clock: () => 0 }); assert.ok(h);
  assert.deepEqual([h.reports, h.count.sentences, h.count.naming, h.count.usable, h.next, h.enough], [2, 4, 2, 2, null, false]); assert.deepEqual(h.count.ties, { customer: 1, supplier: 0, partner: 0, rival: 1 });
  assert.ok(!/walmart|microsoft|compete/i.test(JSON.stringify(h)), "no name and no sentence in the answer"); assert.equal(await kv(), before);
  let t = 0; const slow = { year: 2026, now: NOW, page: 1, budgetMs: 5, clock: () => (t += 10) }, first = await namesHeld(sql, slow); assert.ok(first?.next); assert.equal(first.reports, 1);
  const second = await namesHeld(sql, { ...slow, after: first.next }); assert.ok(second); assert.equal(second.reports, 1); assert.equal(second.count.ties.customer, 1);
  assert.equal(await namesHeld(sql, { year: 2024, now: NOW }), null); assert.equal((await namesHeld(sql, { year: 2025, now: NOW }))?.reports, 0);
});
