// sig23: following the BUY on coin, commodity and currency pages. The arithmetic on worlds whose answer is known, the
// recorder on an in-memory database with its own charts, and the entries it is held to. Run through
// scripts/sig23-suite.test.mjs (no real request). No test reads the clock: every time is given.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import { ADDED_FX } from "../market-lists.ts";
import { bigMoves, describe, follow, newBuys, stoppedNames, type Cell, type Day, type Options } from "./figures.ts";
import { FX_CHEAP, FX_DOLLAR, FX_MAIN, MARKETS, roundTrip, sig23Params as P } from "./params.ts";

aliasImports({ "@/lib/db": DB_STUB });
const R = await import("./record.server.ts");
type Sql = Parameters<typeof R.collectReadings>[0];

const register = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries as Array<Record<string, string>>;
const near = (a: number | null | undefined, b: number, eps = 1e-12) => assert.ok(a != null && Math.abs(a - b) < eps, `${a} against ${b}`);
const dayAt = (k: number, from = "2027-01-04") => new Date(Date.parse(`${from}T00:00:00Z`) + k * 86400_000).toISOString().slice(0, 10);
const rowsOf = (names: Record<string, Array<[number | null, number] | null>>): Day[] => {
  const n = Math.max(...Object.values(names).map((x) => x.length));
  return Array.from({ length: n }, (_, k) => ({ day: dayAt(k), cells: new Map<string, Cell>(Object.entries(names).flatMap(([id, x]) => (x[k] ? [[id, { v: x[k]![0], c: x[k]![1] }] as [string, Cell]] : []))) }));
};
const opts = (over: Partial<Options> = {}): Options => ({ main: new Set(["A", "B"]), cost: () => 0.01, cash: () => 0, lags: 10, ...over });

test("a BUY earns nothing until the close after the one it was read on", () => {
  // Read BUY on row 0. The price jumps into row 1 (nobody could have had that) and again into row 2 (the reader did).
  const days = rowsOf({ A: [[1, 100], [-4, 200], [-4, 220], [-4, 440]] });
  const f = follow(days, opts());
  assert.equal(f.days, 2);
  assert.equal(f.changes, 2);
  // Row 1 to 2: +10% less half of 1%. Row 2 to 3: out, half of 1% paid, the doubling not earned.
  near(f.cash!.perDay, (0.1 - 0.005 - 0.005) / 2);
  near(f.hold!.perDay, (0.1 - 0.005 - 0.1 + (0 - 0.005 - 1)) / 2);
  near(f.costs, 0.01);
  const early = follow(days, opts({ sameClose: true }));
  near(early.cash!.perDay, (1 - 0.005 - 0.005 + 0) / 3);
  near(follow(days, opts({ noCosts: true })).cash!.perDay, 0.05);
});

test("names of one day make one figure, and cash is charged only on money that is in", () => {
  const days = rowsOf({ A: [[2, 100], [2, 100], [2, 110]], B: [[-1, 100], [-1, 100], [-1, 90]] });
  const f = follow(days, opts({ cost: () => 0, cash: () => 0.02 }));
  assert.equal(f.days, 1);
  near(f.share, 0.5);
  const g = follow([...days, { day: dayAt(3), cells: new Map([["A", { v: 2, c: 110 }], ["B", { v: -1, c: 90 }]]) }], opts({ cost: () => 0, cash: () => 0.02 }));
  // Day 1: half earns 10%, half earns cash 2%, less cash 2% on everything: +4%. Day 2: 0 and 2%, less 2%: -1%.
  near(g.cash!.perDay, (0.04 - 0.01) / 2);
  near(g.hold!.perDay, ((0.1 + 0.02) / 2 - 0 + (0.01 - 0)) / 2);
});

test("a page always on BUY is holding: level with it before costs, one half round trip behind after", () => {
  const days = rowsOf({ A: Array.from({ length: 40 }, (_, k) => [1, 100 * 1.01 ** k] as [number, number]) });
  const free = follow(days, opts({ noCosts: true }));
  near(free.hold!.perDay, 0);
  near(free.even!.perDay, 0);
  near(free.share, 1);
  near(follow(days, opts()).hold!.perDay * 38, -0.005);
});

