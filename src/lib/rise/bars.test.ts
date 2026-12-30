// rise1: the checked reader of the 15-year history (bars.ts, bars.server.ts), on made-up histories and the kept worst
// real rows of learn/price-screen-fixture.json. No host is asked.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { test } from "node:test";
import { msSeries } from "../catalysts5/export.server.ts";
import { packBars, type Bar } from "../marketstack.ts";
import { migratedDb } from "../test-pglite.ts";
import * as B from "./bars.ts";
import { barsPage, barsStatus } from "./bars.server.ts";

const ALL: B.Field[] = ["open", "high", "low", "volume"];
/** `n` trading days from `from`. */
function days(from: string, n: number): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); out.length < n; t += 86_400_000) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (B.sessionNumber(d) > B.sessionNumber(new Date(t - 86_400_000).toISOString().slice(0, 10))) out.push(d);
  }
  return out;
}
const flat = (d: string[], price: number): B.Input => ({ d, o: d.map(() => price), h: d.map(() => price * 1.01), l: d.map(() => price * 0.99), c: d.map(() => price), vol: d.map(() => 1000), sf: d.map(() => 1) });

test("a 4-for-1 split: earlier days on today's basis, the traded close as it stood, the dollars unchanged", () => {
  const p = flat(days("2020-08-24", 10), 400);
  for (let i = 5; i < 10; i++) { p.c[i] = 100; p.o![i] = 100; p.h![i] = 101; p.l![i] = 99; p.vol[i] = 4000; }
  p.sf[5] = 4;
  const b = B.checkedBars("X", p, ALL);
  assert.deepEqual([b.c[4], b.c[5], b.h[4], b.l[4], b.vol[4], b.traded[4], b.traded[5]], [100, 100, 101, 99, 4000, 400, 100]);
  assert.equal(b.c[4] * (b.vol[4] as number), 400 * 1000);
  assert.deepEqual([b.refused, b.doubts], [[], []]);
});

test("a field without a passed check is empty unless it is asked for by name", () => {
  const p = flat(days("2020-08-24", 5), 10);
  const plain = B.checkedBars("X", p);
  for (const [f, a] of [["open", plain.o], ["high", plain.h], ["low", plain.l], ["volume", plain.vol]] as const) assert.equal(a.every((x) => x == null), B.FIELD_CHECK[f] !== "passed", f);
  assert.ok(B.checkedBars("X", p, ["high"]).h.every((x) => x === 10.1));
});

test("weekends, holidays and days the exchange was shut are refused, and a split dated on one is not lost", () => {
  const p = flat(["2012-10-26", "2012-10-27", "2012-10-29", "2012-10-31", "2012-11-01"], 50);
  p.c = [100, 100, 100, 50, 50]; p.h = p.l = p.o = p.c; p.sf = [1, 2, 1, 1, 1];
  const b = B.checkedBars("X", p, ALL);
  assert.deepEqual(b.d, ["2012-10-26", "2012-10-31", "2012-11-01"]);
  assert.deepEqual(b.c, [50, 50, 50]);
  assert.deepEqual(b.traded, [100, 50, 50]);
  assert.deepEqual(b.refused.map((r) => [r.from, r.why]), [["2012-10-27", "not a trading day"], ["2012-10-29", "not a trading day"]]);
});

test("a high under the close, a low over it, a print three times away and a day of no volume are left empty, never moved", () => {
  const p = flat(days("2020-08-24", 6), 10);
  p.h![1] = 9; p.l![2] = 11; p.h![3] = 45; p.vol[4] = 0; p.o![5] = 20;
  const b = B.checkedBars("X", p, ALL);
  assert.deepEqual([b.h[1], b.l[2], b.h[3], b.vol[4], b.o[5]], [null, null, null, null, null]);
  assert.deepEqual(b.dropped, { open: 1, high: 2, low: 1, volume: 1 });
  assert.equal(b.d.length, 6);
});

test("doubts: a step the size of a split nobody could settle, a step with no trading behind it, a hole; a real jump is none", () => {
  const d = days("2020-01-02", 80);
  const step = flat(d, 10); // 3-for-2 listed, but the price rose by half instead: too small for the registered repair
  for (let i = 41; i < 80; i++) step.c[i] = 10;
  step.sf[40] = 1.5;
  const b = B.checkedBars("X", step, ALL);
  assert.deepEqual(b.doubts.map((x) => [x.day, x.kind]), [[d[40], "split-size step"]]);
  assert.equal(B.windowDoubt(b, d[10], d[37]), null);
  assert.equal(B.windowDoubt(b, d[10], d[38]), "split-size step", "two sessions before the step is too near");
  const quiet = flat(d, 10), jump = flat(d, 10);
  for (let i = 40; i < 80; i++) { quiet.c[i] = 20; quiet.vol[i] = 500; jump.c[i] = 20; jump.vol[i] = i === 40 ? 50_000 : 1000; }
  assert.deepEqual(B.checkedBars("X", quiet, ALL).doubts.map((x) => x.kind), ["step without trading"]);
  assert.deepEqual(B.checkedBars("X", jump, ALL).doubts, []);
  const cut = (p: B.Input, a: number, z: number): B.Input => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, (v as unknown[]).filter((_, i) => i < a || i >= z)])) as B.Input;
  assert.deepEqual(B.checkedBars("X", cut(flat(d, 10), 30, 40), ALL).doubts, [{ day: d[40], kind: "hole", sessions: 10 }]);
  assert.deepEqual(B.checkedBars("X", cut(flat(d, 10), 30, 39), ALL).doubts, []);
});

