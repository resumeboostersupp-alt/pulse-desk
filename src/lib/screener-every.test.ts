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
  const midl = { symbol: "MIDL", pack: { ...s, v: s.d.map(() => 10_000) }, longRead: "2026-12-18", reseed: false };
  assert.equal(await writePacks(sql, [midl]), 1);
  // pipeline3 stage B: the same pack again is not rewritten (the row keeps its version); a changed one is.
  const xmin = async () => String((await sql<{ x: string }>`select xmin::text as x from universe_bars where symbol = 'MIDL'`)[0].x);
  const first = await xmin();
  assert.equal(await writePacks(sql, [midl]), 0);
  assert.equal(await xmin(), first, "an unchanged pack keeps its row version");
  assert.equal(await writePacks(sql, [{ ...midl, reseed: true }]), 1);
  assert.equal(await writePacks(sql, [midl]), 1);
  assert.notEqual(await xmin(), first);
  const deps = { now: () => NOW, markets: [{ s: "BIG", n: "Big Co", cap: 50_000 }], small: [{ s: "MIDL", n: "Middle Inc", cap: 800 }], directory: [["BIG", "Big Co", "N", "s", 0], ["MIDL", "Middle Inc", "Q", "s", 0], ["SPY", "SPDR S&P 500 ETF Trust", "P", "f", 1]] as Array<readonly [string, string, string, string, 0 | 1]>, gate: { shown: true, every: 56 } };
  const note = await buildScreenerRows(sql, { until: NOW + 100_000, deps });
  assert.match(note, /lap done: 4 US listings with a price \(3 closed 2026-12-18/);
  assert.match(note, /Screener covers 4 of 4 US symbols we hold a price for \(3 before this check; 1 added from the other stores\); 1 left out: 1 listed outside the US/);
  const rows = await sql<Record<string, unknown>>`select symbol, exchange, band, source, day::text as day, verdict, ret1, z, liquidity, why from screener_rows order by symbol`;
  assert.deepEqual(rows.map((r) => r.symbol), ["BIG", "HEMP", "MIDL", "SPY"], "the foreign listing and the one with no close are not in it; SPY, held only in closes_daily, is added");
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
  assert.equal(page.counts?.rows, 4);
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

// ------------------------------------------------------------------ stage B

test("stage B: store spellings are normalised and every left-out symbol has a named reason", async () => {
  const { normaliseSymbol, leftOutReason } = await import("./screener-every.ts");
  assert.equal(normaliseSymbol("brk.b"), "BRK-B");
  assert.equal(normaliseSymbol("AAPL@iex"), "AAPL");
  assert.equal(normaliseSymbol("SHEL.XLON"), "SHEL.XLON");
  assert.equal(normaliseSymbol("7203.T"), "7203.T");
  const last = "2026-12-18";
  const r = (s: string, a: Partial<Parameters<typeof leftOutReason>[1]> = {}) => leftOutReason(s, { newest: last, last, shown: true, ...a });
  assert.equal(r("^VIX"), "not-a-stock");
  assert.equal(r("GC=F"), "not-a-stock");
  assert.equal(r("BTC-USD"), "not-a-stock");
  assert.equal(r("SHEL.XLON"), "foreign");
  assert.equal(r("7203.T"), "foreign");
  assert.equal(r("SHEL", { foreign: true }), "foreign");
  assert.equal(r("ZVZZT"), "test");
  assert.equal(r("ACME-WS"), "warrant-right-unit");
  assert.equal(r("OLD", { newest: "2026-11-01" }), "dead");
  assert.equal(r("MSO", { onlyMarketstack: true, shown: false }), "marketstack-hidden");
  assert.equal(r("MSO", { onlyMarketstack: true, shown: true }), null);
  assert.equal(r("HIST", { hasClose: false }), "no-close");
  assert.equal(r("BRK-B"), null);
});

test("stage B: catch-up rounds are due 5 and 14 hours after the close; the seed lane's days to full coverage", async () => {
  const { catchupRoundsDue, seedDays } = await import("./universe-wide.server.ts");
  assert.equal(catchupRoundsDue("2026-12-18", Date.parse("2026-12-18T23:00:00Z")), 0);
  assert.equal(catchupRoundsDue("2026-12-18", Date.parse("2026-12-19T02:30:00Z")), 1);
  assert.equal(catchupRoundsDue("2026-12-18", Date.parse("2026-12-19T12:00:00Z")), 2);
  assert.equal(seedDays(0, 31_000), 0);
  // 31,000 asked a session is 1,550 requests; two catch-up rounds of up to half each leave 900, 18,000 listings a day.
  assert.equal(seedDays(17_000, 31_000), 1);
  assert.equal(seedDays(40_000, 31_000), 3);
});

function sparkFetch(end: () => string, opts: { omit?: Set<string>; log?: string[] } = {}) {
  return async (url: string) => {
    const u = new URL(url);
    const range = u.searchParams.get("range") ?? "";
    const asked = (u.searchParams.get("symbols") ?? "").split(",");
    opts.log?.push(`${range}:${asked.join(",")}`);
    const symbols = asked.filter((s) => !opts.omit?.has(s));
    const days = range === "1y" ? series(250, end(), (i) => 5 + i / 100) : series(5, end(), (i) => 7.45 + i / 100);
    const body = { spark: { result: symbols.map((s) => ({ symbol: s, response: [{ timestamp: days.d.map(t), indicators: { quote: [{ close: days.c }] } }] })) } };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
}

test("stage B catch-up: a listing whose bar was not posted when it was asked is asked once more after the close + 5 h, and is then priced at that close", async () => {
  const sql = await migratedDb();
  const { runUniverse, readUniverseState } = await import("./universe-wide.server.ts");
  await sql`insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source) values
    ('OTCA', 'OTCA', 'Otc A', 'PINX', 'otc', 'OTCA', 1, 1, '2026-12-17', 'yahoo-wide'),
    ('OTCB', 'OTCB', 'Otc B', 'PINX', 'otc', 'OTCB', 2, 2, '2026-12-17', 'yahoo-wide')`;
  let end = "2026-12-17";
  const log: string[] = [];
  const omit = new Set<string>();
  const run = (iso: string) => runUniverse(sql, { until: Date.parse(iso) + 200_000, deps: { fetch: sparkFetch(() => end, { log, omit }), now: () => Date.parse(iso), gapMs: 0, listed: async () => [], mainScan: new Set() } });
  // 90 minutes after the close: Yahoo's newest bar is still the 17th.
  await run("2026-12-18T22:30:00Z");
  const first = await sql<{ symbol: string; price_day: string; yahoo_asked: string }>`select symbol, price_day::text as price_day, yahoo_asked::text as yahoo_asked from universe_names order by symbol`;
  assert.deepEqual(first.map((r) => [r.price_day, r.yahoo_asked]), [["2026-12-17", "2026-12-18"], ["2026-12-17", "2026-12-18"]]);
  // Four hours after the close: no round is due, nothing is asked.
  log.length = 0;
  await run("2026-12-19T01:00:00Z");
  assert.deepEqual(log, []);
  // Five and a half hours after: Yahoo has the 18th for OTCA; OTCB still answers nothing (no try counted).
  end = "2026-12-18";
  omit.add("OTCB");
  const caught = await run("2026-12-19T02:30:00Z");
  assert.match(caught.note, /catch-up for 2026-12-18: 2 listings asked again, 1 now priced at that close/);
  const after = await sql<{ symbol: string; price_day: string; yahoo_tries: number }>`select symbol, price_day::text as price_day, yahoo_tries from universe_names order by symbol`;
  assert.deepEqual(after.map((r) => [r.symbol, r.price_day, r.yahoo_tries]), [["OTCA", "2026-12-18", 0], ["OTCB", "2026-12-17", 0]]);
  // The round is done: a later pass before the next round asks nothing; the round 14 h after asks OTCB once more.
  log.length = 0;
  await run("2026-12-19T04:00:00Z");
  assert.deepEqual(log, []);
  await run("2026-12-19T11:30:00Z");
  assert.deepEqual((log as string[]).map((l) => l.split(":")[1]), ["OTCB"]);
  assert.equal((await readUniverseState(sql)).catchup?.done, 2);
});

test("stage B seed lane: a listing the daily read already asked this session still gets its year, and a miss is asked once a session", async () => {
  const sql = await migratedDb();
  const { runUniverse } = await import("./universe-wide.server.ts");
  const { readPacks } = await import("./screener-every.server.ts");
  await sql`insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source, yahoo_asked) values
    ('LSTD', 'LSTD', 'Listed', 'XNAS', 'listed', 'LSTD', 9, 9, '2026-12-18', 'yahoo-wide', '2026-12-18'),
    ('GONE', 'GONE', 'Gone', 'XNAS', 'listed', 'GONE', 3, 3, '2026-12-18', 'yahoo-wide', '2026-12-18')`;
  const log: string[] = [];
  const run = (iso: string) => runUniverse(sql, { until: Date.parse(iso) + 200_000, deps: { fetch: sparkFetch(() => "2026-12-18", { log, omit: new Set(["GONE"]) }), now: () => Date.parse(iso), gapMs: 0, listed: async () => [], mainScan: new Set() } });
  const one = await run("2026-12-19T15:00:00Z");
  assert.match(one.note, /1 listings given their first year/);
  assert.deepEqual(log, ["1y:GONE,LSTD"]);
  assert.equal((await readPacks(sql, ["LSTD"])).get("LSTD")?.pack.d.length, 250);
  log.length = 0;
  await run("2026-12-19T16:00:00Z");
  assert.deepEqual(log, [], "the year is stored and the miss is on the session's list");
});

test("stage B completeness: every US symbol any store holds a price for is in the Screener's rows or counted under a named reason", async () => {
  const sql = await migratedDb();
  const { buildScreenerRows, readEveryState, reconText } = await import("./screener-every.server.ts");
  const { normaliseSymbol } = await import("./screener-every.ts");
  const NOW = Date.parse("2026-12-19T15:00:00Z");
  await sql`insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source) values
    ('BIG', 'BIG', 'Big Co', 'XNYS', 'listed', 'BIG', 101, 100, '2026-12-18', 'yahoo-wide'),
    ('SHEL.L', 'SHEL.XLON', 'Shell', 'XLON', 'foreign', 'SHEL.L', 25, 24, '2026-12-18', 'yahoo-wide')`;
  await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('BIG', '2026-12-18', 101, 0.01, 0.02, 0.05, 0.8, false, false, true, false)`;
  await sql`insert into closes_daily (symbol, day, close, source) values ('SPY', '2026-12-18', 600, 't'), ('^VIX', '2026-12-18', 15, 't'), ('GC=F', '2026-12-18', 2000, 't'), ('BRK.B', '2026-12-18', 480, 't'), ('OLDCO', '2026-09-01', 4, 't')`;
  await sql`insert into kv (key, value) values ('day-quotes', ${JSON.stringify({ day: "2026-12-18", rows: { NEWCO: [5, 4.9, 1000], ZVZZT: [10, 10, 0], BIG: [101, 100, 5000] } })}::jsonb),
    ('screen-wide', ${JSON.stringify({ day: "2026-12-18", flagged: [{ symbol: "WIDE1", close: 3, ret1: 0.2, z: 3, flags: ["surge"] }] })}::jsonb)`;
  await sql`insert into marketstack_tickers (symbol, mic, name, country_code, has_eod, us) values
    ('MSONLY', 'XNAS', 'Ms Only', 'US', true, true), ('VOD.XLON', 'XLON', 'Vodafone', 'GB', true, false), ('ACME.WS', 'XNYS', 'Acme Warrants', 'US', true, true), ('HISTO', 'XNAS', 'Histo', 'US', true, true)`;
  await sql`insert into marketstack_eod (symbol, day, close) values ('MSONLY', '2026-12-17', 7), ('VOD.XLON', '2026-12-18', 0.7), ('ACME.WS', '2026-12-18', 0.1)`;
  await sql`insert into marketstack_bars (symbol, first_day, last_day, n, body) values ('HISTO', '2025-12-01', '2026-12-10', 250, '\\x00'::bytea)`;
  await sql`insert into price_points (symbol, kind, at, price) values ('AAPL', 'equity', now() - interval '1 hour', 250), ('BTC-USD@coinbase', 'crypto', now() - interval '1 hour', 90000)`;
  const deps = { now: () => NOW, markets: [], small: [], directory: [["SPY", "SPDR S&P 500 ETF Trust", "P", "f", 1]] as Array<readonly [string, string, string, string, 0 | 1]>, gate: { shown: false, every: 56 } };
  const note = await buildScreenerRows(sql, { until: NOW + 100_000, deps });
  const s = await readEveryState(sql);
  const r = s.recon!;
  assert.ok(r, note);
  // Independently: every distinct symbol the stores hold (class shares normalised; foreign spellings kept as stored).
  const held = new Set<string>();
  const add = (x: string, keep = false) => held.add(keep ? x : normaliseSymbol(x));
  for (const x of ["BIG", "SPY", "^VIX", "GC=F", "BRK.B", "OLDCO", "NEWCO", "ZVZZT", "WIDE1", "MSONLY", "ACME.WS", "HISTO", "AAPL"]) add(x);
  add("SHEL.L", true);
  add("VOD.XLON", true);
  const reasons = Object.values(r.leftOut).reduce((a, b) => a + (b ?? 0), 0);
  assert.equal(r.unexplained, 0, "a stored US symbol is neither in the rows nor under a reason");
  assert.equal(r.covered, r.held);
  assert.equal(r.held + reasons, held.size, JSON.stringify(r));
  const rows = new Set((await sql<{ symbol: string }>`select symbol from screener_rows`).map((x) => String(x.symbol)));
  const examples = new Set(Object.values(r.leftOutExamples).flat());
  for (const x of held) assert.ok(rows.has(x) || examples.has(x), `${x} is neither listed nor under a reason`);
  assert.deepEqual([...rows].sort(), ["AAPL", "BIG", "BRK-B", "NEWCO", "SPY", "WIDE1"]);
  assert.deepEqual(r.leftOut, { foreign: 2, "not-a-stock": 2, test: 1, dead: 1, "warrant-right-unit": 1, "marketstack-hidden": 2 });
  assert.equal(r.added, 5);
  assert.equal(r.coveredBefore, 1);
  const src = await sql<{ symbol: string; source: string; day: string }>`select symbol, source, day::text as day from screener_rows where source like 'store:%' order by symbol`;
  assert.deepEqual(src.map((x) => [x.symbol, x.source]), [["AAPL", "store:pricePoints"], ["BRK-B", "store:closesDaily"], ["NEWCO", "store:dayQuotes"], ["SPY", "store:closesDaily"], ["WIDE1", "store:wideScan"]]);
  assert.match(String(reconText(r)), /^Screener covers 6 of 6 US symbols we hold a price for \(1 before this check; 5 added from the other stores\); 9 left out: 2 listed outside the US; 2 not a stock/);
  // A second lap keeps the added rows (the build's own clean-up leaves them to the reconciliation).
  await buildScreenerRows(sql, { until: NOW + 200_000, deps: { ...deps, now: () => NOW + 60_000 } });
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from screener_rows`)[0].n, 6);
});

