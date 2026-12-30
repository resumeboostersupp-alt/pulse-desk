// sig24: a session missing from the stored long price history is seen, named, and filled only from a stored close.
import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync, gunzipSync } from "node:zlib";
import { migratedDb } from "../test-pglite.ts";
import { exportPart, EXPORT_VERSION, FILLED_VERSION } from "../catalysts5/export.server.ts";
import { DATASETS } from "../data-status/registry.ts";
import { BAD_SESSIONS, holesOf, ownRows, planFills, planWrong, traded, withFills, type RawPack } from "./history-fills.ts";
import type { Bar } from "../marketstack.ts";
import { checkFills, fillHistory, noteGaps, setFills, undoFills } from "./history-fills.server.ts";

const DAYS = ["2026-06-03", "2026-06-04", "2026-06-05", "2026-06-08", "2026-06-09", "2026-06-10", "2026-06-11", "2026-06-12"];
const LOST = ["2026-06-09", "2026-06-10"];
/** A pack without the lost sessions; a 2-for-1 split on 2026-06-12, so its earlier closes are twice today's. */
const pack = (over: Partial<RawPack> = {}): RawPack => {
  const d = DAYS.filter((x) => !LOST.includes(x));
  return { d, c: d.map((x) => (x < "2026-06-12" ? 200 + 2 * DAYS.indexOf(x) : 107)), vol: d.map(() => 1000), sf: d.map((x) => (x === "2026-06-12" ? 2 : 1)), ...over };
};
const today = (skip: string[] = []) => new Map(DAYS.filter((d) => !skip.includes(d)).map((d) => [d, 100 + DAYS.indexOf(d)]));

test("the sessions counted as missing are days the exchange traded, and closures the calendar cannot know are not holes", () => {
  for (const d of BAD_SESSIONS) assert.ok(traded(d), d);
  assert.deepEqual(holesOf(pack().d).map((h) => h.day), LOST);
  assert.deepEqual(holesOf(["2025-01-08", "2025-01-10"]), [], "2025-01-09 was a day of mourning");
  assert.deepEqual(holesOf(["2012-10-26", "2012-10-31"]), [], "the storm of 2012");
  assert.deepEqual(holesOf(["2026-06-03", "2026-06-18"]), [], "a long run is a halt, not a hole");
  assert.equal(holesOf(["2026-05-22", "2026-06-09"]).length, 10, "a stretch 1,724 listings lack from the same day to the same day is a hole");
  assert.equal(planFills({ d: ["2026-05-22", "2026-06-09"], c: [10, 11], vol: [1, 1], sf: [1, 1] }, { closes_daily: { closes: new Map([["2026-05-22", 10], ["2026-05-27", 10.5], ["2026-06-09", 11]]) } }, new Set()).fills.length, 1, "filled only on the day another store holds");
  assert.deepEqual(holesOf(["2025-12-24", "2025-12-25", "2025-12-26"]), [], "a row on a closed day neither fills nor makes a hole");
});

test("a fill is the stored close in the pack's own terms, with its store; nothing is worked out", () => {
  const p = pack(), was = structuredClone(p);
  const r = planFills(p, { closes_daily: { closes: today() } });
  assert.deepEqual(r.fills, [{ day: "2026-06-09", close: 208, volume: null, splitFactor: 1, source: "closes_daily" }, { day: "2026-06-10", close: 210, volume: null, splitFactor: 1, source: "closes_daily" }]);
  const f = withFills(p, r.fills);
  assert.deepEqual(f.pack.d, DAYS);
  assert.deepEqual(p, was, "the pack given is not changed");
  assert.deepEqual(f.pack.c.filter((_, i) => !LOST.includes(f.pack.d[i])), was.c);
  assert.deepEqual(withFills(f.pack, r.fills).added, [], "a day already held is never touched");
  // One store lacks a day: the next one is asked, with its volume on the pack's shares.
  const two = planFills(p, { closes_daily: { closes: today(["2026-06-09"]) }, universe_bars: { closes: today(), volumes: new Map([["2026-06-09", 500]]) } });
  assert.deepEqual(two.fills.map((x) => [x.day, x.source, x.volume]), [["2026-06-09", "universe_bars", 250], ["2026-06-10", "closes_daily", null]]);
});

