// Sources round 5 (owner 2026-12-20: "Yes, build them"): the catalog's verdicts and wiring, the parsers, and each
// reader end to end against a fake host (no outside request): no key, key present, a refusal (stop, never another
// host) and a bad answer. Dates are relative to the clock, so the suite passes on any day.
//
//   node --experimental-strip-types --test src/lib/outside/sources5.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFetch, memory, status } from "../__fixtures__/free-feeds/kit.ts";
import { QUOTA_RULES } from "../ingest/quota.ts";
import { KEYED_SOURCES, judgeQuotas } from "../api-quotas.ts";
import { refusedHost } from "../ingest/refused-hosts.ts";
import { ruleFor } from "../feed-classes.ts";
import { STEP_PLAN } from "../jobs/lanes.ts";
import { FEED_MAX_AGE_HOURS } from "../source-watch.ts";
import { CONNECTIONS, KEYED } from "../connections.ts";
import { WARM_JOBS } from "../feed-warm.server.ts";
import { keyHealth5, S5_BUILT, S5_SOURCES, s5ById } from "../sources5/catalog.ts";
import * as P from "../sources5/parse.ts";
import { loadCourtListener, loadFirms, loadOpenAq, loadOpenFigi, S5_CITIES, S5_JOBS, sources5Health, sources5View, warmSources5 } from "../sources5.server.ts";

const NOW = Date.now();
const ISO = new Date(NOW).toISOString();
const DAY = 86_400_000;
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const SECRET = "tk_TESTONLY_sources5_abcdef"; // a made-up value for the test. secret-scan: ignore
/** A database that fails the test if anything reads it. */
const noDb = (() => {
  throw new Error("a switched-off reader may not read the database");
}) as never;

// ------------------------------------------------------------------ catalog and wiring
test("verdicts: five readers built (OpenFIGI key-less, four off until a key, Etherscan since etherscan1); NCEI CDO, AirNow and Delphi dropped with a reason and no host", () => {
  assert.deepEqual(S5_SOURCES.map((s) => [s.id, s.verdict]), [["openfigi", "keyless"], ["nasa-firms", "off"], ["openaq", "off"], ["courtlistener", "off"], ["ncei-cdo", "dropped"], ["airnow", "dropped"], ["etherscan", "off"], ["delphi-epidata", "dropped"]]);
  for (const s of S5_SOURCES.filter((x) => x.verdict === "dropped")) {
    assert.equal(s.host, null, `${s.id}: nothing may contact it`);
    assert.ok((s.why ?? "").length > 40, `${s.id} says why`);
  }
  assert.match(s5ById("etherscan")!.terms, /Personal & Research use only/);
  assert.match(s5ById("delphi-epidata")!.why!, /2026-09-22/);
  assert.match(s5ById("ncei-cdo")!.why!, /www\.ncei\.noaa\.gov/);
  // The brief's env names, the proper one first.
  assert.deepEqual(S5_SOURCES.map((s) => s.env[0]), ["OPENFIGI_API_KEY", "NASA_FIRMS_MAP_KEY", "OPENAQ_API_KEY", "COURTLISTENER_API_TOKEN", "NCEI_CDO_TOKEN", "AIRNOW_API_KEY", "ETHERSCAN_API_KEY", "DELPHI_EPIDATA_KEY"]);
  for (const s of S5_BUILT) assert.ok(s.credit && s.display === "with-credit" && s.cadence && s.limit, `${s.id}: credit, cadence and limit`);
});

