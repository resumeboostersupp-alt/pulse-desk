// The unlock round (owner 2026-12-09: "Personal non commercial"): the switch, the verdict changes, the new readers end
// to end against a fake host (no outside request), the storage limits, and the Alpha Vantage calendar's plain reasons.
//
//   node --experimental-strip-types --test src/lib/unlock.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeFetch, memory } from "./__fixtures__/free-feeds/kit.ts";
import { applyEnvAliases } from "./outside/env-alias.ts";
import { QUOTA_RULES } from "./ingest/quota.ts";
import { refusedHost } from "./ingest/refused-hosts.ts";
import { ruleFor } from "./feed-classes.ts";
import { STEP_PLAN } from "./jobs/lanes.ts";
import { FEED_MAX_AGE_HOURS } from "./source-watch.ts";
import { CONNECTIONS, KEYED } from "./connections.ts";
import { LEDGER } from "./test-ledger.ts";
import { SITE_NONCOMMERCIAL } from "./site-terms.ts";
import { PERSONAL_SENTENCE, personalHost, personalSources, S4_SOURCES, UNLOCK_FAMILY, UNLOCK_TEST } from "./sources4/catalog.ts";
import { GATE_HEADER, meteredFetch, siteMarkedCommercial } from "./net-meter.ts";
import * as U from "./sources4/unlock.ts";
import { loadEodhd, loadExtraForecast, loadGridiron, loadMarketstack, loadMassive, loadMsfGames, loadMsfInjuries, loadNinjasNfl, loadTsdb, personalUseView, purgeLimited, S4_JOBS, S4_STATIONS, sources4Health, TERMS_OFF_TEXT, warmSources4, type Record4 } from "./sources4.server.ts";
import { ALPHA_VANTAGE_ENV, earningsCalendarRead, parseEarningsCalendar, resetAlphaVantage } from "./outside/alpha-vantage.ts";

const NOW = Date.parse("2026-12-09T15:30:00Z");
const SECRET = "tk_TESTONLY_unlock123456"; // a made-up value for the test. secret-scan: ignore
const by = (id: string) => S4_SOURCES.find((s) => s.id === id)!;
const NEW_FEEDS = ["feed:s4-tomorrow-forecast", "feed:s4-xweather-forecast", "feed:s4-msf-games", "feed:s4-msf-injuries", "feed:s4-gridiron-players", "feed:s4-massive-minutes", "feed:s4-eodhd-eod", "feed:s4-apininjas-nfl", "feed:s4-thesportsdb-events"];
const noStore: Record4 = async () => {
  throw new Error("nothing of these readers may be written to the long store");
};
const ny = S4_STATIONS.find((s) => s.tz === "America/New_York")!;

// ------------------------------------------------------------------ the switch and the verdicts
test("the switch: one checked-in constant, true, with the owner's dated words; SITE_NONCOMMERCIAL=0 is the only way to turn it off", () => {
  assert.equal(SITE_NONCOMMERCIAL, true);
  const text = readFileSync(new URL("./site-terms.ts", import.meta.url), "utf8");
  assert.ok(text.includes('export const SITE_NONCOMMERCIAL = process.env.SITE_NONCOMMERCIAL !== "0";'));
  assert.match(text, /2026-12-09/);
  assert.match(text, /"Personal non commercial"/);
});

test("verdicts: the holds that were held only for being non-commercial are built; refusals and unusable trials stay on hold with no host", () => {
  assert.equal(by("tomorrow-io").verdict, "built");
  for (const id of ["marketstack", "xweather", "massive", "eodhd", "thesportsdb", "api-ninjas", "gridiron", "mysportsfeeds"]) assert.equal(by(id).verdict, "off", id);
  for (const id of ["open-meteo", "alpha-vantage", "tmdb"]) assert.equal(by(id).verdict, "already", id);
  // Unchanged by the decision: refused hosts, unreadable terms, brokerage-only and internal-only data.
  for (const id of ["fmp", "nasdaq-data-link", "api-sports", "benzinga", "imf-pcp", "usda-fas", "sportsdataio", "tradier", "oilpriceapi", "siftingio"]) {
    assert.equal(by(id).verdict, "hold", id);
    assert.equal(by(id).host, null, `${id}: nothing can contact it`);
    assert.ok(!by(id).personal, id);
  }
  assert.ok(refusedHost("apnews.com", "any"), "AP stays refused");
  // What its terms bar from being passed on is never marked displayable.
  for (const id of ["tomorrow-io", "massive", "eodhd", "api-ninjas", "gridiron", "mysportsfeeds", "thesportsdb", "synoptic"]) assert.equal(by(id).display, "internal", id);
  // Every source read under personal-use terms says so, and the page lists them under the brief's sentence.
  const personal = personalSources().map((s) => s.id).sort();
  assert.deepEqual(personal, ["alpha-vantage", "api-ninjas", "eodhd", "gridiron", "massive", "mysportsfeeds", "open-meteo", "thesportsdb", "tmdb", "tomorrow-io", "xweather"]);
  assert.equal(PERSONAL_SENTENCE, "This site is personal and non-commercial; these sources are used under their personal-use terms");
  const v = personalUseView({ nonCommercial: true });
  assert.equal(v.sentence, `${PERSONAL_SENTENCE}.`);
  assert.equal(v.sources.length, 11);
  assert.match(personalUseView({ nonCommercial: false }).sentence, /marked commercial .*switched off/);
});