test("a reading that knows nothing is level with cash before costs and behind it after, over many made-up worlds", () => {
  let seed = 7;
  const u = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) + 0.5) / 2 ** 32;
  const free: number[] = [], paid: number[] = [];
  for (let w = 0; w < 60; w++) {
    const names: Record<string, Array<[number, number]>> = {};
    for (const id of ["A", "B"]) {
      let c = 100;
      names[id] = Array.from({ length: 200 }, () => [u() < 0.3 ? 1 : -4, (c *= 1 + 0.02 * (u() - 0.5))]);
    }
    const days = rowsOf(names);
    free.push(follow(days, opts({ noCosts: true })).cash!.perDay);
    paid.push(follow(days, opts()).cash!.perDay);
  }
  const avg = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
  assert.ok(Math.abs(avg(free)) < 1e-4, String(avg(free)));
  assert.ok(avg(paid) < -0.0015, String(avg(paid)));
});

test("a name that stops trading is sold at its last close, or counted as a full loss, and is named", () => {
  const a = Array.from({ length: 20 }, (_, k) => (k < 6 ? ([1, 100] as [number, number]) : null));
  const b = Array.from({ length: 20 }, () => [-4, 100] as [number, number]);
  const days = rowsOf({ A: a, B: b });
  assert.deepEqual([...stoppedNames(days, ["A", "B"])], [["A", 5]]);
  const soft = follow(days, opts()), hard = follow(days, opts({ stoppedLost: true }));
  assert.deepEqual(soft.stopped, ["A"]);
  near(soft.costs, 0.01);
  assert.ok(hard.cash!.perDay < soft.cash!.perDay - 0.02);
});

test("new BUYs, sells and big moves are counted on prices a reader could have had", () => {
  const n = 40;
  const a = Array.from({ length: n }, (_, k) => [k === 3 ? 1 : -1, k <= 4 ? 100 : 121] as [number, number]);
  const days = rowsOf({ A: a, B: Array.from({ length: n }, () => [-4, 50] as [number, number]) });
  const nb = newBuys(days, opts(), 20);
  assert.equal(nb.buys, 1);
  near(nb.after, 0.21 - 0.01);
  const jump = rowsOf({ A: [[1, 1], [1, 1], [1, 5], [1, 5], [1, 5]] });
  assert.deepEqual(bigMoves(jump, opts(), 3).map((x) => [x.id, x.times]), [["A", 5]]);
  assert.ok(follow(jump, opts({ skipMoves: 3 })).cash!.perDay < 0);
  const all = describe(days, opts(), { hold: 20, bigMove: 3, others: new Set(["B"]) });
  assert.ok(all.afterSell && all.otherNames && all.rule.cash);
});

test("the lists and costs are the entries' own", () => {
  assert.deepEqual([FX_CHEAP.length, FX_DOLLAR.length, new Set(FX_MAIN).size], [23, 23, 46]);
  const board = new Set(["EURUSD", "USDJPY", "GBPUSD", "AUDUSD", "USDCHF", "USDCAD", "NZDUSD", ...ADDED_FX.map((x) => x.id)]);
  assert.deepEqual(FX_MAIN.filter((x) => !board.has(x)), []);
  assert.deepEqual([R.COIN_MAIN.length, R.COMMODITIES.length], [28, 27]);
  const main = new Set(FX_MAIN);
  assert.deepEqual([roundTrip("currencies", "EURUSD", main), roundTrip("currencies", "USDMXN", main), roundTrip("currencies", "EURSEK", main), roundTrip("coins", "X", new Set()), roundTrip("commodities", "GC=F", new Set(["GC=F"]))], [0.0005, 0.002, 0.005, 0.02, 0.001]);
  for (const m of MARKETS) {
    const e = register.find((x) => x.id === P[m].id)!;
    assert.match(e.kind, /NO VERDICT/);
    assert.equal(e.strategyMap, "described");
    assert.ok(e.data.includes(P[m].kind), P[m].kind);
    assert.ok(e.floor.startsWith(`${P[m].floor} recorded`), e.floor);
    assert.ok(e.described.includes(P.firstLook));
  }
});

test("a currency's day is the London day, a coin's the UTC day; Friday's pair row may be written until Monday 20:00", () => {
  const at = (s: string) => R.dueDays(Date.parse(s));
  assert.equal(at("2027-01-05T00:07:00Z").currencies.day, "2027-01-04");
  assert.equal(at("2027-07-06T22:59:00Z").currencies.day, "2027-07-05");
  assert.equal(at("2027-07-06T23:07:00Z").currencies.day, "2027-07-06");
  const sunday = at("2027-01-10T12:00:00Z");
  assert.deepEqual([sunday.currencies.day, new Date(sunday.currencies.shut).toISOString(), sunday.coins.day], ["2027-01-08", "2027-01-11T20:00:00.000Z", "2027-01-09"]);
});