test("wiring: each reader has a quota under the provider's figure, a quota line, a warmed rule, an age limit, a lane host, a connection and (keyed) a sign-up row", () => {
  const warmHosts = new Set(STEP_PLAN["warm feeds"].hosts);
  assert.ok(WARM_JOBS.sources5, "the warm job");
  for (const s of S5_BUILT) {
    assert.ok(s.quota && QUOTA_RULES[s.quota], `${s.id} quota`);
    assert.ok(KEYED_SOURCES.some((k) => k.id === s.quota && k.env[0] === s.env[0] && k.hosts.includes(s.host!)), `${s.id} quota line`);
    assert.ok(warmHosts.has(s.host!), `${s.id} host in the warm step's plan`);
    assert.ok(CONNECTIONS.some((c) => c.host === s.host), `${s.id} connection`);
    // OpenFIGI reads without a key, so it has no sign-up row (its connection needs none).
    if (s.verdict === "off") assert.ok(KEYED.some((k) => k.env === s.env[0]), `${s.id} sign-up row`);
    assert.equal(refusedHost(s.host!, "any"), null, s.id);
    for (const k of s.keys ?? []) {
      assert.equal(ruleFor(k)?.cls, "warmed", k);
      // etherscan1: Etherscan runs as its own warm job (etherscan.server.ts; covered by etherscan.test.ts).
      assert.equal(ruleFor(k)?.job, s.id === "etherscan" ? "etherscan" : "sources5", k);
      assert.ok(FEED_MAX_AGE_HOURS[k] > 0, `${k} age limit`);
      if (s.id !== "etherscan") assert.ok(S5_JOBS.some((j) => j.key === k), `${k} job`);
    }
  }
  // Caps under each stated limit: OpenFIGI 25/min key-less, OpenAQ 60/min, CourtListener 5/min and 125/day.
  assert.ok(QUOTA_RULES.openfigi.perMinute! < 25 && QUOTA_RULES.openaq.perMinute! < 60 && QUOTA_RULES.courtlistener.perMinute! < 5 && QUOTA_RULES.courtlistener.perDay! <= 100);
  // Data status: a source with no key set says so, naming no value.
  const lines = judgeQuotas({ hour: {}, day: {}, month: {} }, () => false);
  for (const id of ["nasa-firms", "openaq", "courtlistener"]) assert.match(lines.find((l) => l.id === id)!.text, /no key set/);
});

test("key health: names only, never a value; the key-less reader says it runs without one", () => {
  const h = keyHealth5({ OPENAQ_API_KEY: SECRET, nasa_firms_map_key: " " });
  const text = JSON.stringify(h);
  assert.ok(!text.includes(SECRET));
  assert.equal(h.find((x) => x.id === "openaq")!.keyFound, true);
  assert.equal(h.find((x) => x.id === "nasa-firms")!.keyFound, false, "a blank value is no key");
  assert.match(h.find((x) => x.id === "nasa-firms")!.line, /save NASA_FIRMS_MAP_KEY/);
  assert.match(h.find((x) => x.id === "openfigi")!.line, /reads without one/);
  assert.match(h.find((x) => x.id === "etherscan")!.line, /no key set: save ETHERSCAN_API_KEY/);
});

