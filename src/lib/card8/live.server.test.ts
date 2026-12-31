// card8 against an in-memory Postgres with every migration: nothing while off, the rows before the start and that nothing changes
// them, games left out with their reason, the ceilings of each league, and the judges on their days. All made up; no request at all.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readOnce } from "../algo11/once.server.ts";
import type { Sql } from "../db.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const live = await import("./live.server.ts"), nba = await import("../card7/live.server.ts"), { nflJudge } = await import("./judge.server.ts"), { RECORD_ID, LIVE } = await import("./ids.ts");
const { START } = await import("./fit.ts"), { QUESTIONS } = await import("./nfl.ts");
type Any = Record<string, any>;
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, NOW = Date.parse("2027-01-10T16:05:00Z"), KICK = NOW + 2 * HOUR, iso = (t: number) => new Date(t).toISOString();
const T = Object.keys(START.teams).sort();
/** A whole made-up week: 16 finals. */
const week = (w: number) => Array.from({ length: 16 }, (_, i) => ({ id: `2026_${w}_${T[i]}_${T[31 - i]}`, week: w, home: T[31 - i], away: T[i], homeScore: 20 + ((i * 7 + w) % 15), awayScore: 17 + (i % 9) }));
const coming = (away: string, home: string, start: number | null, o: Any = {}) => ({ id: `2026_18_${away}_${home}`, season: 2026, week: 18, type: "REG", day: "2027-01-10", kickoff: start, home: { team: home }, away: { team: away }, neutral: false, played: false, ...o });
const core = (sql: Sql, o: { at?: number; week?: number; matchups?: Any[]; results?: Any[] } = {}) => live.recordSwitch(sql).then(() => nba.put(sql, live.CORE_KEY, { at: o.at ?? NOW - HOUR, data: { season: 2026, week: o.week ?? 18, matchups: o.matchups ?? [coming("BUF", "NE", KICK), coming("CHI", "GB", NOW + 5 * HOUR)], results: o.results ?? week(17) } }));
const bet = (sql: Sql, id: string, event: string, outcome: string, bid: number, ask: number, o: { min?: number } = {}) => sql.query(`insert into bets (venue, id, event_id, event, outcome, other, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, settles, bid_size, ask_size, exclusive, seen_at)
  values ('kalshi', $1, $1, $2, $3, '', 'Sports', $5, $4, $5, 5000, 5000, $6, '', '', null, '', 5000, 5000, false, $7)`, [id, event, outcome, bid, ask, iso(KICK + DAY), iso(NOW - (o.min ?? 5) * MIN)]);
async function ready(o: Parameters<typeof core>[1] = {}) { const sql = await migratedDb(); await core(sql, o); assert.equal((await live.setRecord(sql, true)).ok, true); return sql; }
const rowsOf = async (sql: Sql) => (await sql.query("select * from own_game_chances order by venue, id")) as unknown as Any[];
const keptOf = async (sql: Sql) => (await nba.kv<import("./live.server.ts").Kept>(sql, live.KEPT_KEY))!;

test("off: nothing is written; a dry run only counts", async () => {
  const sql = await migratedDb();
  await core(sql);
  assert.deepEqual(await live.makeNfl(sql, NOW), { ok: true, on: false, note: "off: nothing is written or shown" });
  const dry = (await live.makeNfl(sql, NOW, { dry: true })) as Any;
  assert.deepEqual([dry.games, dry.withChance, dry.near, (await rowsOf(sql)).length, await nba.kv(sql, live.KEPT_KEY), await live.nflCheck(sql, NOW)], [2, 2, 1, 0, null, null]);
});

