// Sources round 4: the parsers, the catalog and health block (names only), the quota rules, and the readers end to
// end against a fake host (no outside request).
//
//   node --experimental-strip-types --test src/lib/sources4.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeFetch, memory } from "./__fixtures__/free-feeds/kit.ts";
import { applyEnvAliases, ENV_ALIASES } from "./outside/env-alias.ts";
import { QUOTA_RULES, periods, STOP_SHARE } from "./ingest/quota.ts";
import { refusedHost } from "./ingest/refused-hosts.ts";
import { ruleFor } from "./feed-classes.ts";
import { CONNECTIONS, KEYED } from "./connections.ts";
import { dataUseRows, keyHealth, S4_FAMILY, S4_SOURCES, S4_TESTS } from "./sources4/catalog.ts";
import * as P from "./sources4/parse.ts";
import { loadBdlGames, loadBdlTier, loadEiaRetail, loadExtraForecast, loadFundingBackfill, loadGistemp, loadMarketstack, loadSpotMetals, loadSynoptic, S4_JOBS, S4_STATIONS, sources4Health, warmSources4, type Record4 } from "./sources4.server.ts";
import type { Reading, SeriesSpec } from "./store/pit.ts";

const NOW = Date.parse("2026-12-08T21:30:00Z");
const SECRET = "sk_TESTONLY_abcdef123456";
const recorder = () => {
  const writes: Array<{ spec: SeriesSpec; readings: Reading[]; fetchedAt: string; basis?: string; knownAt?: string }> = [];
  const record: Record4 = async (spec, readings, fetchedAt, opts) => {
    writes.push({ spec, readings, fetchedAt, basis: opts?.basis, knownAt: opts?.knownAt ? opts.knownAt(readings[0]) : undefined });
    return readings.length;
  };
  return { writes, record };
};

// ------------------------------------------------------------------ catalog, aliases, health
test("catalog: every provider named in the brief has one row, a verdict and its env names; built and off readers name their kept copies", () => {
  const ids = S4_SOURCES.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ["balldontlie", "synoptic", "cfbd", "tmdb", "gold-api", "gistemp", "era5", "eia-retail", "funding-history", "nbm-nbp", "pink-sheet", "openweathermap", "weatherapi", "visual-crossing", "marketstack", "open-meteo", "alpha-vantage", "tomorrow-io", "xweather", "oilpriceapi", "metals-api", "massive", "siftingio", "tradier", "eodhd", "usda-fas", "imf-pcp", "thesportsdb", "api-sports", "api-ninjas", "gridiron", "mysportsfeeds", "sportsdataio", "benzinga", "fmp", "nasdaq-data-link", "philly-spf"]) assert.ok(ids.includes(id), id);
  for (const s of S4_SOURCES) {
    assert.ok(s.terms.length > 20 && s.adds.length > 10, s.id);
    if (s.verdict === "built" || s.verdict === "off") {
      assert.ok(s.host && s.feeds?.length, `${s.id} names its host and kept copies`);
      for (const k of s.feeds!) assert.equal(ruleFor(k)?.cls, "warmed", k);
      assert.ok(CONNECTIONS.some((c) => c.host === s.host), `${s.id} has a connection row`);
      assert.equal(refusedHost(s.host!, "any"), null, `${s.id} host is not refused`);
    }
    // A hold has no host to ask: nothing can contact it.
    if (s.verdict === "hold" || s.verdict === "skipped") assert.equal(s.host, null, s.id);
    if (s.quota) assert.ok(QUOTA_RULES[s.quota], `${s.id} quota rule`);
  }
  // Holds the owner must decide; never built.
  // (MySportsFeeds left this list on 2026-12-09: the owner's answer "Personal non commercial" allows its personal access; unlock.test.ts.)
  for (const id of ["fmp", "nasdaq-data-link", "sportsdataio", "benzinga", "api-sports", "tradier", "oilpriceapi"]) assert.equal(S4_SOURCES.find((s) => s.id === id)!.verdict, "hold", id);
  // Internal-only data is never marked displayable.
  assert.equal(S4_SOURCES.find((s) => s.id === "synoptic")!.display, "internal");
});

test("env aliases: every keyed reader's other names are copied to its proper name, whatever their case; a proper name wins", () => {
  for (const s of S4_SOURCES.filter((x) => (x.verdict === "built" || x.verdict === "off") && x.env.length > 1 && !["cfbd", "eia-retail"].includes(x.id))) assert.deepEqual([...s.env.slice(1)].sort(), [...ENV_ALIASES[s.env[0]]].sort(), s.id);
  const env: Record<string, string | undefined> = { basketball_data: SECRET, Synoptic_Api_Key: "tok_TESTONLY_1234", MARKETSTACK_API_KEY: "proper_TESTONLY_1", MARKETSTACK_ACCESS_KEY: "other_TESTONLY_2" };
  applyEnvAliases(env);
  assert.equal(env.BALLDONTLIE_API_KEY, SECRET);
  assert.equal(env.SYNOPTIC_TOKEN, "tok_TESTONLY_1234");
  assert.equal(env.MARKETSTACK_API_KEY, "proper_TESTONLY_1");
  for (const k of KEYED.filter((x) => /BALLDONTLIE|SYNOPTIC|OPENWEATHERMAP|WEATHERAPI|VISUALCROSSING|MARKETSTACK/.test(x.env))) assert.ok(CONNECTIONS.some((c) => c.needsKey === k.env), k.env);
});

