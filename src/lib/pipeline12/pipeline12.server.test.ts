// pipeline12 on an in-memory database: the prev-close repair keeps what it replaced, the put-back route reverses a
// named repair (a dry run writes nothing; a second run finds nothing), and the spike census lists MECPF's bar.
// nowMs fixed inside the database window; no clock read.
//   node --experimental-strip-types --test src/lib/pipeline12/pipeline12.server.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { previousSession } from "../nyse-calendar.ts";

aliasImports({ "@/lib/db": DB_STUB });
const { runPipeline7 } = await import("../pipeline7/run.server.ts");
const { writePacks } = await import("../screener-every.server.ts");
const { LOG_KEY } = await import("./prev-undo.ts");

const NOW = Date.parse("2026-12-22T14:33:00Z");
const now = () => NOW;
const sessionsTo = (last: string, n: number): string[] => {
  const out = [last];
  while (out.length < n) out.unshift(previousSession(out[0]));
  return out;
};
const uni = (sql: Sql, s: string, price: number, prev: number, day: string, note: string | null = null) =>
  sql.query("insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, prev_note, price_day, price_source) values ($1, $1, $1, 'PINX', 'otc', $1, $2, $3, $4, $5::date, 'yahoo-wide')", [s, price, prev, note, day]);
const row = async (sql: Sql, s: string) => (await sql.query<{ prev: number; note: string | null }>("select prev_close as prev, prev_note as note from universe_names where symbol = $1", [s]))[0];

test("MECPF: the dry run prints 0.154 -> 0.007 and writes nothing; apply puts it back; a second run finds nothing", async () => {
  const sql = await migratedDb();
  await uni(sql, "MECPF", 0.005, 0.154, "2026-12-18", "universe_bars:2026-12-17");
  const dry = (await runPipeline7(sql, new URLSearchParams("step=prev-undo&s=MECPF"), now)) as { lines: string[]; wrote: number };
  assert.match(dry.lines[0], /^MECPF 0\.154 -> 0\.007 /);
  assert.equal(dry.wrote, 0);
  assert.equal((await row(sql, "MECPF")).prev, 0.154);
  const r = (await runPipeline7(sql, new URLSearchParams("step=prev-undo&s=MECPF&apply=1"), now)) as { wrote: number };
  assert.equal(r.wrote, 1);
  assert.deepEqual(await row(sql, "MECPF"), { prev: 0.007, note: null });
  const again = (await runPipeline7(sql, new URLSearchParams("step=prev-undo&s=MECPF"), now)) as { lines: string[]; skipped: Array<{ why: string }> };
  assert.equal(again.lines.length, 0);
  assert.match(again.skipped[0].why, /already put back/);
  const none = (await runPipeline7(sql, new URLSearchParams("step=prev-undo"), now)) as { error?: string };
  assert.match(none.error ?? "", /name the stocks/);
});

test("the prev-close repair keeps what it replaced (failing first: only the new value and its store were kept), and the put-back reads it", async () => {
  const sql = await migratedDb();
  const days = sessionsTo("2026-12-21", 12);
  // closes_daily: 2026-12-18 closed 20.00, 2026-12-10 closed 19.50; the row's previous close 19.50 spans sessions.
  const closes = days.map((d) => (d === "2026-12-18" ? 20 : d === "2026-12-10" ? 19.5 : 19 + days.indexOf(d) * 0.01));
  await sql.query("insert into closes_daily (symbol, day, close, source) select 'ZZZ', t.d::date, t.c, 'yahoo-spark' from unnest($1::text[], $2::float8[]) as t(d, c)", [days, closes]);
  await uni(sql, "ZZZ", 20.4, 19.5, "2026-12-21", "kept-before");
  const r = (await runPipeline7(sql, new URLSearchParams("step=prev-close&apply=1"), now)) as { wrote: { everyStock: number }; logged: number };
  assert.equal(r.wrote.everyStock, 1);
  assert.equal(r.logged, 1);
  const [kv] = await sql.query<{ value: { entries: Array<{ symbol: string; was: number; wasNote: string | null; now: number }> } }>("select value from kv where key = $1", [LOG_KEY]);
  assert.deepEqual(kv.value.entries.map((e) => [e.symbol, e.was, e.now, e.wasNote]), [["ZZZ", 19.5, 20, "kept-before"]]);
  const back = (await runPipeline7(sql, new URLSearchParams("step=prev-undo&s=ZZZ&apply=1"), now)) as { lines: string[]; wrote: number };
  assert.match(back.lines[0], /^ZZZ 20 -> 19\.5 .*read from log/);
  assert.deepEqual(await row(sql, "ZZZ"), { prev: 19.5, note: "kept-before" });
});