test("wiring: every new kept copy has a warmed rule, an age limit, a quota, a connection row, a lane host and a sign-up row", () => {
  const warmHosts = new Set(STEP_PLAN["warm feeds"].hosts);
  for (const s of S4_SOURCES.filter((x) => x.feeds?.some((k) => NEW_FEEDS.includes(k)))) {
    assert.ok(s.quota && QUOTA_RULES[s.quota], `${s.id} quota`);
    assert.ok(warmHosts.has(s.host!), `${s.id} host in the warm step's plan`);
    assert.ok(CONNECTIONS.some((c) => c.host === s.host && c.needsKey === s.env[0]), `${s.id} connection`);
    assert.ok(KEYED.some((k) => k.env === s.env[0]), `${s.id} sign-up row`);
    assert.equal(refusedHost(s.host!, "any"), null, s.id);
  }
  for (const k of NEW_FEEDS) {
    assert.equal(ruleFor(k)?.cls, "warmed", k);
    assert.ok(FEED_MAX_AGE_HOURS[k] > 0, `${k} has an age limit (source-watch.ts)`);
    assert.ok(S4_JOBS.some((j) => j.key === k), `${k} has a job`);
  }
  // Caps at or under 80% of each stated free limit.
  assert.ok(QUOTA_RULES.eodhd.perDay! <= 16 && QUOTA_RULES.massive.perMinute! <= 4 && QUOTA_RULES.gridiron.perMonth! <= 40 && QUOTA_RULES["api-ninjas"].perMonth! <= 2400 && QUOTA_RULES.xweather.perMonth! <= 12_000);
  // Alpha Vantage: the record reader's share leaves six of the site's 20 a day for the calendar.
  assert.equal(QUOTA_RULES["alpha-vantage"].perDay! - QUOTA_RULES["alpha-vantage-reader"].perDay!, 6);
});

test("the owner's saved name Tomorrow_DATA is found whatever its case", () => {
  const env: Record<string, string | undefined> = { tomorrow_data: SECRET };
  applyEnvAliases(env);
  assert.equal(env.TOMORROW_API_KEY, SECRET);
});

test("the one gate: with SITE_NONCOMMERCIAL=0 no request reaches a personal-use host by any route (Open-Meteo, Alpha Vantage, TMDB included); other hosts pass", async () => {
  for (const h of ["api.open-meteo.com", "archive-api.open-meteo.com", "www.alphavantage.co", "api.themoviedb.org", "api.tomorrow.io", "api.mysportsfeeds.com"]) assert.ok(personalHost(h), h);
  // Marketstack left the list on 2026-12-09: the owner bought a plan whose terms allow commercial use.
  for (const h of ["api.weather.gov", "api.openweathermap.org", "notopen-meteo.com", "api.balldontlie.io", "api.marketstack.com"]) assert.ok(!personalHost(h), h);
  assert.equal(siteMarkedCommercial({ SITE_NONCOMMERCIAL: "0" }), true);
  assert.equal(siteMarkedCommercial({}), false);
  assert.equal(siteMarkedCommercial({ SITE_NONCOMMERCIAL: "1" }), false);
  const reached: string[] = [];
  const inner = (async (u: string) => { reached.push(String(u)); return new Response("{}", { status: 200 }); }) as never as typeof fetch;
  const meter = { gated: new Map<string, number>(), noteRequest: () => undefined, noteHeaders: () => undefined } as never as Parameters<typeof meteredFetch>[1];
  const f = meteredFetch(inner, meter);
  const saved = process.env.SITE_NONCOMMERCIAL;
  try {
    process.env.SITE_NONCOMMERCIAL = "0";
    const stopped = await f("https://api.open-meteo.com/v1/forecast?latitude=1");
    assert.equal(stopped.status, 403);
    assert.equal(stopped.headers.get(GATE_HEADER), "personal-use-terms");
    assert.equal((await f("https://api.weather.gov/points/1,2")).status, 200);
    delete process.env.SITE_NONCOMMERCIAL;
    assert.equal((await f("https://api.open-meteo.com/v1/forecast?latitude=1")).status, 200);
  } finally {
    if (saved === undefined) delete process.env.SITE_NONCOMMERCIAL;
    else process.env.SITE_NONCOMMERCIAL = saved;
  }
  assert.deepEqual(reached, ["https://api.weather.gov/points/1,2", "https://api.open-meteo.com/v1/forecast?latitude=1"]);
});