// ---- the recorder
const NOW = Date.parse("2027-01-12T10:07:00Z"); // Tuesday; coins and pairs for Monday the 11th, futures for the 11th's session
/** 400 rising days ending on `last`, dated as Yahoo dates them, with a bar for the running day after it. */
function chart(last: string, weekdays: boolean, running = 999) {
  const ts: number[] = [], close: number[] = [];
  for (let k = 420; k >= -1; k--) {
    const t = Date.parse(`${last}T00:00:00Z`) - k * 86400_000;
    if (weekdays && [0, 6].includes(new Date(t).getUTCDay())) continue;
    ts.push(t / 1000);
    close.push(k < 0 ? running : 100 + (420 - k) * 0.1 + Math.sin(k) * 0.3);
  }
  return { chart: { result: [{ timestamp: ts, meta: {}, indicators: { quote: [{ close, high: close, low: close, open: close, volume: close.map(() => 1) }] } }] } };
}
const spy = async () => Array.from({ length: 300 }, (_, k) => ({ day: dayAt(-k, "2027-01-11"), close: 100 })).reverse();
const pairs = async () => FX_MAIN.map((id) => ({ id, name: id, yahoo: `${id}=X` }));
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });
const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
const rows = (sql: Sql, kind: string) => sql<{ slot: string; detail: { rows: Array<[string, number | null, number]>; notRead: string[] }; closed: boolean }>`select slot, detail, graded_at is not null as closed from estimates where kind = ${kind} order by slot`;
const futuresStore = (day: string) => ({ day, at: `${day}T23:00:00Z`, rows: [...R.COMMODITIES, "ES=F"].map((s) => ({ s, n: s, r: "buy", v: 1, close: 10, day })) });

test("off by default: no request, no row; on: each market's row once, on finished closes only, written closed", async () => {
  const sql = (await migratedDb()) as Sql;
  let asked = 0;
  const fetcher = async (url: string) => {
    asked++;
    return json(chart("2027-01-11", url.includes("%3DX")));
  };
  const deps = { now: NOW, pauseMs: 0, budgetMs: 60_000, fetch: fetcher, pairs, spy };
  assert.match(await R.collectReadings(sql, deps), /off/);
  assert.equal(asked, 0);
  await R.setReadingsMode(sql, true, NOW);
  await put(sql, "signals1-assets", futuresStore("2027-01-11"));
  await put(sql, "signals1-coins", { day: "2027-01-11", at: "", rows: [{ s: "ZZZ-USD", r: "none", v: -4, close: 2, day: "2027-01-11" }], notRead: { "YYY-USD": "short" }, readFor: { "ZZZ-USD": "2027-01-11", "YYY-USD": "2027-01-11" } });
  const first = await R.collectReadings(sql, deps);
  assert.equal(asked, P.perRun, first);
  const [fut] = await rows(sql, "sig23-futures-day");
  assert.deepEqual([fut.slot, fut.detail.rows.length, fut.detail.notRead.length, fut.closed], ["2027-01-11", 28, 20, true]);
  const [coins] = await rows(sql, "sig23-coins-day");
  assert.deepEqual([coins.slot, coins.detail.rows.length, coins.detail.notRead], ["2027-01-11", 29, ["YYY-USD"]]);
  assert.ok(coins.detail.rows.every((r) => r[2] !== 999), "the running day's price is never kept");
  assert.ok(coins.detail.rows.some((r) => r[1] != null));
  assert.equal((await rows(sql, "sig23-fx-day")).length, 0);
  await R.collectReadings(sql, deps);
  await R.collectReadings(sql, deps); // 46 pairs at what the coins leave of 30 a run
  const [fx] = await rows(sql, "sig23-fx-day");
  assert.deepEqual([fx.slot, fx.detail.rows.length], ["2027-01-11", 46]);
  const before = asked;
  assert.match(await R.collectReadings(sql, deps), /written/);
  assert.equal(asked, before, "a written day asks for nothing");
  const check = (await R.readingsCheck(sql)) as { markets: Record<string, Record<string, unknown>> };
  assert.deepEqual([check.markets.coins.days, check.markets.currencies.namesInLast, check.markets.commodities.buys], [1, 46, 27]);
  assert.doesNotMatch(JSON.stringify(check), /"(close|perDay|gain|mean)"/);
  assert.equal((await R.describeReadings(sql, Date.parse("2027-12-31T12:00:00Z"))).ok, false);
});

