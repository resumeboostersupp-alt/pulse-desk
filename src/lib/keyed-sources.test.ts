import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFetch, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import { loadCensusIndicators, loadCollegeFootball, loadCropProgress, loadFilms, loadFinraOtc, loadKeyed } from "./keyed-sources.server.ts";
import {
  CENSUS_SERIES, NASS_NOTICE, TMDB_NOTICE, cfbdSeason, parseCensusTable, parseCfbdLines, parseCfbdRankings, parseFinraWeek, parseNassCrop,
  parseTmdbList, pickCfbdWeek, readSecret, tmdbRequest,
} from "./outside/keyed-sources.ts";

const NOW = Date.parse("2026-12-05T19:00:00Z");
const KEY = "abcdef0123456789abcdef0123456789";

test("every free-key source is switched off without its key: no request, and it says what to set and where to sign up", async () => {
  const ff = fakeFetch([[/./, {}]]);
  const deps = { fetch: ff.fetch, now: NOW, env: {} };
  const census = await loadCensusIndicators(deps);
  const crops = await loadCropProgress(deps);
  const films = await loadFilms(deps);
  const football = await loadCollegeFootball(deps);
  const finra = await loadFinraOtc({ ...deps, env: { FINRA_CLIENT_ID: KEY } });
  assert.equal(ff.calls.length, 0);
  assert.equal(census.off, "Set CENSUS_API_KEY in Vercel to switch this on (free sign-up at api.census.gov/data/key_signup.html).");
  assert.match(crops.off!, /^Set NASS_API_KEY in Vercel .*quickstats\.nass\.usda\.gov\/api/);
  assert.match(films.off!, /^Set TMDB_API_KEY in Vercel .*themoviedb\.org/);
  assert.match(football.off!, /^Set CFBD_API_KEY in Vercel .*collegefootballdata\.com\/key/);
  assert.match(finra.off!, /^Set FINRA_CLIENT_ID and FINRA_CLIENT_SECRET in Vercel .*developer\.finra\.org/, "both credentials are needed");
  for (const v of [census, crops, films, football, finra]) assert.deepEqual([v.data, v.readAt, v.note], [null, null, null]);
  assert.equal(readSecret("X", { X: "short" }), null);
  assert.equal(readSecret("X", { X: "has space in it" }), null);
  assert.equal(readSecret("X", { X: `  ${KEY} ` }), KEY);
  assert.equal((await loadKeyed("films", deps)).off !== null, true);
  assert.match(NASS_NOTICE, /not endorsed or certified by NASS/);
  assert.match(TMDB_NOTICE, /not endorsed or certified by TMDB/);
});