test("stage B: the page's coverage line says how many have every figure and when the rest fill", async () => {
  const { coverageLine } = await import("./screener-every.ts");
  assert.equal(coverageLine({ rows: 25_676, measuredToday: 3_318, figures: 4_200, waiting: 20_000, etaDays: 2 }), "Figures for 4,200 of 25,676; 20,000 fill over the next 2 days (their first year of closes is being asked for); 1,476 have under 3 months of closes on record or no free daily history, so they show their close and day move only.");
  assert.equal(coverageLine({ rows: 10, measuredToday: 10, figures: 10 }), "Figures for all 10.");
  assert.equal(coverageLine({ rows: 10, measuredToday: 2, figures: 4, waiting: 6, etaDays: 1 }), "Figures for 4 of 10; 6 fill over the next day (their first year of closes is being asked for).");
});

// ------------------------------------------------------------------ screener4 (S1, S2)

/** A listing that trades every other weekday: `n` closes ending on `end`. */
function sparse(n: number, end: string): { d: string[]; c: number[] } {
  const all = series(n * 2, end, (i) => 3 + i / 500);
  const d = all.d.filter((_, i) => (all.d.length - 1 - i) % 2 === 0);
  return { d, c: d.map((_, i) => 3 + i / 250) };
}

test("screener4: a listing trading every session keeps 400 days; one trading on fewer sessions keeps its newest 260 closes within 800 days", async () => {
  const { keptDays, PACK_KEEP_DAYS, KEEP_MIN_CLOSES, PACK_MAX_DAYS } = await import("./screener-every.ts");
  const daily = series(560, "2026-12-18", () => 1).d;
  const k = keptDays(daily);
  assert.ok(k[0] >= "2025-11-13" && k.length < daily.length && k.length > 250, `${k[0]} ${k.length}`);
  const thin = sparse(400, "2026-12-18").d;
  const kt = keptDays(thin);
  assert.equal(kt.length, KEEP_MIN_CLOSES);
  assert.ok(Date.parse(`${kt.at(-1)}T00:00:00Z`) - Date.parse(`${kt[0]}T00:00:00Z`) > PACK_KEEP_DAYS * 86_400_000);
  const rare = series(600, "2026-12-18", () => 1).d.filter((_, i) => i % 5 === 0);
  const kr = keptDays(rare);
  assert.ok(Date.parse(`${kr.at(-1)}T00:00:00Z`) - Date.parse(`${kr[0]}T00:00:00Z`) <= PACK_MAX_DAYS * 86_400_000);
  // A two-year answer for a sparse listing gives it the 210 closes the rule needs; a pack's Marketstack mark is carried.
  const two = sparse(250, "2026-12-18");
  const m = mergePack({ d: two.d.slice(-120), c: two.c.slice(-120), v: two.d.slice(-120).map(() => null), ms: 3 }, two, { long: true });
  assert.equal(m.pack.d.length, 250);
  assert.equal(m.pack.ms, 3);
});