test("bar-spikes lists a pack close more than 3x from both neighbours and says the long store holds a close near them", async () => {
  const sql = await migratedDb();
  const d = sessionsTo("2026-12-18", 8);
  const c = [0.007, 0.007, 0.006, 0.007, 0.007, 0.007, 0.154, 0.005];
  await writePacks(sql, [{ symbol: "MECPF", pack: { d, c, v: d.map(() => 1000) }, longRead: null, reseed: false }, { symbol: "FLAT", pack: { d, c: d.map(() => 5), v: d.map(() => 1000) }, longRead: null, reseed: false }]);
  await sql.query("insert into closes_daily (symbol, day, close, source) values ('MECPF', '2026-12-17', 0.006, 'yahoo-spark')");
  await uni(sql, "FLAT", 0.5, 5, d[7]);
  const r = (await runPipeline7(sql, new URLSearchParams("step=bar-spikes&s=MECPF"), now)) as { packs: number; spikes: number; rows: Array<{ symbol: string; day: string; close: number; verdict: string; subCent: boolean }>; shown: Record<string, unknown> };
  assert.equal(r.packs, 2);
  assert.equal(r.spikes, 1);
  assert.deepEqual([r.rows[0].symbol, r.rows[0].day, r.rows[0].close, r.rows[0].verdict], ["MECPF", "2026-12-17", 0.154, "bad bar"]);
  assert.ok(Array.isArray(r.shown.MECPF));
  const rv = (r as unknown as { rowVsPack: { count: number; rows: Array<{ symbol: string; times: number }> } }).rowVsPack;
  assert.deepEqual(rv.rows.map((x) => [x.symbol, x.times]), [["FLAT", 10]], "the row's 0.5 against the pack's 5 on the same day");
});

test("step=basis sees a split inside its window (failing first: one ratio over the whole window, so 0 stocks) and says what it compared", async () => {
  const sql = await migratedDb();
  const d = sessionsTo("2026-12-18", 30);
  const split = d[15];
  // A 1-for-6 on d[15]: closes_daily keeps as-traded closes times adj_factor 6 before it; Marketstack is as traded.
  for (const [i, day] of d.entries()) {
    const before = i < 15;
    await sql.query("insert into closes_daily (symbol, day, close, adj_factor, source) values ('MINX', $1::date, $2, $3, 'yahoo-spark'), ('FLAT', $1::date, 10, 1, 'yahoo-spark')", [day, before ? 2.33 : 14, before ? 6 : 1]);
    await sql.query("insert into marketstack_eod (symbol, day, close, volume) values ('MINX', $1::date, $2, 1000), ('FLAT', $1::date, 10, 1000)", [day, before ? 2.33 : 14]);
  }
  await sql.query("insert into marketstack_queue (symbol, ms_symbol, rank) values ('MINX', 'MINX', 1), ('FLAT', 'FLAT', 2)");
  await sql.query("insert into price_adjustments (symbol, effective, factor, kind) values ('MINX', $1::date, 6, 'split')", [split]);
  const r = (await runPipeline7(sql, new URLSearchParams("step=basis"), () => Date.parse("2026-12-19T06:44:00Z"))) as Record<string, { compared?: { stocks: number; sessions: number }; nothing?: string; rows?: Array<{ symbol: string; ratio: number; sessions: number; to: string }> }> & { recordedSplits: { seen: Array<{ symbol: string; by: string[] }>; unseen: unknown[] } };
  const ms = r["Marketstack as traded / long store on today's basis"];
  assert.deepEqual(ms.compared, { stocks: 2, sessions: 60, first: d[0], last: d[29] });
  assert.deepEqual(ms.rows!.map((x) => [x.symbol, x.ratio, x.sessions, x.to]), [["MINX", 0.16667, 15, d[14]]]);
  assert.deepEqual(r.recordedSplits.seen.map((s) => [s.symbol, s.by]), [["MINX", ["m/c"]]]);
  assert.equal(r.recordedSplits.unseen.length, 0);
  const scan = r["scan rows as read (screen_days_adj) / long store on today's basis (closes_daily x adj_factor)"];
  assert.equal(scan.compared!.sessions, 0);
  assert.match(scan.nothing ?? "", /no stock-session is held by both stores/);
});

test("step=share-changes lists a spin-off ratio across a kept share count, and leaves a real split out", async () => {
  const sql = await migratedDb();
  await sql.query("insert into marketstack_splits (symbol, day, factor) values ('CMCSA', '2026-01-05', 1.067), ('APH', '2026-09-03', 2)");
  await sql.query("insert into kv (key, value, at) values ('sec-fundamentals:CMCSA', $1::jsonb, now())", [JSON.stringify({ data: { shares: { value: 3.7e9, asOf: "2025-10-20" }, filed: "2025-10-30" } })]);
  const r = (await runPipeline7(sql, new URLSearchParams("step=share-changes"), now)) as { stocks: number; marketValueWithheld: string[]; peWithheld: string[]; rows: Array<{ symbol: string; countAsOf: string }> };
  assert.equal(r.stocks, 1);
  assert.deepEqual(r.marketValueWithheld, ["CMCSA"]);
  assert.deepEqual(r.peWithheld, ["CMCSA"]);
  assert.equal(r.rows[0].countAsOf, "2025-10-20");
});