// ------------------------------------------------------------------ parsers
// The answer shape seen live on 2026-12-20 (research/sources5/audit.md), trimmed.
const FIGI_LIVE = [
  { warning: "No identifier found." },
  { data: [{ figi: "BBG000TEST01", name: "ADSL HOLDINGS INC", ticker: "AMNNF", exchCode: "US", shareClassFIGI: "BBG001TEST01", securityType: "Common Stock", securityType2: "Common Stock" }] },
  { data: [{ figi: "BBG000TEST02", name: "ALUSSA ENERGY ACQUISITION CO", ticker: "ALUB/U", exchCode: "US", shareClassFIGI: "BBG001TEST02", securityType: "Unit", securityType2: "Unit" }] },
  { error: "Invalid idValue format" },
];
test("OpenFIGI: tickers written its way, each job a verdict, an error left for later, a bad answer nothing", () => {
  assert.equal(P.figiTicker("BRK.B"), "BRK/B");
  assert.equal(P.figiTicker("alub-u"), "ALUB/U");
  assert.equal(P.figiTicker("AAPL"), "AAPL");
  assert.equal(P.figiTicker("002623.XSHE"), "002623.XSHE", "four letters is not a class suffix");
  assert.deepEqual(JSON.parse(P.figiBody(["BRK-B"])), [{ idType: "TICKER", idValue: "BRK/B", exchCode: "US" }]);
  const rows = P.parseFigiRows(["ACAGF", "AMNNF", "ALUB-U", "BAD"], FIGI_LIVE, ISO);
  assert.deepEqual(rows.map((r) => [r.symbol, r.verdict, r.securityType]), [["ACAGF", "not-found", null], ["AMNNF", "trades", "Common Stock"], ["ALUB-U", "other-type", "Unit"]]);
  assert.deepEqual(P.parseFigiRows(["A", "B"], FIGI_LIVE, ISO), [], "a length that does not match the asked symbols is a bad answer");
  assert.deepEqual(P.parseFigiRows(["A"], { error: "Too Many Requests" }, ISO), []);
  const s = P.figiSummary([...rows, { ...rows[1], symbol: "AMNNF.X" }]);
  assert.deepEqual([s.asked, s.trades, s.otherType, s.notFound], [4, 2, 1, 1]);
  assert.deepEqual(s.joins, [{ shareClassFigi: "BBG001TEST01", symbols: ["AMNNF", "AMNNF.X"] }]);
  // Never asked first, then the oldest past a week.
  const old = [{ ...rows[0], at: new Date(NOW - 8 * DAY).toISOString() }, { ...rows[1], at: new Date(NOW - DAY).toISOString() }];
  assert.deepEqual(P.figiNext(["AMNNF", "ACAGF", "ZZZ"], old, 5, NOW), ["ZZZ", "ACAGF"]);
});

const FIRMS_CSV = [
  "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight",
  `34.10,-118.20,330.1,0.4,0.4,${ymd(NOW)},0912,N,VIIRS,h,2.0NRT,290.1,12.5,N`,
  `34.30,-118.50,320.0,0.4,0.4,${ymd(NOW)},912,N,VIIRS,n,2.0NRT,288.0,3.0,N`,
  `45.00,-100.00,310.0,0.4,0.4,${ymd(NOW - DAY)},1801,N,VIIRS,l,2.0NRT,280.0,,D`,
  "bad,row",
].join("\n");
test("FIRMS: the CSV by its header; detections near each followed city; an error page is no answer and a header alone is a day without fires", () => {
  const d = P.parseFirmsCsv(FIRMS_CSV)!;
  assert.equal(d.length, 3);
  assert.deepEqual([d[1].time, d[2].frp, d[0].confidence], ["0912", null, "h"]);
  const s = P.fireSummary(d, S5_CITIES, ISO);
  assert.deepEqual([s.total, s.high, s.newestDate], [3, 1, ymd(NOW)]);
  const la = s.cities.find((c) => c.city === "la")!;
  assert.deepEqual([la.within100km, la.high, la.maxFrp], [2, 1, 12.5]);
  assert.ok(la.nearestKm != null && la.nearestKm < 40);
  assert.equal(s.cities.find((c) => c.city === "nyc")!.within100km, 0);
  assert.equal(P.parseFirmsCsv("Invalid MAP_KEY."), null);
  assert.equal(P.parseFirmsCsv({ error: 1 }), null);
  assert.deepEqual(P.parseFirmsCsv(FIRMS_CSV.split("\n")[0]), []);
  assert.match(P.firmsUrl("K"), /^https:\/\/firms\.modaps\.eosdis\.nasa\.gov\/api\/area\/csv\/K\/VIIRS_SNPP_NRT\/-125,24,-66,50\/1$/);
});