test("screener4 S1: every row without a reading is under exactly one named reason, and the lines say so", async () => {
  const { whyNoReading, whyNoSummary, whyNoLines, NO_READING_ORDER } = await import("./screener-scan.ts");
  const wk = "2026-12-14";
  const pack = (first: string, n: number, extra: Partial<{ last: string; longRead: boolean; reseed: boolean; vols: number }> = {}) => ({ first, last: "2026-12-18", n, vols: 1, longRead: true, reseed: false, ...extra });
  const base = { kind: "stock", day: "2026-12-18", verdict: null, inScan: false, bars: 0, pack: null, yahoo: true };
  const cases: Array<[string, Parameters<typeof whyNoReading>[0]]> = [
    ["read", { ...base, verdict: 1, bars: 250, pack: pack("2025-12-01", 250) }],
    ["scan-unread", { ...base, inScan: true }],
    ["stale", { ...base, day: "2026-12-01", pack: pack("2025-12-01", 250) }],
    ["no-free-history", { ...base, yahoo: false }],
    ["waiting", { ...base }],
    ["waiting", { ...base, pack: pack("2026-12-18", 1, { longRead: false }) }],
    ["history-behind", { ...base, bars: 250, pack: pack("2025-12-01", 250, { last: "2026-12-10" }) }],
    ["young", { ...base, bars: 120, pack: pack("2026-06-20", 120) }],
    ["sparse", { ...base, bars: 125, pack: pack("2025-12-10", 125) }],
    ["rule-not-read", { ...base, bars: 230, pack: pack("2025-12-01", 230) }],
  ];
  for (const [want, r] of cases) assert.equal(whyNoReading(r, wk) ?? "read", want, want);
  const rows = cases.map(([, r]) => r);
  const s = whyNoSummary(rows, { last: "2026-12-18", weekFrom: wk, at: "2026-12-20T00:00:00Z", sessionsAhead: (k) => `+${k}` });
  const total = s.read.n + NO_READING_ORDER.reduce((a, k) => a + s.reasons[k].n, 0);
  assert.equal(total, rows.length, "nothing is unexplained");
  assert.equal(s.reasons.waiting.n, 2);
  assert.equal(s.young.later, 1);
  assert.equal(s.young.lastDay, "+90");
  const lines = whyNoLines(s);
  assert.match(lines[0], /^1 of 10 listings carry a BUY \/ NOT A BUY reading/);
  assert.ok(lines.some((l) => /^2 its first year of daily closes has not been asked yet/.test(l)));
  assert.ok(lines.some((l) => /No kind is skipped/.test(l)));
});

