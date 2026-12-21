// pipeline7 on an in-memory database: the repairs write what their rules say and nothing else, a second run writes
// nothing, a dry run writes nothing, and the page check finds a planted error. The nowMs is fixed; no test reads the
// clock. Symbols and closes: AHCO, AADX and EMBJ from audit1's reads of 2026-12-21; the history before them is a walk.
//   node --experimental-strip-types --test src/lib/pipeline7.server.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";
import type { Sql } from "./db.ts";
import { previousSession } from "./nyse-calendar.ts";
import { fillGaps, remeasureScan } from "./pipeline7/scan-repair.server.ts";
import { fillSplits } from "./pipeline7/splits.server.ts";

aliasImports({ "@/lib/db": DB_STUB });
const { nightlyRepair, runPipeline7 } = await import("./pipeline7/run.server.ts");
const { checkPages } = await import("./pipeline7/pages.server.ts");

const NOW = Date.parse("2026-12-19T06:33:00Z");
const now = () => NOW;
const sessionsTo = (last: string, n: number): string[] => {
  const out = [last];
  while (out.length < n) out.unshift(previousSession(out[0]));
  return out;
};
const DAYS = sessionsTo("2026-12-18", 80);
const walk = (start: number) => DAYS.map((_, i) => Math.round(start * (1 + 0.01 * Math.sin(i * 1.7)) * 100) / 100);

const putClose = (sql: Sql, s: string, day: string, close: number, f = 1) => sql.query("insert into closes_daily (symbol, day, close, adj_factor, source) values ($1, $2::date, $3, $4, 'yahoo-spark')", [s, day, close, f]);
async function series(sql: Sql, s: string, closes: number[], skip: string[] = []): Promise<void> {
  const rows = DAYS.map((d, i) => [d, closes[i]] as const).filter(([d]) => !skip.includes(d));
  await sql.query("insert into closes_daily (symbol, day, close, source) select $1, t.d::date, t.c, 'yahoo-spark' from unnest($2::text[], $3::float8[]) as t(d, c)", [s, rows.map((r) => r[0]), rows.map((r) => r[1])]);
}
const queue = (sql: Sql, s: string, ms = s) => sql.query("insert into marketstack_queue (symbol, ms_symbol, rank) values ($1, $2, 1)", [s, ms]);
const eod = (sql: Sql, s: string, day: string, c: number) => sql.query("insert into marketstack_eod (symbol, day, close) values ($1, $2::date, $3)", [s, day, c]);
const scan = (sql: Sql, s: string, day: string, c: number, r1: number) => sql.query("insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ($1, $2::date, $3, $4, 0, 0, null, false, false, false, false)", [s, day, c, r1]);

/** Three full stocks, so a day more than two stocks have is a session. */
async function market(sql: Sql): Promise<void> {
  for (const [i, s] of ["AAA", "BBB", "CCC"].entries()) await series(sql, s, walk(40 + i * 10));
}

test("gaps: AHCO's missing 2026-12-07 is written once from Marketstack's bar; a dry run writes nothing and a stored row is never changed", async () => {
  const sql = await migratedDb();
  await market(sql);
  const closes = walk(7.7);
  await series(sql, "AHCO", closes, ["2026-12-07"]);
  await queue(sql, "AHCO");
  for (const [d, c] of DAYS.map((d, i) => [d, closes[i]] as const).filter(([d]) => d >= "2026-12-07" && d <= "2026-12-11")) await eod(sql, "AHCO", d, c);
  const dry = await fillGaps(sql, { apply: false, now, minStocks: 2 });
  assert.deepEqual([dry.stocks, dry.gaps, dry.filled, dry.written], [1, 1, 1, 0]);
  assert.equal((await sql.query("select 1 from closes_daily where symbol = 'AHCO' and day = '2026-12-07'")).length, 0);
  assert.equal((await fillGaps(sql, { apply: true, now, minStocks: 2 })).written, 1);
  const [row] = await sql.query<{ close: number; source: string }>("select close, source from closes_daily where symbol = 'AHCO' and day = '2026-12-07'");
  assert.deepEqual([row.close, row.source], [closes[DAYS.indexOf("2026-12-07")], "marketstack-gap"]);
  assert.deepEqual([(await fillGaps(sql, { apply: true, now, minStocks: 2 })).gaps], [0], "a second run finds nothing");
});