test("no fill when no store holds the session, or when its closes on either side disagree", () => {
  assert.deepEqual(planFills(pack(), {}).left.map((x) => x.why), ["not held", "not held"]);
  assert.deepEqual(planFills(pack(), { closes_daily: { closes: today(LOST) } }).fills, []);
  for (const side of ["2026-06-08", "2026-06-11"]) {
    const off = today().set(side, 150);
    const r = planFills(pack(), { universe_bars: { closes: off } });
    assert.deepEqual([r.fills.length, r.left.map((x) => x.why)], [0, ["sides disagree", "sides disagree"]], side);
  }
  assert.deepEqual(planFills(pack(), { closes_daily: { closes: today() } }, new Set(["2026-06-10"])).fills.map((x) => x.day), ["2026-06-10"]);
});

type Db = Parameters<typeof fillHistory>[0];
async function store(names: readonly string[]): Promise<Db> {
  const sql = (await migratedDb()) as Db;
  for (const s of names) {
    const p = pack();
    const body = gzipSync(JSON.stringify({ v: 1, symbol: s, ...p })).toString("base64");
    await sql`insert into marketstack_bars (symbol, first_day, last_day, n, body) values (${s}, ${p.d[0]}::date, ${p.d.at(-1)!}::date, ${p.d.length}, decode(${body}, 'base64'))`;
  }
  return sql;
}
const daily = async (sql: Db, symbol: string) => {
  for (const [d, c] of today()) await sql`insert into closes_daily (symbol, day, close, adj_factor, source) values (${symbol}, ${d}::date, ${c}, 1, 'yahoo-spark')`;
};
const part = async (sql: Db) => JSON.parse(gunzipSync((await exportPart(sql, 0)) as Buffer).toString("utf8")) as { v: number; symbols: Array<{ s: string; d: number[]; c: number[]; fl?: Array<[number, string]> }> };

test("dry stores nothing; a run adds rows the export reads only once switched on; undo and off put it all back", async () => {
  const sql = await store(["AAA", "BRK.B", "ZZZ"]);
  await daily(sql, "BRK-B");
  const before = await part(sql);
  const dry = await fillHistory(sql, { run: null, until: Date.now() + 60_000 });
  assert.deepEqual([dry.dry, dry.listings, dry.holes, dry.filled, dry.left, dry.leftListings, dry.stored, dry.next], [true, 3, 6, { closes_daily: 2 }, { "not held": 4 }, { 2026: 2 }, 0, null]);
  assert.equal((await sql`select 1 as x from history_fills`).length + (await sql`select 1 as x from history_gaps`).length, 0);

  assert.equal((await fillHistory(sql, { run: "try-1", until: Date.now() + 60_000 })).stored, 2);
  assert.equal((await fillHistory(sql, { run: "try-2", until: Date.now() + 60_000 })).stored, 0, "a stored fill is not written again");
  assert.deepEqual(await part(sql), before, "off: the export is as it was");
  assert.equal(before.v, EXPORT_VERSION);

  await setFills(sql, true);
  const on = await part(sql);
  const brk = on.symbols.find((x) => x.s === "BRK.B")!;
  assert.equal(on.v, FILLED_VERSION);
  assert.deepEqual([brk.c, brk.fl!.map((x) => x[1])], [[...today().values()], ["closes_daily", "closes_daily"]]);
  assert.deepEqual(on.symbols.filter((x) => x.s !== "BRK.B"), before.symbols.filter((x) => x.s !== "BRK.B"));
  const c = (await checkFills(sql)) as { on: boolean; stillMissing: Array<{ day: string; n: number }> };
  assert.deepEqual([c.on, c.stillMissing.map((x) => [x.day, Number(x.n)])], [true, LOST.map((d) => [d, 2])]);

  assert.equal((await undoFills(sql, "try-1")).removed, 2);
  await setFills(sql, false);
  assert.deepEqual(await part(sql), before);
});

test("a slice stops at its time and says where to go on", async () => {
  const sql = await store(Array.from({ length: 45 }, (_, i) => `N${String(i).padStart(2, "0")}`));
  const a = await fillHistory(sql, { run: null, until: 0 });
  assert.deepEqual([a.listings, a.next], [40, "N39"]);
  const b = await fillHistory(sql, { run: null, after: a.next!, until: Date.now() + 60_000 });
  assert.deepEqual([b.listings, b.next], [5, null]);
});

