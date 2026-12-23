// formulas2: hand-worked cases for the one-session spike rule (spikes.ts) on every reader it was put into, run on an
// in-memory database where a reader walks stored rows. The case shapes are pipeline12's census (2026-12-22): IHPCF
// 2026-01-16 (68.653, 0.001, 68.44: a dip to a tenth of a cent between two closes near 68) and a 3x-5x spike, which the
// older 5x filter left in. Dates are sessions counted back from a fixed day; no test reads the clock.
//   node --experimental-strip-types --test src/lib/formulas2/formulas2.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { previousSession } from "../nyse-calendar.ts";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import { gapText, measurePack, packParts } from "../screener-every.ts";
import { spikeDaysOut, withoutSpikes } from "./spikes.ts";

aliasImports({ "@/lib/db": DB_STUB });

const sessionsTo = (last: string, n: number): string[] => {
  const out = [last];
  while (out.length < n) out.unshift(previousSession(out[0]));
  return out;
};
const LAST = "2026-12-18";
const NOW = Date.parse("2026-12-19T06:33:00Z");

test("spikeDaysOut: an interior close over 3x both neighbours either way is out; a step, the newest bar and a confirmed day stay", () => {
  const d = ["a", "b", "c", "d", "e", "f", "g"];
  // c: 4x up and back (out); e: a dip to a tenth (out); g, the newest, has one neighbour (newest-jump's case, stays).
  assert.deepEqual([...spikeDaysOut(d, [10, 10, 40, 10, 1, 10, 50])].sort(), ["c", "e"]);
  // A step that stays (a real move or a split) is no spike.
  assert.deepEqual([...spikeDaysOut(d, [10, 10, 40, 40, 40, 40, 40])], []);
  // 2.9x both ways is under the bar.
  assert.deepEqual([...spikeDaysOut(d, [10, 10, 29, 10, 10, 10, 10])], []);
  // Another store holds the same close for c: it stays.
  assert.deepEqual([...spikeDaysOut(d, [10, 10, 40, 10, 1, 10, 10], ["c"])], ["e"]);
  assert.deepEqual(withoutSpikes([{ day: "a", close: 68.653 }, { day: "b", close: 0.001 }, { day: "c", close: 68.44 }]).map((b) => b.day), ["a", "c"]);
});

/** A year and a half of closes walking near 10, with one interior spike to 40 (4x) 100 sessions back. */
function spikedPack() {
  const d = sessionsTo(LAST, 380);
  const c = d.map((_, i) => Math.round((10 + Math.sin(i / 5) * 0.3 + i * 0.001) * 1000) / 1000);
  const k = d.length - 100;
  const clean = c.slice();
  c[k] = 40;
  return { d, c, clean, v: d.map(() => 50_000), spikeDay: d[k] };
}

test("the Screener's figures (measurePack): a 4x one-session spike no longer sets the 52-week high, the range or the usual move", () => {
  const p = spikedPack();
  const spy = sessionsTo(LAST, 380).map((day, i) => ({ day, close: 400 + i * 0.1 }));
  const now = measurePack({ d: p.d, c: p.c, v: p.v }, spy);
  const clean = measurePack({ d: p.d, c: p.clean, v: p.v }, spy);
  // Hand-worked: with the spike the year's high is 40, so the newest close (about 10.3) sits about 1% up the range;
  // without it the high is the walk's own (about 10.6) and the close sits well up it.
  const before = measurePack({ d: p.d, c: p.c, v: p.v }, spy, [p.spikeDay]);
  assert.ok(before.range52! < 0.05, `before: range ${before.range52}`);
  assert.equal(now.range52, clean.range52, "the range is the walk's own");
  assert.ok(now.range52! > 0.3, `now: range ${now.range52}`);
  assert.equal(now.high63, clean.high63);
  assert.equal(now.z, clean.z);
  assert.deepEqual(now.spikes, [p.spikeDay]);
  assert.equal(now.bars, clean.bars - 1);
  // packParts says which day it left out.
  assert.deepEqual(packParts({ d: p.d, c: p.c, v: p.v }).spikes, [p.spikeDay]);
});