test("screener4 S2: Marketstack's stored history fills volumes on agreeing days and older closes only for a short pack; split-adjusted; never when it disagrees", async () => {
  const { marketstackFill, msAdjusted, outsideRecord } = await import("./screener-scan.ts");
  // A 2-for-1 split on 2026-06-01: earlier unadjusted closes are twice today's basis, volumes half.
  const raw = series(500, "2026-12-18", () => 0).d.map((d) => ({ day: d, close: d < "2026-06-01" ? 20 : 10, volume: d < "2026-06-01" ? 500 : 1000, splitFactor: d === "2026-06-01" ? 2 : 1 }));
  const adj = msAdjusted(raw);
  assert.ok(adj.every((r) => r.close === 10 && r.volume === 1000), "one share basis");
  // A full Yahoo pack: volumes only, closes untouched.
  const full = series(260, "2026-12-18", () => 10.01);
  const f = marketstackFill({ ...full, v: full.d.map(() => null) }, adj);
  assert.equal(f.closes, 0);
  assert.equal(f.volumes, 260);
  assert.deepEqual(f.pack.c, full.c);
  assert.equal(f.pack.ms, undefined);
  assert.equal(outsideRecord(f.pack), false);
  // A short pack (Yahoo's year began late): older closes added and marked.
  const short = series(100, "2026-12-18", () => 10);
  const sh = marketstackFill({ ...short, v: short.d.map(() => null) }, adj);
  assert.ok(sh.closes > 100 && sh.pack.d.length >= 210, String(sh.pack.d.length));
  assert.ok((sh.pack.ms ?? 0) > 0);
  assert.equal(outsideRecord(sh.pack), true);
  // Another share basis or another listing: nothing merged.
  const off = marketstackFill({ ...short, c: short.c.map(() => 30), v: short.d.map(() => null) }, adj);
  assert.equal(off.why, "closes disagree");
});