test("the health page names a session that many stored histories lack, and says nothing of one only a few lack", async () => {
  const sql = (await migratedDb()) as Db;
  const rules = DATASETS.find((d) => d.id === "history-gaps")!.validity!;
  const read = async (id: string) => { const [r] = await sql.query<{ bad: number; which: string | null }>(rules.find((v) => v.id === id)!.sql, []); return [Number(r.bad), r.which]; };
  for (let i = 0; i < 210; i++) await noteGaps(sql, `S${i}`, i < 5 ? pack().d : i === 5 ? DAYS.filter((d) => d !== "2026-06-05") : DAYS);
  assert.deepEqual(await read("session-missing"), [2, "2026-06-09 (5 listings), 2026-06-10 (5 listings)"]);
  // The daily rows: 210 of the most traded, 30 of them without the middle one of the last sessions.
  await sql.query("insert into marketstack_queue (symbol, ms_symbol, scope, rank) select 'S' || i, 'S' || i, 'us', i + 1 from generate_series(0, 239) i", []);
  assert.deepEqual(await read("daily-session-missing"), [0, null]);
  await sql.query("insert into marketstack_eod (symbol, day, close) select 'S' || i, current_date - k, 10 from generate_series(0, 239) i, generate_series(1, 3) k where not (k = 2 and i < 30)", []);
  const [bad, which] = await read("daily-session-missing");
  assert.equal(bad, 1);
  assert.match(String(which), /^\d{4}-\d{2}-\d{2} \(30 listings\)$/);
});

test("the studies' re-read fills a copy of the export row, on the same shares, and leaves the row given alone", async () => {
  const { fillRow, chartOf } = await import("../../../scripts/sig24-fill-parts.mjs" as string);
  const n = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
  const kept = DAYS.filter((d) => !LOST.includes(d));
  const row = { s: "AAA", src: "ms", d: kept.map(n), c: kept.map((d) => today().get(d)!), v: kept.map(() => 10), sf: kept.map((d) => (d === "2026-06-12" ? 2 : 1)), ev: [[1, "x"]] };
  const was = structuredClone(row);
  const chart = chartOf({ chart: { result: [{ meta: { gmtoffset: -14400 }, timestamp: DAYS.map((d) => (Date.parse(`${d}T13:30:00Z`)) / 1000), indicators: { quote: [{ close: [...today().values()], volume: DAYS.map(() => 7) }] } }] } });
  const r = fillRow(row, chart);
  assert.deepEqual([r.added, r.row.d, r.row.c, r.row.v[4], r.row.sf.at(-1), r.row.ev], [2, DAYS.map(n), [...today().values()], 7, 2, row.ev]);
  assert.deepEqual(row, was);
  assert.equal(fillRow(row, null).left, 2);
});

/** The same pack with another listing's price on two days, as RTX had from 2026-02-25. */
const mixed = (): RawPack => { const d = [...DAYS]; return { d, c: d.map((x) => (x === "2026-06-05" || x === "2026-06-09" ? 171 : x < "2026-06-12" ? 200 + 2 * DAYS.indexOf(x) : 107)), vol: d.map((x) => (x === "2026-06-05" || x === "2026-06-09" ? 120 : 1000)), sf: d.map((x) => (x === "2026-06-12" ? 2 : 1)) }; };

test("another listing's price is replaced by the site's own close for that day, the old one kept beside it", () => {
  const p = mixed(), was = structuredClone(p);
  const r = planWrong(p, { closes_daily: { closes: today() } });
  assert.deepEqual(r.wrong.map((x) => x.day), ["2026-06-05", "2026-06-09"]);
  assert.deepEqual(r.fixes.map((f) => [f.day, f.close, f.was]), [["2026-06-05", 204, { close: 171, volume: 120 }], ["2026-06-09", 208, { close: 171, volume: 120 }]]);
  const f = withFills(p, r.fixes);
  assert.deepEqual([f.pack.d, f.pack.c], [DAYS, DAYS.map((x) => (x < "2026-06-12" ? 200 + 2 * DAYS.indexOf(x) : 107))]);
  assert.deepEqual(p, was);
  const reread = { ...p, c: p.c.map((c, i) => (p.d[i] === "2026-06-09" ? 208 : c)) };
  assert.deepEqual(withFills(reread, r.fixes).added.map((x) => x.day), ["2026-06-05"], "a history read again since is not written over");
});

test("a share-basis difference is counted and left, and a store that copied the closes cannot judge them", () => {
  const p = mixed();
  const half = new Map([...today()].map(([d, c]) => [d, d < "2026-06-10" ? c / 2 : c]));
  const r = planWrong(p, { closes_daily: { closes: half } });
  assert.deepEqual([r.wrong.length, r.fixes.length], [5, 0], "no agreeing day before it");
  assert.equal(planWrong(p, { universe_bars: { closes: today(), copied: true } }).wrong.length, 0);
  assert.equal(planWrong(p, { closes_daily: { closes: today() }, universe_bars: { closes: new Map([...today()].map(([d, c]) => [d, c * 1.5])) } }).wrong.length, 0, "two stores that disagree judge nothing");
});