test("remeasure: a day return spanning a missing session is rewritten, its old figures kept, and a second run changes nothing", async () => {
  const sql = await migratedDb();
  const c = walk(8);
  await series(sql, "AADX", c);
  const k = DAYS.indexOf("2026-12-17");
  await scan(sql, "AADX", "2026-12-17", c[k], c[k] / c[k - 2] - 1);
  const dry = await remeasureScan(sql, { apply: false, now });
  assert.deepEqual([dry.changed, dry.written], [1, 0]);
  const r = await remeasureScan(sql, { apply: true, now });
  assert.equal(r.written, 1);
  const [row] = await sql.query<{ ret1: number }>("select ret1 from screen_days where symbol = 'AADX' and day = '2026-12-17'");
  assert.ok(Math.abs(row.ret1 - (c[k] / c[k - 1] - 1)) < 1e-12);
  const kept = (await runPipeline7(sql, new URLSearchParams("read=1"), now)) as { changes: Array<{ old: { ret1: number } }> };
  assert.ok(Math.abs(kept.changes.find((x) => x.old)!.old.ret1 - (c[k] / c[k - 2] - 1)) < 1e-12, "the old figure is kept");
  assert.equal((await remeasureScan(sql, { apply: true, now })).changed, 0);
});

test("remeasure: a changed close is set beside Marketstack's bar of the same session, which decides nothing", async () => {
  const sql = await migratedDb();
  const c = walk(8);
  await series(sql, "AAPG", c);
  await queue(sql, "AAPG");
  const k = DAYS.indexOf("2026-12-17");
  await scan(sql, "AAPG", "2026-12-17", c[k] * 1.006, (c[k] * 1.006) / c[k - 1] - 1);
  await eod(sql, "AAPG", "2026-12-17", c[k]);
  const dry = await remeasureScan(sql, { apply: false, now });
  assert.deepEqual([dry.third.withBar, dry.third.newNearer, dry.third.oldNearer, dry.third.newEqual], [1, 1, 0, 1]);
  assert.deepEqual([dry.largest.length, dry.written], [1, 0]);
});

test("audit1's returns check counts sessions (failing first: it went back 20 stored rows, so AEG's missing session made right figures read wrong)", async () => {
  const { CHECKS, checkSql } = await import("./audit1/checks.ts");
  const check = CHECKS.find((k) => k.id === "f-scan-returns")!;
  const at = (text: string) => text.replaceAll("current_date", "'2026-12-19'::date");
  const run = async (sql: Sql) => (await sql.query<{ bad: number }>(at(checkSql(check))))[0].bad;
  const sql = await migratedDb();
  await market(sql);
  const c = walk(8).map((x, i) => Math.round(x * (1 + 0.012 * i) * 100) / 100);
  await series(sql, "AEG", c, ["2026-12-01"]);
  const k = DAYS.indexOf("2026-12-18");
  await scan(sql, "AEG", "2026-12-18", c[k], c[k] / c[k - 1] - 1);
  await sql.query("update screen_days set ret5 = $1, ret20 = $2 where symbol = 'AEG'", [c[k] / c[k - 5] - 1, c[k] / c[k - 20] - 1]);
  assert.equal(await run(sql), 0, "right by session");
  await sql.query("update screen_days set ret20 = ret20 + 0.01 where symbol = 'AEG'");
  assert.equal(await run(sql), 1, "a wrong figure is still found");
});

test("splits, EMBJ 4:1: the scan store gets one price_adjustments row and closes_daily's earlier rows are divided by four, once", async () => {
  const sql = await migratedDb();
  const day = "2026-11-17"; // where the stored rows fall
  const c = walk(19).map((x, i) => (DAYS[i] < day ? x * 4 : x));
  await series(sql, "EMBJ", c);
  for (const d of ["2026-11-13", "2026-11-16", "2026-11-17", "2026-11-18"]) await scan(sql, "EMBJ", d, c[DAYS.indexOf(d)], 0);
  await queue(sql, "EMBJ");
  await sql.query("insert into marketstack_splits (symbol, day, factor) values ('EMBJ', '2026-11-16', 4)");
  assert.equal((await fillSplits(sql, { apply: true, now })).confirmed, 0, "one list alone records nothing");
  await sql.query(`insert into dividend_profiles (symbol, splits) values ('EMBJ', '[{"day":"2026-11-16","ratio":4}]'::jsonb)`);
  const r = await fillSplits(sql, { apply: true, now });
  assert.deepEqual([r.scan.written, r.closes.applied], [1, 1]);
  const adj = await sql.query<{ close_adj: number; day: string }>("select day::text as day, close_adj from screen_days_adj where symbol = 'EMBJ' order by day");
  assert.ok(adj.every((x) => x.close_adj < 20), "no 76% fall in the adjusted view");
  const long = await sql.query<{ c: number }>("select close * adj_factor as c from closes_daily where symbol = 'EMBJ'");
  assert.ok(long.every((x) => x.c < 20));
  const again = await fillSplits(sql, { apply: true, now });
  assert.deepEqual([again.scan.written, again.closes.applied, again.closes.already], [0, 0, 1], "never applied twice");
});