test("a refusal stops the run, starts the shared pause and is not asked again; a late day is missed, not filled in", async () => {
  const sql = (await migratedDb()) as Sql;
  await R.setReadingsMode(sql, true, NOW);
  let asked = 0;
  const no = { now: NOW, pauseMs: 0, budgetMs: 60_000, pairs, spy, fetch: async () => (asked++, new Response("no", { status: 429 })) };
  assert.match(await R.collectReadings(sql, no), /paused/);
  assert.equal(asked, 1);
  await R.collectReadings(sql, { ...no, now: NOW + 3600_000 });
  assert.equal((await R.readingsDry(sql, { ...no, now: NOW + 3600_000 })).charts.length, 0);
  assert.equal(asked, 1);
  const late = Date.parse("2027-01-12T20:07:00Z");
  await put(sql, "signals1-assets", futuresStore("2027-01-11"));
  await sql`delete from kv where key = 'breakout-forward-refusal'`;
  assert.match(await R.collectReadings(sql, { ...no, now: late }), /has passed.*has passed.*has passed/);
  for (const m of MARKETS) assert.equal((await rows(sql, P[m].kind)).length, 0);
});

test("coins are not asked for before 10:00 UTC, when the day's close is often still blank; three asks fit before 18:00", async () => {
  const sql = (await migratedDb()) as Sql;
  await R.setReadingsMode(sql, true, NOW);
  let asked = 0;
  const deps = { pauseMs: 0, budgetMs: 60_000, pairs: async () => [], spy, fetch: async () => (asked++, json(chart("2027-01-11", false))) };
  assert.match(await R.collectReadings(sql, { ...deps, now: Date.parse("2027-01-12T09:59:00Z") }), /coins 2027-01-11: asked for from 10:00 UTC/);
  assert.equal(asked, 0);
  await R.collectReadings(sql, { ...deps, now: Date.parse("2027-01-12T10:00:00Z") });
  assert.equal(asked, 28);
  assert.ok(P.coinsFromHour + 2 * 3 < P.settleHour);
});

test("a close that is not there yet waits three hours; a shut market leaves no row", async () => {
  const sql = (await migratedDb()) as Sql;
  await R.setReadingsMode(sql, true, NOW);
  let asked = 0;
  const deps = { now: NOW, pauseMs: 0, budgetMs: 60_000, pairs: async () => (await pairs()).slice(0, 1), spy, fetch: async () => (asked++, json(chart("2027-01-10", false, NaN))) };
  await R.collectReadings(sql, deps);
  const once = asked;
  await R.collectReadings(sql, { ...deps, now: NOW + 1800_000 });
  assert.equal(asked, once + 0);
  await R.collectReadings(sql, { ...deps, now: NOW + 4 * 3600_000 });
  assert.ok(asked > once);
  assert.match(await R.collectReadings(sql, { ...deps, now: Date.parse("2027-01-12T18:07:00Z") }), /closes for only 0 of 28, so no row/);
  assert.deepEqual(R.missedDays("coins", ["2027-01-01", "2027-01-04"]), ["2027-01-02", "2027-01-03"]);
  assert.deepEqual(R.missedDays("currencies", ["2027-01-01", "2027-01-05"]), ["2027-01-04"]);
});