test("a history answer's rows in another currency, or a second row for a day from another exchange, are left out", () => {
  const b = (day: string, close: number, exchange: string | null, currency: string | null): Bar => ({ symbol: "RTX", day, open: null, high: null, low: null, close, volume: 1, adjClose: null, splitFactor: 1, dividend: 0, exchange, currency });
  const r = ownRows([b("2026-02-24", 195, "XNYS", "USD"), b("2026-02-25", 196, "XNYS", "USD"), b("2026-02-25", 166, "XETR", "EUR"), b("2026-02-26", 197, "XNYS", "USD"), b("2026-02-26", 90, "XBUE", "USD"), b("2026-02-27", 167, "XETR", "eur")]);
  assert.deepEqual(r.rows.map((x) => [x.day, x.close]), [["2026-02-24", 195], ["2026-02-25", 196], ["2026-02-26", 197]]);
  assert.equal(r.refused.length, 3);
  assert.deepEqual(ownRows([b("2026-02-24", 195, null, null)]).refused, [], "a row that names neither is kept");
});

test("a run puts a stored close in for a wrong one; undo gives the old one back; the health page names what stays wrong", async () => {
  const sql = (await migratedDb()) as Db;
  for (const s of ["RTX", "BAS"]) {
    const p = mixed();
    await sql`insert into marketstack_bars (symbol, first_day, last_day, n, body) values (${s}, ${p.d[0]}::date, ${p.d.at(-1)!}::date, ${p.d.length}, decode(${gzipSync(JSON.stringify({ v: 1, symbol: s, ...p })).toString("base64")}, 'base64'))`;
  }
  await daily(sql, "RTX");
  for (const [d, c] of today()) await sql`insert into closes_daily (symbol, day, close, adj_factor, source) values ('BAS', ${d}::date, ${d < "2026-06-11" ? c * 3 : c}, 1, 'yahoo-spark')`;
  const before = await part(sql);
  const dry = await fillHistory(sql, { run: null, until: Date.now() + 60_000 });
  assert.deepEqual([dry.wrong.listings, dry.wrong.days, dry.wrong.replaced, dry.wrong.top.map((t) => t.slice(0, 3))], [2, 8, 2, [["BAS", 6, 0], ["RTX", 2, 2]]]);
  assert.equal((await fillHistory(sql, { run: "try-1", until: Date.now() + 60_000 })).stored, 2);
  await setFills(sql, true);
  const rtx = (await part(sql)).symbols.find((x) => x.s === "RTX")!;
  assert.deepEqual(rtx.c, [...today().values()]);
  const rule = DATASETS.find((d) => d.id === "history-gaps")!.validity!;
  const read = async (id: string) => { const [r] = await sql.query<{ bad: number; which: string | null }>(rule.find((v) => v.id === id)!.sql, []); return [Number(r.bad), r.which]; };
  assert.deepEqual(await read("wrong-closes"), [1, "BAS (6 days, 2026-06-03 to 2026-06-10)"]);
  assert.deepEqual(await read("other-listing"), [0, null]);
  await noteGaps(sql, "WEX", DAYS, 12);
  assert.deepEqual(await read("other-listing"), [1, "WEX (12 rows)"]);
  await undoFills(sql, "try-1");
  await setFills(sql, false);
  assert.deepEqual(await part(sql), before);
});

test("two sources apart for a few days: a close is replaced only when ours is the one that steps out and back", () => {
  const d = ["2025-03-03", "2025-03-04", "2025-03-05", "2025-03-06", "2025-03-07"];
  const p = (c: number[]) => ({ d, c, vol: c.map(() => 1), sf: c.map(() => 1) });
  const store = (c: number[]) => ({ closes_daily: { closes: new Map(d.map((x, i) => [x, c[i]])) } });
  const smooth = [100, 101, 102, 103, 104], off = [100, 101, 80, 81, 104];
  assert.deepEqual(planWrong(p(off), store(smooth)).fixes.map((f) => [f.day, f.close]), [["2025-03-05", 102], ["2025-03-06", 103]]);
  const other = planWrong(p(smooth), store(off));
  assert.deepEqual([other.wrong.length, other.fixes.length], [2, 0], "counted as apart, and left as it is");
});