test("health block: says only 'key found: yes/no' and the names looked for; no value, length or fragment of a key appears", () => {
  const env = { BASKETBALL_DATA: SECRET, synoptic_token: "tok_TESTONLY_zzzz9999", XWEATHER_CLIENT_ID: "id_TESTONLY_1" };
  const h = keyHealth(env);
  const by = (id: string) => h.find((x) => x.id === id)!;
  assert.equal(by("balldontlie").keyFound, true);
  assert.match(by("balldontlie").line, /^key found: yes; looked for BALLDONTLIE_API_KEY, BALLDONTLIE_KEY, BDL_API_KEY, /);
  assert.equal(by("synoptic").keyFound, true, "case does not matter");
  assert.equal(by("marketstack").line, "key found: no; looked for MARKETSTACK_API_KEY, MARKETSTACK_ACCESS_KEY, MARKETSTACK_DATA");
  assert.equal(by("xweather").keyFound, false, "both of its credentials are needed");
  assert.equal(by("gold-api").line, "no key needed");
  assert.match(by("tradier").line, /no reader: on hold/);
  assert.equal(by("tomorrow-io").line, "key found: no; looked for TOMORROW_API_KEY, TOMORROWIO_API_KEY, Tomorrow_DATA");
  assert.equal(keyHealth({ tomorrow_data: "tmrw_TESTONLY_12345" }).find((x) => x.id === "tomorrow-io")!.keyFound, true, "the owner's saved name, in any case");
  const text = JSON.stringify(h);
  for (const v of Object.values(env)) {
    assert.ok(!text.includes(v), "no value");
    assert.ok(!text.includes(v.slice(0, 6)) && !text.includes(v.slice(-6)), "no fragment");
  }
  assert.ok(!/\b\d+ characters\b/.test(text));
});

test("quota rules: each cap is at or under 80% of the provider's stated limit; minutes are counted per UTC minute", () => {
  assert.equal(STOP_SHARE, 0.8);
  assert.equal(QUOTA_RULES.balldontlie.perMinute, 4); // 5 a minute stated
  assert.equal(QUOTA_RULES.marketstack.perMonth, 80); // 100 a month stated
  assert.ok(P.MS_CALLS_PER_DAY * 31 <= QUOTA_RULES.marketstack.perMonth!);
  assert.ok(QUOTA_RULES.cfbd.perMonth! + 180 <= 800); // 1,000 a month stated; the older reader spends about 180
  assert.ok(QUOTA_RULES.weatherapi.perMonth! <= 0.8 * 100_000);
  assert.ok(S4_STATIONS.length * 2 <= QUOTA_RULES.openweathermap.perDay! && S4_STATIONS.length * 2 <= QUOTA_RULES["visual-crossing"].perDay!);
  assert.ok(96 <= QUOTA_RULES.synoptic.perDay!); // one read every 15 minutes
  assert.deepEqual(periods(Date.parse("2026-12-08T21:30:45Z")), { minute: "2026-12-08T21:30", day: "2026-12-08", month: "2026-12" });
  assert.match(P.marketstackBudget(), /stops at 80\. 60 listings at up to 100 a request is 1 request a round; at 1 a day that is about 31 a month.*at most 200 listings fresh daily, or 8000 once a month/);
});

// ------------------------------------------------------------------ parsers
const BDL = { data: [
  { id: 2, date: "2026-12-08", datetime: "2026-12-09T00:30:00Z", season: 2026, status: "Final", period: 4, time: "Final", postseason: false, home_team_score: 112, visitor_team_score: 104, home_team: { abbreviation: "BOS" }, visitor_team: { abbreviation: "NYK" } },
  { id: 3, date: "2026-12-09", datetime: "2026-12-10T00:00:00Z", status: "2026-12-10T00:00:00Z", period: 0, time: null, home_team_score: 0, visitor_team_score: 0, home_team: { abbreviation: "LAL" }, visitor_team: { abbreviation: "DEN" } },
  { id: 4, date: "bad", home_team: { abbreviation: "X" }, visitor_team: { abbreviation: "Y" } },
], meta: { per_page: 100 } };

test("BALLDONTLIE: games parse, 0-0 before tip-off is no score, a bad row is dropped; the key is the bare Authorization header", () => {
  const g = P.parseBdlGames(BDL, "nba");
  assert.equal(g.length, 2);
  assert.deepEqual([g[0].home, g[0].away, g[0].homeScore, g[0].awayScore, g[0].final], ["BOS", "NYK", 112, 104, true]);
  assert.deepEqual([g[1].homeScore, g[1].awayScore, g[1].final], [null, null, false]);
  assert.deepEqual(P.bdlHeaders("abc"), { Authorization: "abc" });
  assert.equal(P.bdlGamesUrl("nfl", ["2026-12-06", "2026-12-07"]), "https://api.balldontlie.io/nfl/v1/games?per_page=100&dates[]=2026-12-06&dates[]=2026-12-07");
  assert.equal(P.bdlDays("nba", NOW).join(), "2026-12-07,2026-12-08,2026-12-09");
  assert.equal(P.bdlDays("nfl", NOW).length, 8);
});