test("the year-end figures are worked out once and kept; commodities use the contract's own change, not the joined chart's", async () => {
  const sql = (await migratedDb()) as Sql;
  const { nextSession } = await import("../nyse-calendar.ts");
  let d = "2027-01-04";
  for (let k = 0; k < 230; k++, d = nextSession(d)) {
    // The joined chart doubles at every step; the contract itself gains 0.1% a session.
    await sql`insert into estimates (kind, subject, slot, due_at, detail) values ('sig23-futures-day', 'day', ${d}, now(), ${JSON.stringify({ day: d, rows: R.COMMODITIES.map((id) => [id, 1, 2 ** (k % 30)]) })}::jsonb)`;
    await sql`insert into estimates (kind, subject, slot, due_at, detail) values ('explosive-direction-roll-clean-day', 'x', ${d}, now(), ${JSON.stringify({ day: d, rows: R.COMMODITIES.map((id) => ({ id, roll: false, barD1: 0.001 })) })}::jsonb)`;
  }
  const now = Date.parse("2028-01-06T00:07:00Z");
  assert.equal(R.lookDue(Date.parse("2028-01-03T00:00:00Z")), null);
  assert.equal(R.lookDue(now), "2027-12-31");
  const got = (await R.describeReadings(sql, now)) as unknown as { ok: boolean; kept: boolean; markets: Record<string, { verdict: string; note?: string; rule: { cash: { perDay: number; days: number } } }> };
  assert.ok(got.ok && !got.kept);
  near(got.markets.commodities.rule.cash.perDay, 0.001 - 0.0005 / got.markets.commodities.rule.cash.days, 1e-9);
  assert.match(got.markets.coins.note!, /under the floor/);
  assert.match(got.markets.commodities.verdict, /no verdict/);
  assert.equal(((await R.describeReadings(sql, now + 86400_000)) as { kept: boolean }).kept, true);
});

// ---- audit32 (2026-12-30-audit32-currency-end-price)
test("a currency's row keeps the end of its day, the next weekday's open, and gains run from end to end", async () => {
  const sql = (await migratedDb()) as Sql;
  await R.setReadingsMode(sql, true, NOW);
  const withOpens = (running: number | null) => {
    const c = chart("2027-01-11", true), q = c.chart.result[0].indicators.quote[0], open: Array<number | null> = q.close.map(() => 1.5);
    open[open.length - 1] = running;
    return { chart: { result: [{ ...c.chart.result[0], indicators: { quote: [{ ...q, open }] } }] } };
  };
  let asked = 0;
  const run = (now: number, running: number | null) => R.collectReadings(sql, { now, pauseMs: 0, budgetMs: 60_000, pairs, spy, fetch: async (u) => (u.includes("%3DX") && asked++, json(u.includes("%3DX") ? withOpens(running) : { chart: { result: [] } })) });
  const early = Date.parse("2027-01-12T01:07:00Z");
  // The next day's bar has no open yet: read, kept for its reading, and asked again three hours later.
  await run(early, null);
  await run(early, null);
  assert.equal((await rows(sql, "sig23-fx-day")).length, 0);
  assert.equal(asked, 46);
  await run(early + 3 * 3600_000 + 60_000, 7);
  await run(early + 3 * 3600_000 + 120_000, 7);
  const [fx] = await rows(sql, "sig23-fx-day");
  assert.equal(fx.detail.rows.length, 46);
  assert.ok(fx.detail.rows.every((r) => (r as unknown[])[3] === 7 && r[2] !== 7 && r[2] !== 999));
  const day = (e?: number): Day => ({ day: "2027-01-11", cells: new Map<string, Cell>([["A", { v: 1, c: 100, ...(e ? { e } : {}) }]]) });
  const days = [day(), day(200), day(210)];
  near(R.endToEnd(days)("A", 1), 0.05);
  assert.equal(R.endToEnd(days)("A", 0), null, "a row from before the change gives no gain");
});

test("a pair whose end of day never comes keeps its reading and is written without one", async () => {
  const sql = (await migratedDb()) as Sql;
  await R.setReadingsMode(sql, true, NOW);
  const c = chart("2027-01-11", true), r = c.chart.result[0], cut = { chart: { result: [{ ...r, timestamp: r.timestamp.slice(0, -1) }] } };
  for (let i = 0; i < 9; i++) await R.collectReadings(sql, { now: Date.parse("2027-01-12T01:07:00Z") + i * 1.6 * 3600_000, pauseMs: 0, budgetMs: 60_000, pairs, spy, fetch: async (u) => json(u.includes("%3DX") ? cut : { chart: { result: [] } }) });
  await R.collectReadings(sql, { now: Date.parse("2027-01-12T18:07:00Z"), pauseMs: 0, budgetMs: 60_000, pairs, spy, fetch: async (u) => json(u.includes("%3DX") ? cut : { chart: { result: [] } }) });
  const [fx] = await rows(sql, "sig23-fx-day");
  assert.ok(fx && fx.detail.rows.length === 46 && fx.detail.rows.every((x) => x.length === 3));
});