// ------------------------------------------------------------------ parsers
test("Tomorrow.io: hourly temperatures become the standard-time day's high and low; a part day is left out", () => {
  // 30 hours from 05:00 UTC (midnight Eastern standard): one whole day, then six hours of the next.
  const start = Date.parse("2026-12-10T05:00:00Z");
  const hourly = Array.from({ length: 30 }, (_, i) => ({ time: new Date(start + i * 3600_000).toISOString(), values: { temperature: i < 24 ? 30 + (i === 15 ? 12.34 : i % 5) : 80 } }));
  const rows = U.parseTomorrow({ timelines: { hourly } }, ny);
  assert.deepEqual(rows, [{ station: ny.id, date: "2026-12-10", highF: 42.3, lowF: 30 }]);
  assert.deepEqual(U.parseTomorrow({ code: 429001, type: "Too Many Calls" }, ny), []);
  assert.match(U.tomorrowUrl(ny), /^https:\/\/api\.tomorrow\.io\/v4\/weather\/forecast\?location=[-\d.]+,[-\d.]+&timesteps=1h&units=imperial$/);
});

test("Xweather: daily periods by their own local date; success false gives nothing", () => {
  const ok = { success: true, error: null, response: [{ periods: [{ dateTimeISO: "2026-12-10T07:00:00-05:00", maxTempF: 41, minTempF: 29 }, { dateTimeISO: "bad", maxTempF: 1, minTempF: 1 }] }] };
  assert.deepEqual(U.parseXweather(ok, ny), [{ station: ny.id, date: "2026-12-10", highF: 41, lowF: 29 }]);
  assert.deepEqual(U.parseXweather({ success: false, error: { code: "invalid_client" }, response: [] }, ny), []);
});

const MSF_GAMES = { lastUpdatedOn: "2026-12-08T05:00:00Z", games: [
  { schedule: { id: 101, week: 14, startTime: "2026-12-06T18:00:00.000Z", awayTeam: { abbreviation: "BUF" }, homeTeam: { abbreviation: "MIA" }, playedStatus: "COMPLETED" }, score: { awayScoreTotal: 27, homeScoreTotal: 20 } },
  { schedule: { id: 102, week: 14, startTime: "2026-12-07T01:20:00.000Z", awayTeam: { abbreviation: "DAL" }, homeTeam: { abbreviation: "PHI" }, playedStatus: "COMPLETED" }, score: { awayScoreTotal: 17, homeScoreTotal: 31 } },
  { schedule: { id: 103, week: 15, startTime: "2026-12-11T01:15:00.000Z", awayTeam: { abbreviation: "NYJ" }, homeTeam: { abbreviation: "NE" }, playedStatus: "UNPLAYED" }, score: { awayScoreTotal: null, homeScoreTotal: null } },
  { schedule: { id: null, startTime: "x" } },
] };
const side = (pass: number, rush: number, who: string) => ({ teamStats: [{ passing: { passNetYards: pass }, rushing: { rushYards: rush }, interceptions: { interceptions: 1 }, fumbles: { fumLost: 1 }, miscellaneous: { offensePlays: 64, firstDownsTotal: 21 } }], players: [{ player: { firstName: who, lastName: "Quarterback", position: "QB" }, playerStats: [{ passing: { passYards: pass + 9, passTD: 2 }, rushing: { rushYards: 11, rushTD: 0 } }] }, { player: { firstName: "No", lastName: "Stats", position: "K" }, playerStats: [{ kicking: { fgMade: 2 } }] }] });
const MSF_BOX = { game: {}, stats: { away: side(251, 120, "Away"), home: side(198, 88, "Home") } };