test("the nightly pass waits for the first run by hand, and nothing is written outside the window", async () => {
  const sql = await migratedDb();
  assert.match((await nightlyRepair(sql, now)).why!, /first run by hand/);
  const late = Date.parse("2026-12-19T06:44:00Z");
  assert.deepEqual(await runPipeline7(sql, new URLSearchParams("step=all&apply=1"), () => late), { error: "writes only in minutes 00-09 and 30-39 of the hour", wrote: false });
  await runPipeline7(sql, new URLSearchParams("step=all&apply=1"), now);
  assert.equal((await nightlyRepair(sql, now)).ran, true);
  assert.match((await nightlyRepair(sql, () => late)).why!, /outside/);
});

test("page check: a planted wrong close and a move over the wrong days are found; right figures agree", async () => {
  const sql = await migratedDb();
  const good = walk(40);
  const bad = walk(60);
  await series(sql, "GOOD", good);
  await series(sql, "BADD", bad);
  const at = (c: number[], back = 0) => c[c.length - 1 - back];
  const f = (c: number[]) => ({ lastClose: at(c), ret1: at(c) / at(c, 1) - 1, ret20: at(c) / at(c, 20) - 1 });
  const rows = [{ s: "GOOD", k: "stock", f: f(good) }, { s: "BADD", k: "stock", f: { ...f(bad), lastClose: at(bad) * 1.02, ret20: at(bad) / at(bad, 20) - 1 + 0.01 } }];
  await sql.query("insert into kv (key, value, at) values ('screen-all', $1::jsonb, now())", [JSON.stringify({ day: "2026-12-18", rows })]);
  const r = await checkPages(sql, { now: NOW });
  const kind = (k: string) => r.kinds.find((x) => x.kind === k)!;
  assert.deepEqual([kind("page-close").compared, kind("page-close").apart], [2, 1]);
  assert.equal(kind("page-close").top[0].subject, "BADD (Screen everything)");
  assert.deepEqual([kind("page-move").compared, kind("page-move").apart], [4, 1]);
  assert.match(kind("page-move").top[0].subject, /BADD 20-session move/);
  assert.ok(!r.notes.some((n) => /could not be read/.test(n)), r.notes.join("; "));
  assert.ok(!r.notes.some((n) => /shows no figure/.test(n)));
  // A move left empty though both closes are stored is named, not skipped (a scan stock's moves blanked, 2026-12-21).
  await sql.query("update kv set value = $1::jsonb where key = 'screen-all'", [JSON.stringify({ day: "2026-12-18", rows: [{ s: "GOOD", k: "stock", f: { lastClose: at(good) } }] })]);
  assert.match((await checkPages(sql, { now: NOW })).notes.join("; "), /Screen everything shows no figure for 2 of 2 moves the stored closes can give \(GOOD day move, GOOD 20-session move\)/);
});

test("Screen everything and the breadth counts across a 2-for-1 split (formulas1 L3, failing first: -48% over three months): read on one share basis, with a year of history", async () => {
  const { computeHistory } = await import("./screen-all.server.ts");
  const { computeBreadth } = await import("./live-now.server.ts");
  const sql = await migratedDb();
  const days = sessionsTo("2026-12-18", 260);
  const split = days[230];
  const raw = days.map((d, i) => (100 + i * 0.1) * (d < split ? 2 : 1));
  await sql.query("insert into closes_daily (symbol, day, close, adj_factor) select 'SPLT', t.d::date, t.c, case when t.d < $3 then 0.5 else 1 end from unnest($1::text[], $2::float8[]) as t(d, c)", [days, raw, split]);
  for (let i = 225; i < 260; i++) await scan(sql, "SPLT", days[i], raw[i], 0.001);
  const f = (await computeHistory(sql, NOW)).rows.SPLT;
  const close = 100 + 259 * 0.1;
  assert.ok(Math.abs(f.ret63! - (close / (100 + 196 * 0.1) - 1)) < 1e-9, `3-month change ${f.ret63}`);
  assert.ok(Math.abs(f.off52!) < 1e-9, "at its one-year high");
  assert.equal(f.rsi14, 100);
  const b = (await computeBreadth(sql))!;
  assert.deepEqual([b.highWindow, b.counted52, b.highs, b.lows, b.above50], ["252", 1, 1, 0, 1]);
  // Without the long store, the scan's rows are read through the recorded split.
  await sql.query("delete from closes_daily");
  await sql.query("insert into price_adjustments (symbol, effective, factor) values ('SPLT', $1::date, 0.5)", [split]);
  assert.equal((await computeHistory(sql, NOW)).rows.SPLT.rsi14, 100, "no fall across the split");
});