test("on: 14 rows for a game near its start and the stored bets beside them; written once, never changed but for the score", async () => {
  const sql = await ready();
  await bet(sql, "KXNFLGAME-27JAN10BUFNE-BUF", "Buffalo at New England", "Buffalo", 0.6, 0.62);
  for (const [n, a] of [[3, 0.52], [6, 0.4], [10, 0.3], [14, 0.2]]) await bet(sql, `KXNFLSPREAD-27JAN10BUFNE-BUF${n}`, "Buffalo at New England: Spread", `Buffalo wins by over ${n - 0.5} points`, a - 0.02, a);
  await bet(sql, "KXNFLTOTAL-27JAN10BUFNE-45", "Buffalo at New England: Total Points", "Over 44.5 points", 0.49, 0.51, { min: 70 });
  const run = (await live.makeNfl(sql, NOW)) as Any, rows = await rowsOf(sql), asked = rows.filter((r) => r.venue === live.QUESTION), bets = rows.filter((r) => r.venue === "kalshi");
  assert.deepEqual([run.near, run.record.questions, asked.length, asked.every((r) => r.game === "2026_18_BUF_NE" && r.p > 0 && r.p < 1 && r.bid === null)], [1, QUESTIONS.length, 14, true], JSON.stringify(run));
  assert.deepEqual(bets.map((r) => r.id), ["KXNFLGAME-27JAN10BUFNE-BUF", "KXNFLSPREAD-27JAN10BUFNE-BUF10", "KXNFLSPREAD-27JAN10BUFNE-BUF3", "KXNFLSPREAD-27JAN10BUFNE-BUF6"], "the total has no fresh price and waits");
  assert.ok(Math.abs(bets[0].p + asked.find((r) => r.kind === "winner")!.p - 1) < 1e-6 && Math.abs(bets[0].ask - 0.62) < 1e-6);
  const view = (await keptOf(sql)).views["2026_18_BUF_NE"]; assert.equal(view.length, 4);
  await sql.query("update bets set bid = 0.7, ask = 0.72 where id <> 'KXNFLTOTAL-27JAN10BUFNE-45'");
  await live.makeNfl(sql, KICK - 30 * MIN);
  const again = await rowsOf(sql), total = again.find((r) => r.venue === "kalshi" && r.kind === "total")!;
  assert.deepEqual([again.length, total.bid, total.price_at], [19, null, null], "half an hour before the start the total is written without a price");
  assert.deepEqual(again.filter((r) => r !== total), rows);
  // The score comes; a later correction of it changes no row. No running test's answer is in the counts.
  const done = { id: "2026_18_BUF_NE", week: 18, home: "NE", away: "BUF", homeScore: 17, awayScore: 24 };
  await core(sql, { matchups: [], results: [...week(17), done] });
  assert.equal(((await live.makeNfl(sql, NOW + DAY)) as Any).record.finals, 19);
  await core(sql, { matchups: [], results: [...week(17), { ...done, homeScore: 30 }] });
  await live.makeNfl(sql, NOW + 2 * DAY);
  assert.ok((await rowsOf(sql)).every((r) => r.final_home === 17 && r.final_away === 24));
  assert.deepEqual([(await keptOf(sql)).views["2026_18_BUF_NE"], (await keptOf(sql)).missed], [view, {}]);
  assert.ok(!/came|won|verdict|final_/i.test(JSON.stringify((await live.nflStatus(sql, NOW + 2 * DAY)).rows)));
});

test("left out, each once with its reason: a neutral floor, no start, a missing score, a week that no run saw", async () => {
  const sql = await ready({ matchups: [coming("BUF", "NE", NOW + 30 * MIN, { neutral: true }), coming("CHI", "GB", null), coming("DAL", "NYG", NOW - HOUR)] });
  await live.makeNfl(sql, NOW); await live.makeNfl(sql, NOW + 5 * MIN);
  assert.deepEqual([(await rowsOf(sql)).length, (await keptOf(sql)).missed], [0, { "2026_18_BUF_NE": live.NEUTRAL, "2026_18_CHI_GB": live.NO_START }]);
  // Dallas had begun at the first run: it is no case at all. Seattle was never listed before its start.
  await core(sql, { matchups: [], results: [...week(17), { id: "2026_18_DAL_NYG", week: 18, home: "NYG", away: "DAL", homeScore: 1, awayScore: 2 }, { id: "2026_18_SEA_SF", week: 18, home: "SF", away: "SEA", homeScore: 1, awayScore: 2 }] });
  await live.makeNfl(sql, NOW + DAY);
  assert.deepEqual((await keptOf(sql)).missed, { "2026_18_BUF_NE": live.NEUTRAL, "2026_18_CHI_GB": live.NO_START, "2026_18_SEA_SF": live.UNSEEN });
  const hole = await ready({ results: week(17).slice(0, 12) });
  await live.makeNfl(hole, KICK - 30 * MIN);
  assert.deepEqual([(await rowsOf(hole)).length, (await keptOf(hole)).missed, (await live.nflCheck(hole, NOW))!.level], [0, { "2026_18_BUF_NE": live.MISSING }, "amber"]);
});

