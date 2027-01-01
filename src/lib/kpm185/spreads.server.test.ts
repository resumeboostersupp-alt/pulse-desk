// kpm185 against an in-memory Postgres with every migration: from when a record takes Polymarket's spreads, and that the hockey step, the
// basketball record and the hockey cards then read them while every other row comes out as before. Made-up games; no request.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { BoardBet } from "../bets-board.ts";
import type { Sql } from "../db.ts";
import type { KeptLines } from "../algo29/show.ts";
import { FINALS, runScoreStep, scoreStatus, setScoreSwitch } from "../algo29/live.server.ts";
import { questionsOf } from "../kpm157/questions.ts";
import { TEAMS } from "../bet-media/teams.ts";
import { eventsOrNone, KEY, readKept, takesSpreads } from "./spreads.server.ts";

aliasImports();
const nba = await import("../card7/live.server.ts");
const MIN = 60_000, DAY = 86_400_000, NOW = Date.parse("2027-01-05T23:30:00Z"), FIRST = Date.parse("2027-01-08T00:00:00Z"), iso = (t: number) => new Date(t).toISOString();
const ruleOf = (sql: Sql, id: string, team: string, by: number, what = "goals") => sql.query("insert into bet_rules (venue, id, rule) values ('polymarket', $1, $2)", [id, `This market will resolve to "${team}" if ${team} wins the game by ${by} or more ${what}.`]);
const chanceRow = (sql: Sql, league: string, early: boolean) => sql.query(`insert into score_chances (venue, id, at, version, league, game, starts_at, early, phase, kind, side, line, played, home, away, p) values ('kalshi', $1, now(), 'score-v1', $2, $1, now(), $3, 'before', 'winner', 'home', 0, 0, 0, 0, 0.5)`, [`${league}${early}`, league, early]);

test("a record takes them from its first run, if it holds no row that will be judged; the moment is written once", async () => {
  const sql = await migratedDb();
  await chanceRow(sql, "NHL", true);
  await chanceRow(sql, "NFL", false);
  assert.deepEqual([await takesSpreads(sql, "nhl", NOW, false), await readKept(sql)], [true, {}], "a dry run keeps nothing");
  assert.deepEqual([await takesSpreads(sql, "nhl", NOW, true), await takesSpreads(sql, "nfl", NOW, true), await takesSpreads(sql, "nba", NOW, true)], [true, false, true]);
  const first = await readKept(sql);
  assert.deepEqual([first.nhl!.at, first.nfl!.why], [iso(NOW), "it held a row that will be judged"]);
  // Rows that will be judged come later; what was said stands, both ways.
  await chanceRow(sql, "NHL", false);
  await sql.query("delete from score_chances where league = 'NFL'");
  assert.deepEqual([await takesSpreads(sql, "nhl", FIRST + DAY, true), await takesSpreads(sql, "nfl", NOW, true), await readKept(sql)], [true, false, first]);
});

test("first live on or after 8 January: hockey and football take none, for good; basketball goes by its own rows", async () => {
  const sql = await migratedDb();
  assert.deepEqual([await takesSpreads(sql, "nhl", FIRST, true), await takesSpreads(sql, "nfl", FIRST, true), await takesSpreads(sql, "nba", FIRST, true), await takesSpreads(sql, "nbaCards", FIRST, true), await takesSpreads(sql, "nhlCards", FIRST, true)], [false, false, true, true, true]);
  assert.equal((await readKept(sql)).nhl!.why, "its first judged day had come");
  const held = await migratedDb();
  await held.query("insert into own_game_chances (version, venue, id, at, day, league, game, game_day, starts_at, kind, side, line, p, p_plain) values ('nba-v1', 'kalshi', 'x', now(), '2027-02-01', 'NBA', 'g', '2027-02-01', now(), 'winner', 'home', 0, 0.5, 0.5)");
  assert.equal(await takesSpreads(held, "nba", NOW, true), false);
});