test("Screener rows (amendment pipeline7-screener-newest-read): the close and the day move come from the store's newest read of the session; a history on another basis shows the day move only", async () => {
  const { buildScreenerRows, writePacks } = await import("./screener-every.server.ts");
  const sql = await migratedDb();
  const at = Date.parse("2026-12-19T15:00:00Z");
  const c = walk(11.4);
  const prev = c[c.length - 2];
  await sql.query("insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source) values ('ORPEF', 'ORPEF', 'Orpea', 'PINX', 'otc', 'ORPEF', 14.22, $1, '2026-12-18', 'yahoo-wide'), ('SPLT', 'SPLT', 'Split Co', 'PINX', 'otc', 'SPLT', 5.8, 5.7, '2026-12-18', 'yahoo-wide')", [prev]);
  const pack = { d: DAYS, c, v: DAYS.map(() => 1000) };
  await writePacks(sql, ["ORPEF", "SPLT"].map((symbol) => ({ symbol, pack, longRead: "2026-12-18", reseed: false })));
  await buildScreenerRows(sql, { until: at + 100_000, deps: { now: () => at, markets: [], small: [], directory: [], gate: { shown: true, every: null } } });
  const rows = Object.fromEntries((await sql.query<{ symbol: string; close: number; ret1: number; ret20: number | null; verdict: number | null; why: string | null }>("select symbol, close, ret1, ret20, verdict, why from screener_rows")).map((r) => [r.symbol, r]));
  assert.equal(rows.ORPEF.close, 14.22);
  assert.ok(Math.abs(rows.ORPEF.ret1 - (14.22 / prev - 1)) < 1e-5);
  assert.equal(rows.SPLT.close, 5.8);
  assert.ok(Math.abs(rows.SPLT.ret1 - (5.8 / 5.7 - 1)) < 1e-5);
  assert.deepEqual([rows.SPLT.ret20, rows.SPLT.verdict], [null, null]);
  assert.match(rows.SPLT.why!, /another share basis/);
});

test("the swing drawer's closes: on today's share basis and from the long store, not only the scan's few sessions", async () => {
  const { readSwingFor } = await import("./swing.server.ts");
  const sql = await migratedDb();
  const c = walk(30);
  await series(sql, "SWNG", c);
  await sql.query("update closes_daily set close = close * 2, adj_factor = 0.5 where symbol = 'SWNG' and day < '2026-12-10'");
  await scan(sql, "SWNG", "2026-12-18", c[79], 0);
  const r = await readSwingFor(sql, "SWNG");
  assert.equal(r.days.length, 80);
  assert.ok(r.closes.every((x, i) => Math.abs(x - c[i]) < 1e-9));
});

test("foreign-days: a close that equals only Marketstack's next bar is counted as dated a day early", async () => {
  const sql = await migratedDb();
  await sql.query("insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source) values ('7203.T', '7203.XTKS', 'Toyota', 'XTKS', 'foreign', '7203.T', 11, 10, current_date - 4, 'yahoo-wide')");
  await sql.query("insert into marketstack_eod (symbol, day, close) values ('7203.XTKS', current_date - 4, 10), ('7203.XTKS', current_date - 3, 11)");
  const r = (await runPipeline7(sql, new URLSearchParams("step=foreign-days"), now)) as { rows: Array<Record<string, unknown>> };
  assert.deepEqual([r.rows[0].suffix, r.rows[0].compared, r.rows[0].same_day, r.rows[0].only_a_later_day], ["T", 1, 0, 1]);
});
