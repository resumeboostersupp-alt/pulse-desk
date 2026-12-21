// Every stock (universe-wide.ts, universe-wide.server.ts; marketstack3 b). Made-up answers shaped as Yahoo's spark
// feed and Marketstack's directory: no outside host is contacted.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Sql } from "./db.ts";
import { migratedDb } from "./test-pglite.ts";
import { buildUniverse, cleanWideQuery, freshnessText, parseSparkDaily, sessionsOld, universeRow, venueCounts, YAHOO_DAILY_MAX } from "./universe-wide.ts";
import { readUniverseState, runUniverse, searchWide, setUniverseMode, universeHealth, wideDirectory } from "./universe-wide.server.ts";
import { planBudget } from "./marketstack.ts";
import { readState, runMarketstack, setMarketstackMode, setMarketstackStep, type MsDeps } from "./marketstack.server.ts";

const NOW = Date.parse("2026-12-10T12:00:00Z"); // the last session closed an hour or more ago is 2026-12-09
const t = (sec: string) => Date.parse(`${sec}T14:30:00Z`) / 1000;

test("who is in the universe: US exchanges, US OTC markets, foreign exchanges, each in Yahoo's spelling where it is known", () => {
  assert.deepEqual(universeRow({ symbol: "BRK.B", mic: "XNYS", name: "Berkshire", countryCode: "US", us: true, hasEod: true }), { symbol: "BRK-B", msSymbol: "BRK.B", name: "Berkshire", mic: "XNYS", country: "US", venue: "listed", yahoo: "BRK-B" });
  assert.equal(universeRow({ symbol: "TCEHY", mic: "OTCM", name: "Tencent ADR", countryCode: "US", us: true, hasEod: true })?.venue, "otc");
  assert.deepEqual(universeRow({ symbol: "SHEL.XLON", mic: "XLON", name: "Shell", countryCode: "gb", us: false, hasEod: true }), { symbol: "SHEL.L", msSymbol: "SHEL.XLON", name: "Shell", mic: "XLON", country: "GB", venue: "foreign", yahoo: "SHEL.L" });
  assert.equal(universeRow({ symbol: "SAP.DE", mic: "XETR", name: "SAP", countryCode: "DE", us: false, hasEod: true })?.yahoo, "SAP.DE");
  assert.equal(universeRow({ symbol: "700.HK", mic: "XHKG", name: "Tencent", countryCode: "HK", us: false, hasEod: true })?.yahoo, "0700.HK", "Hong Kong: Yahoo pads to four digits (stocks6)");
  assert.equal(universeRow({ symbol: "ABC.XBOG", mic: "XBOG", name: "Somewhere", countryCode: "CO", us: false, hasEod: true })?.yahoo, null, "an exchange whose Yahoo suffix is not known");
  assert.equal(universeRow({ symbol: "DEAD", mic: "XNAS", name: "Gone", countryCode: "US", us: true, hasEod: false }), null);
  assert.equal(universeRow({ symbol: "BAD SYMBOL!", mic: "XNAS", name: "", countryCode: "US", us: true, hasEod: true }), null);
  const all = buildUniverse([{ symbol: "AAPL", name: "Apple Inc. (own name)" }, { symbol: "BRK-B", name: "Berkshire Hathaway" }], [
    { symbol: "AAPL", mic: "XNAS", name: "Apple", countryCode: "US", us: true, hasEod: true },
    { symbol: "TCEHY", mic: "OTCM", name: "Tencent ADR", countryCode: "US", us: true, hasEod: true },
    { symbol: "SHEL.XLON", mic: "XLON", name: "Shell", countryCode: "GB", us: false, hasEod: true },
  ]);
  assert.deepEqual(all.map((r) => [r.symbol, r.venue, r.name]), [["AAPL", "listed", "Apple Inc. (own name)"], ["BRK-B", "listed", "Berkshire Hathaway"], ["TCEHY", "otc", "Tencent ADR"], ["SHEL.L", "foreign", "Shell"]]);
  assert.equal(all[0].mic, "XNAS", "the site's own row takes Marketstack's venue code");
  assert.deepEqual(venueCounts(all), { listed: 2, otc: 1, foreign: 1, yahooAskable: 4, total: 4 });
});