test("the day move across a spike the session before: empty, and the reason names the spike, not a missing close", () => {
  const d = sessionsTo(LAST, 30);
  const c = d.map(() => 2);
  c[d.length - 2] = 8; // 4x on the session before the newest; the newest undoes it
  const m = measurePack({ d, c, v: d.map(() => 1000) }, []);
  assert.equal(m.ret1, null, "before: +300% then -75%; now no day move");
  assert.equal(m.gap, d[d.length - 2]);
  assert.match(gapText(m.gap!, m.spikes!.includes(m.gap!)), /is a one-session spike \(over 3x both neighbours, undone the next session, and no second store holds it\)/);
  assert.match(gapText(m.gap!), /^No close stored for/);
});

test("Screen everything and the breadth (HISTORY_WITH): a spike in the long store sets no year high, RSI or change; a confirmed one stays", async () => {
  const { computeHistory } = await import("../screen-all.server.ts");
  const { computeBreadth } = await import("../live-now.server.ts");
  const sql = await migratedDb();
  const days = sessionsTo(LAST, 260);
  const base = days.map((_, i) => 50 + i * 0.02);
  const spiked = base.slice();
  const k = days.length - 30;
  spiked[k] = base[k] * 4;
  await sql.query("insert into closes_daily (symbol, day, close, adj_factor) select 'SPK', t.d::date, t.c, 1 from unnest($1::text[], $2::float8[]) as t(d, c)", [days, spiked]);
  await sql.query("insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('SPK', $1::date, $2, 0.0004, 0, 0, null, false, false, false, false)", [LAST, base.at(-1)]);
  const f = (await computeHistory(sql, NOW)).rows.SPK;
  // Hand-worked: without the spike the newest close is the year's high (a steady climb) and the RSI 100. The 3-month
  // change is the 64th newest stored close's, as before; with the spike's row left out that is one session older
  // (a missing session does the same).
  assert.ok(Math.abs(f.off52!) < 1e-9, `off the year high ${f.off52} (with the spike: ${base.at(-1)! / spiked[k] - 1})`);
  assert.equal(f.rsi14, 100);
  assert.ok(Math.abs(f.ret63! - (base.at(-1)! / base[days.length - 65] - 1)) < 1e-9, `3-month ${f.ret63}`);
  const b = (await computeBreadth(sql))!;
  assert.deepEqual([b.highs, b.lows], [1, 0], "at a year high, as the climb is");
  // Another store holds the spike's close too (the census's spikesConfirmed): it is a price, and it stays.
  await sql.query("insert into kv (key, value, at) values ('pipeline13-price-checks', $1::jsonb, now())", [JSON.stringify({ at: "x", rule: "x", jumps: {}, copies: {}, spikesConfirmed: { SPK: [days[k]] } })]);
  const g = (await computeHistory(sql, NOW)).rows.SPK;
  assert.ok(Math.abs(g.off52! - (base.at(-1)! / spiked[k] - 1)) < 1e-9, `confirmed: off the high ${g.off52}`);
});

test("the census keeps the confirmed spikes (price-checks spikesConfirmed): a spike Marketstack holds too is kept, one it does not hold is not", async () => {
  const { priceChecks } = await import("../pipeline13/price-checks.server.ts");
  const { writePacks } = await import("../screener-every.server.ts");
  const sql = await migratedDb();
  const d = sessionsTo(LAST, 40);
  const c = d.map(() => 10);
  c[10] = 40;
  c[20] = 2;
  await writePacks(sql, [{ symbol: "TWO", pack: { d, c, v: d.map(() => 1000) }, longRead: null, reseed: false }] as never);
  await sql.query("insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source) values ('TWO', 'TWO', 'Two', 'PINX', 'otc', 'TWO', 10, 10, $1, 'yahoo-wide')", [LAST]);
  await sql.query("insert into marketstack_eod (symbol, day, close) values ('TWO', $1::date, 40.2), ('TWO', $2::date, 10)", [d[10], d[20]]);
  const r = (await priceChecks(sql, { apply: true, now: () => NOW, until: NOW + 60_000 })) as { spikes: { found: number; confirmed: number }; spikesConfirmed: Record<string, string[]> };
  assert.deepEqual(r.spikes, { found: 2, confirmed: 1 });
  assert.deepEqual(r.spikesConfirmed, { TWO: [d[10]] });
});