test("screener4 S2: a listing whose year holds under 210 closes is asked two years once, stored, and marked outside the forward record", async () => {
  const sql = await migratedDb();
  const { runUniverse } = await import("./universe-wide.server.ts");
  const { readPacks, writePacks, buildScreenerRows, FORWARD_KIND } = await import("./screener-every.server.ts");
  const thin = sparse(135, "2026-12-18");
  await sql`insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source, yahoo_asked) values
    ('THIN', 'THIN', 'Thin Co', 'PINX', 'otc', 'THIN', ${thin.c.at(-1)!}, 3, '2026-12-18', 'yahoo-wide', '2026-12-18')`;
  await writePacks(sql, [{ symbol: "THIN", pack: { ...thin, v: thin.d.map(() => null) }, longRead: "2026-12-18", reseed: false }]);
  await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, bars, in_scan) values ('THIN', 'Thin Co', 'otc', 'otc', 'stock', 'nano', 3.5, '2026-12-18', 135, false)`;
  const log: string[] = [];
  const two = sparse(260, "2026-12-18");
  const fetch = async (url: string) => {
    const u = new URL(url);
    const range = u.searchParams.get("range") ?? "";
    const asked = (u.searchParams.get("symbols") ?? "").split(",");
    log.push(`${range}:${asked.join(",")}`);
    const days = range === "2y" ? two : sparse(3, "2026-12-18");
    const body = { spark: { result: asked.map((s) => ({ symbol: s, response: [{ timestamp: days.d.map(t), indicators: { quote: [{ close: days.c }] } }] })) } };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  const run = (iso: string) => runUniverse(sql, { until: Date.parse(iso) + 200_000, deps: { fetch, now: () => Date.parse(iso), gapMs: 0, listed: async () => [], mainScan: new Set() } });
  const one = await run("2026-12-19T15:00:00Z");
  assert.match(one.note, /two-year read for listings trading on fewer sessions: 1 asked, 1 stored/);
  assert.deepEqual(log, ["2y:THIN"]);
  assert.equal((await readPacks(sql, ["THIN"])).get("THIN")?.pack.d.length, 260);
  log.length = 0;
  await run("2026-12-19T16:00:00Z");
  assert.deepEqual(log, [], "asked two years once only");
  // The build reads it on its two years, marks the reading, and the forward record leaves it out.
  const spy = series(300, "2026-12-18", (i) => 400 + i * 0.05);
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', d::date, c, 'test' from unnest(${spy.d}::text[], ${spy.c}::float8[]) as x(d, c)`;
  const NOW = Date.parse("2026-12-19T15:00:00Z");
  const note = await buildScreenerRows(sql, { until: NOW + 100_000, deps: { now: () => NOW, markets: [], small: [], directory: [], gate: { shown: true, every: null } } });
  const [r] = await sql<{ verdict: number | null; reason: string | null; bars: number }>`select verdict, reason, bars from screener_rows where symbol = 'THIN'`;
  assert.ok(r.verdict != null && r.bars === 260, note);
  assert.match(String(r.reason), /not in the registered forward record/);
  const { readEveryState } = await import("./screener-every.server.ts");
  const w = (await readEveryState(sql)).counts?.whyNo;
  assert.ok(w && w.read.n === 1 && w.outsideRecord === 1, JSON.stringify(w));
  void FORWARD_KIND;
});

test("screener4 S2: the build fills packs from Marketstack's stored history (no request), a bounded slice a call, only while its closes are shown", async () => {
  const sql = await migratedDb();
  const { gzipSync } = await import("node:zlib");
  const { writePacks, readPacks } = await import("./screener-every.server.ts");
  const { fillFromMarketstack, readMsFill } = await import("./screener-scan.server.ts");
  const full = series(260, "2026-12-18", () => 10);
  const young = series(90, "2026-12-18", () => 10);
  await writePacks(sql, [
    { symbol: "BRK-B", pack: { ...full, v: full.d.map(() => null) }, longRead: "2026-12-18", reseed: false },
    { symbol: "NEWB", pack: { ...young, v: young.d.map(() => null) }, longRead: "2026-12-18", reseed: false },
  ]);
  const hist = series(500, "2026-12-10", () => 10);
  const body = (sym: string) => gzipSync(Buffer.from(JSON.stringify({ v: 1, symbol: sym, d: hist.d, o: [], h: [], l: [], c: hist.c, vol: hist.d.map(() => 4000), a: [], sf: hist.d.map(() => 1), dv: [] })));
  for (const s of ["BRK.B", "NEWB"]) await sql`insert into marketstack_bars (symbol, first_day, last_day, n, body) values (${s}, ${hist.d[0]}::date, ${hist.d.at(-1)!}::date, ${hist.d.length}, ${body(s)})`;
  await sql`insert into marketstack_eod (symbol, day, close, volume) values ('BRK.B', '2026-12-18', 10, 9000)`;
  const NOW = Date.parse("2026-12-19T15:00:00Z");
  assert.equal(await fillFromMarketstack(sql, { until: NOW + 60_000, shown: false, now: () => NOW }), "", "not while Marketstack's closes are hidden");
  const note = await fillFromMarketstack(sql, { until: NOW + 60_000, shown: true, now: () => NOW });
  assert.match(note, /2 packs took \d+ volumes and \d+ older closes \(lap done\)/);
  const p = await readPacks(sql, ["BRK-B", "NEWB"]);
  assert.deepEqual(p.get("BRK-B")!.pack.c, full.c, "a full Yahoo pack keeps its own closes");
  assert.equal(p.get("BRK-B")!.pack.v.at(-1), 9000, "the session after the history pack, from the daily rows");
  assert.equal(p.get("BRK-B")!.pack.ms, undefined);
  assert.ok(p.get("NEWB")!.pack.d.length >= 210 && (p.get("NEWB")!.pack.ms ?? 0) > 0, JSON.stringify([p.get("NEWB")!.pack.d.length, p.get("NEWB")!.pack.ms, note, await readMsFill(sql)]));
  assert.ok((await readMsFill(sql))?.lapDoneAt);
  assert.equal(await fillFromMarketstack(sql, { until: NOW + 60_000, shown: true, now: () => NOW + 3_600_000 }), "", "a finished lap waits 30 days");
});