test("Yahoo's daily answer: the newest close, the one before, and its New York day", () => {
  const got = parseSparkDaily({ spark: { result: [
    { symbol: "TCEHY", response: [{ timestamp: [t("2026-12-08"), t("2026-12-09")], indicators: { quote: [{ close: [44, 44.77] }] } }] },
    { symbol: "HEMP", response: [{ timestamp: [t("2026-12-09")], indicators: { quote: [{ close: [null] }] } }] },
    { symbol: "SAP.DE", response: [{ timestamp: [t("2026-12-09")], indicators: { quote: [{ close: [210.5] }] } }] },
  ] } });
  assert.deepEqual(got.get("TCEHY"), { close: 44.77, prev: 44, day: "2026-12-09" });
  assert.equal(got.has("HEMP"), false, "no close is no answer");
  assert.deepEqual(got.get("SAP.DE"), { close: 210.5, prev: null, day: "2026-12-09" });
  assert.equal(parseSparkDaily(null).size, 0);
});

test("a price's age in words: source, day and sessions; a listing with no free source says so", () => {
  assert.equal(freshnessText({ day: "2026-12-09", source: "yahoo-wide", sessionsOld: 0, noFree: false, shown: false, everySessions: null }), "Close of 2026-12-09 (Yahoo, daily read; the last session's close).");
  assert.equal(freshnessText({ day: "2026-12-04", source: "yahoo-scan", sessionsOld: 3, noFree: false, shown: false, everySessions: null }), "Close of 2026-12-04 (Yahoo, nightly scan; 3 sessions old).");
  assert.match(freshnessText({ day: null, source: null, sessionsOld: null, noFree: true, shown: false, everySessions: 72 }), /^No price yet: no free source carries it daily; Marketstack reads it in rotation \(about every 72 sessions\)\.$/);
  assert.match(freshnessText({ day: "2026-12-09", source: "marketstack", sessionsOld: 0, noFree: true, shown: false, everySessions: 9 }), /not shown until Marketstack's closes pass their comparison/);
  assert.equal(sessionsOld("2026-12-09", "2026-12-09", () => 0), 0);
  assert.equal(sessionsOld("2026-12-04", "2026-12-09", () => 3), 3, "Dec 7, 8 and 9 after the Dec 4 close (formulas1)");
  assert.deepEqual(cleanWideQuery({ q: " tencent ", venue: "otc", country: "gb", minPrice: "0.5", maxPrice: "x", page: 0, pageSize: 500 }), { q: "tencent", venue: "otc", country: "GB", minPrice: 0.5, maxPrice: null, page: 1, pageSize: 100 });
  assert.equal(cleanWideQuery({ venue: "moon" }).venue, "");
  assert.equal(YAHOO_DAILY_MAX, 4_000);
});

// ------------------------------------------------------------------ the store, end to end on a stub
const DIR = [
  ["AAPL", "XNAS", "Apple", "US", true],
  ["TCEHY", "OTCM", "Tencent ADR", "US", true],
  ["HEMP", "PINX", "Hemp Inc", "US", true],
  ["SHEL.XLON", "XLON", "Shell", "GB", false],
  ["700.HK", "XHKG", "Tencent", "HK", false],
] as const;
async function seed(sql: Sql) {
  for (const [symbol, mic, name, cc, us] of DIR) await sql`insert into marketstack_tickers (symbol, mic, name, country_code, has_eod, us) values (${symbol}, ${mic}, ${name}, ${cc}, true, ${us})`;
  await sql`insert into kv (key, value, at) values ('day-quotes', ${JSON.stringify({ day: "2026-12-09", rows: { AAPL: [200, 198, 1e7] } })}::jsonb, now())`;
}
function yahoo(answer: (symbols: string[]) => { status: number; body?: unknown; type?: string }) {
  const calls: string[][] = [];
  const fetch = async (url: string) => {
    const u = new URL(url);
    assert.equal(u.host, "query1.finance.yahoo.com");
    assert.equal(u.searchParams.get("interval"), "1d");
    const symbols = (u.searchParams.get("symbols") ?? "").split(",");
    calls.push(symbols);
    const a = answer(symbols);
    return new Response(a.body === undefined ? "" : typeof a.body === "string" ? a.body : JSON.stringify(a.body), { status: a.status, headers: { "content-type": a.type ?? "application/json" } });
  };
  return { calls, fetch };
}
const sparkOf = (symbols: string[], known: Record<string, number>) => ({ spark: { result: symbols.filter((s) => known[s] != null).map((s) => ({ symbol: s, response: [{ timestamp: [t("2026-12-08"), t("2026-12-09")], indicators: { quote: [{ close: [known[s] * 0.99, known[s]] }] } }] })) } });
const deps = (y: ReturnType<typeof yahoo>, now = NOW) => ({ fetch: y.fetch, now: () => now, gapMs: 0, listed: async () => [{ symbol: "AAPL", name: "Apple Inc." }] });

test("a pass: the universe is built, the scans' closes copied, Yahoo asked once a session for the rest; Marketstack's rotation is told which to skip", async () => {
  const sql = await migratedDb();
  await seed(sql);
  const y = yahoo((symbols) => ({ status: 200, body: sparkOf(symbols, { TCEHY: 44.77, "SHEL.L": 25.1 }) }));
  const run = await runUniverse(sql, { until: NOW + 200_000, deps: deps(y) });
  assert.match(run.note, /universe built: 5 listings \(1 on US exchanges, 2 on US OTC markets, 2 outside the US; 5 in a spelling Yahoo carries\)/);
  assert.match(run.note, /1 closes from the nightly scans/);
  assert.match(run.note, /Yahoo daily read: 4 listings asked, 2 priced, 2 with no answer/);
  assert.deepEqual(y.calls, [["HEMP", "TCEHY", "0700.HK", "SHEL.L"]], "one request; AAPL already had the session's close; Hong Kong in Yahoo's four-digit spelling (stocks6)");
  const rows = await sql<{ symbol: string; price: number | null; price_source: string | null; yahoo_tries: number }>`select symbol, price, price_source, yahoo_tries from universe_names order by symbol`;
  assert.deepEqual(rows.map((r) => [r.symbol, r.price, r.price_source, r.yahoo_tries]), [["700.HK", null, null, 1], ["AAPL", 200, "yahoo-scan", 0], ["HEMP", null, null, 1], ["SHEL.L", 25.1, "yahoo-wide", 0], ["TCEHY", 44.77, "yahoo-wide", 0]]);
  // Again the same session: nothing is asked twice.
  await runUniverse(sql, { until: NOW + 200_000, deps: deps(y) });
  assert.equal(y.calls.length, 1);
  // Three sessions with no answer: HEMP goes to Marketstack's rotation.
  for (const day of ["2026-12-11T12:00:00Z", "2026-12-12T12:00:00Z"]) await runUniverse(sql, { until: Date.parse(day) + 200_000, deps: deps(y, Date.parse(day)) });
  const hemp = (await sql<{ yahoo_tries: number }>`select yahoo_tries from universe_names where symbol = 'HEMP'`)[0];
  assert.equal(hemp.yahoo_tries, 3);
  const before = y.calls.length;
  await runUniverse(sql, { until: Date.parse("2026-12-15T12:00:00Z") + 200_000, deps: deps(y, Date.parse("2026-12-15T12:00:00Z")) });
  assert.ok(y.calls.slice(before).every((c) => !c.includes("HEMP")), "not asked of Yahoo again");
  // The wider directory and the search.
  const page = await wideDirectory(sql, { venue: "otc" }, NOW);
  assert.deepEqual(page.rows.map((r) => [r.symbol, r.price, r.noFree]), [["HEMP", null, true], ["TCEHY", 44.77, false]]);
  assert.match(page.rows[0].fresh, /^No price yet: no free source carries it daily; Marketstack reads it in rotation/);
  assert.equal(page.counts.foreign, 2);
  assert.deepEqual((await wideDirectory(sql, { minPrice: 30 }, NOW)).rows.map((r) => r.symbol), ["AAPL", "TCEHY"]);
  assert.deepEqual((await wideDirectory(sql, { country: "GB" }, NOW)).rows.map((r) => r.symbol), ["SHEL.L"]);
  assert.deepEqual((await searchWide(sql, "tencent")).map((r) => r.symbol), ["700.HK", "TCEHY"]);
  assert.deepEqual((await searchWide(sql, "tce")).map((r) => r.symbol), ["TCEHY"]);
  const health = await universeHealth(sql, NOW);
  assert.match(String(health.text), /^Every stock: 5 listings, 3 with a stored close/);
});

test("a refusal from Yahoo stops the reader for the New York day: no retry, no other client", async () => {
  for (const answer of [{ status: 429 }, { status: 200, body: "<html>challenge</html>", type: "text/html" }]) {
    const sql = await migratedDb();
    await seed(sql);
    const y = yahoo(() => answer);
    const run = await runUniverse(sql, { until: NOW + 200_000, deps: deps(y) });
    assert.match(run.note, /stopped for today: query1\.finance\.yahoo\.com answered/);
    for (let i = 0; i < 3; i++) await runUniverse(sql, { until: NOW + 200_000, deps: deps(y, NOW + 60_000 * (i + 1)) });
    assert.equal(y.calls.length, 1, "one request, then none that day");
    assert.equal((await readUniverseState(sql)).pausedDay, "2026-12-10");
  }
  const sql = await migratedDb();
  await seed(sql);
  await sql`insert into kv (key, value, at) values ('screen-wide', ${JSON.stringify({ pausedDay: "2026-12-10" })}::jsonb, now())`;
  const y = yahoo(() => ({ status: 200, body: { spark: { result: [] } } }));
  assert.match((await runUniverse(sql, { until: NOW + 200_000, deps: deps(y) })).note, /the nightly wider scan has a Yahoo refusal on record today/);
  assert.equal(y.calls.length, 0);
  await setUniverseMode(sql, false, NOW);
  assert.match((await runUniverse(sql, { until: NOW + 200_000, deps: deps(y) })).note, /^universe off/);
});

test("Marketstack's work list takes the whole universe after the site's own list, and its rotation asks only for listings no free source prices", async () => {
  const sql = await migratedDb();
  await seed(sql);
  const y = yahoo((symbols) => ({ status: 200, body: sparkOf(symbols, { TCEHY: 44.77, "SHEL.L": 25.1 }) }));
  await runUniverse(sql, { until: NOW + 200_000, deps: deps(y) });
  await sql`update universe_names set yahoo_tries = 3 where symbol in ('HEMP', '700.HK')`;
  const asked: string[] = [];
  const ms: MsDeps = {
    fetch: async (url) => {
      const u = new URL(url);
      if (u.pathname === "/v2/eod") asked.push(u.searchParams.get("symbols") ?? "");
      return new Response(JSON.stringify({ pagination: { limit: 1000, offset: 0, count: 0, total: 0 }, data: [] }), { status: 200 });
    },
    env: { MARKETSTACK_DATA: "madeUpKey0123456789abcdef" }, now: () => NOW, gapMs: 0, master: async () => [{ symbol: "AAPL", kind: "s", etf: false }], world: [],
  };
  await setMarketstackMode(sql, true, NOW);
  for (const st of ["directory", "history", "misc", "accuracy", "fill"]) await setMarketstackStep(sql, st, false, NOW);
  // The work list is built by the directory part; here it is built straight from the stored lists.
  const { buildQueue } = await import("./marketstack.server.ts");
  const s0 = (await readState(sql))!;
  const note = await buildQueue(sql, s0, ms);
  assert.match(note, /then 4 more from the whole universe \(US OTC markets and foreign exchanges\)/);
  const q = await sql<{ symbol: string; ms_symbol: string; scope: string; rank: number }>`select symbol, ms_symbol, scope, rank from marketstack_queue order by rank, symbol`;
  assert.deepEqual(q.map((r) => [r.symbol, r.ms_symbol, r.scope, r.rank]), [["AAPL", "AAPL", "us", 1], ["HEMP", "HEMP", "us", 2], ["TCEHY", "TCEHY", "us", 3], ["700.HK", "700.HK", "world", 4], ["SHEL.L", "SHEL.XLON", "world", 5]]);
  // The universe step marks which listings a free source prices.
  await runUniverse(sql, { until: NOW + 200_000, deps: deps(y) });
  assert.deepEqual((await sql<{ symbol: string }>`select symbol from marketstack_queue where free_daily order by symbol`).map((r) => r.symbol), ["AAPL", "SHEL.L", "TCEHY"]);
  await sql`update kv set value = jsonb_set(value, '{queue}', ${JSON.stringify({ ...s0.queue, builtAt: new Date(NOW).toISOString() })}::jsonb) where key = 'marketstack-state'`;
  const msRun = await runMarketstack(sql, { until: NOW + 200_000, source: "test", maxRequests: 50, deps: ms });
  assert.match(msRun.note, /others in turn/);
  const s1 = (await readState(sql))!;
  const b = planBudget(s1.plan, s1.cost, s1.queue);
  assert.ok(b.dailyNames >= 1);
  // AAPL is the most traded (daily lane); the rotation asks HEMP and Hong Kong, never TCEHY or SHEL.L (Yahoo prices them).
  const flat = asked.join(",").split(",");
  assert.ok(flat.includes("AAPL"));
  assert.ok(!flat.includes("TCEHY") && !flat.includes("SHEL.XLON"), asked.join(" | "));
  assert.ok(flat.includes("HEMP"), asked.join(" | "));
  assert.ok(flat.includes("700.HK"), asked.join(" | "));
});

test("the budget's rotation counts only listings no free source prices", () => {
  const before = planBudget("professional", "symbol", { us: 13_000, world: 60, histTodo: 12_000 });
  const after = planBudget("professional", "symbol", { us: 13_000, world: 60, histTodo: 12_000, rotate: 9_000 });
  assert.equal(before.catchupNames, 13_000 - before.dailyNames);
  assert.equal(after.catchupNames, 9_000);
  assert.equal(after.catchupEverySessions, Math.ceil((9_000 * 22) / after.lanes.catchup));
  assert.match(after.plain, /the 9,000 listings no free source prices each day \(US OTC and foreign\) are updated in rotation, each about once every 11 sessions/);
});
