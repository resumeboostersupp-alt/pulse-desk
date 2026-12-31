// card10 against an in-memory Postgres with every migration: nothing while off, what is asked of the source and how often, the rows
// before the start, a day with two games of the same teams, games without rows, older games folded into the ratings, and the judge on
// its day. All made up; no request leaves the test.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readOnce } from "../algo11/once.server.ts";
import { TEAMS } from "../bet-media/teams.ts";
import type { Final, KeptGames } from "../card7/live.server.ts";
import type { Sql } from "../db.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const live = await import("./live.server.ts"), nba = await import("../card7/live.server.ts"), { mlbJudge } = await import("./judge.server.ts"), { START } = await import("./fit.ts"), { RECORD_ID, ROWS } = await import("./ids.ts");
type Any = Record<string, any>;
process.env.THE_ODDS_API_KEY = "made-up";
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, NOW = Date.parse("2027-06-12T21:05:00Z"), START_AT = NOW + 2 * HOUR, iso = (t: number) => new Date(t).toISOString();
const MLB = TEAMS.filter((t) => t.league === "MLB"), full = (abbr: string) => { const t = MLB.find((x) => x.abbr === abbr)!; return abbr === "ATH" ? "Athletics" : `${t.city.replace(/ (?:[A-Z]|WS)$/, "")} ${t.nick}`; };
const event = (id: string, home: string, away: string, start: number) => ({ id, sport_key: "baseball_mlb", commence_time: iso(start), home_team: full(home), away_team: full(away) });
/** One finished game a team and day, up to the day before yesterday. */
const results = (rounds = 10): Final[] => Array.from({ length: rounds }, (_, r) => Array.from({ length: 15 }, (_, i): Final => { const start = NOW - (rounds - r + 1) * DAY; return [`r${r}-${i}`, iso(start - 8 * HOUR).slice(0, 10), start, MLB[i * 2].abbr, MLB[i * 2 + 1].abbr, 4 + ((r + i) % 3), (r * i) % 4]; })).flat();
let calls: string[] = [];
const list = [event("G1", "BOS", "NYY", START_AT), event("G2", "SEA", "HOU", NOW + 20 * HOUR), { id: "G3", commence_time: iso(NOW + 30 * HOUR), home_team: "National League", away_team: "American League" }];
const source = (o: { events?: unknown; scores?: unknown; status?: number } = {}) => (async (url: string, init?: { headers?: Record<string, string> }) => {
  calls.push(url);
  assert.ok(url.startsWith("https://api.the-odds-api.com/v4/sports/baseball_mlb/") && !url.includes("made-up") && init?.headers?.["x-api-key"] === "made-up", "the key goes in the header only");
  return new Response(JSON.stringify(url.includes("/scores") ? (o.scores ?? []) : (o.events ?? list)), { status: o.status ?? 200, headers: { "x-requests-used": "281", "x-requests-remaining": "219" } });
}) as never;
const score = (e: Any, home: number, away: number) => ({ ...e, completed: true, scores: [{ name: e.home_team, score: String(home) }, { name: e.away_team, score: String(away) }] });
const bet = (sql: Sql, id: string, outcome: string, bid: number, ask: number, o: { venue?: string; event?: string; other?: string; url?: string; min?: number } = {}) => sql.query(`insert into bets (venue, id, event_id, event, outcome, other, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, settles, bid_size, ask_size, exclusive, seen_at)
  values ($1, $2, $2, $3, $4, $5, 'Sports', $7, $6, $7, 5000, 5000, $8, $9, '', null, '', 5000, 5000, false, $10)`, [o.venue ?? "kalshi", id, o.event ?? "New York Y vs Boston", outcome, o.other ?? "", bid, ask, iso(START_AT + 2 * DAY), o.url ?? "", iso(NOW - (o.min ?? 5) * MIN)]);
async function ready(rounds = 10, on = true) {
  const sql = await migratedDb();
  await nba.put(sql, live.RESULTS_KEY, { at: iso(NOW - 10 * HOUR), since: iso(NOW - DAY), games: results(rounds), credits: { month: "2027-06", n: 6 }, holes: 0, missed: {} });
  if (on) assert.equal((await live.setRecord(sql, true)).ok, true);
  calls = [];
  return sql;
}
const rowsOf = async (sql: Sql) => (await sql.query("select * from own_game_chances order by venue, id")) as unknown as Any[];
const keptOf = async (sql: Sql) => (await nba.kv<import("./live.server.ts").Kept>(sql, live.RESULTS_KEY))!;
const run = async (sql: Sql, now: number, get = source()) => (await live.makeMlb(sql, now, { get })) as Any;

test("off: nothing is asked or written; a dry run asks nobody", async () => {
  const sql = await ready(10, false);
  assert.deepEqual(await run(sql, NOW), { ok: true, on: false, note: "off: nothing is asked, written or shown" });
  const dry = (await live.makeMlb(sql, NOW, { dry: true })) as Any;
  assert.deepEqual([dry.note, calls.length, (await rowsOf(sql)).length, await live.mlbCheck(sql, NOW)], ["no list of games is kept yet", 0, 0, null]);
});