test("screener4 S4: new and dropped BUYs, session movers, and each scan judged late, shrunk, paused or on time", async () => {
  const { buyChanges, keepBuyDay, moverOf, judgeScan, BUY_DAYS_KEEP } = await import("./screener-scan.ts");
  assert.deepEqual(buyChanges(["A", "B", "C"], ["B", "D"]), { added: ["A", "C"], dropped: ["D"] });
  let k = null as ReturnType<typeof keepBuyDay> | null;
  for (let i = 1; i <= 20; i++) k = keepBuyDay(k, `2026-11-${String(i).padStart(2, "0")}`, ["X"]);
  assert.equal(Object.keys(k!.days).length, BUY_DAYS_KEEP);
  assert.equal(Object.keys(k!.days)[0], "2026-11-06");
  // A 4% gap on a stock that usually moves 1%: a gap and a big move; a 52-week high carried higher: a breakout.
  const m = moverOf({ symbol: "GAP", prior: 100, first: 104, price: 105, at: "t", usual: 0.01, high52: false })!;
  assert.deepEqual(m.flags, ["gap", "big-move"]);
  assert.deepEqual(moverOf({ symbol: "HI", prior: 50, first: 50.1, price: 50.2, at: "t", usual: 0.02, high52: true })!.flags, ["breakout"]);
  assert.equal(moverOf({ symbol: "QUIET", prior: 50, first: 50.1, price: 50.2, at: "t", usual: 0.02, high52: false }), null);
  const now = Date.parse("2026-12-19T15:00:00Z");
  const due = Date.parse("2026-12-19T01:00:00Z");
  assert.equal(judgeScan({ id: "a", name: "A", day: "2026-12-17", last: "2026-12-18", now, dueAt: due, lastRun: null, covered: 1, of: 2 }).state, "late");
  assert.equal(judgeScan({ id: "a", name: "A", day: "2026-12-17", last: "2026-12-18", now, dueAt: now + 1, lastRun: null, covered: 1, of: 2 }).state, "waiting");
  assert.equal(judgeScan({ id: "a", name: "A", day: "2026-12-18", last: "2026-12-18", now, dueAt: due, lastRun: null, covered: 50, of: 100, minShare: 0.8 }).state, "shrunk");
  assert.equal(judgeScan({ id: "a", name: "A", day: "2026-12-18", last: "2026-12-18", now, dueAt: due, lastRun: "2026-12-19T02:00:00Z", tookMs: 5_400_000, covered: 95, of: 100 }).line, "A: 2026-12-18 stored, 95 of 100 covered. Last ran 2026-12-19 02:00 UTC, took 1.5 h.");
  assert.equal(judgeScan({ id: "a", name: "A", day: null, last: "2026-12-18", now, dueAt: due, lastRun: null, covered: null, of: null, paused: "answered 429" }).state, "paused");
});

test("screener4 S4: the Scans today view reads every list from the stores", async () => {
  const sql = await migratedDb();
  const { recordBuyDay, scansPage } = await import("./screener-scan.server.ts");
  await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, ret1, z, verdict, bars, in_scan, high52, liquidity) values
    ('AAA', 'Aaa', 'listed', 'nyse', 'stock', 'large', 100, '2026-12-17', 0.01, 1, 1, 300, false, false, 'liquid'),
    ('BBB', 'Bbb', 'listed', 'nyse', 'stock', 'large', 20, '2026-12-17', 0.01, 1, 1, 300, false, true, 'liquid')`;
  await recordBuyDay(sql, "2026-12-17");
  await sql`update screener_rows set day = '2026-12-18', verdict = case symbol when 'AAA' then -1 else 1 end`;
  await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, ret1, z, verdict, bars, in_scan, liquidity) values ('CCC', 'Ccc', 'otc', 'otc', 'stock', 'nano', 2, '2026-12-18', 0.01, 1, 2, 300, false, 'thin')`;
  await recordBuyDay(sql, "2026-12-18");
  // Monday 2026-12-21 during the session: CCC gapped up 10% at the open (its usual day about 1%).
  await sql`insert into price_points (symbol, kind, at, price) values ('CCC', 'equity', '2026-12-21T14:35:00Z', 2.2), ('CCC', 'equity', '2026-12-21T15:30:00Z', 2.3), ('AAA', 'equity', '2026-12-21T15:30:00Z', 100.1)`;
  await sql`insert into kv (key, value) values ('premarket-scan', ${JSON.stringify({ day: "2026-12-21", at: "2026-12-21T13:00:00Z", asked: 10, traded: 2, rows: [{ symbol: "BBB", prevClose: 20, price: 21, gap: 0.05, multiple: 3, tradedAt: "x" }] })}::jsonb)`;
  const NOW = Date.parse("2026-12-21T16:00:00Z");
  const v = await scansPage(sql, NOW);
  assert.equal(v.last, "2026-12-18");
  assert.equal(v.before, "2026-12-17");
  assert.deepEqual(v.added.map((r) => r.symbol), ["CCC"]);
  assert.deepEqual(v.dropped.map((r) => [r.symbol, r.now.slice(0, 9)]), [["AAA", "NOT A BUY"]]);
  assert.equal(v.session.open, true);
  assert.deepEqual(v.session.movers.map((m) => [m.symbol, m.flags.join(",")]), [["CCC", "gap,big-move"]]);
  assert.deepEqual(v.premarket.rows.map((r) => r.symbol), ["BBB"]);
  assert.ok(v.health.some((h) => h.id === "main") && v.health.some((h) => h.id === "build"));
  assert.equal(v.health.find((h) => h.id === "build")?.state, "late", "no lap ever finished");
});

