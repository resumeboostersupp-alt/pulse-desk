// pipeline8: early reads settled by a second stored source, and Asian closes set against the exchange's own clock.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import { remeasure, type ScanRow, type StoredClose } from "../pipeline7/scan-repair.ts";
import { runPipeline7 } from "../pipeline7/run.server.ts";
import { addDays, isSession } from "../nyse-calendar.ts";
import { dating, EASTERN, foreignDating, lastFinished } from "./foreign-dates.ts";

aliasImports({ "@/lib/db": DB_STUB });

const DAYS: string[] = [];
for (let d = "2026-12-04"; DAYS.length < 80; d = addDays(d, -1)) if (isSession(d)) DAYS.unshift(d);
// Low-priced and quiet, ending on AHG's stored closes: 2026-11-30 1.18, 12-01 1.22, 12-02 1.215, 12-03 1.215, 12-04 1.21.
const TAIL = [1.18, 1.22, 1.215, 1.215, 1.21];
const closes = DAYS.map((_, i) => (i >= DAYS.length - 5 ? TAIL[i - DAYS.length + 5] : 1.2 + (i % 3) * 0.01));
const series: StoredClose[] = DAYS.map((day, i) => ({ day, close: closes[i], factor: 1 }));
const row = (day: string, close: number): ScanRow => ({ day, close, ret1: 0, ret5: 0, ret20: 0, z: null, surge: false, plunge: false, high63: false, low63: false });
const AHG = [row("2026-11-30", 1.15), row("2026-12-01", 1.22), row("2026-12-02", 1.215), row("2026-12-03", 1.19), row("2026-12-04", 1.21)];

test("AHG (failing first: 1.15 and 1.19 stayed): Marketstack holds the official 1.18 and 1.215, so both rows are measured again", () => {
  assert.equal(remeasure(series, AHG).apart, 2);
  const r = remeasure(series, AHG, new Map([["2026-11-30", 1.18], ["2026-12-03", 1.215]]));
  assert.equal(r.apart, 0);
  assert.deepEqual(r.changed.filter((c) => c.old.close !== c.now.close).map((c) => [c.day, c.old.close, c.now.close]), [["2026-11-30", 1.15, 1.18], ["2026-12-03", 1.19, 1.215]]);
});

test("a row stays when the second source is missing, agrees with neither, or the stock is on another share basis", () => {
  assert.equal(remeasure(series, AHG, new Map()).apart, 2);
  assert.equal(remeasure(series, AHG, new Map([["2026-11-30", 1.16], ["2026-12-03", 1.19]])).apart, 2);
  const basis = AHG.map((r) => ({ ...r, close: r.close / 1.05 }));
  assert.equal(remeasure(series, basis, new Map(series.map((s) => [s.day, s.close]))).changed.length, 0, "no other row agrees: a 5% stock dividend, not an early read");
  const far = [row("2026-11-30", 1.18 * 3), ...AHG.slice(1)];
  assert.equal(remeasure(series, far, new Map([["2026-11-30", 1.18]])).apart, 2, "three times the close is a split");
});

test("on the database: only the run by hand with second=1 does it, a dry run lists the three closes and writes nothing", async () => {
  const sql = await migratedDb();
  for (const s of series) await sql.query("insert into closes_daily (symbol, day, close, source) values ('AHG', $1, $2, 'yahoo-spark')", [s.day, s.close]);
  for (const r of AHG) await sql.query("insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('AHG', $1, $2, 0, 0, 0, null, false, false, false, false)", [r.day, r.close]);
  await sql.query("insert into marketstack_queue (symbol, ms_symbol, rank) values ('AHG', 'AHG', 1)");
  await sql.query("insert into marketstack_eod (symbol, day, close) values ('AHG', '2026-11-30', 1.18), ('AHG', '2026-12-03', 1.215)");
  const now = () => Date.parse("2026-12-21T10:01:00Z");
  type R = { remeasure: { apart: number; written: number; second?: Array<Record<string, unknown>> } };
  const run = async (q: string) => ((await runPipeline7(sql, new URLSearchParams(q), now)) as R).remeasure;
  const plain = await run("step=remeasure");
  assert.deepEqual([plain.apart, plain.second], [2, undefined]);
  assert.deepEqual([(await run("step=all&second=1")).apart], [2], "the step the nightly pass runs never does it");
  const dry = await run("step=remeasure&second=1");
  assert.deepEqual([dry.apart, dry.written], [0, 0]);
  assert.deepEqual(dry.second!.map((x) => [x.symbol, x.day, x.scan, x.official, x.marketstack]), [["AHG", "2026-11-30", 1.15, 1.18, 1.18], ["AHG", "2026-12-03", 1.19, 1.215, 1.215]]);
  await run("step=remeasure&second=1&apply=1");
  const got = await sql.query<{ close: number }>("select close from screen_days where symbol = 'AHG' order by day");
  assert.deepEqual(got.map((x) => Number(x.close)), TAIL);
  assert.equal((await run("step=remeasure&second=1")).second, undefined, "a second run finds nothing");
});

test("lastFinished: Shanghai's Friday is over at 07:45 UTC, Tokyo's at 07:00; before that, and at the weekend, the session before", () => {
  assert.equal(lastFinished("SS", Date.parse("2026-12-18T07:40:00Z")), "2026-12-17");
  assert.equal(lastFinished("SS", Date.parse("2026-12-18T07:50:00Z")), "2026-12-18");
  assert.equal(lastFinished("T", Date.parse("2026-12-20T22:00:00Z")), "2026-12-18");
  assert.equal(lastFinished("AX", Date.parse("2026-12-21T06:50:00Z")), "2026-12-21");
  assert.equal(lastFinished("NZ", Date.parse("2026-12-21T06:00:00Z")), "2026-12-21");
  for (const s of EASTERN) assert.equal(lastFinished(s, Date.parse("2026-12-19T12:00:00Z")), "2026-12-18", s);
});

test("dating: a read dated on New York's calendar shows as one weekday behind, and Monday's session as a Sunday", async () => {
  const d = dating([{ suffix: "SS", day: "2026-12-17", read: "2026-12-18T22:00:00Z", n: 90 }, { suffix: "SS", day: "2026-12-18", read: "2026-12-18T23:00:00Z", n: 3 }, { suffix: "SS", day: "2026-12-10", read: "2026-12-18T22:00:00Z", n: 2 },
    { suffix: "T", day: "2026-12-20", read: "2026-12-21T09:00:00Z", n: 5 }]);
  assert.deepEqual(d, [{ suffix: "T", readOn: "2026-12-21", rows: 5, lastSession: 0, oneBehind: 0, older: 0, ahead: 0, onWeekend: 5 }, { suffix: "SS", readOn: "2026-12-18", rows: 95, lastSession: 3, oneBehind: 90, older: 2, ahead: 0, onWeekend: 0 }]);
  const sql = await migratedDb();
  await sql.query("insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, price_day, price_source, read_at) values ('600519.XSHG', '600519.XSHG', 'M', 'XSHG', 'foreign', '600519.SS', 1, current_date - 40, 'yahoo-wide', now()), ('SAP.DE', 'SAP.XETRA', 'S', 'XETRA', 'foreign', 'SAP.DE', 1, current_date, 'yahoo-wide', now())");
  assert.deepEqual((await foreignDating(sql)).map((x) => [x.suffix, x.rows, x.older + x.onWeekend]), [["SS", 1, 1]]);
});
