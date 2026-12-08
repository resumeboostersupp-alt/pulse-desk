import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFetch, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import { loadCollegeFootball, loadFilms, loadKeyed } from "./keyed-sources.server.ts";
import {
  TMDB_NOTICE, cfbdSeason, parseCfbdLines, parseCfbdRankings,
  parseTmdbList, pickCfbdWeek, readSecret, tmdbRequest,
} from "./outside/keyed-sources.ts";

const NOW = Date.parse("2026-12-05T19:00:00Z");
const KEY = "abcdef0123456789abcdef0123456789";

test("every free-key source is switched off without its key: no request, and it says what to set and where to sign up (FINRA is keyless now: finra-ats.test.ts)", async () => {
  const ff = fakeFetch([[/./, {}]]);
  const deps = { fetch: ff.fetch, now: NOW, env: {} };
  const films = await loadFilms(deps);
  const football = await loadCollegeFootball(deps);
  assert.equal(ff.calls.length, 0);
  assert.match(films.off!, /^Set TMDB_API_KEY in Vercel .*themoviedb\.org/);
  assert.match(football.off!, /^Set CFBD_API_KEY in Vercel .*collegefootballdata\.com\/key/);
  for (const v of [films, football]) assert.deepEqual([v.data, v.readAt, v.note], [null, null, null]);
  assert.equal(readSecret("X", { X: "short" }), null);
  assert.equal(readSecret("X", { X: "has space in it" }), null);
  // CollegeFootballData keys are base64 ("+" and "/"); a pasted "Bearer " prefix is dropped.
  assert.equal(readSecret("X", { X: "ab+cd/EF12gh34==" }), "ab+cd/EF12gh34==");
  assert.equal(readSecret("X", { X: "Bearer ab+cd/EF12gh34==" }), "ab+cd/EF12gh34==");
  assert.equal(readSecret("X", { X: `  ${KEY} ` }), KEY);
  assert.equal((await loadKeyed("films", deps)).off !== null, true);
  assert.match(TMDB_NOTICE, /not endorsed or certified by TMDB/);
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