test("screener4 Screener items 1-3: a stock on neither list takes its sector from its SEC SIC code; an empty insider or earnings cell says read or not", async () => {
  const { sectorOfSic } = await import("./screener-scan.ts");
  assert.deepEqual(["2834", "3674", "6798", "7372", "1311", "6770", "4911", "5812", "9999", "x"].map(sectorOfSic), ["Health Care", "Technology", "Real Estate", "Technology", "Energy", "Finance", "Utilities", "Consumer Discretionary", "Miscellaneous", null]);
  const sql = await migratedDb();
  const { buildScreenerRows, writePacks, everyStockCsv } = await import("./screener-every.server.ts");
  await sql`insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source) values
    ('BIOX', 'BIOX', 'Bio X', 'XNAS', 'listed', 'BIOX', 4, 4, '2026-12-18', 'yahoo-wide'), ('NOSEC', 'NOSEC', 'No Sec', 'XNAS', 'listed', 'NOSEC', 4, 4, '2026-12-18', 'yahoo-wide')`;
  const s = series(80, "2026-12-18", (i) => 4 + i / 1000);
  await writePacks(sql, ["BIOX", "NOSEC"].map((symbol) => ({ symbol, pack: { ...s, v: s.d.map(() => null) }, longRead: "2026-12-18", reseed: false })));
  await sql`insert into kv (key, value) values ('sec-form4:BIOX', ${JSON.stringify({ at: Date.parse("2026-12-16T10:00:00Z"), ok: true, cik: "1", sic: "2836", sicText: "Biological Products", refs: [], docs: {} })}::jsonb),
    ('catalysts-calendar', ${JSON.stringify({ readAt: "2026-12-19T01:00:00Z", days: { "2027-01-05": { ok: true, at: "2026-12-19T01:00:00Z", rows: [["OTHER"]] } } })}::jsonb)`;
  const NOW = Date.parse("2026-12-19T15:00:00Z");
  await buildScreenerRows(sql, { until: NOW + 100_000, deps: { now: () => NOW, markets: [], small: [], directory: [], gate: { shown: true, every: null } } });
  const rows = Object.fromEntries((await sql<{ symbol: string; sector: string | null; industry: string | null; sector_asof: string | null; insider_buys: number | null; earnings_asof: string | null }>`select symbol, sector, industry, sector_asof::text, insider_buys, earnings_asof::text from screener_rows`).map((r) => [r.symbol, r]));
  assert.equal(rows.BIOX.sector, "Health Care");
  assert.equal(rows.BIOX.industry, "Biological Products (SEC SIC 2836)");
  assert.equal(rows.BIOX.sector_asof, "2026-12-16");
  assert.equal(rows.BIOX.insider_buys, 0, "read, none filed");
  assert.equal(rows.NOSEC.insider_buys, null, "never read");
  assert.equal(rows.NOSEC.earnings_asof, "2026-12-19");
  const csv = await everyStockCsv(sql, { kind: "all", fresh: "any" }, NOW);
  assert.match(csv.csv, /BIOX.*none on the earnings calendar read 2026-12-19,none filed in the 90 days/);
  assert.match(csv.csv, /NOSEC.*Form 4 filings not read yet/);
});

// ------------------------------------------------------------------ screener4 stage BEST (kept in this file: a new test
// file would need a package.json entry, and package.json is another builder's)
const { BEST_TOP, bestRecordOf, cellOf, gradeBest, judgeBest, rankBest, ruleLineText } = await import("./screener-best.ts");
const { OUTSIDE_RECORD_NOTE: BEST_OUTSIDE } = await import("./screener-scan.ts");
const { neweyWestT: bestNwT } = await import("./signals/forward.ts");
type BestInput = import("./screener-best.ts").BestInput;
type BestOutcome = import("./screener-best.ts").BestOutcome;

const base = (symbol: string, o: Partial<BestInput> = {}): BestInput => ({
  symbol, name: symbol, close: 10, day: "2027-01-05", verdict: 1, liquidity: "liquid", dollarVol: 5e6, value: false, insiders: null, laggard: false, inScan: false, sector: null, reason: null, passing: [], ...o,
});

test("best buys: a passing rule first, then BUYs under a forward test by agreeing readings, then BUYs outside any record; tradable first in each", () => {
  const r = rankBest([
    base("OUT", { reason: `x ${BEST_OUTSIDE}`, value: true, insiders: 5 }),
    base("ONE"),
    base("TWO", { value: true }),
    base("THIN", { liquidity: "thin", value: true, insiders: 3 }),
    base("PASS", { inScan: true, passing: ["2026-01-01-some-rule"] }),
    base("BIG", { dollarVol: 9e9 }),
  ]);
  assert.deepEqual(r.map((b) => `${b.symbol}:${b.tier}`), ["PASS:a", "TWO:b", "BIG:b", "ONE:b", "THIN:b", "OUT:c"]);
  assert.equal(r[0].recordId, "2026-01-01-some-rule");
  assert.equal(r[1].recordId, "2026-12-20-screener2-wide-indicator-forward");
  assert.match(r[1].why, /under a registered forward test; 1 other independent reading agrees\./);
  assert.match(r[4].why, /hard to trade/);
  assert.match(r[5].why, /outside any registered record/);
  const d = bestRecordOf("2027-01-05", r);
  assert.deepEqual(d.top.map((x) => x[0]), ["PASS", "TWO", "BIG", "ONE", "OUT"], "tradable names only, at most ten");
  assert.equal(d.pool.length, 5);
  assert.ok(d.top.length <= BEST_TOP);
});