const team = (abbrev: string, place: string, common: string) => ({ abbrev, place, common, score: null });
const START = NOW + 30 * MIN, hockey = { id: "2026020700", day: "2027-01-05", start: iso(START), state: "FUT", scheduleState: "OK", gameType: 2, home: team("FLA", "Florida", "Panthers"), away: team("BOS", "Boston", "Bruins"), ending: null, venue: "" };
const bet = (id: string, event: string, outcome: string, over: Partial<BoardBet> = {}): BoardBet => ({ venue: "kalshi", id, eventId: id, event, outcome, category: "Sports", price: 0.5, bid: 0.49, ask: 0.51, bidSize: 5000, askSize: 5000, volumeDay: 1, openInterest: 1, changeDay: null, changeHour: null, closesAt: null, listedAt: null, url: "", settles: "", feeRate: null, matchKey: "", exclusive: false, seenAt: iso(NOW - 2 * MIN), ...over });
const poly = (id: string, label: string, one = "Boston Bruins", two = "Florida Panthers"): BoardBet => bet(id, `Boston Bruins vs. Florida Panthers${label}`, one, { venue: "polymarket", otherName: two, url: "https://polymarket.com/event/nhl-bos-fla-2027-01-05", bidSize: null, askSize: null });
const board = [bet("KXNHLGAME-27JAN05BOSFLA-FLA", "Boston at Florida", "Florida"), bet("KXNHLSPREAD-27JAN05BOSFLA-BOS2", "Boston at Florida: Spread", "Boston wins by over 1.5 goals"), bet("KXNHLTOTAL-27JAN05BOSFLA-6", "Boston at Florida: Total", "Over 5.5 goals"), poly("w", ""), poly("t", ": O/U 5.5", "Over", "Under")];
const spreads = [poly("s1", ": Spread -1.5"), poly("s2", ": Spread -2.5"), poly("none", ": Spread -3.5")];
const noNet = async () => { throw new Error("no request here"); };
async function hockeyRun(rows: BoardBet[]) {
  const sql = await migratedDb();
  for (const [k, v] of [["feed:sports-nhl", { data: { games: [hockey] } }], [FINALS, { next: null, games: [] }]] as const) await sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now())", [k, JSON.stringify(v)]);
  await setScoreSwitch(sql, "record", true);
  await ruleOf(sql, "s1", "Boston Bruins", 2);
  await ruleOf(sql, "s2", "Florida Panthers", 3);
  const run = await runScoreStep(sql, rows, NOW, noNet);
  return { sql, run, rows: (await sql.query("select * from score_chances order by venue, id")) as Array<Record<string, any>> };
}

test("hockey: the spreads come in with the chance of Kalshi's same line; every other row is the same to the last character", async () => {
  const before = await hockeyRun(board), after = await hockeyRun([...board, ...spreads]), isNew = (r: Record<string, any>) => r.venue === "polymarket" && r.kind === "spread";
  assert.equal(before.rows.length, 5);
  assert.equal(JSON.stringify(after.rows.filter((r) => !isNew(r))), JSON.stringify(before.rows));
  const [s1, s2, ...more] = after.rows.filter(isNew), kalshi = before.rows.find((r) => r.id.startsWith("KXNHLSPREAD"))!;
  assert.deepEqual([more.length, s1.id, s1.side, s1.line, s1.p, s1.p_plain, s1.game], [0, "s1", "away", 1.5, kalshi.p, kalshi.p_plain, kalshi.game]);
  assert.deepEqual([s2.side, s2.line], ["away", -2.5], "the rule names the other team: the priced side gets the goals");
  assert.match(after.run.note, /2 of 3 Polymarket spreads read$/);
  const s = (await scoreStatus(after.sql)) as any;
  assert.deepEqual([s.polymarketSpreads.from.nhl.takes, s.polymarketSpreads.lastRun.leftOut, s.polymarketSpreads.rows[0].bets], [true, { "no rule is stored for it": 1 }, 2]);
  assert.doesNotMatch(JSON.stringify(s), /"p"|final_home|"edge"/);
});

test("the rules cannot be read: these spreads are left out of that run, and the rest is written", async () => {
  const sql = await migratedDb();
  await sql.query("drop table bet_rules cascade");
  const r = await eventsOrNone(sql, [{ venue: "polymarket", id: "s1", url: spreads[0].url, event: spreads[0].event, outcome: "Boston Bruins", other: "Florida Panthers" }], new Set(["NHL"] as const));
  assert.deepEqual([r.events.size, r.tally.leftOut], [0, { "the stored rules could not be read": 1 }]);
});

test("hockey cards: a question with the right side from the rule's text, and none without it", () => {
  const kept: KeptLines = { at: iso(NOW), games: [{ g: { league: "NHL", day: "2027-01-05", home: "FLA", away: "BOS", startsAt: iso(START), homeNames: hockey.home, awayNames: hockey.away }, pre: true, home: null, away: null, homeName: "Panthers", awayName: "Bruins", clock: "", scoreAt: null, why: null, passed: ["spread"] }], lines: { "polymarket|s1": [0, "spread", 0.3], [`kalshi|${board[1].id}`]: [0, "spread", 0.3] } };
  const rows = [board[1], spreads[0]], text = new Map([["polymarket|s1", "Boston Bruins vs. Florida Panthers: Spread: Boston Bruins (-1.5)"]]);
  assert.deepEqual(questionsOf(rows, kept).list.map((x) => x.id), [board[1].id]);
  const [k, p] = questionsOf(rows, kept, text).list;
  assert.deepEqual(k, questionsOf(rows, kept).list[0]);
  assert.deepEqual([p.eventKey, p.what, p.pick.yes], [k.eventKey, { yes: "Will the Bruins beat the Panthers by 2 goals or more?", no: "Will the Panthers win, or lose by no more than 1 goal?" }, '"Boston Bruins"']);
});