test("MySportsFeeds: games, the Eastern-day game key, a box score's team totals and skill lines, the injury list; an unknown shape gives nothing", () => {
  const games = U.parseMsfGames(MSF_GAMES);
  assert.deepEqual(games.map((g) => [g.id, g.key, g.final, g.awayScore, g.homeScore]), [[101, "20261206-BUF-MIA", true, 27, 20], [102, "20261206-DAL-PHI", true, 17, 31], [103, "20261210-NYJ-NE", false, null, null]]);
  const box = U.parseMsfBox(MSF_BOX, games[0], "2026-12-09T15:30:00.000Z")!;
  assert.deepEqual(box.away, { team: "BUF", points: 27, passYards: 251, rushYards: 120, turnovers: 2, plays: 64, firstDowns: 21 });
  assert.deepEqual(box.players.map((p) => [p.team, p.name, p.passYards]), [["BUF", "Away Quarterback", 260], ["MIA", "Home Quarterback", 207]]);
  assert.equal(U.parseMsfBox({ message: "not authorised" }, games[0], "x"), null);
  assert.deepEqual(U.parseMsfGames({ error: "x" }), []);
  assert.deepEqual(U.msfBoxDue(games, 3).map((g) => g.id), [101, 102]);
  assert.equal(U.msfMerge(games, [{ ...games[0], box }])[0].box, box, "a kept box score carries over");
  const inj = U.parseMsfInjuries({ players: [{ id: 7, firstName: "Josh", lastName: "Allen", primaryPosition: "QB", currentTeam: { abbreviation: "BUF" }, currentInjury: { description: "elbow", playingProbability: "QUESTIONABLE" } }, { id: 8, firstName: "Fit", lastName: "Player", currentInjury: null }] });
  assert.deepEqual(inj, [{ id: 7, name: "Josh Allen", team: "BUF", position: "QB", injury: "elbow", probability: "QUESTIONABLE" }]);
  assert.equal(U.msfHeaders("abc").Authorization, `Basic ${Buffer.from("abc:MYSPORTSFEEDS").toString("base64")}`);
});

test("GridIron, Massive, EODHD, API-Ninjas, TheSportsDB: each documented shape; odd rows are dropped; rotations take every name in turn", () => {
  assert.deepEqual(U.parseGridPlayers({ players: [{ player_id: "00-0034857", player_name: "Josh Allen", position: "QB", team: "BUF", injury_status: "Questionable", injury_status_raw: "Q", available: true }, { player_name: "No Id" }] }), [{ id: "00-0034857", name: "Josh Allen", position: "QB", team: "BUF", injury: "Questionable", injuryRaw: "Q", available: true }]);
  assert.equal(U.parseGridPlayers([{ player_id: 5, player_name: "A B" }])[0].id, "5");
  const t0 = Date.parse("2026-12-08T14:30:00Z");
  const bars = Array.from({ length: 40 }, (_, i) => ({ t: t0 + i * 60_000, o: 100 + i * 0.1, h: 100.2 + i * 0.1, l: 99.9 + i * 0.1, c: 100.1 + i * 0.1, v: 1000, vw: 100.05 + i * 0.1 }));
  const m = U.parseMassiveMinutes({ status: "OK", resultsCount: 40, results: bars }, "SPY", "2026-12-08")!;
  assert.deepEqual([m.bars, m.open, m.volume, m.first], [40, 100, 40_000, "2026-12-08T14:30:00.000Z"]);
  assert.ok(Math.abs(m.close - 104) < 1e-9 && Math.abs(m.high - 104.1) < 1e-9 && m.low === 99.9);
  // Realized volatility: root of the summed squared one-minute log returns, in percent.
  const want = Math.sqrt(bars.slice(1).reduce((a, b, i) => a + Math.log(b.c / bars[i].c) ** 2, 0)) * 100;
  assert.ok(Math.abs(m.realizedVolPct - want) < 0.001, `${m.realizedVolPct} vs ${want}`);
  assert.equal(U.parseMassiveMinutes({ status: "OK", results: bars.slice(0, 10) }, "SPY", "2026-12-08"), null, "too few bars is no summary");
  assert.equal(U.lastWeekday(Date.parse("2026-12-07T12:00:00Z")), "2026-12-04", "Monday asks for Friday");
  const all = new Set([0, 1, 2].flatMap((i) => U.massiveBatch(i)));
  assert.equal(all.size, U.MASSIVE_TICKERS.length);
  assert.deepEqual(U.massiveBatch(3), U.massiveBatch(0));
  assert.deepEqual(U.parseEodhd([{ date: "2026-12-07", close: 28.1, adjusted_close: 28.1, volume: 10 }, { date: "2026-12-08", close: 28.4, adjusted_close: 28.4, volume: 12 }], "SHEL.LSE"), { symbol: "SHEL.LSE", date: "2026-12-08", close: 28.4, adjClose: 28.4, volume: 12 });
  assert.equal(U.parseEodhd({ error: "Unauthenticated" }, "SHEL.LSE"), null);
  assert.deepEqual(U.parseNinjaGames([{ game_id: "g1", date: "2026-12-07", home_team: "Eagles", away_team: "Cowboys", home_score: 31, away_score: "This field is for premium subscribers only.", status: "final", week: 14 }, { game_id: "g2" }]), [{ id: "g1", date: "2026-12-07", home: "Eagles", away: "Cowboys", homeScore: 31, awayScore: null, status: "final", week: 14 }]);
  assert.deepEqual(U.parseTsdbEvents({ events: [{ idEvent: "9", strEvent: "Cowboys vs Eagles", dateEvent: "2026-12-07", strHomeTeam: "Eagles", strAwayTeam: "Cowboys", intHomeScore: "31", intAwayScore: "17" }] }, "NFL"), [{ league: "NFL", id: "9", event: "Cowboys vs Eagles", date: "2026-12-07", home: "Eagles", away: "Cowboys", homeScore: 31, awayScore: 17 }]);
  assert.deepEqual(U.parseTsdbEvents({ events: null }, "NFL"), []);
});