test("the walk: only weeks before the game's, the kept finals outlive the list, and a new season needs all of the last one", async () => {
  const f = (season: number, w: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${season}_${w}_${i}`, season, week: w, home: T[31 - i], away: T[i], h: 30, a: 10 }));
  const g17 = f(2026, 17, 16), g18 = f(2026, 18, 16);
  assert.deepEqual(live.walkTo([...g17, ...g18], 2026, 18), live.walkTo(g17, 2026, 18));
  assert.equal(live.walkTo([], 2026, 17).L, START.L);
  assert.deepEqual(live.mergeFinals(g17, [{ ...f(2026, 16, 1)[0] }]).length, 16, "week 16 is in the start already");
  const rest = [...g17, ...g18, ...f(2026, 19, 6), ...f(2026, 20, 4), ...f(2026, 21, 2)], cup = f(2026, 22, 1);
  assert.deepEqual([live.complete([], 2026, 17), live.complete(g17, 2026, 18), live.complete(rest, 2027, 1), live.complete([...rest, ...cup], 2027, 1), live.complete([...rest, ...cup], 2027, 2)], [true, true, false, true, false]);
  const sql = await ready();
  await live.makeNfl(sql, NOW);
  await core(sql, { results: [], matchups: [] });
  await live.makeNfl(sql, NOW + DAY);
  assert.equal((await keptOf(sql)).games.length, 16);
  assert.deepEqual([(await live.nflCheck(sql, NOW))!.level, (await live.nflCheck(sql, NOW + 13 * HOUR))!.level], ["green", "amber"]);
});

test("each league has ceilings of its own", async () => {
  const sql = await ready(), fill = (version: string, n: number, day: string) => sql.query("insert into own_game_chances (version, venue, id, at, day, league, game, game_day, starts_at, kind, side, line, p, p_plain) select $1, 'x', 'r' || n, now(), $2::date, 'X', 'g', $2::date, now(), 'winner', 'home', 0, 0.5, 0.5 from generate_series(1, $3::int) n", [version, day, n]);
  await fill("another", 600, "2027-01-10"); await fill("nfl-v2", LIVE.rowsPerDay - 4, "2027-01-10");
  const run = ((await live.makeNfl(sql, NOW)) as Any).record;
  assert.deepEqual([run.questions, run.notWritten], [4, 10]);
  const row = (await rowsOf(sql)).find((r) => r.venue === live.QUESTION)!, one = { ...row, version: "nba-made-up", id: "n1", day: "2027-01-10" } as Any;
  assert.equal(await nba.insertRows(sql, [one] as never, "2027-01-10", "nba-made-up", { rowsPerDay: 200, rowsInAll: 40_000 }), 1, "football rows take no place of basketball's");
});

test("the judges: counts only until each kind's own day, then once; the rows go 90 days after the last", async () => {
  const sql = await ready();
  await live.makeNfl(sql, NOW);
  await sql.query("update own_game_chances set final_home = 17, final_away = 24");
  const at = async (t: string) => (await readOnce(sql, nflJudge(sql, 0), Date.parse(t))).map((e) => [e.registerId === RECORD_ID && e.part, e.look?.cell.own?.verdict ?? null, e.counts.units]);
  assert.deepEqual(await at("2029-02-19T12:00:00Z"), [["winner", null, 1], ["spread", null, 1], ["total", null, 1]]);
  assert.deepEqual(await at("2029-02-20T12:00:00Z"), [["winner", "TOO FEW TO TELL", 1], ["spread", "TOO FEW TO TELL", 1], ["total", null, 1]]);
  assert.equal((await at("2031-02-20T12:00:00Z"))[2][1], "TOO FEW TO TELL");
  await core(sql, { matchups: [], results: [] });
  await live.makeNfl(sql, Date.parse("2031-05-20T12:00:00Z")); assert.equal((await rowsOf(sql)).length, 14);
  await live.makeNfl(sql, Date.parse("2031-05-22T12:00:00Z")); assert.equal((await rowsOf(sql)).length, 0);
});