test("Census EITS: header-led table, one seasonally adjusted series, month and year changes; loader keeps the key out of the result", async () => {
  const table = [
    ["cell_value", "data_type_code", "category_code", "seasonally_adj", "time_slot_id", "time", "us"],
    ["700000", "SM", "44X72", "yes", "0", "2025-10", "1"],
    ["720000", "SM", "44X72", "yes", "0", "2026-09", "1"],
    ["727200", "SM", "44X72", "yes", "0", "2026-10", "1"],
    ["999999", "SM", "44X72", "no", "0", "2026-10", "1"],
    ["1.1", "MPCSM", "44X72", "yes", "0", "2026-10", "1"],
  ];
  const r = parseCensusTable(table, CENSUS_SERIES[0])!;
  assert.deepEqual(r.latest, { month: "2026-10", value: 727200 });
  assert.ok(Math.abs((r.change as number) - 0.01) < 1e-12);
  assert.ok(Math.abs((r.yearChange as number) - (727200 / 700000 - 1)) < 1e-12);
  assert.equal(parseCensusTable([["x"]], CENSUS_SERIES[0]), null);
  assert.equal(parseCensusTable({ error: "key" }, CENSUS_SERIES[0]), null);

  const sql = await memory();
  const ff = fakeFetch([[/eits\/marts/, table], [/eits\//, status(204)]]);
  const v = await loadCensusIndicators({ sql, fetch: ff.fetch, now: NOW, env: { CENSUS_API_KEY: KEY } });
  assert.equal(ff.calls.length, 3);
  assert.ok(ff.calls.every((c) => c.url.startsWith("https://api.census.gov/data/timeseries/eits/") && c.url.includes("time=from+2025")));
  assert.equal(v.data!.length, 1);
  assert.ok(!JSON.stringify(v).includes(KEY), "the key never comes back");
  const stored = await (sql as unknown as (s: TemplateStringsArray) => Promise<Array<{ value: unknown }>>)`select value from kv`;
  assert.ok(!JSON.stringify(stored).includes(KEY), "the key is never stored");
});

test("NASS crop progress: good+excellent and progress stages from the latest week; refusal pauses", async () => {
  const cond = { data: [
    { week_ending: "2026-11-23", unit_desc: "PCT EXCELLENT", Value: "10" }, { week_ending: "2026-11-23", unit_desc: "PCT GOOD", Value: "50" },
    { week_ending: "2026-11-30", unit_desc: "PCT EXCELLENT", Value: "12" }, { week_ending: "2026-11-30", unit_desc: "PCT GOOD", Value: "51" },
    { week_ending: "2026-11-30", unit_desc: "PCT POOR", Value: "5" }, { week_ending: "2026-11-30", unit_desc: "PCT VERY POOR", Value: "2" },
  ] };
  const prog = { data: [{ week_ending: "2026-11-30", unit_desc: "PCT HARVESTED", Value: "97" }, { week_ending: "2026-11-23", unit_desc: "PCT HARVESTED", Value: "93" }] };
  const r = parseNassCrop("Corn", cond, prog)!;
  assert.deepEqual([r.weekEnding, r.goodExcellent, r.poorVeryPoor, r.progressWeek], ["2026-11-30", 63, 7, "2026-11-30"]);
  assert.deepEqual(r.progress, [{ stage: "harvested", pct: 97 }]);
  assert.equal(parseNassCrop("Corn", { error: ["no data"] }, null), null);

  const sql = await memory();
  const ff = fakeFetch([[/CONDITION/, cond], [/PROGRESS/, status(429)]]);
  const v = await loadCropProgress({ sql, fetch: ff.fetch, now: NOW, env: { NASS_API_KEY: KEY } });
  assert.equal(ff.calls.length, 2);
  assert.match(v.note!, /USDA NASS turned a request down/);
  await loadCropProgress({ sql, fetch: ff.fetch, now: NOW + 3600_000, env: { NASS_API_KEY: KEY } });
  assert.equal(ff.calls.length, 2);
});

test("TMDB: v3 key in the query, v4 token as a Bearer header; lists by popularity", async () => {
  const a = tmdbRequest("upcoming", KEY);
  assert.match(a.url, /\/movie\/upcoming\?region=US.*api_key=/);
  assert.deepEqual(a.headers, {});
  const jwt = `eyJ${"a".repeat(80)}.${"b".repeat(60)}.${"c".repeat(40)}`;
  const b = tmdbRequest("now_playing", jwt);
  assert.ok(!b.url.includes("api_key"));
  assert.equal(b.headers.Authorization, `Bearer ${jwt}`);
  const list = parseTmdbList({ results: [{ id: 1, title: "A", popularity: 3, release_date: "2026-12-19", vote_average: 7.1, vote_count: 10 }, { id: 2, title: "B", popularity: 9 }, { title: "no id" }] });
  assert.deepEqual(list.map((f) => f.title), ["B", "A"]);
  assert.equal(list[1].url, "https://www.themoviedb.org/movie/1");
  const sql = await memory();
  const ff = fakeFetch([[/themoviedb/, { results: [{ id: 5, title: "C", popularity: 1 }] }]]);
  const v = await loadFilms({ sql, fetch: ff.fetch, now: NOW, env: { TMDB_API_KEY: KEY } });
  assert.equal(v.data!.nowPlaying[0].title, "C");
  assert.ok(!JSON.stringify(v).includes(KEY));
});

test("CollegeFootballData: season, current week, lines and AP poll; Bearer key", async () => {
  assert.equal(cfbdSeason(NOW), 2026);
  assert.equal(cfbdSeason(Date.parse("2027-01-05T00:00:00Z")), 2026);
  const cal = [
    { season: 2026, week: 14, seasonType: "regular", startDate: "2026-11-24T00:00:00Z", endDate: "2026-11-30T00:00:00Z" },
    { season: 2026, week: 15, seasonType: "regular", startDate: "2026-12-01T00:00:00Z", endDate: "2026-12-07T00:00:00Z" },
    { season: 2026, week: 1, seasonType: "postseason", startDate: "2026-12-14T00:00:00Z", endDate: "2027-01-20T00:00:00Z" },
  ];
  assert.equal(pickCfbdWeek(cal, NOW)!.week, 15);
  const lines = [{ homeTeam: "Georgia", awayTeam: "Alabama", startDate: "2026-12-05T21:00:00Z", lines: [{ provider: "Bovada", formattedSpread: "Georgia -3.5", overUnder: 48.5, homeMoneyline: -170, awayMoneyline: 145 }] }, { home_team: "Ohio State", away_team: "Michigan", start_date: "2026-12-05T17:00:00Z", lines: [] }];
  const g = parseCfbdLines(lines);
  assert.deepEqual(g.map((x) => x.home), ["Ohio State", "Georgia"]);
  assert.deepEqual([g[1].spread, g[1].overUnder, g[1].homeMoneyline], ["Georgia -3.5", 48.5, -170]);
  assert.equal(g[0].spread, null);
  const ranks = [{ season: 2026, week: 14, polls: [{ poll: "Coaches Poll", ranks: [] }, { poll: "AP Top 25", ranks: [{ rank: 2, school: "B" }, { rank: 1, school: "A", firstPlaceVotes: 50, points: 1500 }] }] }, { week: 13, polls: [] }];
  const p = parseCfbdRankings(ranks)!;
  assert.deepEqual([p.poll, p.week, p.ranks[0].school, p.ranks[0].firstPlace], ["AP Top 25", 14, "A", 50]);
  const sql = await memory();
  const ff = fakeFetch([[/calendar/, cal], [/lines/, lines], [/rankings/, ranks]]);
  const v = await loadCollegeFootball({ sql, fetch: ff.fetch, now: NOW, env: { CFBD_API_KEY: KEY } });
  assert.equal(ff.calls.length, 3);
  assert.ok(ff.calls.every((c) => c.headers.Authorization === `Bearer ${KEY}`));
  assert.match(ff.calls[1].url, /lines\?year=2026&week=15&seasonType=regular/);
  assert.equal(v.data!.games.length, 2);
});

test("FINRA: token with client credentials, newest week, then that week's rows; a failed token reads nothing more", async () => {
  const rows = parseFinraWeek([{ issueSymbolIdentifier: "AAPL", issueName: "Apple", totalWeeklyShareQuantity: 5, totalWeeklyTradeCount: 2 }, { issueSymbolIdentifier: "TSLA", totalWeeklyShareQuantity: 9 }, { issueName: "none" }]);
  assert.deepEqual(rows.map((r) => r.symbol), ["TSLA", "AAPL"]);
  const env = { FINRA_CLIENT_ID: "client-id-123", FINRA_CLIENT_SECRET: "secret-456789" };
  const sql = await memory();
  const ff = fakeFetch([
    [/oauth2\/access_token/, { access_token: "tok-abcdef123", expires_in: 1800 }],
    [/weeklySummary/, (_u: string, init?: RequestInit) => new Response(JSON.stringify(String(init?.body).includes('"limit":1,') ? [{ weekStartDate: "2026-11-10" }] : [{ issueSymbolIdentifier: "NVDA", totalWeeklyShareQuantity: 100 }]), { status: 200 })],
  ]);
  const v = await loadFinraOtc({ sql, fetch: ff.fetch, now: NOW, env });
  assert.equal(ff.calls.length, 3);
  assert.equal(ff.calls[0].headers.Authorization, `Basic ${btoa("client-id-123:secret-456789")}`);
  assert.equal(ff.calls[1].headers.Authorization, "Bearer tok-abcdef123");
  assert.match(ff.calls[2].body!, /"fieldValue":"2026-11-10"/);
  assert.deepEqual(v.data, { week: "2026-11-10", rows: [{ symbol: "NVDA", name: null, shares: 100, trades: null }] });
  assert.ok(!JSON.stringify(v).includes("secret-456789") && !JSON.stringify(v).includes("tok-abcdef123"));
  const bad = fakeFetch([[/oauth2/, status(401)]]);
  const w = await loadFinraOtc({ sql: await memory(), fetch: bad.fetch, now: NOW, env });
  assert.equal(bad.calls.length, 1);
  assert.equal(w.data, null);
});