test("BALLDONTLIE tier ladder: cheapest tier first per league, and a league stops at the first endpoint not returned", () => {
  assert.deepEqual(P.bdlNextRungs(null).map((r) => r.id), ["nba-injuries", "nfl-injuries"]);
  const st = { asked: { "nba-injuries": { at: "x", returned: true }, "nfl-injuries": { at: "x", returned: false } }, done: false };
  assert.deepEqual(P.bdlNextRungs(st).map((r) => r.id), ["nba-standings"]);
  assert.match(P.bdlTierLine(st), /^returned: games, NBA player injuries; not returned to this key: NFL player injuries \(ALL-STAR\)$/);
  assert.match(P.bdlTierLine(null), /not checked yet/);
});

test("college football reference: margin taken out of each book's moneylines, median over books; spread to chance; the best price per side", () => {
  const games = P.parseCfbdAllLines([{ id: 9, startDate: "2026-12-12T20:00:00Z", homeTeam: "Army", awayTeam: "Navy", lines: [
    { provider: "A", spread: -3, spreadOpen: -2.5, overUnder: 38, homeMoneyline: -150, awayMoneyline: 130 },
    { provider: "B", spread: -3.5, homeMoneyline: -160, awayMoneyline: 140 },
    { provider: "C", spread: -3, homeMoneyline: null, awayMoneyline: null },
  ] }, { homeTeam: "Solo", awayTeam: "Other", lines: [{ provider: "A", spread: 7, homeMoneyline: 220, awayMoneyline: -270 }] }]);
  const [r, solo] = P.cfbReference(games, new Map([["Army", 1600], ["Navy", 1545]]), new Map([["Navy@Army", 0.61]]));
  // Book A: 1/1.6667 = 0.6 and 1/2.3 = 0.43478 -> 0.57983; book B: 0.61538 and 0.41667 -> 0.59627; median of two = mean.
  assert.ok(Math.abs(r.pMoneyline! - (0.6 / (0.6 + 1 / 2.3) + (1 / 1.625) / (1 / 1.625 + 1 / 2.4)) / 2) < 1e-9);
  assert.equal(r.refFrom, "moneylines");
  assert.equal(r.spread, -3);
  assert.ok(Math.abs(r.pSpread! - 0.5744) < 0.001, `Normal(3/16) = ${r.pSpread}`);
  assert.ok(Math.abs(r.pElo! - 1 / (1 + 10 ** (-110 / 400))) < 1e-12);
  assert.equal(r.pModel, 0.61);
  assert.deepEqual([r.bestHome, r.bestAway], [{ provider: "A", ml: -150 }, { provider: "B", ml: 140 }]);
  // One book's moneyline is not a consensus: the reference falls back to the spread, and says so.
  assert.equal(solo.pMoneyline, null);
  assert.equal(solo.refFrom, "spread");
  assert.ok(solo.pRef! < 0.34 && solo.pRef! > 0.32);
  assert.equal(P.americanToDecimal(50), null);
  assert.deepEqual(P.parseCfbdRatings([{ team: "Army", elo: 1600 }, { team: "nationalAverages", elo: 1500 }, { team: "Navy" }], "elo"), [{ team: "Army", value: 1600 }]);
});

const KNYC = S4_STATIONS.find((s) => s.id === "KNYC")!;
test("Synoptic: the running high and low of the STANDARD-time day; yesterday's and missing readings stay out; a bad token is an error", () => {
  const t = (iso: string) => iso;
  const json = { SUMMARY: { RESPONSE_CODE: 1 }, STATION: [{ STID: "KNYC", OBSERVATIONS: { date_time: [t("2026-12-08T04:55:00Z"), t("2026-12-08T05:00:00Z"), t("2026-12-08T18:35:00Z"), t("2026-12-08T18:40:00Z"), t("2026-12-08T21:25:00Z")], air_temp_set_1: [60, 41, 52.3, null, 47] } }, { STID: "KXXX", OBSERVATIONS: { date_time: [], air_temp_set_1: [] } }] };
  const { rows, error } = P.parseSynoptic(json, S4_STATIONS, NOW);
  assert.equal(error, null);
  assert.equal(rows.length, 1);
  // 04:55 UTC is 23:55 EST on the 7th: the 60°F reading belongs to yesterday.
  assert.deepEqual([rows[0].date, rows[0].maxF, rows[0].maxAt, rows[0].minF, rows[0].reports, rows[0].lastF], ["2026-12-08", 52.3, "2026-12-08T18:35:00.000Z", 41, 3, 47]);
  assert.equal(P.parseSynoptic({ SUMMARY: { RESPONSE_CODE: 200 } }, S4_STATIONS, NOW).error, "the token was not accepted");
  assert.match(P.synopticUrl(["KNYC", "KMDW"]), /stid=KNYC,KMDW&vars=air_temp&units=english&recent=1560/);
  assert.ok(!/token/.test(P.synopticUrl(["KNYC"])));
});

