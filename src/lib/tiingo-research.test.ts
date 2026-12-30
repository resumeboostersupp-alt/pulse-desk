// Tiingo, research only (tiingo-research.ts, tiingo-research.server.ts). On made-up answers shaped as Tiingo's
// documentation describes them: no Tiingo host is contacted, and the "key" below is a made-up string.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Sql } from "./db.ts";
import { makeZip } from "./revgrowth-zip.server.ts";
import { migratedDb } from "./test-pglite.ts";
import { EMPTY_RUN_STOP, PLANS, TIINGO_KEY_NAMES, TIINGO_LICENCE, buildFrame, capsFor, findTiingoKey, keyLine, packBars, parseListLine, parsePrices, printFilter, progressText, sampleKey, unpackBars, venueClass, type ListRow } from "./tiingo-research.ts";
import { probeTiingo, readState, retryEmpty, runTiingoHistory, setTiingoMode, setTiingoPlan, storedBars, takeTiingo, tiingoHealth } from "./tiingo-research.server.ts";

const FAKE = "madeUpKey0123456789abcdef";

test("the key is found under any of the names, whatever their case, and the health line never carries it", () => {
  for (const name of ["TIINGO_API_KEY", "tiingo_token", "Tiingo_MARKETDATA", "TIINGO_MARKETDATA", "tiingo_marketdata", "TIINGO_DATA", "tiingo_key"]) {
    assert.equal(findTiingoKey({ [name]: ` ${FAKE} ` }), FAKE, name);
    const line = keyLine({ [name]: FAKE });
    assert.equal(line.found, true);
    assert.ok(!JSON.stringify(line).includes(FAKE));
    assert.equal(line.text, `key found: yes; looked for ${TIINGO_KEY_NAMES.join(", ")}`);
  }
  assert.equal(findTiingoKey({ TIINGO_API_TOKEN: "Token " + FAKE }), FAKE, "a pasted 'Token ' prefix is dropped");
  assert.equal(findTiingoKey({ TIINGO_API_TOKEN: "short" }), null);
  assert.equal(findTiingoKey({ TIINGO_API_TOKEN: "has spaces in the middle" }), null);
  assert.equal(keyLine({ OTHER: FAKE }).text.startsWith("key found: no; looked for TIINGO_API_TOKEN"), true);
});

test("the licence reading is fixed: nothing from Tiingo may be shown", () => {
  assert.equal(TIINGO_LICENCE.display, false);
  assert.equal(TIINGO_LICENCE.redistribute, false);
});

test("caps are 80% of the plan's stated limits and never above the site's own ceiling", () => {
  assert.deepEqual(capsFor("starter"), { perHour: 40, perDay: 800, symbolsPerMonth: 400, kbPerMonth: 800_000 });
  assert.deepEqual(capsFor(null), capsFor("starter"));
  assert.deepEqual(capsFor("nonsense"), capsFor("starter"));
  const power = capsFor("power");
  assert.equal(power.perHour, 240);
  assert.equal(power.perDay, 2400);
  assert.equal(power.symbolsPerMonth, Math.floor(PLANS.power.symbolsPerMonth * 0.8));
});

const LIST = [
  "ticker,exchange,assetType,priceCurrency,startDate,endDate",
  "AAA,NYSE,Stock,USD,1999-01-04,2026-12-08",
  "BBB,NASDAQ,Stock,USD,2005-03-01,2026-12-08",
  "DEAD,NYSE,Stock,USD,2001-05-01,2009-03-13",
  "GONEQ,PINK,Stock,USD,1998-02-02,2012-06-29",
  "LIVEOTC,OTCMKTS,Stock,USD,2010-01-04,2026-12-08",
  "FUNDX,NMFQS,Mutual Fund,USD,2000-01-03,2026-12-08",
  "SPYY,NYSE ARCA,ETF,USD,2000-01-03,2026-12-08",
  "OLD,NYSE,Stock,USD,1990-01-02,1999-06-30",
  "BLIP,NASDAQ,Stock,USD,2015-01-02,2015-02-10",
  "TWICE,NYSE,Stock,USD,2000-01-03,2004-01-30",
  "TWICE,NASDAQ,Stock,USD,2012-01-03,2026-12-08",
  "NUM1,NASDAQ,Stock,USD,2003-01-02,2008-01-31",
  "SHZ,SHE,Stock,CNY,2003-01-02,2026-12-08",
  "NODATE,NYSE,Stock,USD,,",
  "FRGN,LSE,Stock,USD,2003-01-02,2026-12-08",
];
const listRows = () => LIST.map(parseListLine).filter((r): r is ListRow => r != null);