const nyc = S5_CITIES.find((c) => c.city === "nyc")!;
const AQ_LOCATIONS = { results: [
  { id: 11, name: "Far Site", coordinates: { latitude: nyc.lat + 0.15, longitude: nyc.lon }, provider: { name: "AirNow" }, sensors: [{ id: 111, parameter: { id: 2, name: "pm25" } }] },
  { id: 12, name: "Near Site", coordinates: { latitude: nyc.lat + 0.01, longitude: nyc.lon }, provider: { name: "AirNow" }, sensors: [{ id: 121, parameter: { id: 1, name: "pm10" } }, { id: 122, parameter: { id: 2, name: "pm25" } }] },
  { id: 13, name: "Ozone only", coordinates: { latitude: nyc.lat, longitude: nyc.lon }, sensors: [{ id: 131, parameter: { name: "o3" } }] },
] };
const aqLatest = (sensor: number, value: unknown) => ({ results: [{ datetime: { utc: new Date(NOW - 3600_000).toISOString() }, value, sensorsId: sensor, locationsId: 12 }, { datetime: { utc: ISO }, value: 99, sensorsId: 121 }] });
test("OpenAQ: the nearest monitor with a PM2.5 sensor, and that sensor's newest value; an odd value or shape is no reading", () => {
  const m = P.parseOpenaqLocations(AQ_LOCATIONS, nyc)!;
  assert.deepEqual([m.locationId, m.sensorId, m.station, m.provider], [12, 122, "Near Site", "AirNow"]);
  assert.equal(P.parseOpenaqLocations({ detail: "Unauthorized" }, nyc), null);
  assert.deepEqual(P.parseOpenaqLatest(aqLatest(122, 7.5), 122)?.pm25, 7.5);
  assert.equal(P.parseOpenaqLatest(aqLatest(122, -999), 122), null);
  assert.equal(P.parseOpenaqLatest(aqLatest(122, 7.5), 999), null);
  assert.match(P.openaqLocationsUrl(nyc), /^https:\/\/api\.openaq\.org\/v3\/locations\?coordinates=40\.7800,-73\.9700&radius=25000&limit=20&parameters_id=2$/);
});

test("CourtListener: exact legal names only, suffix spellings equal; the followed names; the query; dockets kept only on an exact match", () => {
  assert.ok(P.exactNameIn("Doe v. Apple, Inc.", "Apple Inc."));
  assert.ok(P.exactNameIn("United States v. Microsoft Corp.", "Microsoft Corporation"));
  assert.ok(P.exactNameIn("Smith v. The Coca-Cola Company", "Coca-Cola Company (The)"));
  assert.ok(!P.exactNameIn("Doe v. Apple Hospitality REIT", "Apple Inc."));
  assert.ok(!P.exactNameIn("Doe v. Pineapple Inc.", "Apple Inc."));
  assert.ok(!P.exactNameIn("In re Apple", "Apple Inc."));
  const names = P.companyNames([
    { s: "AAPL", n: "Apple Inc.", cap: 5 }, { s: "GOOG", n: "Alphabet Inc. Class C Capital Stock", cap: 4 }, { s: "GOOGL", n: "Alphabet Inc.", cap: 4.1 },
    { s: "COP", n: "ConocoPhillips", cap: 3 }, { s: "KO", n: "Coca-Cola Company (The)", cap: 2 }, { s: "MS", n: "Morgan Stanley", cap: 1 },
  ]);
  assert.deepEqual(names, [{ symbol: "AAPL", name: "Apple Inc." }, { symbol: "GOOGL", name: "Alphabet Inc." }, { symbol: "KO", name: "Coca-Cola Company" }, { symbol: "MS", name: "Morgan Stanley" }]);
  const url = P.clSearchUrl(["Apple Inc.", "Coca-Cola Company"], "2026-01-01");
  const q = new URL(url).searchParams.get("q")!;
  assert.equal(new URL(url).host, "www.courtlistener.com");
  assert.equal(q, 'caseName:("apple inc." OR "apple inc" OR "coca-cola company" OR "coca-cola co") AND dateFiled:[2026-01-01 TO *]');
  const json = { results: [
    { docket_id: 1, caseName: "Doe v. Apple Inc.", court: "N.D. Cal.", docketNumber: "5:26-cv-1", dateFiled: ymd(NOW), docket_absolute_url: "/docket/1/doe-v-apple-inc/" },
    { docket_id: 2, caseName: "Doe v. Apple Hospitality REIT", dateFiled: ymd(NOW) },
    { docket_id: 3, caseName: "Roe v. Coca-Cola Co.", court_id: "nysd", dateFiled: ymd(NOW) },
    { caseName: "no id", dateFiled: ymd(NOW) },
  ] };
  const d = P.parseClDockets(json, names, ISO);
  assert.deepEqual(d.map((x) => [x.id, x.symbol, x.court]), [["1", "AAPL", "N.D. Cal."], ["3", "KO", "nysd"]]);
  assert.equal(d[0].url, "https://www.courtlistener.com/docket/1/doe-v-apple-inc/");
  assert.deepEqual(P.parseClDockets({ detail: "Invalid token." }, names, ISO), []);
  // Batches rotate through every name.
  const many = Array.from({ length: 30 }, (_, i) => ({ symbol: `S${i}`, name: `Name ${i} Inc.` }));
  const seen = new Set([0, 1].flatMap((i) => P.clBatches(many, i).flat().map((x) => x.symbol)));
  assert.equal(seen.size, 30);
});