test("the real worst rows: the same closes and volumes as the registered steps give, and each refused day has its reason", () => {
  const fx = JSON.parse(readFileSync(new URL("../learn/price-screen-fixture.json", import.meta.url), "utf8")) as { series: Record<string, { d: string[]; c: number[]; v: Array<number | null>; sf: number[] }> };
  const why = new Set<string>();
  for (const [s, x] of Object.entries(fx.series)) {
    const p = { d: x.d, c: x.c, vol: x.v, sf: x.sf }, b = B.checkedBars(s, p, ALL), m = msSeries(p);
    assert.deepEqual(b.c, m.c, s);
    assert.deepEqual(b.vol, (m.v ?? []).map((v) => (v != null && v > 0 ? v : null)), s);
    assert.equal(b.d.length + b.refused.reduce((a, r) => a + r.sessions, 0), x.d.length, s);
    for (const r of b.refused) why.add(r.why);
  }
  assert.ok(why.has("placeholder close") && why.has("step onto no volume") && why.has("before a change of share basis"), [...why].join());
});

test("the export's series reads the same as the store's", () => {
  const p = flat(days("2020-08-24", 30), 40);
  for (let i = 12; i < 30; i++) { p.c[i] = 20; p.vol[i] = 2000; }
  p.sf[12] = 2; p.vol[3] = 0;
  const a = B.checkedBars("X", p, ALL), m = msSeries(p), e = B.fromExport({ s: "X", d: m.d, c: m.c, v: m.v, sf: m.sf });
  assert.deepEqual([e.d, e.c, e.traded, e.vol, e.doubts], [a.d, a.c, a.traded, a.vol, a.doubts]);
});

test("the page: by symbol, resumable, foreign listings left out, newer daily rows joined", async () => {
  const sql = await migratedDb();
  const d = days("2026-11-02", 20);
  const put = async (s: string, n: number) => {
    const bars = d.slice(0, n).map((day): Bar => ({ symbol: s, day, open: 10, high: 11, low: 9, close: 10, volume: 100, adjClose: null, splitFactor: 1, dividend: 0, exchange: null, currency: null }));
    const body = gzipSync(Buffer.from(JSON.stringify(packBars(s, bars)))).toString("base64");
    await sql`insert into marketstack_bars (symbol, first_day, last_day, n, body, bytes) values (${s}, ${d[0]}::date, ${d[n - 1]}::date, ${n}, decode(${body}, 'base64'), 10)`;
    await sql`insert into marketstack_queue (symbol, ms_symbol, rank, etf) values (${s}, ${s}, 1, ${s === "SPY"})`;
  };
  await put("AAA", 18); await put("SHEL.XLON", 18); await put("SPY", 20); await put("BRK.B", 5);
  await sql`insert into marketstack_eod (symbol, day, open, high, low, close, volume) values ('AAA', ${d[18]}::date, 10, 12, 9, 11, 50), ('AAA', ${d[2]}::date, 1, 1, 1, 1, 1)`;
  type Page = { next: string | null; foreignLeftOut: number; symbols: Array<{ s: string; k: string; d: number[]; h: number[]; c: number[]; raw?: unknown }> };
  const page = async (after: string, o = {}) => JSON.parse(gunzipSync(await barsPage(sql, after, o)).toString("utf8")) as Page;
  const one = await page("");
  assert.deepEqual(one.symbols.map((x) => [x.s, x.k, x.d.length]), [["AAA", "s", 19], ["BRK.B", "s", 5], ["SPY", "etf", 20]]);
  assert.deepEqual([one.next, one.foreignLeftOut, one.symbols[0].h.at(-1), one.symbols[0].c[2]], [null, 1, 12, 10]);
  assert.deepEqual((await page("BRK.B")).symbols.map((x) => x.s), ["SPY"]);
  assert.ok((await page("", { symbols: ["AAA"], raw: true })).symbols[0].raw);
  const st = await barsStatus(sql);
  assert.equal(st.packs.reduce((a, r) => a + r.n, 0), 4);
  assert.deepEqual(st.stopped, []);
});