test("extra forecasts: OpenWeatherMap's 3-hour steps become a day's high and low only for whole days; WeatherAPI and Visual Crossing days parse", () => {
  const base = Date.parse("2026-12-09T05:00:00Z") / 1000; // midnight EST
  const list = Array.from({ length: 10 }, (_, i) => ({ dt: base + i * 3 * 3600, main: { temp: 40 + i, temp_max: 41 + i, temp_min: 39 + i } }));
  const owm = P.parseOwm({ list }, KNYC);
  assert.deepEqual(owm, [{ station: "KNYC", date: "2026-12-09", highF: 48, lowF: 39 }]); // the 10th has 2 steps only: left out
  assert.deepEqual(P.parseWeatherApi({ forecast: { forecastday: [{ date: "2026-12-09", day: { maxtemp_f: 47.1, mintemp_f: 38.2 } }, { date: "x", day: {} }] } }, KNYC), [{ station: "KNYC", date: "2026-12-09", highF: 47.1, lowF: 38.2 }]);
  assert.deepEqual(P.parseVc({ days: [{ datetime: "2026-12-09", tempmax: 46.5, tempmin: 37 }, { datetime: "2026-12-10", tempmax: 999, tempmin: null }] }, KNYC), [{ station: "KNYC", date: "2026-12-09", highF: 46.5, lowF: 37 }]);
  for (const u of [P.owmUrl(KNYC), P.weatherApiUrl(KNYC), P.vcUrl(KNYC)]) assert.ok(!/appid=|[?&]key=/.test(u), "no key in a pure address");
});

const NBP = [
  " KNYC    NBM  NBP GUIDANCE    12/07/2026  1300 UTC",
  "        TUE 08| WED 09| THU 10",
  " UTC    12| 00  12| 00  12",
  " FHR    23| 35  47| 59  71",
  " TXNMN  71| 82  72| 81  71",
  " TXNSD   1|  1   2|  1   1",
  " TXNP1  70| 80  69| 79  69",
  " TXNP5  71| 82  72| 82  71",
  " TXNP9  72| 83  73| 83  72",
  " KNYD    NBM  NBP GUIDANCE    12/07/2026  1300 UTC",
].join("\n");
test("NBM percentiles: the bulletin's fixed columns; 12 UTC is the low, 00 UTC the high of the day before (UTC); out-of-order percentiles are dropped", () => {
  const s = P.parseNbpBlock(NBP, "KNYC")!;
  assert.equal(s.cycle, "2026-12-07T13:00:00.000Z");
  assert.deepEqual(s.temps[0], { kind: "low", date: "2026-12-08", p10: 70, p50: 71, p90: 72, mean: 71, sd: 1, validAt: "2026-12-08T12:00:00.000Z" });
  assert.deepEqual([s.temps[1].kind, s.temps[1].date, s.temps[1].p10, s.temps[1].p50, s.temps[1].p90], ["high", "2026-12-08", 80, 82, 83]);
  assert.equal(s.temps.length, 5);
  assert.equal(P.parseNbpBlock(NBP.replace(" TXNP1  70|", " TXNP1  75|"), "KNYC")!.temps.length, 4);
  assert.deepEqual(P.nbpHeadersIn(NBP).map((h) => h.id), ["KNYC", "KNYD"]);
  assert.deepEqual(P.nbpCycles(Date.parse("2026-12-08T15:00:00Z")), [{ day: "20261208", hour: "13" }, { day: "20261208", hour: "07" }, { day: "20261208", hour: "01" }]);
  assert.equal(P.parseNbpList("<Key>blend.20261207/13/text/blend_nbptx.t13z</Key><x/><Size>30000000</Size>")!.key, "blend.20261207/13/text/blend_nbptx.t13z");
});

test("Gold-API: the confirmed answer shape; a wrong symbol, another currency, an impossible price or a future stamp is refused", () => {
  const ok = { currency: "USD", currencySymbol: "$", exchangeRate: 1.0, name: "Gold", price: 3759.110107, symbol: "XAU", updatedAt: "2026-12-08T21:24:56Z" };
  assert.deepEqual(P.parseGold(ok, "XAU", NOW), { symbol: "XAU", name: "Gold", usd: 3759.110107, at: "2026-12-08T21:24:56.000Z" });
  assert.equal(P.parseGold(ok, "XAG", NOW), null);
  assert.equal(P.parseGold({ ...ok, currency: "EUR" }, "XAU", NOW), null);
  assert.equal(P.parseGold({ ...ok, price: 3.7 }, "XAU", NOW), null);
  assert.equal(P.parseGold({ ...ok, updatedAt: "2026-12-09T21:24:56Z" }, "XAU", NOW), null);
});