// ------------------------------------------------------------------ readers end to end (fake host)
const hourlyFor = () => ({ timelines: { hourly: Array.from({ length: 60 }, (_, i) => ({ time: new Date(Date.parse("2026-12-10T00:00:00Z") + i * 3600_000).toISOString(), values: { temperature: 40 + (i % 10) } })) } });

test("Tomorrow.io end to end: ON with the owner's saved name; nine requests, the key only in each address; nothing goes to the long store", async () => {
  const sql = await memory();
  const { fetch, calls } = fakeFetch([[/api\.tomorrow\.io/, hourlyFor()]]);
  const v = await loadExtraForecast("tomorrow-io", { env: { Tomorrow_DATA: SECRET }, sql, now: NOW, gapMs: 0, fetch, record: noStore });
  assert.equal(v.off, null);
  assert.equal(calls.length, 9);
  for (const c of calls) assert.match(c.url, /&apikey=tk_TESTONLY_unlock123456$/);
  assert.ok(v.data!.rows.length >= 9 && v.data!.rows.every((r) => r.highF != null && r.highF <= 49));
  assert.ok(!JSON.stringify(v).includes(SECRET), "the key is not in what comes back");
  const [kept] = await (sql as never as (s: TemplateStringsArray) => Promise<Array<{ value: unknown }>>)`select value from kv where key = 'feed:s4-tomorrow-forecast'`;
  assert.ok(!JSON.stringify(kept.value).includes(SECRET), "nor in the kept copy");
});

test("the switch off: every reader of a personal-use source is off with its key set, asks nothing, and says why; others are untouched", async () => {
  const sql = await memory();
  const { fetch, calls } = fakeFetch([[/./, hourlyFor()]]);
  const env = { Tomorrow_DATA: SECRET, MARKETSTACK_API_KEY: SECRET, MYSPORTSFEEDS_API_KEY: SECRET, MASSIVE_API_KEY: SECRET, OPENWEATHERMAP_API_KEY: SECRET };
  const d = { env, sql, now: NOW, gapMs: 0, fetch, nonCommercial: false };
  for (const v of [await loadExtraForecast("tomorrow-io", d), await loadMsfGames(d), await loadMsfInjuries(d), await loadMassive(d)]) assert.equal(v.off, TERMS_OFF_TEXT);
  assert.equal(calls.length, 0);
  // OpenWeatherMap's licence allows commercial use: the switch does not touch it.
  const owm = S4_SOURCES.find((s) => s.id === "openweathermap")!;
  assert.ok(!owm.personal);
  const h = await sources4Health({ env, sql, now: NOW, nonCommercial: false, fetch });
  assert.equal(h.readers.find((r) => r.name === "Tomorrow.io forecast")!.state, "off: site marked commercial");
  assert.equal(h.personalUse.nonCommercial, false);
  assert.equal(calls.length, 0);
});

test("Xweather needs both credentials; with both, they travel only in the address", async () => {
  const sql = await memory();
  const ok = { success: true, error: null, response: [{ periods: [{ dateTimeISO: "2026-12-10T07:00:00-05:00", maxTempF: 41, minTempF: 29 }] }] };
  const { fetch, calls } = fakeFetch([[/data\.api\.xweather\.com/, ok]]);
  const one = await loadExtraForecast("xweather", { env: { XWEATHER_CLIENT_ID: SECRET }, sql, now: NOW, gapMs: 0, fetch, record: noStore });
  assert.match(one.off ?? "", /No key found under XWEATHER_CLIENT_ID, XWEATHER_CLIENT_SECRET/);
  assert.equal(calls.length, 0);
  const two = await loadExtraForecast("xweather", { env: { XWEATHER_CLIENT_ID: SECRET, XWEATHER_CLIENT_SECRET: "sec_TESTONLY_987654" }, sql, now: NOW, gapMs: 0, fetch, record: noStore });
  assert.equal(two.data!.rows.length, 9);
  assert.match(calls[0].url, /client_id=tk_TESTONLY_unlock123456&client_secret=sec_TESTONLY_987654$/);
});

