// The filing history step (catalysts4 stage B) over an in-memory database: off by default, keeps only typed filings
// when on, never duplicates a re-read, and counts what it holds by identified type.
//
//   node --experimental-strip-types --test src/lib/catalyst-filings.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import { filingHistoryCounts, keepFilingHistory, readFilingsState, setFilingsMode } from "./catalyst-filings.server.ts";
import { filingRows, filingTypeKey } from "./catalyst-id/filing-history.ts";

// The SEC's documented "recent" shape (columns of equal length), with forms the identifier types and forms it does not.
const SUBMISSIONS = {
  cik: "0000123456",
  filings: {
    recent: {
      accessionNumber: ["0000123456-26-000010", "0000123456-26-000009", "0000123456-26-000008", "0000123456-26-000007", "0000123456-26-000006", "0000123456-25-000005", "0000123456-25-000004", "0000123456-27-000001", "0000123456-26-000010"],
      filingDate: ["2026-12-10", "2026-12-10", "2026-11-14", "2026-11-03", "2026-10-01", "2025-06-02", "2025-03-03", "2027-01-05", "2026-12-10"],
      acceptanceDateTime: ["2026-12-10T21:05:13.000Z", "2026-12-10T08:00:00.000Z", "2026-11-14T16:30:00.000Z", "2026-11-03T21:01:00.000Z", "", "2025-06-02T12:00:00.000Z", "2025-03-03T12:00:00.000Z", "2027-01-05T12:00:00.000Z", "2026-12-10T21:05:13.000Z"],
      form: ["8-K", "424B5", "10-Q", "8-K", "4", "SC 13D", "S-3", "8-K", "8-K"],
      items: ["1.01,3.02,9.01", "", "", "2.02,9.01", "", "", "", "8.01", "1.01,3.02,9.01"],
    },
  },
};

test("rows: typed forms and every 8-K kept, a 10-Q and a Form 4 left out, a future or repeated accession dropped", () => {
  const rows = filingRows(SUBMISSIONS, "abc", "2026-12-13");
  assert.deepEqual(rows.map((r) => r.form), ["8-K", "424B5", "8-K", "SC 13D", "S-3"]);
  assert.deepEqual(rows[0].items, ["1.01", "3.02", "9.01"]);
  assert.equal(rows[0].symbol, "ABC");
  assert.equal(rows[0].acceptedAt, "2026-12-10T21:05:13.000Z");
  assert.equal(filingRows({ nope: 1 }, "ABC", "2026-12-13").length, 0);
  assert.equal(filingTypeKey("8-K", ["1.01", "3.02"]), "offering:unregistered_sale");
  assert.equal(filingTypeKey("8-K", ["8.01"]), "other:8k_other");
  assert.equal(filingTypeKey("SC 13D", []), "activist:thirteen_d");
});

test("the step is off by default and stores nothing; on, it stores once and a re-read adds nothing", async () => {
  const sql = await migratedDb();
  assert.equal((await readFilingsState(sql)).on, false);
  assert.equal(await keepFilingHistory(sql, "ABC", SUBMISSIONS, "2026-12-13"), 0);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from catalyst_filings`)[0].n, 0);
  const on = await setFilingsMode(sql, true, Date.parse("2026-12-13T12:00:00Z"));
  assert.equal(on.since, "2026-12-13T12:00:00.000Z");
  assert.equal(await keepFilingHistory(sql, "ABC", SUBMISSIONS, "2026-12-13"), 5);
  assert.equal(await keepFilingHistory(sql, "ABC", SUBMISSIONS, "2026-12-13"), 0);
  const [row] = await sql<{ items: string[]; day: string }>`select items, day::text as day from catalyst_filings where accession = '0000123456-26-000007'`;
  assert.deepEqual(row.items, ["2.02", "9.01"]);
  const [empty] = await sql<{ items: string[] }>`select items from catalyst_filings where form = 'SC 13D'`;
  assert.deepEqual(empty.items, []);
  const counts = await filingHistoryCounts(sql);
  assert.equal(counts.total, 5);
  assert.equal(counts.companies, 1);
  assert.equal(counts.first, "2025-03-03");
  assert.equal(counts.byType["earnings:report"], 1);
  assert.equal(counts.byType["offering:unregistered_sale"], 1);
  const off = await setFilingsMode(sql, false);
  assert.equal(off.on, false);
  assert.equal(off.since, "2026-12-13T12:00:00.000Z", "switching off keeps the start day");
  assert.equal((await filingHistoryCounts(sql)).total, 5, "switching off keeps every row");
});