test("EIA retail fuel: a gap is never a zero; each week carries its release time (the survey Monday, 23:00 UTC)", () => {
  const rows = P.parseEiaRetail({ response: { data: [
    { period: "2026-12-07", series: "EMM_EPMR_PTE_NUS_DPG", value: "3.012" }, { period: "2026-12-07", series: "EMD_EPD2D_PTE_NUS_DPG", value: 3.71 },
    { period: "2026-11-30", series: "EMM_EPMR_PTE_NUS_DPG", value: null }, { period: "2026-11-30", series: "OTHER", value: 3 }, { period: "2026-11-23", series: "EMM_EPMR_PTE_NUS_DPG", value: 0 },
  ] } });
  assert.deepEqual(rows.map((r) => [r.seriesId, r.week, r.usdPerGallon, r.releasedAt]), [["eia:diesel-us:retail-1w", "2026-12-07", 3.71, "2026-12-07T23:00:00.000Z"], ["eia:gasoline-regular-us:retail-1w", "2026-12-07", 3.012, "2026-12-07T23:00:00.000Z"]]);
  assert.ok(!/api_key/.test(P.eiaRetailUrl()));
});

test("global temperature: GISTEMP's table (*** = not yet published) and the Climate Pulse file (comment lines, FINAL / PRELIMINARY)", () => {
  const g = P.parseGistemp("Land-Ocean: Global Means\nYear,Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec,J-D,D-N,DJF,MAM,JJA,SON\n1880,-.19,-.25,-.10,-.17,-.11,-.22,-.19,-.11,-.15,-.24,-.23,-.18,-.18,***,***,-.13,-.17,-.21\n2026,1.55,1.4,1.3,1.2,1.1,1.2,1.3,1.2,1.3,1.25,***,***,***,***,***,1.2,1.2,***\n");
  assert.equal(g.length, 22);
  assert.deepEqual(g[0], { month: "1880-01-01", value: -0.19 });
  assert.deepEqual(g[g.length - 1], { month: "2026-10-01", value: 1.25 });
  assert.deepEqual(P.parseGistemp("<html>moved</html>"), []);
  const e = P.parseEra5("# title\n# units\ndate,2t,clim_91-20,ano_91-20,status\n1940-01-01,11.718,12.480,-0.762,FINAL\n2026-12-06,13.813,12.810,1.004,PRELIMINARY\n2026-12-07,99,12.8,86,PRELIMINARY\n");
  assert.deepEqual(e, [{ date: "1940-01-01", t: 11.718, anomaly: -0.762, final: true }, { date: "2026-12-06", t: 13.813, anomaly: 1.004, final: false }]);
  assert.deepEqual(P.parseEra5("day,temp\n1,2\n"), []);
});

test("funding history: each venue's shape; whole UTC days only and never today; windows walk back to the venue's start and stop", () => {
  const h0 = Date.parse("2026-12-07T00:00:00Z");
  const deribit = { result: Array.from({ length: 30 }, (_, i) => ({ timestamp: h0 + i * 3600_000, interest_8h: 0.0001, interest_1h: 0.00001 })) };
  const rows = P.parseFunding("deribit", deribit);
  assert.equal(rows.length, 30);
  assert.deepEqual(P.wholeDayMeans(rows, NOW).map(([d]) => d), ["2026-12-07"]); // the 8th has 6 hours, and is today
  assert.ok(Math.abs(P.wholeDayMeans(rows, NOW)[0][1] - 0.0001) < 1e-15);
  assert.deepEqual(P.parseFunding("hyperliquid", [{ coin: "BTC", fundingRate: "0.0000125", premium: "0.0001", time: h0 }, { coin: "BTC", fundingRate: "9", time: h0 + 1 }]), [[h0, 0.0000125]]);
  assert.deepEqual(P.parseFunding("kraken", { rates: [{ timestamp: "2026-12-07T00:00:00.000Z", fundingRate: 1.2, relativeFundingRate: 0.00001 }] }), [[h0, 0.00001]]);
  assert.deepEqual(P.nextBackfillWindow("2019-05-01", null, NOW, 30), { from: Date.parse("2026-11-08T00:00:00Z"), to: Date.parse("2026-12-08T00:00:00Z") });
  assert.deepEqual(P.nextBackfillWindow("2019-05-01", "2019-05-10", NOW, 30), { from: Date.parse("2019-05-01T00:00:00Z"), to: Date.parse("2019-05-10T00:00:00Z") });
  assert.equal(P.nextBackfillWindow("2019-05-01", "2019-05-01", NOW, 30), null);
});

test("Marketstack: end-of-day rows; batches take every listing in turn before any repeats", () => {
  assert.deepEqual(P.parseMarketstackEod({ pagination: { limit: 1000 }, data: [{ symbol: "SHEL.XLON", exchange: "XLON", date: "2026-12-08T00:00:00+0000", close: 2711.5, volume: 1e6 }, { symbol: "BAD", date: "2026-12-08", close: 0 }] }), [{ symbol: "SHEL.XLON", exchange: "XLON", date: "2026-12-08", close: 2711.5, volume: 1e6 }]);
  const syms = Array.from({ length: 250 }, (_, i) => `S${i}`);
  const seen = new Set([0, 1, 2].flatMap((i) => P.marketstackBatch(syms, i)));
  assert.equal(seen.size, 250);
  assert.deepEqual(P.marketstackBatch(syms, 3), P.marketstackBatch(syms, 0));
  assert.equal(new Set(P.MS_SYMBOLS).size, P.MS_SYMBOLS.length);
  assert.ok(!/access_key/.test(P.marketstackEodUrl(["A"])));
});