test("the frame keeps US stocks, failed ones included, and counts everything it leaves out", () => {
  assert.equal(parseListLine(LIST[0]), null, "the header is not a row");
  assert.equal(venueClass("NYSE ARCA"), "listed");
  assert.equal(venueClass("PINK"), "otc");
  assert.equal(venueClass("SHE"), null);
  const { frame, counts } = buildFrame(listRows());
  assert.deepEqual(frame.map((r) => r.ticker).sort(), ["AAA", "BBB", "DEAD", "GONEQ"]);
  assert.equal(counts.listDay, "2026-12-08");
  assert.deepEqual(frame.filter((r) => r.delisted).map((r) => r.ticker).sort(), ["DEAD", "GONEQ"]);
  assert.deepEqual(counts.leftOut, { notStock: 2, notUsd: 1, noDates: 1, notUsVenue: 1, endedBefore2001: 1, shortLife: 1, recycled: 2, oddTicker: 1, liveOtc: 1 });
  assert.equal(counts.kept + Object.values(counts.leftOut).reduce((a, b) => a + b, 0), counts.listRows, "every list row is kept or counted");
});

test("the frame's order is fixed and does not depend on the list's order, so a prefix is a sample", () => {
  const rows: ListRow[] = Array.from({ length: 400 }, (_, i) => ({ ticker: `T${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`, exchange: "NYSE", assetType: "Stock", currency: "USD", start: "2001-01-02", end: i % 2 ? "2026-12-08" : "2010-01-29" }));
  const a = buildFrame(rows).frame.map((r) => r.ticker);
  const b = buildFrame([...rows].reverse()).frame.map((r) => r.ticker);
  assert.deepEqual(a, b);
  assert.equal(sampleKey("AAPL"), sampleKey("AAPL"));
  assert.notEqual(sampleKey("AAPL"), sampleKey("AAPM"));
  // Half the made-up frame stopped trading; the first 100 of the order should hold a share near that (30 to 70).
  const gone = buildFrame(rows).frame.slice(0, 100).filter((r) => r.delisted).length;
  assert.ok(gone >= 30 && gone <= 70, `${gone} of the first 100 stopped trading`);
});

const CSV = ["date,close,high,low,open,volume,adjClose,adjHigh,adjLow,adjOpen,adjVolume,divCash,splitFactor", "2008-09-11,4.22,4.9,3.8,4.5,1000,4.22,4.9,3.8,4.5,1000,0.0,1.0", "2008-09-12,3.65,4.1,3.2,3.9,2000,3.65,4.1,3.2,3.9,2000,0.17,1.0", "2008-09-15,0.21,0.3,0.15,0.26,9000,0.21,0.3,0.15,0.26,9000,0.0,2.0", "2008-09-16,,,,,,,,,,,,"].join("\n");

test("prices are read from CSV or JSON, and the kept pack gives the same bars back", () => {
  const bars = parsePrices(CSV);
  assert.ok(bars);
  assert.equal(bars.length, 3, "a row with no close is dropped");
  assert.deepEqual(bars[1], { date: "2008-09-12", open: 3.9, high: 4.1, low: 3.2, close: 3.65, volume: 2000, adjClose: 3.65, divCash: 0.17, splitFactor: 1 });
  const json = JSON.stringify(bars.map((b) => ({ ...b, date: `${b.date}T00:00:00.000Z` })).reverse());
  assert.deepEqual(parsePrices(json), bars, "JSON, in any order, gives the same bars");
  assert.deepEqual(unpackBars(packBars("LEHMQ", bars)), bars);
  assert.equal(parsePrices("<html>Too many requests</html>"), null);
  assert.equal(parsePrices('{"detail":"Not found."}'), null);
  assert.deepEqual(parsePrices("[]"), []);
});

test("the print filter drops a spike that came straight back and a tenfold jump, and keeps a real collapse", () => {
  assert.deepEqual(printFilter([10, 10.5, 42, 10.2, 10.4]), { bad: [2], breaks: [] }, "a lone print four times its neighbours");
  assert.deepEqual(printFilter([10, 10.5, 2.5, 10.2, 10.4]), { bad: [2], breaks: [] }, "a lone print a quarter of its neighbours");
  assert.deepEqual(printFilter([0.4, 0.38, 21, 22, 23]), { bad: [], breaks: [2] }, "a new series on an old ticker");
  assert.deepEqual(printFilter([40, 38, 3.6, 3.1, 0.2]), { bad: [], breaks: [] }, "a failure is kept: falls are never filtered");
  assert.deepEqual(printFilter([10, 31, 33, 30]), { bad: [], breaks: [] }, "a tripling that held is a real move");
  assert.deepEqual(printFilter([10, null, 12, 11]), { bad: [], breaks: [] });
});