// ------------------------------------------------------------------ the readers, end to end
test("no key: FIRMS, OpenAQ and CourtListener make no request and no database read, and say which key to save", async () => {
  const { fetch, calls } = fakeFetch([[/./, {}]]);
  for (const [load, name] of [[loadFirms, "NASA_FIRMS_MAP_KEY"], [loadOpenAq, "OPENAQ_API_KEY"], [loadCourtListener, "COURTLISTENER_API_TOKEN"]] as const) {
    const v = await load({ fetch, sql: noDb, env: {}, now: NOW });
    assert.equal(v.data, null);
    assert.match(v.off ?? "", new RegExp(`save ${name}`));
  }
  assert.equal(calls.length, 0);
  const note = await warmSources5(Date.now() + 60_000, { fetch, sql: noDb, env: {}, now: NOW, symbols: async () => [] }, S5_JOBS.filter((j) => j.id !== "openfigi"));
  assert.match(note, /NASA FIRMS fire detections off \(no key\).*OpenAQ PM2\.5 off \(no key\).*CourtListener dockets off \(no key\)/);
  assert.equal(calls.length, 0);
});

test("FIRMS with a key: one request to its own host with the key in the path; the summary kept; a later bad answer keeps the last good copy", async () => {
  const sql = await memory();
  let body: unknown = FIRMS_CSV;
  const { fetch, calls } = fakeFetch([[/firms\.modaps\.eosdis\.nasa\.gov/, () => new Response(String(body), { status: 200 })]]);
  const v = await loadFirms({ fetch, sql, env: { NASA_FIRMS_MAP_KEY: SECRET }, now: NOW });
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.includes(`/csv/${SECRET}/`));
  assert.equal(v.data!.rows[0].total, 3);
  body = "Invalid MAP_KEY.";
  const later = await loadFirms({ fetch, sql, env: { NASA_FIRMS_MAP_KEY: SECRET }, now: NOW + 4 * 3600_000 });
  assert.equal(calls.length, 2);
  assert.equal(later.data!.rows[0].total, 3, "the last good copy stays");
  // The page view reads the copy; no key value is in it.
  const view = await sources5View({ sql, env: { NASA_FIRMS_MAP_KEY: SECRET }, now: NOW });
  assert.equal(view.fires.data?.total, 3);
  assert.ok(!JSON.stringify(view).includes(SECRET));
});