// ------------------------------------------------------------------ readers end to end (fake hosts)
test("a keyed reader with no key is OFF: no request, no database read, and the text names the names it looked for (never a value)", async () => {
  const { fetch, calls } = fakeFetch([[/./, {}]]);
  const sql = (async () => { throw new Error("the database must not be read"); }) as never;
  for (const run of [() => loadBdlGames({ env: {}, fetch, sql }), () => loadSynoptic({ env: {}, fetch, sql }), () => loadExtraForecast("openweathermap", { env: {}, fetch, sql }), () => loadMarketstack({ env: {}, fetch, sql }), () => loadEiaRetail({ env: {}, fetch, sql })]) {
    const v = await run();
    assert.match(v.off ?? "", /^No key found under [A-Z_, a-z]+\. Set /);
    assert.equal(v.data, null);
  }
  assert.equal(calls.length, 0);
});

test("BALLDONTLIE end to end: two requests carry the key only in the Authorization header; the kept copy answers the next call", async () => {
  const sql = await memory();
  const { fetch, calls } = fakeFetch([[/\/nfl\/v1\/games/, { data: [] }], [/\/v1\/games/, BDL]]);
  const env = { BDL_API_KEY: SECRET };
  const v = await loadBdlGames({ env, fetch, sql, now: NOW });
  assert.equal(v.data?.rows.length, 2);
  assert.equal(calls.length, 2);
  for (const c of calls) {
    assert.equal(c.headers.Authorization, SECRET);
    assert.ok(!c.url.includes(SECRET));
  }
  const again = await loadBdlGames({ env, fetch, sql, now: NOW + 60_000 });
  assert.equal(calls.length, 2, "fresh: no request");
  assert.equal(again.data?.rows.length, 2);
  const [row] = (await (sql as never as (s: TemplateStringsArray) => Promise<Array<{ value: unknown }>>)`select value from kv where key = 'feed:s4-bdl-games'`);
  assert.ok(!JSON.stringify(row.value).includes(SECRET), "the key is not kept");
});

test("BALLDONTLIE tier check: two rungs a run; a gated endpoint (401) is kept as not returned and its league's ladder stops", async () => {
  const sql = await memory();
  const { fetch, calls } = fakeFetch([[/nfl\/v1\/player_injuries/, () => new Response("{}", { status: 401 })], [/v1\/player_injuries/, { data: [] }], [/standings/, () => new Response("{}", { status: 401 })]]);
  const env = { BALLDONTLIE_API_KEY: SECRET };
  const a = await loadBdlTier({ env, fetch, sql, now: NOW });
  assert.deepEqual(a.data?.rows.map((r) => [r.id, r.returned]), [["nba-injuries", true], ["nfl-injuries", false]]);
  const b = await loadBdlTier({ env, fetch, sql, now: NOW + 31 * 60_000 });
  assert.deepEqual(b.data?.rows.map((r) => [r.id, r.returned]), [["nba-injuries", true], ["nfl-injuries", false], ["nba-standings", false]]);
  await loadBdlTier({ env, fetch, sql, now: NOW + 3 * 3600_000 });
  assert.equal(calls.length, 3, "both ladders are done: nothing more is asked until next week");
});

test("a refusal (403) pauses the reader for a day and is not retried; the last good copy stays", async () => {
  const sql = await memory();
  const ok = fakeFetch([[/price\/XAU/, { currency: "USD", name: "Gold", price: 3759.1, symbol: "XAU", updatedAt: "2026-12-08T21:24:56Z" }]]);
  const { writes, record } = recorder();
  const first = await loadSpotMetals({ fetch: ok.fetch, sql, now: NOW, gapMs: 0, record });
  assert.deepEqual(first.data?.rows.map((r) => r.symbol), ["XAU"]);
  // After 21:00 UTC the day's figure goes to the store once, known when read.
  assert.deepEqual(writes.map((w) => [w.spec.seriesId, w.readings[0].periodStart, w.readings[0].value, w.knownAt]), [["goldapi:XAU:spot-1d", "2026-12-08", 3759.1, new Date(NOW).toISOString()]]);
  const no = fakeFetch([[/./, () => new Response("no", { status: 403 })]]);
  const later = await loadSpotMetals({ fetch: no.fetch, sql, now: NOW + 2 * 3600_000, gapMs: 0, record });
  assert.match(later.note ?? "", /turned a request down/);
  assert.equal(later.data?.rows[0].usd, 3759.1);
  assert.equal(no.calls.length, 1, "the other three metals are not asked after a refusal");
  await loadSpotMetals({ fetch: no.fetch, sql, now: NOW + 5 * 3600_000, gapMs: 0, record });
  assert.equal(no.calls.length, 1, "paused for a day");
  assert.equal(writes.length, 1);
});