// ---------------------------------------------------------------- the server step, against an in-memory database

type Call = { url: string; auth: string | null };
function stub(answers: (url: string) => { status: number; body?: string | Buffer; headers?: Record<string, string> }) {
  const calls: Call[] = [];
  const fetch = async (url: string, init: { headers?: Record<string, string> }) => {
    calls.push({ url, auth: init.headers?.Authorization ?? null });
    const a = answers(url);
    const body = a.status !== 200 ? null : typeof a.body === "string" ? a.body : a.body ? new Uint8Array(a.body) : "";
    return new Response(body, { status: a.status, headers: a.headers });
  };
  return { calls, fetch };
}
const listZip = () => makeZip([{ name: "supported_tickers.csv", text: LIST.join("\n") }]);
const NOW = Date.parse("2026-12-09T03:00:00Z");
const deps = (s: ReturnType<typeof stub>, env: Record<string, string> = { Tiingo_MARKETDATA: FAKE }) => ({ fetch: s.fetch, env, now: () => NOW, gapMs: 0 });
const everything = async (sql: Sql) => JSON.stringify([await sql`select key, value from kv where key like 'tiingo%'`, await sql`select * from tiingo_frame`, await sql`select * from api_quota`, await sql`select * from tiingo_asked`]);

test("off, or with no key, nothing is asked of Tiingo", async () => {
  const sql = await migratedDb();
  const s = stub(() => ({ status: 200, body: "[]" }));
  assert.match((await runTiingoHistory(sql, { until: NOW + 200_000, source: "test", deps: deps(s) })).note, /^tiingo history off/);
  await setTiingoMode(sql, true, NOW);
  assert.match((await runTiingoHistory(sql, { until: NOW + 200_000, source: "test", deps: deps(s, {}) })).note, /not run: key found: no; looked for TIINGO_API_TOKEN/);
  const probe = await probeTiingo(sql, deps(s, {}));
  assert.equal(probe.key.found, false);
  assert.equal(s.calls.length, 0);
});

test("a pass reads the list once, then tickers in the frame's order; the key goes only in the header", async () => {
  const sql = await migratedDb();
  const zip = await listZip();
  const s = stub((url) => (url.includes("supported_tickers") ? { status: 200, body: zip } : url.includes("/GONEQ/") ? { status: 404 } : { status: 200, body: CSV }));
  await setTiingoMode(sql, true, NOW);
  const run = await runTiingoHistory(sql, { until: NOW + 200_000, source: "test", deps: deps(s) });
  assert.match(run.note, /ticker list read: 15 rows, 4 in the frame \(2 no longer trading, 2 trading\)/);
  assert.match(run.note, /3 tickers stored this pass \(4 asked\); 3 stored and 1 empty of 4/);
  assert.equal(s.calls[0].url, "https://apimedia.tiingo.com/docs/tiingo/daily/supported_tickers.zip");
  assert.equal(s.calls[0].auth, null, "the public list is asked for without the key");
  const order = buildFrame(listRows()).frame.map((r) => r.ticker);
  assert.deepEqual(s.calls.slice(1).map((c) => c.url.split("/")[5]), order);
  for (const c of s.calls.slice(1)) {
    assert.equal(c.auth, `Token ${FAKE}`);
    assert.ok(!c.url.includes(FAKE), "never in the URL");
    assert.match(c.url, /^https:\/\/api\.tiingo\.com\/tiingo\/daily\/[A-Z]+\/prices\?startDate=2000-01-01&endDate=2026-12-09&format=csv$/);
  }
  assert.ok(!(await everything(sql)).includes(FAKE), "the key is in no stored row");
  assert.equal((await storedBars(sql, "DEAD"))?.length, 3);
  assert.equal(await storedBars(sql, "GONEQ"), null);
  const state = await readState(sql);
  assert.equal(state?.stage, "done");
  // A second pass asks for nothing more.
  const before = s.calls.length;
  await runTiingoHistory(sql, { until: NOW + 200_000, source: "test", deps: deps(s) });
  assert.equal(s.calls.length, before);
  const health = await tiingoHealth(sql, deps(s));
  assert.equal(health.shownOnSite, false);
  assert.ok(!JSON.stringify(health).includes(FAKE));
  assert.match(String(health.text), /^Tiingo: key found: yes; looked for /);
  assert.deepEqual(health.quota, { plan: "Starter", hour: "5 of 40", day: "5 of 800", symbolsThisMonth: "4 of 400", megabytesThisMonth: "0 of 800" });
});

