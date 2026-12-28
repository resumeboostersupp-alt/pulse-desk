// algo14: the small-deals forward test takes its closes in the entry's order and is judged with the two part-readings its
// later entries ask for. Made-up deals and closes, in-memory Postgres, no network.
import { migratedDb } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { fallbackCloses, judgeForward, writeEntries } from "../smalldeals/forward.server.ts";
import { subsetReading, VERDICT_KEY, type GradedRow } from "../smalldeals/forward.ts";
import type { Sql } from "../db.ts";

const DAY = "2026-12-29";
const NOW = Date.parse(`${DAY}T23:00:00Z`);
const deal = (sql: Sql, acc: string, symbol: string, cls: string, foundBy: string | null) => sql.query(
  `insert into small_deals (accession, symbol, cik, form, filed, accepted_at, items, cls, confidence, prior_close, benchmark, rules, found_by) values ($1, $2, '1', '8-K', $3::date, $4::timestamptz, '1.01', $5, 'possible', 1.2, 'IWM', 'smalldeals-rules-1', $6)`, [acc, symbol, DAY, `${DAY}T15:00:00Z`, cls, foundBy]);

test("a stock's close: the wide list, then closes_daily, then universe_names, for the entry and for the days after it", async () => {
  const sql = (await migratedDb()) as Sql;
  for (const s of ["AAA", "BBB", "CCC"]) await deal(sql, `acc-${s}`, s, "financing", null);
  // AAA: the recorder's copy of the list. BBB: a kept universe_names copy and closes_daily. CCC: universe_names alone.
  await sql.query(`insert into small_deal_prices (symbol, day, close, source) values ('AAA', $1::date, 1.1, 'under10-wide'), ('BBB', $1::date, 9, 'universe_names')`, [DAY]);
  await sql.query(`insert into closes_daily (symbol, day, close) values ('AAA', $1::date, 8), ('BBB', $1::date, 1.2), ('IWM', $1::date, 230)`, [DAY]);
  await sql.query(`insert into universe_names (symbol, ms_symbol, venue, price, price_day, price_source) values ('BBB', 'BBB', 'NASDAQ', 9, $1::date, 'x'), ('CCC', 'CCC', 'NASDAQ', 1.3, $1::date, 'x')`, [DAY]);
  await writeEntries(sql, NOW);
  const rows = (await sql.query(`select symbol, entry_close::float8 as c, entry_source as s from small_deal_entries order by symbol`)) as Array<{ symbol: string; c: number; s: string }>;
  assert.deepEqual(rows.map((r) => [r.symbol, r.c, r.s]), [["AAA", 1.1, "under10-wide"], ["BBB", 1.2, "closes_daily"], ["CCC", 1.3, "universe_names"]]);
  const after = await fallbackCloses(sql, ["BBB", "CCC", "DDD"], DAY);
  assert.deepEqual(after.map((r) => [r.symbol, r.close, r.source]), [["BBB", 1.2, "closes_daily"], ["CCC", 1.3, "universe_names"]]);
});

test("a part under the floor of 60 says too few to tell; a part over it is scored by the same bars", () => {
  const rows = (n: number, arm: "S" | "F", mid: number): GradedRow[] => Array.from({ length: n }, (_, i) => ({ arm, results: ([20, 60, 120] as const).map((h) => ({ h, state: "graded", excess: mid + (i % 2 ? 0.01 : -0.01) })) }) as unknown as GradedRow);
  assert.equal(subsetReading("x", [...rows(59, "S", 0.2), ...rows(80, "F", 0)], DAY, "deadline").verdict, "too few to tell");
  assert.equal(subsetReading("x", [...rows(60, "S", 0.2), ...rows(80, "F", 0)], DAY, "deadline").verdict, "passed");
});

test("the judge writes the verdict with both part-readings, the count by how each deal was found and the labels' precision", async () => {
  const sql = (await migratedDb()) as Sql;
  await deal(sql, "acc-1", "AAA", "financing", null);
  await deal(sql, "acc-2", "BBB", "financing", "keyword");
  await sql.query(`insert into closes_daily (symbol, day, close) values ('AAA', $1::date, 1), ('BBB', $1::date, 1), ('IWM', $1::date, 230)`, [DAY]);
  await writeEntries(sql, NOW);
  await sql.query(`update small_deal_entries set first_seen = case accession when 'acc-1' then '2026-12-29T00:00:00Z'::timestamptz else '2026-12-31T00:00:00Z'::timestamptz end`);
  await sql.query(`insert into kv (key, value, at) values ('smalldeals-labels-machine', $1::jsonb, now())`, [JSON.stringify({ at: "2026-12-30T00:00:00Z", labels: [{ accession: "acc-1", cls: "financing" }, { accession: "acc-2", cls: "strategic" }] })]);
  const j = await judgeForward(sql, Date.parse("2027-12-31T23:00:00Z"));
  assert.equal(j.judged, true, j.note);
  const [{ value }] = (await sql.query(`select value from kv where key = $1`, [VERDICT_KEY])) as Array<{ value: { also: Record<string, any> } }>;
  assert.deepEqual([value.also.beforeMachineLabels.entries, value.also.ownWalk.entries, value.also.ownWalk.verdict], [1, 1, "too few to tell"]);
  assert.deepEqual(value.also.byFoundBy, { "own walk": 1, keyword: 1 });
  assert.deepEqual(value.also.precision, [{ cls: "financing", source: "machine", labelled: 2, right: 1, precision: 0.5 }]);
});
