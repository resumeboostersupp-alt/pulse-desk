// algo29: the live step on made-up games. In-memory Postgres with every migration applied. No network.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { BoardBet } from "../bets-board.ts";
import type { Sql } from "../db.ts";
import { FINALS, keepPolyScores, runScoreStep, scoreStatus, setScoreSwitch, shownLines } from "./live.server.ts";
import { scoreWords } from "./buy.ts";
import { lineOf } from "./show.ts";
import type { PolyRaw } from "./state.ts";

aliasImports();
const NOW = Date.parse("2027-01-10T01:05:00Z"), iso = (min: number) => new Date(NOW + min * 60_000).toISOString();
const team = (abbrev: string, place: string, common: string, score: number | null = null) => ({ abbrev, place, common, score });
const game = (over: object = {}) => ({ id: "2026020700", day: "2027-01-09", start: iso(-95), state: "LIVE", scheduleState: "OK", gameType: 2, home: team("FLA", "Florida", "Panthers"), away: team("BOS", "Boston", "Bruins"), ending: null, venue: "", ...over });
const bet = (id: string, outcome: string, over: Partial<BoardBet> = {}): BoardBet => ({ venue: "kalshi", id, eventId: id, event: "Boston at Florida", outcome, category: "Sports", price: 0.5, bid: 0.49, ask: 0.51, bidSize: 5000, askSize: 5000, volumeDay: 1, openInterest: 1, changeDay: null, changeHour: null, closesAt: null, listedAt: null, url: "", settles: "", feeRate: null, matchKey: "", exclusive: false, seenAt: iso(-2), ...over });
const board = [bet("KXNHLGAME-27JAN09BOSFLA-FLA", "Florida"), bet("KXNHLTOTAL-27JAN09BOSFLA-6", "Over 5.5 goals"), bet("KXNHLTOTAL-27JAN09BOSFLA-3", "Over 2.5 goals"), bet("KXNHLSPREAD-27JAN09BOSFLA-FLA2", "Florida wins by over 1.5 goals"), bet("KXNBAGAME-27JAN09BOSMIA-BOS", "Boston")];
const answer = (over: object = {}) => ({ games: [{ gameType: 2, gameDate: "2027-01-09", gameState: "LIVE", startTimeUTC: iso(-95), period: 2, periodDescriptor: { number: 2, periodType: "REG" }, clock: { secondsRemaining: 600, inIntermission: false }, homeTeam: { abbrev: "FLA", score: 3 }, awayTeam: { abbrev: "BOS", score: 0 }, goals: [{ playerId: 1, name: { default: "S. Reinhart" }, teamAbbrev: { default: "FLA" }, assists: [], periodDescriptor: { periodType: "REG" } }], ...over }] });
const set = (sql: Sql, key: string, v: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value`, [key, JSON.stringify(v)]);
function net(body: unknown, status = 200) {
  const asked: string[] = [];
  return { asked, get: async (url: string) => { asked.push(url); return new Response(JSON.stringify(body), { status }); } };
}
async function ready(games: unknown[] = [game()]) {
  const sql = await migratedDb();
  await set(sql, "feed:sports-nhl", { data: { games } });
  await set(sql, FINALS, { next: null, games: [] });
  await setScoreSwitch(sql, "record", true);
  return sql;
}

test("the BUYs made after a start are counted by series, with the games, and nothing of how they ended", async () => {
  const sql = await migratedDb(), start = "2026-12-21T18:00:00.000Z";
  const { lateBuys } = await import("./late.server.ts");
  await sql.query("insert into game_start_facts (game, source, starts_at) values ('NFL|26DEC21CARPIT', 'made up', $1)", [start]);
  for (const [id, min] of [["KXNFLGAME-26DEC21CARPIT-CAR", 40], ["KXNFLRECYDS-26DEC21CARPIT-PITX1-50", 60], ["KXNFLRECYDS-26DEC21CARPIT-PITX1-60", 70], ["KXNFLTOTAL-26DEC21CARPIT-44", -30]] as const)
    await sql.query("insert into bet_verdicts (venue, id, kind, side, event_id, subject, at, price, fee, cost, edge, reason) values ('kalshi', $1, 'history', 'yes', 'e', 's', $2, 0.5, 0, 0.5, 0.1, '')", [id, new Date(Date.parse(start) + min * 60_000).toISOString()]);
  const r = await lateBuys(sql, null);
  assert.deepEqual([r.done, r.rows, r.reached], [true, 3, 1]);
  assert.deepEqual(r.series, [{ series: "KXNFLRECYDS", rows: 2, games: 1, chanceFromScore: false }, { series: "KXNFLGAME", rows: 1, games: 1, chanceFromScore: true }]);
  assert.doesNotMatch(JSON.stringify(r), /side|price|result/);
});

test("off: nothing is asked, read or written", async () => {
  const sql = await migratedDb(), n = net(answer());
  assert.equal((await runScoreStep(sql, board, NOW, n.get)).on, false);
  assert.equal(await keepPolyScores(sql, [{ eventId: "7", live: true } as PolyRaw]), 0);
  assert.deepEqual(n.asked, []);
  assert.equal(await shownLines(sql, NOW), null);
  assert.equal((await setScoreSwitch(sql, "everything", true)).ok, false);
});

test("an NHL game with open bets: one request, each chance with its read times, a BUY only where the kind passed", async () => {
  const sql = await ready(), n = net(answer()), r = await runScoreStep(sql, board, NOW, n.get);
  assert.deepEqual(n.asked, ["https://api-web.nhle.com/v1/score/2027-01-09"]);
  assert.deepEqual([r.requests, r.games, r.written, r.unknown], [1, 1, 3, 0], "the total already passed and the other league's bet are not written");
  const rows = await sql.query<any>("select * from score_chances order by id");
  const by = (k: string) => rows.find((x: any) => x.id.startsWith(k));
  assert.deepEqual([by("KXNHLGAME").home, by("KXNHLGAME").away, by("KXNHLGAME").played, by("KXNHLGAME").early], [3, 0, 30, false]);
  assert.equal(new Date(by("KXNHLGAME").score_at).toISOString(), iso(0));
  assert.equal(new Date(by("KXNHLGAME").price_at).toISOString(), iso(-2));
  assert.ok(by("KXNHLGAME").p > 0.85 && by("KXNHLGAME").p > by("KXNHLGAME").p_before + 0.2);
  assert.equal(by("KXNHLGAME").buy_side, "yes");
  assert.equal(by("KXNHLSPREAD").buy_side, null);
  assert.match(by("KXNHLSPREAD").why, /did not pass/);
  const [state] = await sql.query<any>("select * from game_states");
  assert.deepEqual([state.phase, state.period, state.left_s, state.players["1"].g], ["live", 2, 600, 1]);
  assert.equal((await runScoreStep(sql, [bet("KXNBAGAME-27JAN09BOSMIA-BOS", "Boston")], NOW, n.get)).requests, 0, "no open bet on the game: not asked");
});

test("the final score goes onto the rows, and the status shows counts and no result", async () => {
  const sql = await ready();
  await runScoreStep(sql, board, NOW, net(answer()).get);
  await set(sql, "feed:sports-nhl", { data: { games: [game({ state: "OFF", home: team("FLA", "Florida", "Panthers", 4), away: team("BOS", "Boston", "Bruins", 1) })] } });
  const n = net(answer()), r = await runScoreStep(sql, board, NOW + 3 * 3600_000, n.get);
  assert.deepEqual([r.requests, r.games, r.finals], [0, 0, 3]);
  const s = await scoreStatus(sql);
  assert.doesNotMatch(JSON.stringify(s), /"p"|"p_before"|final_home|"edge"/);
  assert.equal((s as any).rows[0].finished, 1);
});

test("a refusal pauses the reads for a day, and the BUY is told its score is not known", async () => {
  const sql = await ready(), n = net({}, 403), r = await runScoreStep(sql, board, NOW, n.get);
  assert.deepEqual([r.requests, r.written, r.unknown], [1, 0, 4]);
  await runScoreStep(sql, board, NOW + 1800_000, n.get);
  assert.equal(n.asked.length, 1);
  assert.equal(await shownLines(sql, NOW), null, "the line has its own switch");
  await setScoreSwitch(sql, "show", true);
  const l = lineOf(board[0], (await shownLines(sql, NOW + 1800_000))!, true)!;
  assert.deepEqual([l.p, l.why], [null, "the NHL's score could not be read"]);
  assert.equal(lineOf(board[4], (await shownLines(sql, NOW + 1800_000))!, true), null, "another league's game");
});

test("every BUY on a running game gets a line, a player's goals too; it never changes the call", async () => {
  const sql = await ready();
  await setScoreSwitch(sql, "show", true);
  const goal = bet("KXNHLGOAL-27JAN09BOSFLA-FLASREINHART13-1", "Sam Reinhart: 1+");
  await runScoreStep(sql, [...board, goal], NOW, net(answer()).get);
  const kept = (await shownLines(sql, NOW))!, win = lineOf(board[0], kept, true)!, scorer = lineOf(goal, kept, true)!;
  assert.match(scoreWords(win, "yes", NOW)!, /^Our own chance with the score \(Bruins 0, Panthers 3, period 2, 10:00 left, read just now\): \d\d% for this side.*Untested on live games\.$/);
  assert.match(scoreWords(scorer, "yes", NOW)!, /^This BUY does not know the score: we have a chance from the score only for the winner and the total/);
  assert.match(scoreWords(lineOf(board[3], kept, true)!, "yes", NOW)!, /did not hold up on past games/);
  assert.match(scoreWords(lineOf(board[0], kept, false)!, null, NOW)!, /\d\d% for this outcome/, "a NO BET row shows our chance too");
  assert.deepEqual([lineOf(goal, kept, false), lineOf(board[3], kept, false)], [null, null], "and says nothing where there is none");
  assert.equal(await shownLines(sql, NOW + 2 * 3600_000), null, "kept lines older than an hour are not shown");
});

test("before the start: our chance at 0:0, no request, written only in the last 35 minutes, shown only for a kind that passed", async () => {
  const early = await ready([game({ start: iso(120), state: "FUT" })]), n = net({});
  await setScoreSwitch(early, "show", true);
  let r = await runScoreStep(early, board, NOW, n.get);
  assert.deepEqual([r.requests, r.ahead, r.written], [0, 1, 0], "two hours before: shown, not written");
  const kept = (await shownLines(early, NOW))!, spread = lineOf(board[3], kept, false)!;
  assert.match(scoreWords(spread, null, NOW)!, /^Our own chance before the start: \d\d% for this outcome, from past games only, no price and no line-ups\. Untested on live games\.$/);
  assert.equal(scoreWords(spread, null, NOW + 121 * 60_000), null, "gone once the game has begun");
  assert.match(scoreWords(spread, "yes", NOW + 121 * 60_000)!, /^This BUY does not know the score/);
  assert.equal(lineOf(board[0], kept, true), null, "the winner did not pass before the start");
  const sql = await ready([game({ start: iso(30), state: "FUT" })]);
  r = await runScoreStep(sql, board, NOW, n.get);
  assert.deepEqual([r.requests, r.written, n.asked.length], [0, 4, 0]);
  const rows = await sql.query<any>("select * from score_chances order by id"), win = rows[0];
  assert.deepEqual([win.phase, win.played, win.home, win.score_at, win.p_before, win.p_pace, win.buy_side], ["before", 0, 0, null, null, null, null]);
  assert.ok(win.p_plain > 0.5 && win.p_plain < 0.6 && win.p > 0.2 && win.p < 0.8);
  assert.match(win.why, /did not pass/);
});

test("with nothing on, the season's earlier results are read a week a run until they are all here", async () => {
  const sql = await migratedDb();
  await setScoreSwitch(sql, "record", true);
  await set(sql, FINALS, { next: "2026-12-28", games: [] });
  const side = (a: string, score: number) => ({ abbrev: a, placeName: { default: a }, commonName: { default: a }, score });
  const week = net({ gameWeek: [{ date: "2026-12-28", games: [{ id: 2026020600, gameType: 2, gameState: "OFF", gameScheduleState: "OK", startTimeUTC: "2026-12-29T00:00:00Z", homeTeam: side("FLA", 4), awayTeam: side("BOS", 2) }] }] });
  for (let i = 0; i < 4; i++) await runScoreStep(sql, [], NOW, week.get);
  assert.deepEqual(week.asked.map((u) => u.slice(-10)), ["2026-12-28", "2027-01-04"]);
  const [k] = await sql.query<any>("select value from kv where key = $1", [FINALS]);
  assert.deepEqual([k.value.next, k.value.games.length], [null, 1]);
});

test("the NFL: Polymarket's score is kept from answers already read, and used only once its way of writing is proved", async () => {
  const sql = await ready([]), kick = NOW - 80 * 60_000, start = new Date(kick).toISOString();
  const m = (id: string, day: string, home: string, away: string, done: [number, number] | null, kickoff: number) => ({ id, week: 18, day, kickoff, home: { team: home }, away: { team: away }, model: { margin: 2.5 }, homeScore: done?.[0] ?? null, awayScore: done?.[1] ?? null });
  const pairs = [["KC", "DEN", "Chiefs", "Broncos"], ["BUF", "MIA", "Bills", "Dolphins"], ["DAL", "NYG", "Cowboys", "Giants"], ["SF", "SEA", "49ers", "Seahawks"], ["GB", "CHI", "Packers", "Bears"]];
  await set(sql, "nfl-desk-core", { data: { results: [], matchups: [...pairs.map(([h, a], i) => m(`2026_18_${a}_${h}`, "2027-01-03", h, a, [24, 10 + i], kick - 6 * 86400_000)), m("2026_18_CAR_PIT", "2027-01-09", "PIT", "CAR", null, kick)] } });
  const raw = (eventId: string, day: string, first: string, second: string, score: string, clock: string, readAt: string, ended = false): PolyRaw => ({ eventId, league: "NFL", day, first, second, score, period: ended ? "FT" : "Q2", clock, live: !ended, ended, readAt });
  const nfl = [bet("KXNFLGAME-27JAN09CARPIT-PIT", "Pittsburgh")];
  const live = raw("99", "2027-01-09", "Panthers", "Steelers", "3-14", "05:00", iso(-6));
  await keepPolyScores(sql, [live]);
  let r = await runScoreStep(sql, nfl, NOW, net({}).get);
  assert.deepEqual([r.games, r.written, r.unknown, r.requests], [1, 0, 1, 0]);
  const old = (min: number) => new Date(kick - 6 * 86400_000 + min * 60_000).toISOString();
  for (const [i, [, , h, a]] of pairs.entries()) for (const x of [raw(String(i), "2027-01-03", a, h, "0-7", "12:00", old(30)), raw(String(i), "2027-01-03", a, h, "0-7", "02:00", old(55)), raw(String(i), "2027-01-03", a, h, `${10 + i}-24`, "", old(200), true), raw(String(i), "2027-01-03", a, h, `${10 + i}-24`, "", old(230), true)]) await keepPolyScores(sql, [x]);
  assert.equal((await sql.query("select 1 from game_states where (said->>'ended')::boolean")).length, 5, "a finished event is said once");
  r = await runScoreStep(sql, nfl, NOW, net({}).get);
  assert.deepEqual([r.written, r.unknown, r.requests], [1, 0, 0]);
  const [row] = await sql.query<any>("select * from score_chances");
  assert.deepEqual([row.home, row.away, row.played, row.source, new Date(row.starts_at).toISOString()], [14, 3, 25, "poly", start]);
  assert.ok(row.p > 0.75);
});