test("a refusal (429 or 403): the reader stops at once, asks no other host and does not ask again for a day", async () => {
  for (const code of [429, 403]) {
    const sql = await memory();
    const { fetch, calls } = fakeFetch([[/./, status(code)]]);
    const deps = { fetch, sql, env: { OPENAQ_API_KEY: SECRET, COURTLISTENER_API_TOKEN: SECRET }, now: NOW, gapMs: 0, markets: [{ s: "AAPL", n: "Apple Inc.", cap: 1 }] };
    const a = await loadOpenAq(deps);
    assert.match(a.note ?? "", /turned a request down/);
    const c = await loadCourtListener(deps);
    assert.match(c.note ?? "", /turned a request down/);
    assert.equal(calls.length, 2, `${code}: one request each, then stopped`);
    assert.deepEqual([...new Set(calls.map((x) => new URL(x.url).host))].sort(), ["api.openaq.org", "www.courtlistener.com"]);
    await loadOpenAq({ ...deps, now: NOW + 3 * 3600_000 });
    await loadCourtListener({ ...deps, now: NOW + 3 * 3600_000 });
    assert.equal(calls.length, 2, `${code}: paused for a day`);
  }
});

test("OpenAQ with a key: the monitor found once and kept, one latest request a city after; the key only in its header", async () => {
  const sql = await memory();
  // One monitor beside each city: location id = the city's index + 1, its PM2.5 sensor id that times 10.
  const at = (u: string) => S5_CITIES.findIndex((c) => new URL(u).searchParams.get("coordinates") === `${c.lat.toFixed(4)},${c.lon.toFixed(4)}`) + 1;
  const { fetch, calls } = fakeFetch([
    [/\/v3\/locations\?/, (u: string) => new Response(JSON.stringify({ results: [{ id: at(u), name: `Site ${at(u)}`, coordinates: { latitude: S5_CITIES[at(u) - 1].lat, longitude: S5_CITIES[at(u) - 1].lon }, sensors: [{ id: at(u) * 10, parameter: { name: "pm25" } }] }] }), { status: 200 })],
    [/\/v3\/locations\/\d+\/latest/, (u: string) => { const id = Number(/locations\/(\d+)\/latest/.exec(u)![1]); return new Response(JSON.stringify(aqLatest(id * 10, 7.5)), { status: 200 }); }],
  ]);
  const deps = { fetch, sql, env: { OPENAQ_API_KEY: SECRET }, now: NOW, gapMs: 0 };
  const v = await loadOpenAq(deps);
  const first = calls.length;
  assert.equal(first, S5_CITIES.length * 2);
  assert.ok(calls.every((c) => c.headers["X-API-Key"] === SECRET && !c.url.includes(SECRET)));
  assert.equal(v.data!.rows.filter((r) => r.pm25 === 7.5).length, S5_CITIES.length);
  await loadOpenAq({ ...deps, now: NOW + 3.5 * 3600_000 });
  assert.equal(calls.length - first, S5_CITIES.length, "the kept monitor is not looked up again");
  // A bad answer from every city: nothing replaces the copy.
  const bad = fakeFetch([[/./, { detail: "x" }]]);
  const after = await loadOpenAq({ ...deps, fetch: bad.fetch, now: NOW + 7 * 3600_000 });
  assert.equal(after.data!.rows[0].pm25, 7.5);
});

