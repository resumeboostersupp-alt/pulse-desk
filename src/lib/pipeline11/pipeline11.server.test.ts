// pipeline11 on an in-memory database: the new dry-run steps write nothing without apply, the repair lists every large
// move it holds back, and a repair that writes forgets the kept copies in one place. nowMs fixed; no clock read.
//   node --experimental-strip-types --test src/lib/pipeline11/pipeline11.server.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { previousSession } from "../nyse-calendar.ts";

aliasImports({ "@/lib/db": DB_STUB });
const { runPipeline7 } = await import("../pipeline7/run.server.ts");
const { remeasureScan, fillGaps } = await import("../pipeline7/scan-repair.server.ts");
const { KEPT_COPIES, forgetKeptCopies } = await import("./kept-copies.server.ts");
const { BB_VIEW_KEY } = await import("../bb-squeeze.ts");
const { CLOSES_VIEW_KEY } = await import("../explosive-closes.ts");
const { BREADTH_KEY } = await import("../live-now.server.ts");

const NOW = Date.parse("2026-12-19T06:33:00Z");
const now = () => NOW;
const sessionsTo = (last: string, n: number): string[] => {
  const out = [last];
  while (out.length < n) out.unshift(previousSession(out[0]));
  return out;
};
const DAYS = sessionsTo("2026-12-18", 80);
const walk = (start: number) => DAYS.map((_, i) => Math.round(start * (1 + 0.01 * Math.sin(i * 1.7)) * 100) / 100);
async function series(sql: Sql, s: string, closes: number[], skip: string[] = []): Promise<void> {
  const rows = DAYS.map((d, i) => [d, closes[i]] as const).filter(([d]) => !skip.includes(d));
  await sql.query("insert into closes_daily (symbol, day, close, source) select $1, t.d::date, t.c, 'yahoo-spark' from unnest($2::text[], $3::float8[]) as t(d, c)", [s, rows.map((r) => r[0]), rows.map((r) => r[1])]);
}
const queue = (sql: Sql, s: string) => sql.query("insert into marketstack_queue (symbol, ms_symbol, rank) values ($1, $1, 1)", [s]);
const eod = (sql: Sql, s: string, day: string, c: number, v: number | null = 1000) => sql.query("insert into marketstack_eod (symbol, day, close, volume) values ($1, $2::date, $3, $4)", [s, day, c, v]);
const scan = (sql: Sql, s: string, day: string, c: number) => sql.query("insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ($1, $2::date, $3, 0, 0, 0, null, false, false, false, false)", [s, day, c]);
async function market(sql: Sql): Promise<void> {
  for (const [i, s] of ["AAA", "BBB", "CCC"].entries()) await series(sql, s, walk(40 + i * 10));
}

test("the kept copies are the builders' own keys", () => {
  assert.deepEqual(KEPT_COPIES.map((k) => k.key).sort(), ["bb-squeeze", "explosive-closes-view", "live-now-breadth", "screen-all-history"].sort());
  for (const k of [BB_VIEW_KEY, CLOSES_VIEW_KEY, BREADTH_KEY]) assert.ok(KEPT_COPIES.some((x) => x.key === k), k);
});

test("a repair that writes forgets every kept copy (failing first: only Screen everything's history was forgotten); a dry run forgets nothing", async () => {
  const sql = await migratedDb();
  await market(sql);
  const a = walk(40);
  for (const d of ["2026-12-16", "2026-12-17"]) await scan(sql, "AAA", d, a[DAYS.indexOf(d)]); // ret1 stored as 0: wrong
  const put = (k: string) => sql.query("insert into kv (key, value, at) values ($1, '{}'::jsonb, now())", [k]);
  for (const k of [...KEPT_COPIES.map((x) => x.key), "swing-today"]) await put(k);
  await runPipeline7(sql, new URLSearchParams("step=remeasure"), now);
  assert.equal((await sql.query("select key from kv where key = any($1::text[])", [KEPT_COPIES.map((x) => x.key)])).length, 4, "a dry run keeps them");
  const r = (await runPipeline7(sql, new URLSearchParams("step=remeasure&apply=1"), now)) as { remeasure: { written: number }; forgotten?: string[] };
  assert.equal(r.remeasure.written, 2);
  assert.deepEqual([...(r.forgotten ?? [])].sort(), KEPT_COPIES.map((x) => x.key).sort());
  assert.equal((await sql.query("select key from kv where key = 'swing-today'")).length, 1, "a view beside a forward record is not dropped");
  const again = (await runPipeline7(sql, new URLSearchParams("step=remeasure&apply=1"), now)) as { forgotten?: string[] };
  assert.equal(again.forgotten, undefined, "nothing written: nothing forgotten");
  assert.ok(forgetKeptCopies);
});

test("fillGaps: a session filled on a day Marketstack shows no trade is stored with volume 0; step=carried marks older fills (dry run first)", async () => {
  const sql = await migratedDb();
  await market(sql);
  await series(sql, "CCZ", DAYS.map(() => 64), ["2026-12-08"]);
  await queue(sql, "CCZ");
  for (const d of DAYS.filter((x) => x >= "2026-12-01" && x <= "2026-12-14")) await eod(sql, "CCZ", d, 64, d >= "2026-12-07" && d <= "2026-12-10" ? 0 : 500);
  const g = await fillGaps(sql, { apply: true, now, minStocks: 2 });
  assert.equal(g.noTrade, 1);
  const [row] = await sql.query<{ volume: number | null; source: string }>("select volume, source from closes_daily where symbol = 'CCZ' and day = '2026-12-08'");
  assert.deepEqual([row.volume, row.source], [0, "marketstack-gap"]);
  // An older fill written with volume null: the dry run lists it, apply marks it, a second run marks nothing.
  await sql.query("update closes_daily set volume = null where symbol = 'CCZ' and day = '2026-12-08'");
  const dry = (await runPipeline7(sql, new URLSearchParams("step=carried"), now)) as { noTrade: number; marked: number };
  assert.deepEqual([dry.noTrade, dry.marked], [1, 0]);
  const wet = (await runPipeline7(sql, new URLSearchParams("step=carried&apply=1"), now)) as { marked: number };
  assert.equal(wet.marked, 1);
  assert.equal(((await runPipeline7(sql, new URLSearchParams("step=carried&apply=1"), now)) as { marked: number }).marked, 0);
});