test("MySportsFeeds end to end: one games request, then a box score for each finished game not kept yet, never again; Basic sign-in only in the header", async () => {
  const sql = await memory();
  const { fetch, calls } = fakeFetch([[/boxscore\.json/, MSF_BOX], [/games\.json\?date=from-20261203-to-20261211/, MSF_GAMES], [/injuries\.json/, { players: [{ id: 7, firstName: "Josh", lastName: "Allen", currentTeam: { abbreviation: "BUF" }, currentInjury: { description: "elbow", playingProbability: "OUT" } }] }]]);
  const d = { env: { MYSPORTSFEEDS_API_KEY: SECRET }, sql, now: NOW, gapMs: 0, fetch, record: noStore };
  const v = await loadMsfGames(d);
  assert.deepEqual(calls.map((c) => new URL(c.url).pathname), ["/v2.1/pull/nfl/current/games.json", "/v2.1/pull/nfl/current/games/20261206-BUF-MIA/boxscore.json", "/v2.1/pull/nfl/current/games/20261206-DAL-PHI/boxscore.json"]);
  for (const c of calls) {
    assert.ok(!c.url.includes(SECRET));
    assert.equal(c.headers.Authorization, U.msfHeaders(SECRET).Authorization);
  }
  assert.deepEqual(v.data!.rows.map((g) => g.box?.home.passYards ?? null), [198, 198, null]);
  // Seven hours on: the games are asked again, the two box scores are not.
  const again = await loadMsfGames({ ...d, now: NOW + 7 * 3600_000 });
  assert.equal(calls.length, 4);
  assert.equal(again.data!.rows[0].box?.away.rushYards, 120);
  const inj = await loadMsfInjuries(d);
  assert.equal(inj.data!.rows[0].probability, "OUT");
  assert.ok(!JSON.stringify([v, again, inj]).includes(SECRET));
});

test("the research readers end to end: a few requests a run, keys in headers (or only in the address where the provider has no header), rows merged into the kept copy", async () => {
  const sql = await memory();
  const t0 = Date.parse("2026-12-08T14:30:00Z");
  const bars = { status: "OK", results: Array.from({ length: 40 }, (_, i) => ({ t: t0 + i * 60_000, o: 100, h: 101, l: 99, c: 100 + i * 0.01, v: 10, vw: 100 })) };
  const { fetch, calls } = fakeFetch([
    [/api\.massive\.com/, bars],
    [/eodhd\.com/, [{ date: "2026-12-08", close: 28.4, adjusted_close: 28.4, volume: 12 }]],
    [/api-ninjas/, [{ game_id: "g1", date: "2026-12-08", home_team: "Eagles", away_team: "Cowboys", home_score: 31, away_score: 17, status: "final" }]],
    [/thesportsdb/, (u: string) => new Response(JSON.stringify({ events: [{ idEvent: u.slice(-4), strEvent: "A vs B", dateEvent: "2026-12-07", intHomeScore: "1", intAwayScore: "0" }] }), { status: 200 })],
    [/gridirondata/, { players: [{ player_id: "p1", player_name: "Josh Allen", injury_status: "Questionable" }] }],
  ]);
  const d = { sql, now: NOW, gapMs: 0, fetch, record: noStore };
  const m = await loadMassive({ ...d, env: { POLYGON_API_KEY: SECRET } });
  const mc = calls.filter((c) => c.url.includes("massive"));
  assert.equal(mc.length, U.MASSIVE_PER_RUN);
  assert.ok(mc.every((c) => c.headers.Authorization === `Bearer ${SECRET}` && !c.url.includes(SECRET) && c.url.includes("/range/1/minute/2026-12-08/2026-12-08")));
  assert.equal(m.data!.rows.length, 4);
  const e = await loadEodhd({ ...d, env: { EODHD_API_KEY: SECRET } });
  assert.equal(calls.filter((c) => c.url.includes("eodhd.com")).length, U.EODHD_PER_RUN);
  assert.equal(e.data!.rows.length, 4);
  const n = await loadNinjasNfl({ ...d, env: { API_NINJAS_KEY: SECRET } });
  const nc = calls.filter((c) => c.url.includes("api-ninjas"));
  assert.deepEqual(nc.map((c) => new URL(c.url).searchParams.get("date")), ["2026-12-08", "2026-12-09"]);
  assert.ok(nc.every((c) => c.headers["X-Api-Key"] === SECRET));
  assert.equal(n.data!.rows.length, 1, "the same game on both days is kept once");
  const t = await loadTsdb({ ...d, env: { THESPORTSDB_KEY: SECRET } });
  assert.equal(calls.filter((c) => c.url.includes("thesportsdb")).length, 4);
  assert.equal(t.data!.rows.length, 4);
  const g = await loadGridiron({ ...d, env: { GRIDIRON_API_KEY: SECRET } });
  assert.equal(calls.filter((c) => c.url.includes("gridirondata")).length, 1);
  assert.equal(g.data!.rows[0].injury, "Questionable");
  assert.ok(!JSON.stringify([m, e, n, t, g]).includes(SECRET), "no key in any answer");
  // With no key each is off and asks nothing.
  const before = calls.length;
  for (const v of [await loadMassive({ ...d, env: {} }), await loadEodhd({ ...d, env: {} }), await loadNinjasNfl({ ...d, env: {} }), await loadTsdb({ ...d, env: {} }), await loadGridiron({ ...d, env: {} }), await loadMsfGames({ ...d, env: {} })]) assert.match(v.off ?? "", /^No key found under /);
  assert.equal(calls.length, before);
});