test("CourtListener with a key: the token in its header, two requests a read, exact matches only, kept 30 days", async () => {
  // The batch asked rotates with the read index (now / 2 h); a read index that is a multiple of 6 asks the first group (AAPL) for any group count up to 6.
  const CL_NOW = NOW - (NOW % (6 * 2 * 3600_000));
  const sql = await memory();
  const { fetch, calls } = fakeFetch([[/www\.courtlistener\.com\/api\/rest\/v4\/search\//, { results: [{ docket_id: 9, caseName: "Doe v. Apple Inc.", dateFiled: ymd(CL_NOW), docket_absolute_url: "/docket/9/x/" }, { docket_id: 10, caseName: "Doe v. Apple Bank", dateFiled: ymd(CL_NOW) }] }]]);
  const markets = Array.from({ length: 30 }, (_, i) => ({ s: i ? `S${i}` : "AAPL", n: i ? `Company ${i} Inc.` : "Apple Inc.", cap: 100 - i }));
  const v = await loadCourtListener({ fetch, sql, env: { COURTLISTENER_API_TOKEN: SECRET }, now: CL_NOW, gapMs: 0, markets });
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => c.headers.Authorization === `Token ${SECRET}` && !c.url.includes(SECRET)));
  assert.deepEqual(v.data!.rows.map((r) => [r.id, r.symbol]), [["9", "AAPL"]]);
  // A bad answer to both: the copy stays.
  const bad = fakeFetch([[/./, { detail: "Invalid token." }]]);
  const after = await loadCourtListener({ fetch: bad.fetch, sql, env: { COURTLISTENER_API_TOKEN: SECRET }, now: CL_NOW + 3 * 3600_000, gapMs: 0, markets });
  assert.equal(bad.calls.length, 2);
  assert.deepEqual(after.data!.rows.map((r) => r.id), ["9"]);
});

test("OpenFIGI: reads without a key (10 a request, no key header); a saved key goes in X-OPENFIGI-APIKEY and asks 100 a request; a 429 stops the read", async () => {
  const syms = Array.from({ length: 40 }, (_, i) => `T${i}`);
  const answer = (_u: string, init?: RequestInit) => new Response(JSON.stringify(JSON.parse(String(init?.body)).map(() => ({ warning: "No identifier found." }))), { status: 200 });
  {
    const sql = await memory();
    const { fetch, calls } = fakeFetch([[/api\.openfigi\.com\/v3\/mapping/, answer]]);
    const v = await loadOpenFigi({ fetch, sql, env: {}, now: NOW, gapMs: 0, symbols: async () => syms });
    assert.equal(calls.length, 3);
    assert.ok(calls.every((c) => c.method === "POST" && JSON.parse(c.body!).length === 10 && !("X-OPENFIGI-APIKEY" in c.headers)));
    assert.equal(v.data!.rows.length, 30);
  }
  {
    const sql = await memory();
    const { fetch, calls } = fakeFetch([[/api\.openfigi\.com/, answer]]);
    await loadOpenFigi({ fetch, sql, env: { OPENFIGI_API_KEY: SECRET }, now: NOW, gapMs: 0, symbols: async () => syms });
    assert.equal(calls.length, 1, "40 symbols fit one keyed request");
    assert.equal(calls[0].headers["X-OPENFIGI-APIKEY"], SECRET);
    assert.ok(!calls[0].body!.includes(SECRET));
  }
  {
    const sql = await memory();
    const { fetch, calls } = fakeFetch([[/./, status(429)]]);
    const v = await loadOpenFigi({ fetch, sql, env: {}, now: NOW, gapMs: 0, symbols: async () => syms });
    assert.equal(calls.length, 1);
    assert.match(v.note ?? "", /turned a request down/);
  }
  {
    // A bad answer (not one job per symbol) keeps nothing.
    const sql = await memory();
    const { fetch } = fakeFetch([[/./, { error: "x" }]]);
    const v = await loadOpenFigi({ fetch, sql, env: {}, now: NOW, gapMs: 0, symbols: async () => syms });
    assert.equal(v.data, null);
  }
});

test("health: names and yes/no only; every reader's state from its kept copy", async () => {
  const sql = await memory();
  const h = await sources5Health({ sql, env: { OPENAQ_API_KEY: SECRET } });
  assert.ok(!JSON.stringify(h).includes(SECRET));
  assert.deepEqual(h.readers.map((r) => r.name), [...S5_JOBS.map((j) => j.name), "Etherscan gas and supply", "Etherscan stablecoin mints and burns"]);
  assert.equal(h.readers.find((r) => r.name === "NASA FIRMS fire detections")!.state, "off: no key set");
  assert.equal(h.keys.length, S5_SOURCES.length);
});