test("on: six rows a game and one bet of a kind on each exchange; written once, never changed but for the score", async () => {
  const sql = await ready();
  await bet(sql, "KXMLBGAME-27JUN121905NYYBOS-NYY", "New York Y", 0.4, 0.42);
  await bet(sql, "KXMLBGAME-27JUN121905NYYBOS-BOS", "Boston", 0.58, 0.61);
  await bet(sql, "KXMLBSPREAD-27JUN121905NYYBOS-NYY2", "New York Y wins by over 1.5 runs", 0.3, 0.32);
  await bet(sql, "KXMLBSPREAD-27JUN121905NYYBOS-BOS2", "Boston wins by over 1.5 runs", 0.41, 0.43);
  await bet(sql, "KXMLBTOTAL-27JUN121905NYYBOS-9", "Over 8.5 runs scored", 0.49, 0.51, { min: 70 });
  await bet(sql, "0xa", "New York Yankees", 0.4, 0.41, { venue: "polymarket", event: "New York Yankees vs. Boston Red Sox", other: "Boston Red Sox", url: "https://polymarket.com/event/mlb-nyy-bos-2027-06-12" });
  const first = await run(sql, NOW), rows = await rowsOf(sql), asked = rows.filter((r) => r.venue === live.QUESTION), bets = rows.filter((r) => r.venue !== live.QUESTION);
  assert.deepEqual([first.requests, first.games, first.withChance, asked.length, calls.length], [1, 2, 2, 6, 1], JSON.stringify(first));
  assert.ok(rows.every((r) => r.league === "MLB" && r.version === "mlb-v1" && r.game === "MLB|2027-06-12|NYY|BOS|G1" && r.p > 0 && r.p < 1 && r.p_plain > 0 && r.final_home === null));
  assert.deepEqual(bets.map((r) => r.id).sort(), ["0xa", "KXMLBGAME-27JUN121905NYYBOS-NYY", "KXMLBSPREAD-27JUN121905NYYBOS-BOS2"], "one of a kind, nearest 50 cents; the runs in all have no fresh price and wait");
  assert.ok(Math.abs(bets.find((r) => r.id === "0xa")!.p + asked.find((r) => r.kind === "winner")!.p - 1) < 1e-6);
  await sql.query("update bets set bid = 0.5, ask = 0.52 where id <> 'KXMLBTOTAL-27JUN121905NYYBOS-9'");
  const later = await run(sql, START_AT - 30 * MIN), again = await rowsOf(sql), total = again.find((r) => r.venue === "kalshi" && r.kind === "total")!;
  assert.deepEqual([later.requests, again.length, total.bid, total.price_at], [0, 10, null, null], "half an hour before the start the total is written without a price");
  assert.deepEqual(again.filter((r) => r !== total), rows);
  // The scores, two mornings on: two credits, onto the rows, once. No runs at all is a score too; a level game is none.
  const scores = [score(list[0], 0, 3), { ...list[1], completed: false, scores: null }], at = Date.parse("2027-06-14T13:05:00Z");
  assert.equal((await run(sql, at, source({ scores }))).record.finals, 10);
  await run(sql, at + 2 * DAY, source({ scores: [score(list[0], 9, 3)] }));
  assert.ok((await rowsOf(sql)).every((r) => r.final_home === 0 && r.final_away === 3));
  assert.deepEqual([(await keptOf(sql)).credits.n % 2, (await keptOf(sql)).missed], [0, {}]);
  const s = await live.mlbStatus(sql, at);
  assert.ok(!/came|won|verdict|final_/i.test(JSON.stringify(s.rows)));
  assert.deepEqual(s.source.namesNotKnown, ["American League at National League"]);
});

test("a score that arrived in a run that broke off is put on at the next one", async () => {
  const sql = await ready();
  await run(sql, NOW);
  const k = await keptOf(sql);
  await nba.put(sql, live.RESULTS_KEY, { ...k, at: iso(NOW + 5 * HOUR), games: [...k.games, ["G1", "2027-06-12", START_AT, "BOS", "NYY", 2, 1]] });
  assert.equal((await run(sql, NOW + 6 * HOUR)).record.finals, 6);
});