// ------------------------------------------------------------------ storage limits
test("storage limits: WeatherAPI.com, Tomorrow.io and Xweather copies go after 24 hours, TMDB after six months; a fresh copy and an off marker stay", async () => {
  assert.deepEqual(U.overLimit([{ key: "feed:s4-weatherapi-forecast", atMs: NOW - 25 * 3600_000 }, { key: "feed:s4-weatherapi-forecast", atMs: NOW - 23 * 3600_000 }, { key: "feed:tmdb-films", atMs: NOW - 182 * 86_400_000 }, { key: "feed:other", atMs: 0 }], NOW), ["feed:s4-weatherapi-forecast"]);
  assert.equal(U.KEEP_LIMIT_HOURS["feed:tmdb-films"], 183 * 24);
  const sql = await memory();
  const put = (key: string, at: number, data: unknown) => (sql as never as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown>)`insert into kv (key, value) values (${key}, ${JSON.stringify({ at, data })}::jsonb)`;
  await put("feed:s4-weatherapi-forecast", NOW - 30 * 3600_000, { rows: [1] });
  await put("feed:s4-tomorrow-forecast", NOW - 2 * 3600_000, { rows: [1] });
  await put("feed:s4-xweather-forecast", NOW - 30 * 3600_000, null);
  await put("feed:tmdb-films", NOW - 200 * 86_400_000, { nowPlaying: [] });
  await put("feed:s4-owm-forecast", NOW - 900 * 86_400_000, { rows: [1] });
  assert.deepEqual((await purgeLimited({ sql }, NOW)).sort(), ["feed:s4-weatherapi-forecast", "feed:tmdb-films"]);
  const left = (await (sql as never as (s: TemplateStringsArray) => Promise<Array<{ key: string }>>)`select key from kv order by key`).map((r) => r.key);
  assert.deepEqual(left, ["feed:s4-owm-forecast", "feed:s4-tomorrow-forecast", "feed:s4-xweather-forecast"]);
  // The job runs the purge first and says what it dropped.
  await put("feed:s4-weatherapi-forecast", Date.now() - 30 * 3600_000, { rows: [1] });
  assert.match(await warmSources4(Date.now() + 60_000, { sql }, []), /dropped past their storage limit: [^.]*feed:s4-weatherapi-forecast/);
});

test("the job: a switched-off reader is always visited (and marked), however little time is left", async () => {
  const sql = await memory();
  const { fetch, calls } = fakeFetch([[/./, {}]]);
  // Two seconds left: no reader that would ask anything fits, but every reader without a key is still accounted for.
  const note = await warmSources4(Date.now() + 2000, { sql, env: {}, fetch });
  assert.equal(calls.length, 0);
  assert.match(note, /Marketstack end of day off \(no key\)/);
  assert.match(note, /MySportsFeeds NFL games and box scores off \(no key\)/);
  assert.match(note, /GISTEMP waits its turn/);
  const keys = (await (sql as never as (s: TemplateStringsArray) => Promise<Array<{ key: string }>>)`select key from kv where value->>'off' = 'no key found'`).map((r) => r.key);
  for (const k of ["feed:s4-owm-forecast", "feed:s4-marketstack-eod", ...NEW_FEEDS]) assert.ok(keys.includes(k), `${k} marked off`);
});

