// The Today's 10 context columns against an in-memory database: deals in the last 30 days only, the tightest-Bollinger
// place, and the words for each. No network.
//   node --experimental-strip-types --test src/lib/today-context.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { BB_VIEW_KEY } from "./bb-squeeze.ts";
import { bbWords, dealsWords } from "./today-context.ts";

aliasImports();
const { readTodayContext } = await import("./today-context.server.ts");

const NOW = new Date("2026-12-14T15:00:00Z");

test("deals from the last 30 days and the Bollinger place, by symbol; words say why a name is not on the list", async () => {
  const sql = await migratedDb();
  const deal = (acc: string, symbol: string, filed: string, cls: string, confidence = "possible", form = "8-K") =>
    sql`insert into small_deals (accession, symbol, cik, form, filed, cls, confidence, rules) values (${acc}, ${symbol}, ${"1"}, ${form}, ${filed}::date, ${cls}, ${confidence}, ${"r1"})`;
  await deal("a1", "ABC", "2026-12-08", "strategic", "firm");
  await deal("a2", "ABC", "2026-12-01", "financing", "possible", "D");
  await deal("a3", "ABC", "2026-10-01", "commercial");
  await deal("a4", "ZZZ", "2026-12-10", "commercial");
  const bbRow = (s: string, pct: number) => ({ s, n: s, sec: "", close: 6, width: 0.05, pct, days: 3, pctB: 0.5, vol20: 1 });
  await sql`insert into kv (key, value, at) values (${BB_VIEW_KEY}, ${JSON.stringify({ day: "2026-12-11", builtAt: "x", scanned: 1, eligible: 1, short: 0, under5: 0, suspect: 0, inSqueeze: 1, rows: [bbRow("QQQX", 0.01), bbRow("DEF", 0.15), bbRow("GHI", 0.4)] })}::jsonb, now())`;

  const v = await readTodayContext(sql, ["abc", "DEF", "NOPE", "bad symbol!"], NOW);
  assert.deepEqual(Object.keys(v.rows).sort(), ["ABC", "DEF", "NOPE"]);
  assert.deepEqual(v.rows.ABC.deals.map((d) => d.filed), ["2026-12-08", "2026-12-01"], "the October filing is outside 30 days");
  assert.equal(v.rows.ABC.deals[0].list, "strategic");
  assert.equal(v.rows.DEF.bb?.rank, 2);
  assert.equal(v.rows.DEF.bb?.inSqueeze, true);
  assert.equal(v.rows.NOPE.bb, null);
  assert.equal(v.bbDay, "2026-12-11");
  assert.equal(v.bbKept, 3);
  assert.equal(dealsWords(v.rows.ABC.deals), "Strategic investment, 8-K filed 2026-12-08; Financing, not strategic, D filed 2026-12-01 (label possible)");
  assert.equal(dealsWords([]), null);
  assert.equal(bbWords(v.rows.DEF.bb, 6, 3), "#2 on the tightest-Bollinger list (width in the narrowest 15% of its own past year, in the squeeze)");
  assert.equal(bbWords(null, 3, 3), "not on the tightest-Bollinger list (it starts at $5)");
  assert.equal(bbWords(null, 8, 300), "not among the 300 tightest Bollinger widths");
});

test("no symbols: no deal read, the Bollinger view still answers", async () => {
  const sql = await migratedDb();
  const v = await readTodayContext(sql, [], NOW);
  assert.deepEqual(v.rows, {});
  assert.equal(v.bbDay, null);
});