test("Synoptic end to end: one request for all stations, the token only in that request; rows go to the store as research series", async () => {
  const sql = await memory();
  const { fetch, calls } = fakeFetch([[/synopticdata/, { SUMMARY: { RESPONSE_CODE: 1 }, STATION: [{ STID: "KMDW", OBSERVATIONS: { date_time: ["2026-12-08T18:35:00Z", "2026-12-08T19:35:00Z"], air_temp_set_1: [31.1, 33.8] } }] }]]);
  const { writes, record } = recorder();
  const v = await loadSynoptic({ env: { AIRPORTWEATHER_DATA: "tok_TESTONLY_abcd1234" }, fetch, sql, now: NOW, record });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /stid=KNYC,KLGA,KMDW,KORD,KMIA,KAUS,KLAX,KDEN,KPHL&.*token=tok_TESTONLY_abcd1234$/);
  assert.deepEqual(v.data?.rows.map((r) => [r.station, r.maxF, r.minF]), [["KMDW", 33.8, 31.1]]);
  assert.deepEqual(writes.map((w) => [w.spec.seriesId, w.readings[0].value]), [["synoptic:KMDW:tmax-1d", 33.8], ["synoptic:KMDW:tmin-1d", 31.1]]);
  assert.ok(!JSON.stringify(v).includes("tok_TESTONLY"));
});

test("GISTEMP end to end: every month is offered to the store on each read, so a rewritten month becomes a new revision; a page that is not the table is refused", async () => {
  const sql = await memory();
  const rows = Array.from({ length: 147 }, (_, i) => `${1880 + i},${Array.from({ length: 12 }, () => "0.50").join(",")},0.5,0.5,0.5,0.5,0.5,0.5`).join("\n");
  const csv = `Land-Ocean: Global Means\nYear,Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec,J-D,D-N,DJF,MAM,JJA,SON\n${rows}\n`;
  const { writes, record } = recorder();
  const v = await loadGistemp({ fetch: fakeFetch([[/giss/, csv]]).fetch, sql, now: NOW, record });
  assert.equal(v.data?.rows.length, 147 * 12);
  assert.equal(writes[0].spec.seriesId, "gistemp:global:anomaly-1mo");
  assert.equal(writes[0].readings.length, 147 * 12);
  assert.equal(writes[0].basis, undefined, "known when read: history first stored today is never dated earlier");
  const sql2 = await memory();
  const bad = await loadGistemp({ fetch: fakeFetch([[/giss/, "<html>moved</html>"]]).fetch, sql: sql2, now: NOW, record });
  assert.equal(bad.data, null);
  assert.match(bad.note ?? "", /could not be read/);
});

test("funding backfill: one window per book per run, whole days to the store dated to each day's own end ('lag-rule'); done books ask nothing", async () => {
  const sql = await memory();
  const answer = (url: string) => {
    const from = Number(/start_timestamp=(\d+)/.exec(url)![1]);
    const to = Number(/end_timestamp=(\d+)/.exec(url)![1]);
    const result = [];
    for (let t = from; t < to; t += 3600_000) result.push({ timestamp: t, interest_8h: 0.0002 });
    return new Response(JSON.stringify({ result }), { status: 200 });
  };
  const { fetch, calls } = fakeFetch([[/get_funding_rate_history/, answer]]);
  const { writes, record } = recorder();
  const v = await loadFundingBackfill("deribit", { fetch, sql, now: NOW, gapMs: 0, record });
  assert.equal(calls.length, 2, "BTC and ETH, one window each");
  assert.deepEqual(v.data?.rows.map((r) => [r.seriesId, r.doneBack, r.days, r.complete]), [["deribit:BTC-PERPETUAL:funding-8h-1d", "2026-11-08", 30, false], ["deribit:ETH-PERPETUAL:funding-8h-1d", "2026-11-08", 30, false]]);
  assert.equal(writes.length, 2);
  assert.equal(writes[0].basis, "lag-rule");
  assert.equal(writes[0].readings[0].periodStart, "2026-11-08");
  assert.equal(writes[0].knownAt, "2026-11-08T23:59:59.000Z");
  const next = await loadFundingBackfill("deribit", { fetch, sql, now: NOW + 31 * 60_000, gapMs: 0, record });
  assert.equal(next.data?.rows[0].doneBack, "2026-10-09");
  assert.equal(calls.length, 4);
});

test("Marketstack end to end: one request, the key only in that request's address, the listing merged into the kept rows", async () => {
  const sql = await memory();
  const { fetch, calls } = fakeFetch([[/marketstack/, { data: [{ symbol: "SHEL.XLON", exchange: "XLON", date: "2026-12-08T00:00:00+0000", close: 2711.5, volume: 5 }] }]]);
  const v = await loadMarketstack({ env: { MARKETSTACK_ACCESS_KEY: SECRET }, fetch, sql, now: NOW });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /^https:\/\/api\.marketstack\.com\/v2\/eod\/latest\?symbols=SHEL\.XLON%2C|^https:\/\/api\.marketstack\.com\/v2\/eod\/latest\?symbols=SHEL\.XLON,/);
  assert.deepEqual(v.data?.rows.map((r) => [r.symbol, r.close, r.date]), [["SHEL.XLON", 2711.5, "2026-12-08"]]);
  assert.ok(!JSON.stringify(v).includes(SECRET));
});