test("remeasureScan lists every large move it holds rows back for, with Marketstack's closes and a verdict (failing first: a count only)", async () => {
  const sql = await migratedDb();
  await market(sql);
  const c = walk(20).map((x, i) => (DAYS[i] < "2026-12-01" ? Math.round(x * 2.2 * 100) / 100 : x));
  await series(sql, "JUMP", c);
  await queue(sql, "JUMP");
  const k = DAYS.indexOf("2026-12-01");
  await eod(sql, "JUMP", DAYS[k - 1], c[k - 1]);
  await eod(sql, "JUMP", DAYS[k], c[k]);
  for (const d of ["2026-12-10", "2026-12-11"]) await scan(sql, "JUMP", d, c[DAYS.indexOf(d)]);
  const r = await remeasureScan(sql, { apply: false, now });
  const j = r.steps.filter((s) => s.symbol === "JUMP");
  assert.equal(j.length, 1);
  assert.equal(j[0].verdict, "real");
  assert.equal(j[0].day, "2026-12-01");
  assert.deepEqual([j[0].rowsHeld, j[0].rowsStillHeld], [2, 0]);
  assert.equal(r.written, 0, "a dry run");
  // A listed split near the move: held back and named.
  await sql.query("insert into marketstack_splits (symbol, day, factor) values ('JUMP', '2026-12-01', 0.455)");
  const r2 = await remeasureScan(sql, { apply: false, now });
  assert.equal(r2.steps.find((s) => s.symbol === "JUMP")!.verdict, "split listed");
});

test("step=basis reads every pair of stores and writes nothing", async () => {
  const sql = await migratedDb();
  await market(sql);
  const r = (await runPipeline7(sql, new URLSearchParams("step=basis"), () => Date.parse("2026-12-19T06:44:00Z"))) as Record<string, unknown>;
  assert.equal(r.step, "basis");
  for (const [k, v] of Object.entries(r)) if (k !== "step" && k !== "days") assert.ok(!(v as { error?: string }).error, `${k}: ${(v as { error?: string }).error}`);
});

test("reconcile, index-day-change on 2026-12-21 (failing first: compared 0 and the run read as every copy agreeing): a kind that compares nothing says why", async () => {
  const { reconcileKind, reconcileSentence } = await import("../reconcile/reconcile.ts");
  const { indexChangesRead, mergeBoards } = await import("../reconcile/reconcile.server.ts");
  const empty = reconcileKind("index-day-change", []);
  assert.equal(empty.compared, 0);
  assert.ok(empty.nothing);
  const at = "2026-12-22T13:01:16.894Z";
  const close = reconcileKind("close", [{ subject: "KO", day: "2026-12-21", copies: [{ where: "a", value: 70 }, { where: "b", value: 70 }] }]);
  assert.equal(close.nothing, undefined);
  const line = reconcileSentence({ at, day: "2026-12-21", kinds: [close, empty], notes: [] });
  assert.match(line, /Compared nothing: an index's day change/);
  assert.doesNotMatch(reconcileSentence({ at, day: "2026-12-21", kinds: [close], notes: [] }), /Compared nothing/);
  // The board's index rows: the newest per-kind copy holds them when the whole-board copy is old.
  const old = { at: Date.parse("2026-12-19T15:00:00Z"), rows: [{ id: "^HSI", change: 0.004, asOf: Date.parse("2026-12-19T08:09:00Z") }] };
  const futures = { at: Date.parse("2026-12-22T11:04:00Z"), rows: [{ id: "^HSI", change: 0.006 }] };
  const equity = { at: Date.parse("2026-12-22T11:05:00Z"), rows: [{ id: "KO", change: 0.01, asOf: Date.parse("2026-12-19T21:00:00Z") }] };
  const board = mergeBoards([old, futures, equity, null])!;
  assert.equal(board.at, equity.at);
  const hsi = board.rows.find((r) => r.id === "^HSI")!;
  assert.deepEqual([hsi.change, hsi.asOf], [0.006, futures.at], "the newer copy's row, with its copy's read time");
  const ah = { backdrop: [{ id: "^HSI", move: 0.0061, lastAt: Date.parse("2026-12-22T10:30:00Z"), basis: "day change" }] };
  assert.equal(indexChangesRead(board, ah).subjects.length, 1);
  // Old copy only: blind, and it says which side and how far apart.
  const blind = indexChangesRead(mergeBoards([old]), ah);
  assert.equal(blind.subjects.length, 0);
  assert.match(blind.nothing!, /never met.*\^HSI: board 2026-12-19 08:09 UTC, backdrop 2026-12-22 10:30 UTC/);
  assert.match(indexChangesRead(null, ah).nothing!, /no board copy stored/);
  assert.match(indexChangesRead(board, null).nothing!, /no overnight backdrop/);
});