// ------------------------------------------------------------------ Alpha Vantage's calendar: a plain reason for every outcome
function stubFetch(body: (url: string) => Response) {
  const real = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => { const u = String(input); urls.push(u); return body(u); }) as typeof fetch;
  return { urls, restore: () => { globalThis.fetch = real; } };
}
const CAL = "symbol,name,reportDate,fiscalDateEnding,estimate,currency,timeOfTheDay\r\nAAPL,Apple Inc,2027-01-28,2026-12-31,2.35,USD,post-market\r\nFOO,\"Foo, Inc\",2027-02-02,2026-12-31,,USD,\r\n";

test("Alpha Vantage calendar: read with a byte-order mark; no key, a notice instead of data and a wrong file each give their own reason, never the key", async () => {
  const savedKey = process.env[ALPHA_VANTAGE_ENV];
  const savedDb = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    assert.equal(parseEarningsCalendar(CAL).length, 2);
    resetAlphaVantage();
    delete process.env[ALPHA_VANTAGE_ENV];
    for (const k of Object.keys(process.env)) if (/alpha.?(ad)?vantage/i.test(k)) delete process.env[k];
    let f = stubFetch(() => new Response(CAL, { status: 200 }));
    assert.deepEqual(await earningsCalendarRead(NOW), { rows: null, why: "no key found" });
    assert.equal(f.urls.length, 0);
    process.env[ALPHA_VANTAGE_ENV] = "fakeAVkey12345678";
    f.restore();
    // The provider's notice quotes the key back: the reason must not.
    f = stubFetch(() => new Response(JSON.stringify({ Information: "We have detected your API key as fakeAVkey12345678 and our standard API rate limit is 25 requests per day." }), { status: 200 }));
    const spent = await earningsCalendarRead(NOW);
    assert.equal(spent.rows, null);
    assert.match(spent.why ?? "", /notice instead of data: the day's 25 requests are spent, or the call needs a paid plan/);
    assert.ok(!JSON.stringify(spent).includes("fakeAVkey"));
    assert.match((await earningsCalendarRead(NOW + 1000)).why ?? "", /notice instead of data|stopped earlier/);
    assert.equal(f.urls.length, 1, "after the notice nothing more is asked in this process");
    f.restore();
    resetAlphaVantage();
    f = stubFetch(() => new Response("timestamp,open,high\r\n2026,1,2\r\n", { status: 200 }));
    assert.equal((await earningsCalendarRead(NOW)).why, 'the file was not the calendar (its first line: "timestamp,open,high")');
    f.restore();
    resetAlphaVantage();
    f = stubFetch(() => new Response(`﻿${CAL}`, { status: 200 }));
    const ok = await earningsCalendarRead(NOW);
    assert.equal(ok.why, null);
    assert.deepEqual(ok.rows!.map((r) => [r.symbol, r.reportDate, r.timing]), [["AAPL", "2027-01-28", "a"], ["FOO", "2027-02-02", "-"]]);
    assert.match(f.urls[0], /function=EARNINGS_CALENDAR&horizon=6month/, "audit13: six months, so a company that just reported shows its next date");
    f.restore();
  } finally {
    resetAlphaVantage();
    if (savedKey === undefined) delete process.env[ALPHA_VANTAGE_ENV];
    else process.env[ALPHA_VANTAGE_ENV] = savedKey;
    if (savedDb !== undefined) process.env.DATABASE_URL = savedDb;
  }
});

// ------------------------------------------------------------------ the register
test("register: Tomorrow.io has its own entry, written before any outcome; the 2026-12-08 entry still names its three providers only", () => {
  const reg = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, string>> }).entries;
  const e = reg.find((x) => x.id === UNLOCK_TEST)!;
  assert.ok(e, "registered");
  assert.equal(e.family, UNLOCK_FAMILY);
  assert.equal(e.registered, "2026-12-09");
  for (const f of ["claim", "data", "procedure", "baseline", "passRule", "placebo", "kill", "multipleTesting", "barNote"]) assert.ok((e[f] ?? "").length > 20, f);
  assert.match(e.data, /never written to the long store/);
  const old = reg.find((x) => x.id === "2026-12-08-s4-extra-forecasts")!;
  assert.match(old.claim, /\(OpenWeatherMap, WeatherAPI\.com or Visual Crossing, whichever have keys\)/);
  assert.ok(!/Tomorrow/.test(JSON.stringify(old)));
  assert.equal(by("tomorrow-io").test, UNLOCK_TEST);
  assert.ok(LEDGER[UNLOCK_TEST], "the Tests tab knows it (not yet run)");
});
