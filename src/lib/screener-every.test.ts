// screener2: every stock in the Screener. Made-up stores and Yahoo-shaped answers: no outside host is contacted.
import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedDb } from "./test-pglite.ts";
import {
  bandOf, cleanEveryQuery, dollarVolume, exchangeOf, kindOf, liquidityOf, measurePack, mergePack, parseSparkSeries, shownRank, whereOf, whyText, type Pack,
} from "./screener-every.ts";

const t = (day: string) => Date.parse(`${day}T14:30:00Z`) / 1000;
/** n weekdays of closes ending on `end`, from a function of the index. */
function series(n: number, end: string, f: (i: number) => number): { d: string[]; c: number[] } {
  const d: string[] = [];
  let ms = Date.parse(`${end}T00:00:00Z`);
  while (d.length < n) {
    const w = new Date(ms).getUTCDay();
    if (w !== 0 && w !== 6) d.unshift(new Date(ms).toISOString().slice(0, 10));
    ms -= 86_400_000;
  }
  return { d, c: d.map((_, i) => f(i)) };
}

test("a spark answer becomes each symbol's whole series, with the session volume only when it is the newest bar's", () => {
  const json = { spark: { result: [
    { symbol: "abc", response: [{ meta: { regularMarketVolume: 1200, regularMarketTime: t("2026-12-18") + 3600 }, timestamp: [t("2026-12-16"), t("2026-12-17"), t("2026-12-18")], indicators: { quote: [{ close: [1, null, 1.2] }] } }] },
    { symbol: "OLD", response: [{ meta: { regularMarketVolume: 9, regularMarketTime: t("2026-12-19") }, timestamp: [t("2026-12-17"), t("2026-12-18")], indicators: { quote: [{ close: [5, 6] }] } }] },
  ] } };
  const got = parseSparkSeries(json);
  assert.deepEqual(got.get("ABC"), { d: ["2026-12-16", "2026-12-18"], c: [1, 1.2], vol: 1200, volDay: "2026-12-18" });
  assert.deepEqual(got.get("OLD"), { d: ["2026-12-17", "2026-12-18"], c: [5, 6], vol: null, volDay: null });
});