test("a refusal pauses every Tiingo request for a day; a 401 stops the step until it is switched on again", async () => {
  const sql = await migratedDb();
  const zip = await listZip();
  let status = 429;
  const s = stub((url) => (url.includes("supported_tickers") ? { status: 200, body: zip } : { status, body: CSV }));
  await setTiingoMode(sql, true, NOW);
  const run = await runTiingoHistory(sql, { until: NOW + 200_000, source: "test", deps: deps(s) });
  assert.match(run.note, /stopped: Tiingo answered 429; no Tiingo request for a day/);
  const asked = s.calls.length;
  assert.equal(asked, 2, "the list and one ticker");
  assert.match((await runTiingoHistory(sql, { until: NOW + 200_000, source: "test", deps: deps(s) })).note, /paused until 2026-12-10T03:00Z/);
  await probeTiingo(sql, deps(s));
  assert.equal(s.calls.length, asked, "the probe honours the same pause");
  // A day later the pause has run out; now the key is turned down.
  status = 401;
  const later = { ...deps(s), now: () => NOW + 25 * 3600_000 };
  assert.match((await runTiingoHistory(sql, { until: NOW + 25 * 3600_000 + 200_000, source: "test", deps: later })).note, /did not accept the key \(401\)/);
  const n = s.calls.length;
  assert.match((await runTiingoHistory(sql, { until: NOW + 25 * 3600_000 + 200_000, source: "test", deps: later })).note, /^tiingo history stopped: Tiingo did not accept the key/);
  assert.equal(s.calls.length, n);
  assert.equal((await setTiingoMode(sql, true)).keyRefused, false);
});

test("the quota stops at the month's symbols and the hour's requests, before the request is made", async () => {
  const sql = await migratedDb();
  const caps = { perHour: 3, perDay: 100, symbolsPerMonth: 2, kbPerMonth: 1000 };
  assert.equal((await takeTiingo(sql, caps, "AAA", NOW)).ok, true);
  assert.equal((await takeTiingo(sql, caps, "AAA", NOW)).ok, true, "the same symbol again costs no new symbol");
  assert.equal((await takeTiingo(sql, caps, "BBB", NOW)).ok, true);
  assert.match((await takeTiingo(sql, caps, "CCC", NOW)).why ?? "", /cap of 2 different symbols/);
  assert.match((await takeTiingo(sql, caps, "AAA", NOW)).why ?? "", /hour's cap of 3 requests/);
  assert.equal((await takeTiingo(sql, caps, "AAA", NOW + 3600_000)).ok, true, "the next hour");
  assert.equal((await takeTiingo(sql, { ...caps, perHour: 50 }, "CCC", Date.parse("2027-01-01T00:00:00Z"))).ok, true, "a new month");
  assert.equal((await setTiingoPlan(sql, "enterprise")), null);
  assert.equal((await setTiingoPlan(sql, "power"))?.plan, "power");
});

test("a run of tickers with no prices switches the step off instead of emptying the frame", async () => {
  const sql = await migratedDb();
  const many = ["ticker,exchange,assetType,priceCurrency,startDate,endDate", ...Array.from({ length: 30 }, (_, i) => `Q${String.fromCharCode(65 + i % 26)}${String.fromCharCode(65 + Math.floor(i / 26))},NYSE,Stock,USD,2002-01-02,2026-12-08`)].join("\n");
  const zip = await makeZip([{ name: "supported_tickers.csv", text: many }]);
  const s = stub((url) => (url.includes("supported_tickers") ? { status: 200, body: zip } : { status: 404 }));
  await setTiingoMode(sql, true, NOW);
  const run = await runTiingoHistory(sql, { until: NOW + 200_000, source: "test", deps: deps(s) });
  assert.match(run.note, new RegExp(`switched itself off: ${EMPTY_RUN_STOP} tickers in a row had no prices`));
  assert.equal(s.calls.length, 1 + EMPTY_RUN_STOP);
  assert.equal((await readState(sql))?.on, false);
  assert.match(await retryEmpty(sql, NOW), /^8 tickers put back/);
  assert.match(progressText(await readState(sql), NOW), /off, Starter limits\): 0 tickers stored, 0 with no prices/);
});