test("the reach census (step=spike-reach): counts the figures a spike moved, before and after, and the long store's spikes", async () => {
  const { runPipeline7 } = await import("../pipeline7/run.server.ts");
  const { writePacks } = await import("../screener-every.server.ts");
  const sql = await migratedDb();
  const p = spikedPack();
  await writePacks(sql, [{ symbol: "SPK", pack: { d: p.d, c: p.c, v: p.v }, longRead: null, reseed: false }] as never);
  const days = sessionsTo(LAST, 260);
  const long = days.map((_, i) => (i === 200 ? 200 : 50 + i * 0.02));
  await sql.query("insert into closes_daily (symbol, day, close, adj_factor) select 'LNG', t.d::date, t.c, 1 from unnest($1::text[], $2::float8[]) as t(d, c)", [days, long]);
  const r = (await runPipeline7(sql, new URLSearchParams("step=spike-reach"), () => NOW)) as { packsWithSpike: number; spikeDaysLeftOut: number; figuresReached: Record<string, number>; rows: Array<{ symbol: string; field: string; before: unknown; after: unknown }>; longStore: { spikes: number; stocks: number; sets_high: number; sets_low: number } };
  assert.equal(r.packsWithSpike, 1);
  assert.equal(r.spikeDaysLeftOut, 1);
  assert.equal(r.figuresReached.range52, 1);
  const row = r.rows.find((x) => x.field === "range52")!;
  assert.ok((row.before as number) < 0.05 && (row.after as number) > 0.3, JSON.stringify(row));
  assert.deepEqual(r.longStore, { spikes: 1, stocks: 1, sets_high: 1, sets_low: 0 });
});

test("L3 on SITM's stored rows (3-for-1 on 2026-12-07, read 2026-12-22 18:00Z): Screen everything's RSI reads 57.6 on today's shares, not 17.8 on the raw scan closes", async () => {
  const { computeHistory } = await import("../screen-all.server.ts");
  const days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21"];
  // The long store (closes_daily, adj_factor 1: Yahoo already on today's shares) and the scan's raw closes (424.311 on 12-04).
  const adj = [154.5, 150.933, 157.5, 141.437, 130.09, 133.64, 141.69, 135.91, 147.71, 141.07, 139.23, 155.24, 176.8, 175.14, 172.34];
  const raw = adj.map((c, i) => (days[i] < "2026-12-07" ? Math.round(c * 3 * 1000) / 1000 : c));
  const at = Date.parse("2026-12-22T06:33:00Z");
  // Hand-worked (simple averages over 14 changes): 57.61 on today's shares; the raw closes' -69% step reads 17.83.
  for (const path of ["long store", "scan rows through the recorded split"] as const) {
    const sql = await migratedDb();
    for (let i = 0; i < days.length; i++) await sql.query("insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('SITM', $1::date, $2, 0, 0, 0, null, false, false, false, false)", [days[i], raw[i]]);
    if (path === "long store") await sql.query("insert into closes_daily (symbol, day, close, adj_factor) select 'SITM', t.d::date, t.c, 1 from unnest($1::text[], $2::float8[]) as t(d, c)", [days, adj]);
    else await sql.query("insert into price_adjustments (symbol, effective, factor) values ('SITM', '2026-12-07', 0.3333333333333333)");
    const f = (await computeHistory(sql, at)).rows.SITM;
    assert.ok(Math.abs(f.rsi14! - 57.6087) < 0.01, `${path}: RSI ${f.rsi14}`);
  }
});

test("the market pages' daily bars (price-quality cleanBars): a 4x one-day spike is a bad print, as on the Screener; a step stays", async () => {
  const { cleanBars } = await import("../price-quality.ts");
  const bars = (cs: number[]) => cs.map((c, i) => ({ t: i * 86_400_000, c }));
  assert.deepEqual(cleanBars(bars([10, 10, 40, 10, 10])).dropped.map((d) => d.c), [40], "dropped (the 5x bar before formulas2 kept it)");
  assert.deepEqual(cleanBars(bars([10, 10, 2.5, 10, 10])).dropped.map((d) => d.c), [2.5]);
  assert.equal(cleanBars(bars([10, 10, 40, 40, 40])).dropped.length, 0, "a step stays");
  assert.equal(cleanBars(bars([10, 10, 40, 10, 10]), { splits: [86_400_000] }).dropped.length, 0, "beside a reported split it stays");
});