const NBA = TEAMS.filter((t) => t.league === "NBA"), TIP = Date.parse("2027-02-10T22:05:00Z");
async function basketball(withSpreads: boolean, games = 1, holds = false) {
  const sql = await migratedDb(), at = TIP, start = at + 2 * 3_600_000, list = Array.from({ length: games }, (_, i) => ({ id: `G${i}`, day: "2027-02-10", start: start + i, home: NBA[2 * i].abbr, away: NBA[2 * i + 1].abbr }));
  const results = Array.from({ length: 10 }, (_, r) => Array.from({ length: 15 }, (_, i) => { const t = at - 2 * (10 - r) * DAY; return [`r${r}-${i}`, iso(t - 8 * 3_600_000).slice(0, 10), t, NBA[2 * i].abbr, NBA[2 * i + 1].abbr, 112 + ((r + i) % 2 ? 6 : -4), 112]; })).flat();
  await nba.put(sql, nba.GAMES_KEY, { at: iso(at - MIN), games: list });
  await nba.put(sql, nba.RESULTS_KEY, { at: iso(at - 10 * 3_600_000), games: results, credits: { month: "2027-02", n: 6 }, holes: 0, missed: {} });
  await nba.setRecord(sql, true);
  const put = (venue: string, id: string, event: string, outcome: string, other: string, url: string, mid: number) => sql.query(`insert into bets (venue, id, event_id, event, outcome, other, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, settles, exclusive, seen_at) values ($1, $2, $2, $3, $4, $5, 'Sports', $6::float8, $6::float8 - 0.01, $6::float8 + 0.01, 5000, 5000, $7, $8, '', null, '', false, $9)`, [venue, id, event, outcome, other, mid, iso(start + 2 * DAY), url, iso(at - 5 * MIN)]);
  for (const [i, g] of list.entries()) {
    const h = NBA[2 * i], a = NBA[2 * i + 1], t = `27FEB10${a.abbr}${h.abbr}`, url = `https://polymarket.com/event/nba-${a.abbr.toLowerCase()}-${h.abbr.toLowerCase()}-${g.day}`;
    for (const n of [2, 5, 8, 11]) await put("kalshi", `KXNBASPREAD-${t}-${h.abbr}${n}`, `${a.city} vs ${h.city}: Spread`, `${h.city} wins by over ${n - 0.5} points`, "", "", 0.55 - n / 50);
    await put("polymarket", `w${i}`, `${a.nick} vs. ${h.nick}`, a.nick, h.nick, url, 0.45);
    if (withSpreads) for (const n of [1, 4, 7, 10]) { await put("polymarket", `s${i}-${n}`, `${a.nick} vs. ${h.nick}: Spread -${n}.5`, h.nick, a.nick, url, 0.55 - n / 50); await ruleOf(sql, `s${i}-${n}`, h.nick, n + 1, "points"); }
  }
  if (holds) await sql.query("insert into own_game_chances (version, venue, id, at, day, league, game, game_day, starts_at, kind, side, line, p, p_plain) values ('nba-v1', 'kalshi', 'x', now(), '2027-02-01', 'NBA', 'g', '2027-02-01', now(), 'winner', 'home', 0, 0.5, 0.5)");
  const run = await nba.makeNba(sql, at, { get: noNet as never });
  assert.equal(run.ok, true, JSON.stringify(run));
  return { sql, rows: (await sql.query("select * from own_game_chances where id <> 'x' order by venue, id")) as Array<Record<string, any>> };
}
const added = (rows: Array<Record<string, any>>) => rows.filter((r) => r.venue === "polymarket" && r.kind === "spread");

test("basketball: three spreads of Polymarket a game, and every other row as before; a record that holds a judged row takes none", async () => {
  const before = await basketball(false), after = await basketball(true), late = await basketball(true, 1, true);
  assert.equal(before.rows.length, 4);
  assert.equal(JSON.stringify(after.rows.filter((r) => !added([r]).length)), JSON.stringify(before.rows));
  assert.deepEqual(added(after.rows).map((r) => [r.id, r.side, r.line]), [["s0-1", "home", 1.5], ["s0-4", "home", 4.5], ["s0-7", "home", 7.5]]);
  const same = before.rows.find((r) => r.id.endsWith("5"))!;
  assert.deepEqual([added(after.rows)[1].p, added(after.rows)[1].p_plain], [same.p, same.p_plain], "Kalshi's same line has the same chance");
  assert.equal(JSON.stringify(late.rows), JSON.stringify(before.rows));
  assert.equal((await readKept(late.sql)).nba!.takes, false);
  const s = await nba.nbaStatus(after.sql, TIP);
  assert.deepEqual([s.polymarketSpreads.from.nba!.takes, s.polymarketSpreads.lastRun!.named], [true, 4]);
});

test("basketball: fifteen games in a day leave one of these spreads a game", async () => {
  assert.equal(added((await basketball(true, 15)).rows).length, 15);
});

test("the stored value keeps both halves when two jobs write", async () => {
  const sql = await migratedDb(), { keepLast } = await import("./spreads.server.ts"), t = { spreads: 3, named: 2, leftOut: {} };
  await Promise.all([takesSpreads(sql, "nhl", NOW, true), takesSpreads(sql, "nba", NOW, true), keepLast(sql, "lastNba", t, NOW)]);
  await keepLast(sql, "lastNba", { ...t, named: 3 }, NOW + MIN);
  const k = await readKept(sql);
  assert.deepEqual([k.nhl!.takes, k.nba!.takes, k.lastNba!.named, KEY], [true, true, 3, "kpm185-spreads"]);
});
