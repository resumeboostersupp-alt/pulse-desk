// pipeline8: five audit1 checks that called right figures wrong (seen in the live reads of 2026-12-21 10:04Z), each
// with the row it was wrong about and a truly wrong row it must still find.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { addDays, isSession } from "../nyse-calendar.ts";
import type { Sql } from "../db.ts";

aliasImports();
const { CHECKS, checkSql } = await import("../audit1/checks.ts");

const DAY = "2026-12-19";
type Got = { checked: number; bad: number; examples: Array<Record<string, unknown>>; causes: Record<string, number> };
const run = async (sql: Sql, id: string): Promise<Got> => {
  const k = CHECKS.find((c) => c.id === id);
  assert.ok(k, id);
  const [r] = await sql.query<Got>(checkSql(k).replaceAll("current_date", `'${DAY}'::date`));
  return r;
};
const sessions = (n: number, last = "2026-12-18"): string[] => {
  const out: string[] = [];
  for (let d = last; out.length < n; d = addDays(d, -1)) if (isSession(d)) out.unshift(d);
  return out;
};
const closes = (sql: Sql, s: string, rows: Array<[string, number]>, factor = 1) =>
  sql.query("insert into closes_daily (symbol, day, close, adj_factor, source) select $1, d::date, c, $4, 'yahoo' from unnest($2::text[], $3::float8[]) as t(d, c)", [s, rows.map((r) => r[0]), rows.map((r) => r[1]), factor]);
const scan = (sql: Sql, s: string, day: string, close: number, ret1: number, high = false, low = false) =>
  sql.query("insert into screen_days (symbol, day, close, ret1, ret5, ret20, surge, plunge, high63, low63) values ($1, $2::date, $3, $4, 0, 0, false, false, $5, $6)", [s, day, close, ret1, high, low]);

test("short-days-to-cover: FINRA prints a floor of 1.00 when a day's volume covers the shorts (41,270 of 112,055 rows were flagged for it)", async () => {
  const sql = await migratedDb();
  // BH, BP and FT as stored for 2026-09-15; the last row is truly wrong.
  await sql.query(`insert into short_interest_reports (settle_date, symbol, short_shares, avg_daily_volume, days_to_cover) values
    ('2026-09-15', 'BH', 158600, 194047, 1), ('2026-09-15', 'BP', 6367098, 9252828, 1), ('2026-09-15', 'FT', 13092, 59376, 1),
    ('2026-09-15', 'OK', 500000, 100000, 5), ('2026-09-15', 'BAD', 500000, 100000, 1)`);
  const r = await run(sql, "short-days-to-cover");
  assert.deepEqual([r.checked, r.bad, r.examples[0]?.symbol], [5, 1, "BAD"]);
});

test("f-breakout-63: the window is 63 sessions, not 63 stored rows, so a stock with a missing session is not read a session too far back", async () => {
  const sql = await migratedDb();
  const days = sessions(66);
  for (const s of ["AAA", "BBB", "CCC", "DDD", "EEE"]) await closes(sql, s, days.map((d, i) => [d, 10 + (i % 5) * 0.1]));
  // RCI's shape: one session missing, and the close 63 sessions back higher than everything since.
  const last = days.length - 1;
  await closes(sql, "RCI", days.map((d, i): [string, number] => [d, i === last - 63 ? 50 : 40 + i * 0.01]).filter((_, i) => i !== last - 20));
  await scan(sql, "RCI", days[last], 40 + last * 0.01, 0, true, false);
  assert.equal((await run(sql, "f-breakout-63")).bad, 0);
  await sql.query("update screen_days set high63 = false where symbol = 'RCI'");
  assert.equal((await run(sql, "f-breakout-63")).bad, 1, "a wrong flag is still found");
});

test("closes-vs-screen and screen-ret1 read the scan on today's share basis (SITM's 3:1 split: 6 and 2 rows flagged), and still find a wrong close", async () => {
  const sql = await migratedDb();
  await closes(sql, "SITM", [["2026-12-03", 157.5], ["2026-12-04", 141.437], ["2026-12-07", 130.09]]);
  await scan(sql, "SITM", "2026-12-03", 472.5, 0.0435);
  await scan(sql, "SITM", "2026-12-04", 424.31, 424.31 / 472.5 - 1);
  await scan(sql, "SITM", "2026-12-07", 130.09, 130.09 / 141.437 - 1);
  await sql.query("insert into price_adjustments (symbol, effective, factor, kind, source) values ('SITM', '2026-12-07', $1, 'split', 'yahoo-split')", [1 / 3]);
  assert.equal((await run(sql, "closes-vs-screen")).bad, 0);
  assert.equal((await run(sql, "screen-ret1")).bad, 0);
  await closes(sql, "AHG", [["2026-12-03", 1.215], ["2026-12-04", 1.21]]);
  await scan(sql, "AHG", "2026-12-03", 1.19, 0);
  await scan(sql, "AHG", "2026-12-04", 1.21, 1.21 / 1.215 - 1);
  assert.deepEqual([(await run(sql, "closes-vs-screen")).bad, (await run(sql, "screen-ret1")).bad], [1, 1], "the early read of AHG's 12-03 close");
  // A row already on the new basis before the split is wrong for every reader of the adjusted view.
  await closes(sql, "MIX", [["2026-12-03", 100], ["2026-12-04", 100]]);
  await scan(sql, "MIX", "2026-12-03", 100, 0);
  await sql.query("insert into price_adjustments (symbol, effective, factor, kind, source) values ('MIX', '2026-12-07', 0.5, 'split', 'yahoo-split')");
  assert.equal((await run(sql, "closes-vs-screen")).bad, 2);
});

test("closes-step-no-cause: the cause says whether the new level held or came back, not 'onto no volume' (no stored close carries one)", async () => {
  const sql = await migratedDb();
  const d = sessions(12, "2026-11-20");
  await closes(sql, "HELD", d.map((x, i) => [x, i < 6 ? 10 : 68 + i * 0.1]));
  await closes(sql, "BACK", d.map((x, i) => [x, i === 6 ? 40 : 10]));
  await closes(sql, "SPLT", d.map((x, i) => [x, i < 6 ? 40 : 10]));
  await sql.query("insert into marketstack_queue (symbol, ms_symbol, rank) values ('SPLT', 'SPLT', 1)");
  await sql.query("insert into marketstack_splits (symbol, day, factor) values ('SPLT', $1::date, 4)", [d[6]]);
  const r = await run(sql, "closes-step-no-cause");
  assert.deepEqual(r.causes, { "Marketstack lists a split": 1, "the new level held for the next sessions": 2, "came back within the next sessions": 1 }, "a spike's way back down is a step that holds");
});

test("short-previous: a figure FINRA corrected in its next report is listed as a correction to read, not as our error", () => {
  const k = CHECKS.find((c) => c.id === "short-previous")!;
  assert.equal(k.review, true);
  assert.match(k.text, /corrected/);
});