test("the sub-cent floor (ticks.ts): no percentage move when either close is under a cent; the reason names the step's share of the price", async () => {
  const { subCentNote } = await import("./ticks.ts");
  const { guardDayChange } = await import("../pipeline13/price-checks.ts");
  // One step at a hundredth of a cent: +100%.
  assert.match(subCentNote(0.0001, 0.0002)!, /one price step of \$0\.0001 is 100% of the price/);
  // MECPF's every-stock row (0.007 to 0.005, read 2026-12-22): -28.6% was shown; one step there is 2% of the price.
  assert.match(subCentNote(0.007, 0.005)!, /is 2% of the price/);
  assert.equal(subCentNote(0.01, 0.02), null, "a cent and up is shown");
  assert.equal(subCentNote(null, 0.002), null, "no move to floor");
  const g = guardDayChange("MECPF", 0.005, 0.007, "2026-12-18", null);
  assert.equal(g.change, null);
  assert.match(g.note!, /^No percentage move: a close is under a cent \(0\.007 to 0\.005\)/);
  assert.ok(Math.abs(guardDayChange("AAPL", 337.76, 328.73, "2026-12-18", null).change! - (337.76 / 328.73 - 1)) < 1e-12);
});

test("Every stock rows (rowOf): two copies that disagree unsettled show the sentence and no move or rating; a sub-cent row shows no move", async () => {
  const { rowOf } = await import("../screener-every.server.ts");
  const { copyNote } = await import("../pipeline13/price-checks.ts");
  type Args = Parameters<typeof rowOf>;
  const days = sessionsTo(LAST, 30);
  const ctx = (s: string, extra: Record<string, unknown> = {}) => ({
    last: LAST, scan: new Set<string>(), caps: new Map(), listsDay: null, earnings: { asof: null, next: new Map() }, shorts: new Map(), insiders: new Map(),
    secRead: new Map(), dir: new Map(), signals: { day: null, all: {} }, spikes: { day: null, ratio: new Map() }, spy: [], gate: { shown: true, every: 56 }, ...extra,
  }) as unknown as Args[1];
  const uni = (s: string, price: number, prev: number): Args[0] => ({ symbol: s, name: s, mic: "ARCX", venue: "listed", price, prev_close: prev, price_day: LAST, price_source: "yahoo-wide" });
  // GLTR as read 2026-12-22: the row 151.70 (prev 154.23), the pack 15.0-16.2.
  const pack = { d: days, c: days.map((_, i) => 15 + (i % 5) * 0.25), v: days.map(() => 1000) };
  const copy = { symbol: "GLTR", day: LAST, row: 151.7, pack: 15.17, times: 10, verdict: "uncertain" as const, why: "no other store holds the stock near that day" };
  const plain = rowOf(uni("GLTR", 151.7, 154.23), ctx("GLTR"), pack, null, null)!;
  assert.ok(plain.ret1 != null, "before: a move is shown");
  const r = rowOf(uni("GLTR", 151.7, 154.23), ctx("GLTR", { uncertainCopies: { GLTR: copyNote(copy) } }), pack, null, null)!;
  assert.deepEqual([r.ret1, r.ret5, r.ret20, r.verdict, r.reading, r.range52], [null, null, null, null, null, null]);
  assert.match(r.why!, /^Uncertain price: two Yahoo copies of 2026-12-18 disagree 10x \(151\.7 on the every-stock list, 15\.17 in the Screener's daily store\)/);
  // A sub-cent listing: the close is shown, the moves are not.
  const cents = { d: days, c: days.map((_, i) => (i % 2 ? 0.006 : 0.005)), v: days.map(() => 1000) };
  const s = rowOf(uni("SUBC", 0.006, 0.005), ctx("SUBC"), cents, null, null)!;
  assert.equal(s.close, 0.006);
  assert.equal(s.ret1, null);
  assert.match(s.why!, /No percentage move: a close is under a cent/);
  // sig2 (audit15's rule): at $0.001 or less the close is a placeholder, so no price, move or reading is shown at all.
  const dust = { d: days, c: days.map((_, i) => (i % 2 ? 0.0002 : 0.0001)), v: days.map(() => 1000) };
  const z = rowOf(uni("DUST", 0.0002, 0.0001), ctx("DUST"), dust, null, null)!;
  assert.deepEqual([z.close, z.ret1, z.verdict, z.liquidity], [null, null, null, null]);
  assert.match(z.why!, /\$0\.001 or less/);
});