test("best buys grading: each name against SPY after costs; placebo from the pool; judged once on the 20-session cell", () => {
  const d = { registerId: "x", day: "2027-01-05", top: [["A", "b", 1, 10], ["B", "b", 1, 4], ["C", "b", 1, 10]] as Array<[string, "b", number, number]>, pool: [["A", 10], ["B", 4], ["C", 10], ["D", 10]] as Array<[string, number]> };
  const closes = new Map<string, [number | null, number | null]>([["A", [10, 11]], ["B", [4, 4]], ["D", [10, 10]]]);
  const o = gradeBest(d, 20, "2027-02-03", closes, [500, 505])!;
  assert.equal(o.top.n, 2);
  assert.equal(o.unlabelled, 1);
  assert.ok(Math.abs(o.top.mean! - ((0.1 - 0.01 - 0.005) + (0 - 0.01 - 0.01)) / 2) < 1e-9);
  assert.equal(o.top.hits, 1);
  assert.equal(o.placebo.n <= 3, true);
  assert.equal(gradeBest(d, 20, "2027-02-03", closes, [null, 505]), null, "no SPY close: not graded");
  const mk = (m: number, i: number): BestOutcome => ({ ...o, day: `d${i}`, top: { n: 10, mean: m, meanBeforeCosts: m + 0.01, hits: 6 }, placebo: { n: 10, mean: i % 2 ? 0.001 : -0.001 } });
  const noisy = (i: number) => ((i * 7919) % 13) / 13 - 0.5;
  const good = cellOf(Array.from({ length: 60 }, (_, i) => mk(0.01 + noisy(i) * 0.004, i)), bestNwT);
  assert.equal(judgeBest(good, "2027-04-01").verdict, "passed");
  assert.equal(good.hitRate, 0.6);
  assert.equal(judgeBest(cellOf(Array.from({ length: 60 }, (_, i) => mk(-0.01 + noisy(i) * 0.004, i)), bestNwT), "2027-04-01").verdict, "did not pass");
  assert.equal(judgeBest(cellOf(Array.from({ length: 20 }, (_, i) => mk(0.01, i)), bestNwT), "2027-06-30").verdict, "too few to tell");
  assert.match(ruleLineText({ registerId: "r", label: "Rule", status: "running", graded: 3, names: 40, hitRate: 0.5, mean: 0.01, horizon: "20 sessions" }), /Rule: forward record running, not judged; 3 sessions graded, too few graded yet/);
  assert.equal(ruleLineText({ registerId: "r", label: "Rule", status: "did not pass", graded: 50, names: 4000, hitRate: 0.48, mean: -0.0031, horizon: "20 sessions" }), "Rule: judged: did not pass; 50 sessions graded, 4,000 names, 48% beat SPY, −0.31% a name vs SPY after costs (20 sessions).");
});

test("best buys page and report card: written once a session after it settles, graded 5, 20 and 60 sessions on by the Screener's job", async () => {
  const sql = await migratedDb();
  const { bestPage, writeBest, readBestCard } = await import("./screener-best.server.ts");
  const { writePacks } = await import("./screener-every.server.ts");
  const { runScreenerGrade } = await import("./screener-forward.server.ts");
  const { previousSession, sessionCloseMs } = await import("./nyse-calendar.ts");
  const { sessionAfter } = await import("./signals/forward.ts");
  const now = new Date("2027-06-01T15:00:00Z");
  let day = previousSession(now.toISOString().slice(0, 10));
  for (let i = 0; i < 70; i++) day = previousSession(day);
  await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, liquidity, dollar_vol, insider_buys, in_scan, reason) values
    ('AGR', 'Agree Co', 'listed', 'nyse', 'stock', 'mid', 10, ${day}::date, 1, 'liquid', 5000000, 2, false, null),
    ('ALN', 'Alone Co', 'listed', 'nasdaq', 'stock', 'mid', 10, ${day}::date, 2, 'liquid', 9000000, null, true, null),
    ('LNG', 'Long Co', 'listed', 'nasdaq', 'stock', 'mid', 10, ${day}::date, 1, 'liquid', 9000000, 3, false, ${`x ${BEST_OUTSIDE}`}),
    ('TIN', 'Tiny Co', 'otc', 'otc', 'stock', 'nano', 1, ${day}::date, 1, 'very-thin', 20000, 4, false, null)`;
  const at = (sessionCloseMs(day) ?? 0) + 9 * 3600_000;
  const p = await bestPage(sql, at);
  assert.deepEqual(p.rows.map((b) => b.symbol), ["AGR", "ALN", "LNG"]);
  assert.deepEqual(p.byTier, { a: 0, b: 3, c: 1 });
  assert.equal(p.card, null);
  assert.equal(await writeBest(sql, day, at - 2 * 3600_000), "", "waits 8 hours after the close");
  assert.match(await writeBest(sql, day, at), /best buys report card written \(3 names, pool 3\)/);
  assert.equal(await writeBest(sql, day, at + 1000), "", "once a session");
  const hs = [5, 20, 60].map((h) => sessionAfter(day, h));
  const days = [day, ...hs];
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', x.d::date, 500, 'test' from unnest(${days}::text[]) as x(d)`;
  await writePacks(sql, [
    { symbol: "AGR", pack: { d: days, c: [10, 10.5, 12, 13], v: [1, 1, 1, 1] }, longRead: day, reseed: false },
    { symbol: "ALN", pack: { d: days, c: [10, 10, 10.5, 11], v: [1, 1, 1, 1] }, longRead: day, reseed: false },
    { symbol: "LNG", pack: { d: days, c: [10, 9, 9, 9], v: [1, 1, 1, 1] }, longRead: day, reseed: false },
  ]);
  const run = await runScreenerGrade(sql, { now });
  assert.match(run.note, /best buys: 3 graded, 0 waiting/);
  const card = (await readBestCard(sql))!;
  assert.equal(card.written, 1);
  assert.equal(card.cells[20].sessions, 1);
  assert.ok(Math.abs(card.cells[20].mean! - ((0.2 - 0.005) + (0.05 - 0.005) + (-0.1 - 0.005)) / 3) < 1e-9);
  assert.equal(card.verdict, null);
  const [{ graded }] = await sql<{ graded: boolean }>`select graded_at is not null as graded from estimates where kind = 'screener4-best-day'`;
  assert.equal(graded, true, "closed once its 60-session outcome is written");
  assert.match((await runScreenerGrade(sql, { now })).note, /best buys: 0 graded, 0 waiting/, "each outcome written once");
  const p2 = await bestPage(sql, at);
  assert.equal(p2.rules.length, 3);
  assert.match(p2.rules[0].line, /Indicator rule, \$1B\+ scan stocks: forward record running, not judged; too few graded yet/);
});
