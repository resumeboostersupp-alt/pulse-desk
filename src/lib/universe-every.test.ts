// Every listing shown (stocks6, owner 2026-12-14: "Ok well all of those tickers aren't showing"). Made-up answers shaped
// as Yahoo's spark feed: no outside host is contacted.
//
// Found on the live site 12-14 (marketstack run 49288304100): "Yahoo daily read: 20 listings asked, 0 priced ... Yahoo
// answered 404". Yahoo's spark feed answers 404 with a JSON "No data found" when NONE of a batch's symbols are known to
// it (a batch with some known symbols answers 200 with those). The reader stopped the pass on that answer without
// marking the 20 as asked, so every later pass asked the same 20 again and stopped again: 193 of 4,000 requests used.
import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedDb } from "./test-pglite.ts";
import { readUniverseState, runUniverse } from "./universe-wide.server.ts";

const NOW = Date.parse("2026-12-10T12:00:00Z");
const t = (day: string) => Date.parse(`${day}T14:30:00Z`) / 1000;
const NOT_FOUND = { spark: { result: null, error: { code: "Not Found", description: "No data found for spark symbols" } } };

function yahoo(known: Record<string, number>, opts: { html404?: boolean } = {}) {
  const calls: string[][] = [];
  const fetch = async (url: string) => {
    const symbols = (new URL(url).searchParams.get("symbols") ?? "").split(",");
    calls.push(symbols);
    const hits = symbols.filter((s) => known[s] != null);
    if (!hits.length) return opts.html404 ? new Response("<html>nope</html>", { status: 404, headers: { "content-type": "text/html" } }) : new Response(JSON.stringify(NOT_FOUND), { status: 404, headers: { "content-type": "application/json;charset=utf-8" } });
    const body = { spark: { result: hits.map((s) => ({ symbol: s, response: [{ timestamp: [t("2026-12-08"), t("2026-12-09")], indicators: { quote: [{ close: [known[s] * 0.99, known[s]] }] } }] })) } };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  return { calls, fetch };
}
const listed = (symbols: string[]) => async () => symbols.map((symbol) => ({ symbol, name: symbol }));
const dead = Array.from({ length: 20 }, (_, i) => `AA${String.fromCharCode(65 + i)}`); // sorted first, unknown to Yahoo

test("a batch Yahoo knows none of (404, JSON 'No data found') counts as 20 misses and the read goes on", async () => {
  const sql = await migratedDb();
  const y = yahoo({ ZOOM: 12.5, ZETA: 3.25 });
  const run = await runUniverse(sql, { until: NOW + 200_000, deps: { fetch: y.fetch, now: () => NOW, gapMs: 0, listed: listed([...dead, "ZOOM", "ZETA"]) } });
  assert.equal(y.calls.length, 2, run.note);
  assert.match(run.note, /22 listings asked, 2 priced, 20 with no answer/);
  assert.doesNotMatch(run.note, /answered 404/);
  const rows = await sql<{ symbol: string; price: number | null; yahoo_tries: number; yahoo_asked: string | null }>`select symbol, price, yahoo_tries, yahoo_asked::text as yahoo_asked from universe_names order by symbol`;
  for (const r of rows.filter((r) => dead.includes(r.symbol))) assert.deepEqual([r.price, r.yahoo_tries, r.yahoo_asked], [null, 1, "2026-12-09"], r.symbol);
  assert.equal(rows.find((r) => r.symbol === "ZOOM")?.price, 12.5);
  // The same session again: nothing is asked twice; no pause was set.
  await runUniverse(sql, { until: NOW + 200_000, deps: { fetch: y.fetch, now: () => NOW + 60_000, gapMs: 0, listed: listed([...dead, "ZOOM", "ZETA"]) } });
  assert.equal(y.calls.length, 2);
  assert.equal((await readUniverseState(sql)).pausedDay, null);
});

test("a run of not-found batches ends the pass (not the day), so a broken feed cannot use up every listing's tries", async () => {
  const sql = await migratedDb();
  const many = Array.from({ length: 20 * 30 }, (_, i) => `Q${String(i).padStart(4, "0")}`);
  const y = yahoo({});
  const run = await runUniverse(sql, { until: NOW + 200_000, deps: { fetch: y.fetch, now: () => NOW, gapMs: 0, listed: listed(many) } });
  assert.equal(y.calls.length, 25, run.note);
  assert.match(run.note, /Yahoo knew none of 25 batches in a row; this pass stops/);
  assert.equal((await readUniverseState(sql)).pausedDay, null);
});

test("a 404 web page (not Yahoo's JSON) still stops the pass and marks nothing", async () => {
  const sql = await migratedDb();
  const y = yahoo({}, { html404: true });
  const run = await runUniverse(sql, { until: NOW + 200_000, deps: { fetch: y.fetch, now: () => NOW, gapMs: 0, listed: listed(dead) } });
  assert.equal(y.calls.length, 1);
  assert.match(run.note, /Yahoo answered 404/);
  const [r] = await sql<{ n: number }>`select count(*)::int as n from universe_names where yahoo_tries > 0`;
  assert.equal(Number(r.n), 0);
});

test("two passes at once: the second waits instead of asking Yahoo for the same listings", async () => {
  const sql = await migratedDb();
  const { STATE_KEY } = await import("./universe-wide.server.ts");
  await runUniverse(sql, { until: NOW + 200_000, deps: { fetch: yahoo({ ZOOM: 1 }).fetch, now: () => NOW, gapMs: 0, listed: listed(["ZOOM"]) } });
  await sql`update kv set value = jsonb_set(value, '{runningUntil}', ${JSON.stringify(new Date(NOW + 120_000).toISOString())}::jsonb) where key = ${STATE_KEY}`;
  const y = yahoo({ ZOOM: 1 });
  const run = await runUniverse(sql, { until: NOW + 200_000, deps: { fetch: y.fetch, now: () => NOW + 60_000, gapMs: 0, listed: listed(["ZOOM", "ZETA"]) } });
  assert.match(run.note, /another pass is running until/);
  assert.equal(y.calls.length, 0);
  // Once that time has passed, a new pass runs (a pass that died leaves its lease behind).
  const later = await runUniverse(sql, { until: NOW + 400_000, deps: { fetch: y.fetch, now: () => NOW + 130_000, gapMs: 0, listed: listed(["ZOOM", "ZETA"]) } });
  assert.doesNotMatch(later.note, /another pass/);
});

test("a listing's page with no daily chart reads its stored close, by either spelling; a listing nobody prices says so", async () => {
  const sql = await migratedDb();
  const { listingRow } = await import("./universe-wide.server.ts");
  await sql`insert into marketstack_tickers (symbol, mic, name, country_code, has_eod, us) values ('SHEL.XLON', 'XLON', 'Shell', 'GB', true, false), ('BRK.B', 'XNYS', 'Berkshire', 'US', true, true), ('HEMP', 'PINX', 'Hemp Inc', 'US', true, true)`;
  const y = yahoo({ "SHEL.L": 25.1 });
  await runUniverse(sql, { until: NOW + 200_000, deps: { fetch: y.fetch, now: () => NOW, gapMs: 0, listed: listed([]) } });
  await sql`update universe_names set yahoo_tries = 3 where symbol = 'HEMP'`;
  const shell = await listingRow(sql, "shel.xlon", NOW);
  assert.equal(shell?.symbol, "SHEL.L");
  assert.equal(shell?.price, 25.1);
  assert.equal(shell?.fresh, "Close of 2026-12-09 (Yahoo, daily read; the last session's close).");
  assert.equal((await listingRow(sql, "BRK.B", NOW))?.symbol, "BRK-B");
  const hemp = await listingRow(sql, "HEMP", NOW);
  assert.equal(hemp?.price, null);
  assert.match(hemp?.fresh ?? "", /^No price yet: no free source carries it daily/);
  assert.equal(await listingRow(sql, "NOPE", NOW), null);
});

test("a stored close as text: dollars for a US listing; a foreign listing in its own currency, never with a dollar sign", async () => {
  const { listingPriceText } = await import("./universe-wide.ts");
  assert.equal(listingPriceText(44.77, "otc"), "$44.77");
  assert.equal(listingPriceText(0.0123, "listed"), "$0.0123");
  assert.equal(listingPriceText(2510.5, "foreign"), "2,510.50 (local currency)");
});

test("search and market pages reach every listing: an exact universe symbol leads the search; a page with no chart shows the listing's close", async () => {
  const { readFileSync } = await import("node:fs");
  const search = readFileSync(new URL("./screener.functions.ts", import.meta.url), "utf8");
  assert.match(search, /hits\.length >= 15 && .*!hits\.some\(\(h\) => h\.s\.toLowerCase\(\) === q\)/);
  assert.match(search, /listingRow\(await getSql\(\), q\)/);
  const desk = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(desk, /selected\.kind === "equity" && seriesError && !seriesHere\) return <ListingClose id=\{selected\.id\} missing=\{notFound\} \/>/);
  const dir = readFileSync(new URL("../components/wide-directory.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(dir, /\$\$\{x\.toLocaleString/, "no dollar sign on a foreign close");
});

test("every stock has its own job, twice an hour at the start of the database window, and Yahoo's daily ceiling is unchanged", async () => {
  const { readFileSync } = await import("node:fs");
  const wf = readFileSync(new URL("../../.github/workflows/universe.yml", import.meta.url), "utf8");
  assert.match(wf, /cron: "1,31 \* \* \* \*"/);
  assert.match(wf, /api\/jobs\?universe=run/);
  assert.doesNotMatch(wf, /query1\.finance\.yahoo\.com/, "the job asks the site; the site alone asks Yahoo");
  const { YAHOO_DAILY_MAX } = await import("./universe-wide.ts");
  assert.equal(YAHOO_DAILY_MAX, 4_000);
});

test("foreign listings get Yahoo's spelling by their exchange's code, so Yahoo's daily read reaches them (45,577 of 45,942 had none)", async () => {
  const { universeRow, yahooSpelling } = await import("./universe-wide.ts");
  const row = (symbol: string, mic: string) => universeRow({ symbol, mic, name: "x", countryCode: "XX", us: false, hasEod: true });
  assert.equal(row("BMW.XFRA", "XFRA")?.yahoo, "BMW.F");
  assert.equal(row("600519.XSHG", "XSHG")?.yahoo, "600519.SS");
  assert.equal(row("500325.XBOM", "XBOM")?.yahoo, "500325.BO");
  assert.equal(row("PETR4.BVMF", "BVMF")?.yahoo, "PETR4.SA");
  assert.equal(row("ABC.XTSX", "XTSX")?.yahoo, "ABC.V");
  assert.equal(row("SHEL.XLON", "XLON")?.yahoo, "SHEL.L", "unchanged for an exchange that already had one");
  assert.equal(row("SHEL.XLON", "XLON")?.symbol, "SHEL.L", "the site's own spelling is unchanged");
  assert.equal(row("BMW.XFRA", "XFRA")?.symbol, "BMW.XFRA", "the row's key is unchanged (no duplicate rows)");
  assert.equal(row("ABC.XBOG", "XBOG")?.yahoo, null, "an exchange whose Yahoo suffix is not known still waits on Marketstack");
  assert.equal(yahooSpelling("700", "HK"), "0700.HK");
  assert.equal(yahooSpelling("09988", "HK"), "9988.HK");
  assert.equal(yahooSpelling("ABC", "HK"), null);
});

test("a Marketstack work list built before the whole universe was stored is rebuilt once to hold its OTC and foreign listings", async () => {
  const sql = await migratedDb();
  const ms = await import("./marketstack.server.ts");
  const msDeps = {
    fetch: async () => new Response(JSON.stringify({ pagination: { limit: 1000, offset: 0, count: 0, total: 0 }, data: [] }), { status: 200 }),
    env: { MARKETSTACK_DATA: "madeUpKey0123456789abcdef" }, now: () => NOW, gapMs: 0, master: async () => [{ symbol: "AAPL", kind: "s", etf: false }], world: [],
  };
  await ms.setMarketstackMode(sql, true, NOW);
  for (const st of ["directory", "eod", "history", "misc", "accuracy", "fill"]) await ms.setMarketstackStep(sql, st, false, NOW);
  const s0 = (await ms.readState(sql))!;
  assert.match(await ms.buildQueue(sql, s0, msDeps), /work list built: 1 US listings/);
  await sql`update kv set value = jsonb_set(value, '{queue}', ${JSON.stringify(s0.queue)}::jsonb) where key = 'marketstack-state'`;
  assert.ok(!s0.queue.extra);
  // The universe arrives afterwards (as it did on 12-14).
  await sql`insert into marketstack_tickers (symbol, mic, name, country_code, has_eod, us) values ('HEMP', 'PINX', 'Hemp Inc', 'US', true, true), ('BMW.XFRA', 'XFRA', 'BMW', 'DE', true, false)`;
  await runUniverse(sql, { until: NOW + 200_000, deps: { fetch: yahoo({}).fetch, now: () => NOW, gapMs: 0, listed: listed(["AAPL"]) } });
  const later = NOW + 86_400_000;
  const run = await ms.runMarketstack(sql, { until: later + 200_000, source: "test", maxRequests: 0, deps: { ...msDeps, now: () => later } });
  assert.match(run.note, /then 2 more from the whole universe/);
  const q = await sql<{ symbol: string }>`select symbol from marketstack_queue order by rank`;
  assert.deepEqual(q.map((r) => r.symbol).sort(), ["AAPL", "BMW.XFRA", "HEMP"]);
  // Once rebuilt, not again.
  const again = await ms.runMarketstack(sql, { until: later + 400_000, source: "test", maxRequests: 0, deps: { ...msDeps, now: () => later + 3_600_000 } });
  assert.doesNotMatch(again.note, /work list built/);
});