test("two games of the same teams on a day: rows for each, bets only where the ticker tells the start, both in the ratings", async () => {
  const sql = await ready(), e1 = event("D1", "BOS", "NYY", NOW + 30 * MIN), e2 = event("D2", "BOS", "NYY", NOW + 150 * MIN);
  await bet(sql, "KXMLBGAME-27JUN121935NYYBOS-NYY", "New York Y", 0.4, 0.42);
  await bet(sql, "0xa", "New York Yankees", 0.4, 0.41, { venue: "polymarket", event: "New York Yankees vs. Boston Red Sox", other: "Boston Red Sox", url: "https://polymarket.com/event/mlb-nyy-bos-2027-06-12" });
  await run(sql, NOW, source({ events: [e1, e2] }));
  const rows = await rowsOf(sql);
  assert.deepEqual([rows.filter((r) => r.venue === live.QUESTION).length, rows.filter((r) => r.venue !== live.QUESTION).map((r) => [r.id, r.game])], [12, [["KXMLBGAME-27JUN121935NYYBOS-NYY", "MLB|2027-06-12|NYY|BOS|D2"]]]);
  await run(sql, Date.parse("2027-06-14T13:05:00Z"), source({ events: [], scores: [score(e1, 1, 2), score(e2, 5, 4)] }));
  assert.deepEqual((await rowsOf(sql)).map((r) => (r.game.endsWith("D1") ? [r.final_home, r.final_away] : [r.final_home, r.final_away])).filter((x) => x[0] === 1).length, 6);
  const w = live.walkOn(START, (await keptOf(sql)).games), before = live.walkOn(START, (await keptOf(sql)).games.filter((g) => !g[0].startsWith("D")));
  assert.equal(w.teams.BOS.n - before.teams.BOS.n, 2);
});

test("no row, each game once with its reason: too few results after a hole, old scores, an old list, a game no run saw", async () => {
  const few = await ready(9), near = START_AT - 30 * MIN;
  await run(few, near); await run(few, near + 5 * MIN);
  assert.deepEqual([(await rowsOf(few)).length, (await keptOf(few)).missed], [0, { "MLB|2027-06-12|NYY|BOS|G1": nba.TOO_FEW }]);
  const sql = await ready(), scores = [score(event("U1", "SEA", "HOU", NOW + 8 * HOUR), 2, 1), score(event("U2", "SEA", "HOU", NOW - 30 * DAY), 2, 1)];
  await run(sql, NOW, source({ events: [] }));
  await run(sql, Date.parse("2027-06-14T13:05:00Z"), source({ events: [event("U1", "SEA", "HOU", NOW + 8 * HOUR)], scores }));
  assert.deepEqual(Object.values((await keptOf(sql)).missed), [live.UNSEEN]);
  const old = await ready();
  await nba.put(old, live.GAMES_KEY, { at: iso(NOW - 13 * HOUR), tried: NOW, games: [{ id: "G1", day: "2027-06-12", start: NOW + 30 * MIN, home: "BOS", away: "NYY" }] } satisfies KeptGames);
  await run(old, NOW);
  assert.deepEqual([calls.length, Object.values((await keptOf(old)).missed), (await live.mlbCheck(old, NOW))!.level], [0, [nba.OLD_LIST], "green"]);
  assert.equal((await live.mlbCheck(old, NOW + 6 * HOUR))!.level, "amber");
});

test("games over twelve days old go into the ratings for good, and nothing else changes", async () => {
  const k = { at: iso(NOW), games: results(20), credits: { month: "", n: 0 }, holes: 0, missed: {} }, f = live.fold(k, NOW);
  assert.ok(f.games.length < 300 && f.games.length + f.folded! === 300);
  assert.deepEqual(live.walkOn(f.base!, f.games), live.walkOn(START, k.games));
  assert.equal(live.fold(f, NOW), f);
});

test("the ceilings are baseball's own, and a refusal stops all reads for a day", async () => {
  const sql = await ready(), fill = (version: string, n: number) => sql.query("insert into own_game_chances (version, venue, id, at, day, league, game, game_day, starts_at, kind, side, line, p, p_plain) select $1, 'x', 'r' || n, now(), '2027-06-12', 'X', 'g', '2027-06-12', now(), 'winner', 'home', 0, 0.5, 0.5 from generate_series(1, $2::int) n", [version, n]);
  await fill("another", 600); await fill("mlb-v1", ROWS.rowsPerDay - 4);
  const r = (await run(sql, NOW)).record;
  assert.deepEqual([r.questions, r.notWritten], [4, 2]);
  const no = await ready();
  await run(no, NOW, source({ status: 429 })); await run(no, NOW + 7 * HOUR, source({ status: 429 }));
  assert.equal(calls.length, 1);
});

test("the judge: counts only until the day, then once for each kind; the rows go 90 days after", async () => {
  const sql = await ready();
  await run(sql, NOW);
  await sql.query("update own_game_chances set final_home = 7, final_away = 4");
  const at = async (t: string) => (await readOnce(sql, mlbJudge(sql, 0), Date.parse(t))).map((e) => [e.registerId === RECORD_ID && e.part, e.look?.cell.own?.verdict ?? null, e.counts.units]);
  assert.deepEqual(await at("2028-11-19T12:00:00Z"), [["winner", null, 1], ["spread", null, 1], ["total", null, 1]]);
  assert.deepEqual(await at("2028-11-20T12:00:00Z"), [["winner", "TOO FEW TO TELL", 1], ["spread", "TOO FEW TO TELL", 1], ["total", "TOO FEW TO TELL", 1]]);
  await run(sql, Date.parse("2029-02-17T12:00:00Z"), source({ events: [] })); assert.equal((await rowsOf(sql)).length, 6);
  await run(sql, Date.parse("2029-02-19T12:00:00Z"), source({ events: [] })); assert.equal((await rowsOf(sql)).length, 0);
});