test("the probe keeps facts, not prices, and never the key", async () => {
  const sql = await migratedDb();
  const zip = await listZip();
  const s = stub((url) => {
    if (url.includes("supported_tickers")) return { status: 200, body: zip };
    if (url.endsWith("/api/test")) return { status: 200, body: '{"message":"You successfully sent a request"}', headers: { "x-ratelimit-remaining": "49" } };
    if (url.endsWith("/tiingo/daily/AAPL")) return { status: 200, body: '{"ticker":"AAPL","name":"Apple Inc","exchangeCode":"NASDAQ","startDate":"1980-12-12","endDate":"2026-12-08"}' };
    if (url.includes("/fundamentals/")) return { status: 404 };
    if (url.includes("/prices")) return { status: 200, body: '[{"date":"2026-12-08T00:00:00.000Z","close":351.19,"adjClose":351.19,"divCash":0.0,"splitFactor":1.0,"volume":5}]' };
    return { status: 200, body: '[{"ticker":"x","timestamp":"2026-12-08T21:00:00+00:00","last":351.19}]' };
  });
  await setTiingoMode(sql, true, NOW);
  await runTiingoHistory(sql, { until: NOW + 200_000, source: "test", maxTickers: 0, deps: deps(s) });
  const probe = await probeTiingo(sql, deps(s));
  assert.deepEqual(probe.steps.map((x) => [x.id, x.ok]), [["test", true], ["meta", true], ["prices", true], ["delisted", true], ["intraday", true], ["fundamentals", false], ["crypto", true], ["fx", true]]);
  assert.deepEqual(probe.steps[1].found, { startDate: "1980-12-12", endDate: "2026-12-08", exchange: "NASDAQ" });
  assert.equal(probe.steps[2].found.adjClose, true);
  assert.deepEqual(probe.rateHeaders, { "x-ratelimit-remaining": "49" });
  const kept = JSON.stringify(probe);
  assert.ok(!kept.includes("351.19"), "no price is kept by the probe");
  assert.ok(!kept.includes(FAKE));
  assert.ok(!(await everything(sql)).includes(FAKE));
});

test("no page, component or server function reads the Tiingo store", () => {
  const src = fileURLToPath(new URL("../", import.meta.url));
  const allowed = new Set(["lib/tiingo-research.ts", "lib/tiingo-research.server.ts", "lib/tiingo-research.test.ts", "lib/ledger.server.ts", "routes/api/jobs.ts", "routes/api/health.ts", "lib/outside/tiingo.ts", "lib/outside/tiingo.test.ts", "lib/data-status/registry.ts", "lib/data-status/run.server.ts", "lib/learn/wl-survivor.server.ts", "lib/ratings5/survivor.ts", "lib/ratings5/survivor.server.ts", "lib/rise/held.server.ts", "lib/rise/held.server.test.ts"]); // row counts only: no Tiingo figure is shown; wl-survivor.server.ts is the registered scorer of 2026-12-19-learn1-wl-challenger-b-survivorship and ratings5/survivor*.ts of 2026-12-22-ratings5-survivorship-measure, rise/held.server.ts of 2026-12-30-rise1-listings-gone-by-year (totals only, never a ticker, price or chart)
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = `${dir}${name}`;
      if (statSync(path).isDirectory()) walk(`${path}/`);
      else if (/\.(ts|tsx)$/.test(name) && !/-data\.ts$/.test(name)) {
        const rel = path.slice(src.length);
        if (allowed.has(rel)) continue;
        const text = readFileSync(path, "utf8");
        if (/(from|import\()\s*["'][^"']*tiingo-research|tiingo_bars|tiingo_frame|(from|import\()\s*["'][^"']*outside\/tiingo(\.ts)?["']/.test(text)) hits.push(rel);
      }
    }
  };
  walk(src);
  assert.deepEqual(hits, []);
  // The collector calls the step; the two routes call only the switches, the probe, the pass and the counts.
  assert.ok(!/storedBars/.test(readFileSync(`${src}routes/api/jobs.ts`, "utf8") + readFileSync(`${src}routes/api/health.ts`, "utf8") + readFileSync(`${src}lib/ledger.server.ts`, "utf8")));
});