test("packs merge on their days; a short answer on another share basis is not merged and asks for the long range", () => {
  const old: Pack = { d: ["2026-12-15", "2026-12-16", "2026-12-17"], c: [10, 11, 12], v: [100, null, 300] };
  const same = mergePack(old, { d: ["2026-12-17", "2026-12-18"], c: [12.01, 13], vol: 500, volDay: "2026-12-18" }, { long: false });
  assert.equal(same.reseed, false);
  assert.deepEqual(same.pack, { d: ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"], c: [10, 11, 12.01, 13], v: [100, null, 300, 500] });
  // A 1-for-10 split the stored closes have not seen: the answer is ten times the stored closes.
  const split = mergePack(old, { d: ["2026-12-16", "2026-12-17", "2026-12-18"], c: [110, 120, 130] }, { long: false });
  assert.equal(split.reseed, true);
  assert.deepEqual(split.pack, old);
  // A long answer replaces the stored closes outright and keeps the volumes by day.
  const long = mergePack(old, { d: ["2026-12-16", "2026-12-17", "2026-12-18"], c: [110, 120, 130] }, { long: true });
  assert.equal(long.reseed, false);
  assert.deepEqual(long.pack, { d: ["2026-12-16", "2026-12-17", "2026-12-18"], c: [110, 120, 130], v: [null, 300, null] });
});

test("a pack keeps about 400 calendar days behind its newest close", () => {
  const s = series(400, "2026-12-18", (i) => 10 + i / 100);
  const m = mergePack(null, s, { long: true });
  assert.ok(m.pack.d[0] >= "2025-11-13", m.pack.d[0]);
  assert.equal(m.pack.d[m.pack.d.length - 1], "2026-12-18");
});

test("kinds, exchanges and size bands", () => {
  assert.equal(kindOf("Apple Inc", "s"), "stock");
  assert.equal(kindOf("Anything", "s", true), "fund");
  assert.equal(kindOf("Taiwan Semiconductor", "a"), "adr");
  assert.equal(kindOf("Foo Corp Warrants"), "other");
  assert.equal(kindOf("Bar Holdings 6.5% Series A Preferred"), "other");
  assert.equal(kindOf("iShares Something ETF"), "fund");
  assert.equal(kindOf("Roche Holding AG Sponsored ADR"), "adr");
  assert.equal(kindOf("Hemp Inc"), "stock");
  assert.equal(exchangeOf("otc", "XNYS", "N"), "otc");
  assert.equal(exchangeOf("listed", "XNYS"), "nyse");
  assert.equal(exchangeOf("listed", "", "Q"), "nasdaq");
  assert.equal(exchangeOf("listed", "XASE"), "american");
  assert.equal(exchangeOf("listed", "ZZZZ"), "other");
  assert.deepEqual([bandOf(12_000), bandOf(2_000), bandOf(500), bandOf(150), bandOf(50), bandOf(null)], ["large", "mid", "small", "micro", "nano", "nano"]);
});

test("liquidity: usual dollar volume from 5 or more stored sessions, else the one session; a thin BUY ranks under every liquid BUY", () => {
  assert.deepEqual(dollarVolume({ d: ["a", "b"], c: [2, 3], v: [null, 1000] }), { value: 3000, basis: "session" });
  const p: Pack = { d: ["1", "2", "3", "4", "5", "6"], c: [1, 1, 1, 1, 1, 1], v: [10, 20, 30, 40, 50, 1_000_000] };
  assert.deepEqual(dollarVolume(p), { value: 40, basis: "usual" });
  assert.equal(dollarVolume({ d: ["a"], c: [1], v: [null] }).value, null);
  assert.deepEqual([liquidityOf(5e6), liquidityOf(5e5), liquidityOf(5e4), liquidityOf(null)], ["liquid", "thin", "very-thin", null]);
  const strongLiquid = shownRank(2, "buy", 0.3, "liquid")!;
  const weakLiquid = shownRank(1, "buy", 0.01, "liquid")!;
  const strongThin = shownRank(2, "buy", 0.9, "thin")!;
  const watch = shownRank(-3, "watch", 3, "liquid")!;
  assert.ok(strongLiquid > weakLiquid && weakLiquid > strongThin && strongThin > watch, `${strongLiquid} ${weakLiquid} ${strongThin} ${watch}`);
  assert.equal(shownRank(-6, "none", 0, "very-thin"), shownRank(-6, "none", 0, "liquid"), "only a BUY is moved");
});

test("a listing's figures from its own closes: moves at 2, 6 and 21 closes, the usual-move figures at 64, the BUY rule at 210", () => {
  const spy = series(300, "2026-12-18", (i) => 400 + i * 0.1).d.map((d, i) => ({ day: d, close: 400 + i * 0.1 }));
  const short = series(30, "2026-12-18", (i) => 10 + i * 0.1);
  const m30 = measurePack({ ...short, v: short.d.map(() => null) }, spy);
  assert.equal(m30.day, "2026-12-18");
  assert.ok(m30.ret1! > 0 && m30.ret5! > 0 && m30.ret20! > 0);
  assert.equal(m30.z, null);
  assert.equal(m30.verdict, null);
  assert.equal(whyText({ bars: m30.bars, source: "yahoo-wide", inScan: false, hasVerdict: false, hasZ: false }), "30 daily closes stored: the usual-move figures need 64, the BUY rule 210.");
  // A steady climb with a wiggle: 260 closes read the indicator rule (a verdict code, BUY or NOT A BUY).
  const long = series(260, "2026-12-18", (i) => 20 + i * 0.08 + Math.sin(i / 3) * 0.4);
  const vol = long.d.map(() => 1000);
  const m = measurePack({ ...long, v: vol }, spy);
  assert.equal(m.bars, 260);
  assert.ok(m.z != null);
  assert.ok(m.verdict != null, "the rule reads it");
  assert.ok(m.relVol != null && Math.abs(m.relVol - 1) < 1e-9);
  // Another listing's stretch inside the series (dataaudit11 M2) is left out, not measured as a 50x jump.
  const c = long.c.slice();
  for (let i = 100; i < 110; i++) c[i] = c[i] * 50;
  const cleaned = measurePack({ d: long.d, c, v: vol }, spy);
  assert.equal(cleaned.bars, 250);
});

test("the query: today's fresh stocks and ADRs by default; every filter is a parameter", () => {
  const q = cleanEveryQuery({});
  assert.equal(q.fresh, "today");
  assert.equal(q.sort, "size");
  const w = whereOf(q, "2026-12-18", "2026-12-14");
  assert.equal(w.sql, "where day >= $1::date and kind in ('stock', 'adr')");
  assert.deepEqual(w.params, ["2026-12-18"]);
  const all = whereOf(cleanEveryQuery({ fresh: "older", kind: "all", band: "nano", exchange: "otc", minPrice: "1", maxPrice: 5, reading: "buy", liquidity: "thin", q: "hemp'; drop" }), "2026-12-18", "2026-12-14");
  assert.match(all.sql, /day is null or day < \$1::date/);
  assert.doesNotMatch(all.sql, /drop/);
  assert.deepEqual(all.params.slice(0, 6), ["2026-12-14", "nano", "otc", 1, 5, "thin"]);
  assert.equal(cleanEveryQuery({ sort: "nope", band: "huge", pageSize: 5000 }).pageSize, 100);
  assert.equal(cleanEveryQuery({ sort: "nope" }).sort, "size");
});

test("built rows: a scan stock reads the scan's row and the Signal card's verdict; a wider name its own closes; a rotated OTC name says how old its close is", async () => {
  const sql = await migratedDb();
  const { buildScreenerRows, everyStockPage, writePacks, readEveryState } = await import("./screener-every.server.ts");
  const NOW = Date.parse("2026-12-19T15:00:00Z"); // a Saturday: the last session is 2026-12-18
  await sql`insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source) values
    ('BIG', 'BIG', 'Big Co', 'XNYS', 'listed', 'BIG', 101, 100, '2026-12-18', 'yahoo-scan'),
    ('MIDL', 'MIDL', 'Middle Inc', 'XNAS', 'listed', 'MIDL', 47.6, 47, '2026-12-18', 'yahoo-wide'),
    ('HEMP', 'HEMP', 'Hemp Inc', 'PINX', 'otc', null, 0.02, null, '2026-10-20', 'marketstack'),
    ('NOPX', 'NOPX', 'No Price', 'PINX', 'otc', 'NOPX', null, null, null, null),
    ('SHEL.L', 'SHEL.XLON', 'Shell', 'XLON', 'foreign', 'SHEL.L', 25, 24, '2026-12-18', 'yahoo-wide')`;
  await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('BIG', '2026-12-18', 101, 0.01, 0.02, 0.05, 0.8, false, false, true, false)`;
  await sql`insert into kv (key, value) values ('signals1-today', ${JSON.stringify({ day: "2026-12-18", all: { BIG: ["buy", 4.2, 1] } })}::jsonb)`;
  const s = series(260, "2026-12-18", (i) => 20 + i * 0.1 + Math.sin(i / 3) * 0.4);
  const spy = series(300, "2026-12-18", (i) => 400 + i * 0.05);
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', d::date, c, 'test' from unnest(${spy.d}::text[], ${spy.c}::float8[]) as x(d, c)`;
  await writePacks(sql, [{ symbol: "MIDL", pack: { ...s, v: s.d.map(() => 10_000) }, longRead: "2026-12-18", reseed: false }]);
  const deps = { now: () => NOW, markets: [{ s: "BIG", n: "Big Co", cap: 50_000 }], small: [{ s: "MIDL", n: "Middle Inc", cap: 800 }], directory: [["BIG", "Big Co", "N", "s", 0], ["MIDL", "Middle Inc", "Q", "s", 0]] as Array<readonly [string, string, string, string, 0 | 1]>, gate: { shown: true, every: 56 } };
  const note = await buildScreenerRows(sql, { until: NOW + 100_000, deps });
  assert.match(note, /lap done: 3 US listings with a price \(2 closed 2026-12-18/);
  const rows = await sql<Record<string, unknown>>`select symbol, exchange, band, source, day::text as day, verdict, ret1, z, liquidity, why from screener_rows order by symbol`;
  assert.deepEqual(rows.map((r) => r.symbol), ["BIG", "HEMP", "MIDL"], "the foreign listing and the one with no close are not in it");
  const by = Object.fromEntries(rows.map((r) => [r.symbol, r]));
  assert.equal(by.BIG.source, "scan");
  assert.equal(by.BIG.verdict, 1);
  assert.equal(by.BIG.band, "large");
  assert.equal(by.MIDL.exchange, "nasdaq");
  assert.equal(by.MIDL.band, "small");
  assert.ok(by.MIDL.verdict != null && by.MIDL.z != null);
  assert.equal(by.MIDL.liquidity, "thin", "about $46 x 10,000 shares a day");
  assert.equal(by.HEMP.day, "2026-10-20");
  assert.match(String(by.HEMP.why), /Marketstack's rotation \(about every 56 sessions\): no daily history/);
  // A second build changes nothing it does not have to.
  const again = await buildScreenerRows(sql, { until: NOW + 100_000, deps });
  assert.match(again, /0 rows changed/);
  // The page: today's by default (the rotated OTC name is under "older"), largest first.
  const page = await everyStockPage(sql, {}, NOW);
  assert.deepEqual(page.rows.map((r) => r.symbol), ["BIG", "MIDL"]);
  assert.equal(page.counts?.rows, 3);
  const older = await everyStockPage(sql, { fresh: "older", exchange: "otc" }, NOW);
  assert.deepEqual(older.rows.map((r) => [r.symbol, r.behind]), [["HEMP", 41]]);
  const buys = await everyStockPage(sql, { reading: "buy", fresh: "any" }, NOW);
  assert.ok(buys.rows.some((r) => r.symbol === "BIG"));
  assert.equal((await readEveryState(sql)).cursor, "");
});

test("the Yahoo read stores a year of closes for a US listing on its first read, five days after, and never for a foreign one", async () => {
  const sql = await migratedDb();
  const { runUniverse } = await import("./universe-wide.server.ts");
  const { readPacks } = await import("./screener-every.server.ts");
  const NOW = Date.parse("2026-12-10T12:00:00Z");
  const ranges: string[] = [];
  const fetch = async (url: string) => {
    const u = new URL(url);
    ranges.push(u.searchParams.get("range") ?? "");
    const symbols = (u.searchParams.get("symbols") ?? "").split(",");
    const days = u.searchParams.get("range") === "1y" ? series(250, "2026-12-09", (i) => 5 + i / 100) : series(5, "2026-12-09", (i) => 7.45 + i / 100);
    const body = { spark: { result: symbols.map((s) => ({ symbol: s, response: [{ meta: { regularMarketVolume: 777, regularMarketTime: t("2026-12-09") + 3600 }, timestamp: days.d.map(t), indicators: { quote: [{ close: days.c }] } }] })) } };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  await sql`insert into marketstack_tickers (symbol, mic, name, country_code, has_eod, us) values ('SHEL.XLON', 'XLON', 'Shell', 'GB', true, false)`;
  const listed = async () => [{ symbol: "ZOOM", name: "Zoom" }];
  const run = await runUniverse(sql, { until: NOW + 200_000, deps: { fetch, now: () => NOW, gapMs: 0, listed, mainScan: new Set() } });
  assert.match(run.note, /daily history: 1 US listings' closes stored, \d+ requests asked a year/);
  const packs = await readPacks(sql, ["ZOOM", "SHEL.L"]);
  assert.equal(packs.get("ZOOM")?.pack.d.length, 250);
  assert.equal(packs.get("ZOOM")?.pack.v.at(-1), 777);
  assert.equal(packs.get("ZOOM")?.longRead, "2026-12-09");
  assert.equal(packs.has("SHEL.L"), false);
  assert.ok(ranges.includes("1y"));
  // The next session: five days, added on.
  ranges.length = 0;
  const NEXT = Date.parse("2026-12-11T12:00:00Z");
  const fetch2 = async (url: string) => {
    const u = new URL(url);
    ranges.push(u.searchParams.get("range") ?? "");
    const symbols = (u.searchParams.get("symbols") ?? "").split(",");
    const days = series(5, "2026-12-10", (i) => 7.46 + i / 100);
    const body = { spark: { result: symbols.map((s) => ({ symbol: s, response: [{ timestamp: days.d.map(t), indicators: { quote: [{ close: days.c }] } }] })) } };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  await runUniverse(sql, { until: NEXT + 200_000, deps: { fetch: fetch2, now: () => NEXT, gapMs: 0, listed, mainScan: new Set() } });
  assert.ok(ranges.length >= 1 && ranges.every((r) => r === "5d"), ranges.join(","));
  const after = await readPacks(sql, ["ZOOM"]);
  assert.equal(after.get("ZOOM")?.pack.d.at(-1), "2026-12-10");
  assert.equal(after.get("ZOOM")?.pack.d.length, 251);
});

test("the forward record (2026-12-20-screener2-wide-indicator-forward): once per session, 8 hours after its close, outside-scan names the rule read", async () => {
  const sql = await migratedDb();
  const { buildScreenerRows, writePacks, FORWARD_KIND } = await import("./screener-every.server.ts");
  await sql`insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source) values
    ('MIDL', 'MIDL', 'Middle Inc', 'XNAS', 'listed', 'MIDL', 46.3, 46, '2026-12-21', 'yahoo-wide')`;
  const s = series(260, "2026-12-21", (i) => 20 + i * 0.1 + Math.sin(i / 3) * 0.4);
  const spy = series(300, "2026-12-21", (i) => 400 + i * 0.05);
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', d::date, c, 'test' from unnest(${spy.d}::text[], ${spy.c}::float8[]) as x(d, c)`;
  await writePacks(sql, [{ symbol: "MIDL", pack: { ...s, v: s.d.map(() => 50_000) }, longRead: "2026-12-21", reseed: false }]);
  const deps = (now: number) => ({ now: () => now, markets: [], small: [], directory: [], gate: { shown: true, every: null } });
  const early = Date.parse("2026-12-21T23:30:00Z");
  assert.doesNotMatch(await buildScreenerRows(sql, { until: early + 100_000, deps: deps(early) }), /forward record/);
  const later = Date.parse("2026-12-22T06:00:00Z");
  assert.match(await buildScreenerRows(sql, { until: later + 100_000, deps: deps(later) }), /forward record written \(1 names outside the scan\)/);
  assert.doesNotMatch(await buildScreenerRows(sql, { until: later + 200_000, deps: deps(later + 60_000) }), /forward record/);
  const [row] = await sql<{ n: number; detail: { registerId: string; rows: unknown[][] } }>`select quoted as n, detail from estimates where kind = ${FORWARD_KIND}`;
  assert.equal(row.detail.registerId, "2026-12-20-screener2-wide-indicator-forward");
  assert.equal(row.detail.rows[0][0], "MIDL");
  assert.equal(row.detail.rows[0][5], "liquid", "about $46 x 50,000 shares a day");
});

test("the census reads every store once and fails part by part, never as a whole", async () => {
  const sql = await migratedDb();
  const { storeCensus } = await import("./screener-every.server.ts");
  await sql`insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source, read_at) values
    ('OTCA', 'OTCA', 'Otc A', 'PINX', 'otc', 'OTCA', 1, 1, '2026-12-17', 'yahoo-wide', '2026-12-18T22:00:00Z')`;
  const c = await storeCensus(sql, Date.parse("2026-12-19T15:00:00Z"));
  assert.equal(c.last, "2026-12-18");
  for (const k of ["scan", "closesDaily", "marketstackEod", "marketstackHistory", "universe", "universeBars", "behind", "byDay"]) assert.ok(c[k] != null && !(c[k] as { error?: string }).error, `${k}: ${JSON.stringify(c[k])}`);
  assert.deepEqual((c.behind as Array<Record<string, unknown>>)[0], { venue: "otc", asked_after_close_older_bar: 1, within_3h: 1, previous_session: 1 });
});