test("the collector job: off readers ask nothing, a reader without room for its whole budget waits, and the note says which", async () => {
  const note = await warmSources4(Date.now() + 5_000, {}, [{ name: "slow", id: "x", budgetMs: 20_000, run: async () => ({ source: "x", data: null, readAt: null, note: null, off: null }) }]);
  assert.equal(note, "sources round 4 partial: slow waits its turn");
  const sql = await memory();
  const read = async () => ((await (sql as never as (s: TemplateStringsArray) => Promise<Array<{ value: { data: unknown; off?: string; at?: number } }>>)`select value from kv where key = 'feed:s4-owm-forecast'`)[0]?.value);
  const job = { name: "keyed", key: "feed:s4-owm-forecast", everyMs: 3600_000, id: "x", budgetMs: 1000, run: async () => ({ source: "x", data: null, readAt: null, note: null, off: "No key found" }) };
  assert.equal(await warmSources4(Date.now() + 60_000, { sql }, [job]), "sources round 4: keyed off (no key)");
  // The off marker: no data (so the first run with a key reads at once), a time (so the feed check does not call it late for ever).
  const marker = await read();
  assert.deepEqual([marker?.data, marker?.off, typeof marker?.at], [null, "no key found", "number"]);
  const off = await loadExtraForecast("openweathermap", { env: {}, sql });
  assert.match(off.off ?? "", /No key found/);
  const on = await loadExtraForecast("openweathermap", { env: { OPENWEATHER_API_KEY: SECRET }, sql, now: NOW, gapMs: 0, fetch: fakeFetch([[/openweathermap/, { list: Array.from({ length: 8 }, (_, i) => ({ dt: Date.parse("2026-12-09T05:00:00Z") / 1000 + i * 10800, main: { temp_max: 50, temp_min: 40 } })) }]]).fetch, record: async () => 0 });
  assert.equal(on.data?.rows.length, 9, "with a key the marker does not hold the reader back: nine stations read");
  // One reader per host among this round's readers (the BALLDONTLIE pair and the funding trio aside, which share a quota or a venue each).
  // Sixteen from round 4 and nine from the unlock round (2026-12-09).
  assert.equal(S4_JOBS.length, 25);
});

test("health: with no key set, every keyed reader says off and no outside request is made", async () => {
  const sql = await memory();
  const { fetch, calls } = fakeFetch([[/./, {}]]);
  const h = await sources4Health({ env: {}, fetch, sql, now: NOW });
  assert.equal(calls.length, 0);
  assert.equal(h.readers.find((r) => r.name === "Synoptic observations")!.state, "off: no key found");
  assert.equal(h.readers.find((r) => r.name === "GISTEMP")!.state.includes("not been read yet") || h.readers.find((r) => r.name === "GISTEMP")!.state === "not read yet", true);
  assert.equal(h.balldontlieTier, "off: no key found");
  assert.match(h.marketstack, /100 requests a month/);
  assert.equal(h.keys.find((k) => k.id === "balldontlie")!.keyFound, false);
});

// ------------------------------------------------------------------ data use, register
test("data use: a series is used, a candidate waiting for its test, context only, or flagged 'collected but unused'", () => {
  const cov = [
    { seriesId: "ofr:fsi:level-1d", rows: 100, first: "2000-01-03", last: "2026-12-07", revised: 0, lastKnownAt: "2026-12-08T12:00:00.000Z" },
    { seriesId: "gistemp:global:anomaly-1mo", rows: 1764, first: "1880-01-01", last: "2026-10-01", revised: 2, lastKnownAt: "2026-12-08T21:00:00.000Z" },
    { seriesId: "goldapi:XAU:spot-1d", rows: 1, first: "2026-12-08", last: "2026-12-08", revised: 0, lastKnownAt: "2026-12-08T21:30:00.000Z" },
    { seriesId: "mystery:thing", rows: 5, first: "2026-12-01", last: "2026-12-05", revised: 0, lastKnownAt: null },
  ];
  const t = dataUseRows(cov, NOW);
  assert.deepEqual(t.rows.map((r) => r.state), ["used", "candidate", "context only", "collected but unused"]);
  assert.equal(t.unused, 1);
  assert.equal(t.rows[0].ageDays, 0.4);
  assert.match(t.rows[1].note ?? "", new RegExp(S4_TESTS.gtemp));
  assert.equal(t.rows[3].ageDays, null);
});

test("register: this round's six tests are written down, in one family judged together at q = 0.10, each before any outcome", () => {
  const reg = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, string>> }).entries;
  for (const id of Object.values(S4_TESTS)) {
    const e = reg.find((x) => x.id === id);
    assert.ok(e, `${id} is registered`);
    assert.equal(e.family, S4_FAMILY);
    assert.equal(e.registered, "2026-12-08");
    for (const f of ["claim", "data", "procedure", "baseline", "passRule", "placebo", "kill", "multipleTesting"]) assert.ok((e[f] ?? "").length > 20, `${id}.${f}`);
    assert.match(e.multipleTesting, /Benjamini-Hochberg at q = 0\.10 across the 6 primaries/);
  }
  assert.equal(reg.filter((e) => e.family === S4_FAMILY).length, 6);
});
