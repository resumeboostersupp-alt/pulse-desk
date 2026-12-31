// card7 against an in-memory Postgres with every migration: nothing while off, what is asked of the source and how often, the rows
// before the start, the cards with their own ceiling, and the judges on their days. All made up; no request leaves the test.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { readOnce } from "../algo11/once.server.ts";
import { TEAMS } from "../bet-media/teams.ts";

aliasImports();
const live = await import("./live.server.ts"), cards = await import("./cards.server.ts"), store = await import("../kpm157/store.server.ts");
const { nbaJudge } = await import("./judge.server.ts"), { cardJudges } = await import("../kpm157/judge.server.ts"), { LIVE, NBA_CARDS_ID, RECORD_ID } = await import("./ids.ts");
type Final = import("./live.server.ts").Final;

process.env.THE_ODDS_API_KEY = "made-up";
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, NOW = Date.parse("2027-02-10T22:05:00Z"), iso = (t: number) => new Date(t).toISOString();
const NBA = TEAMS.filter((t) => t.league === "NBA"), full = (abbr: string) => { const t = NBA.find((x) => x.abbr === abbr)!; return abbr === "LAC" || abbr === "LAL" ? `Los Angeles ${t.nick}` : `${t.city} ${t.nick}`; };
const START = NOW + 2 * HOUR, event = (id: string, home: string, away: string, start: number) => ({ id, sport_key: "basketball_nba", commence_time: iso(start), home_team: full(home), away_team: full(away) });
/** Ten finished games a team, every second day up to the day before yesterday; Boston wins all of its games by 12. */
const results = (rounds = 10): Final[] => Array.from({ length: rounds }, (_, r) => Array.from({ length: 15 }, (_, i): Final => {
  const start = NOW - (2 * (rounds - r) + 0) * DAY, h = NBA[(i * 2 + 0) % 30].abbr, a = NBA[(i * 2 + 1) % 30].abbr, swing = (r + i) % 2 ? 6 : -4;
  const by = h === "BOS" ? 12 : a === "BOS" ? -12 : swing;
  return [`r${r}-${i}`, iso(start - 8 * HOUR).slice(0, 10), start, h, a, 112 + by, 112];
})).flat();
const calls: string[] = [];
const source = (o: { events?: unknown; scores?: unknown; status?: number } = {}) => async (url: string, init?: { headers?: Record<string, string> }) => {
  calls.push(url);
  assert.ok(!url.includes("made-up") && init?.headers?.["x-api-key"] === "made-up", "the key goes in the header only");
  return new Response(JSON.stringify(url.includes("/scores") ? (o.scores ?? []) : (o.events ?? [event("G1", "MIA", "BOS", START), event("G2", "DEN", "UTA", NOW + 20 * HOUR), event("G3", "NYK", "CHI", NOW + 40 * HOUR)])), { status: o.status ?? 200, headers: { "x-requests-used": "281", "x-requests-remaining": "219" } });
};
const bet = (sql: Sql, id: string, event: string, outcome: string, bid: number | null, ask: number | null, o: { venue?: string; other?: string; url?: string; min?: number } = {}) => sql.query(`insert into bets (venue, id, event_id, event, outcome, other, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, settles, bid_size, ask_size, exclusive, seen_at)
  values ($1, $2, $2, $3, $4, $5, 'Sports', $6, $7, $6, 5000, 5000, $8, $9, '', null, '', 5000, 5000, false, $10)`, [o.venue ?? "kalshi", id, event, outcome, o.other ?? "", ask, bid, iso(START + 2 * DAY), o.url ?? "", iso(NOW - (o.min ?? 5) * MIN)]);
async function ready(rounds = 10) {
  const sql = await migratedDb();
  await live.put(sql, live.RESULTS_KEY, { at: iso(NOW - 10 * HOUR), games: results(rounds), credits: { month: "2027-02", n: 6 }, holes: 0, missed: {} });
  await bet(sql, "KXNBAGAME-27FEB10BOSMIA-BOS", "Boston vs Miami", "Boston", 0.4, 0.42);
  await bet(sql, "KXNBAGAME-27FEB10BOSMIA-MIA", "Boston vs Miami", "Miami", 0.58, 0.6);
  for (const [n, a] of [[2, 0.42], [5, 0.36], [8, 0.3], [11, 0.2]]) await bet(sql, `KXNBASPREAD-27FEB10BOSMIA-BOS${n}`, "Boston vs Miami: Spread", `Boston wins by over ${n - 0.5} points`, a - 0.02, a);
  await bet(sql, "KXNBATOTAL-27FEB10BOSMIA-226", "Boston vs Miami: Total Points", "Over 225.5 points", 0.49, 0.51, { min: 70 });
  await bet(sql, "0xa", "Celtics vs. Heat", "Celtics", 0.4, 0.41, { venue: "polymarket", other: "Heat", url: "https://polymarket.com/event/nba-bos-mia-2027-02-10" });
  calls.length = 0;
  return sql;
}
const on = async (sql: Sql) => { assert.equal((await live.setRecord(sql, true)).ok, true); assert.equal((await cards.setNbaCards(sql, true)).ok, true); await store.setCardSwitch(sql, true); };
const rowsOf = async (sql: Sql) => (await sql.query("select * from own_game_chances order by venue, id")) as unknown as Array<Record<string, any>>;
const shown = async (sql: Sql) => (await sql.query("select * from bet_shown order by id")) as unknown as Array<Record<string, any>>;

test("off: nothing is asked, written or shown; the hockey part reads as before", async () => {
  const sql = await ready();
  assert.deepEqual(await live.makeNba(sql, NOW, { get: source() as never }), { ok: true, on: false, note: "off: nothing is asked, written or shown" });
  await store.setCardSwitch(sql, true);
  const v = (await store.cardsView(sql, NOW))!;
  assert.deepEqual([calls.length, v.cards.length, "nbaSoFar" in v, v.why.includes("NBA")], [0, 0, false, false]);
  const dry = await live.makeNba(sql, NOW, { dry: true });
  assert.deepEqual([dry.ok, dry.note, calls.length, (await rowsOf(sql)).length], [true, "no list of games is kept yet", 0, 0]);
});

test("on: the list of games is read once in six hours, the rows stand once with the price of that time, and nothing changes them", async () => {
  const sql = await ready();
  await on(sql);
  const run = await live.makeNba(sql, NOW, { get: source() as never });
  assert.deepEqual([run.ok, run.requests, run.games, run.withChance, calls.length], [true, 1, 3, 3, 1], JSON.stringify(run));
  const rows = await rowsOf(sql);
  // Both winner bets, the three spreads nearest 50 cents, Polymarket's winner. The total has no fresh price and waits.
  assert.deepEqual(rows.map((r) => r.id), ["KXNBAGAME-27FEB10BOSMIA-BOS", "KXNBAGAME-27FEB10BOSMIA-MIA", "KXNBASPREAD-27FEB10BOSMIA-BOS2", "KXNBASPREAD-27FEB10BOSMIA-BOS5", "KXNBASPREAD-27FEB10BOSMIA-BOS8", "0xa"]);
  assert.ok(rows.every((r) => r.game === "NBA|2027-02-10|BOS|MIA" && r.p > 0 && r.p < 1 && r.p_plain > 0 && r.final_home === null));
  assert.ok(Math.abs(rows[0].p + rows[1].p - 1) < 1e-6 && Math.abs(rows[0].bid - 0.4) < 1e-6);
  await sql.query("update bets set bid = 0.6, ask = 0.62, price = 0.62 where id <> 'KXNBATOTAL-27FEB10BOSMIA-226'");
  const later = await live.makeNba(sql, NOW + 90 * MIN, { get: source() as never });
  const again = await rowsOf(sql), total = again.find((r) => r.kind === "total")!;
  assert.deepEqual([later.requests, again.length, total.bid, total.price_at], [0, 7, null, null], "half an hour before the start the total is written without a price");
  assert.deepEqual(again.filter((r) => r.kind !== "total"), rows);
  // The scores, a day and a half on: onto the rows, once.
  const at = Date.parse("2027-02-12T13:05:00Z"), scores = [{ ...event("G1", "MIA", "BOS", START), completed: true, scores: [{ name: "Boston Celtics", score: "121" }, { name: "Miami Heat", score: "110" }] }, { ...event("G2", "DEN", "UTA", NOW + 20 * HOUR), completed: false, scores: null }];
  const third = await live.makeNba(sql, at, { get: source({ scores }) as never });
  assert.deepEqual([third.record!.finals, (await rowsOf(sql)).every((r) => r.final_home === 110 && r.final_away === 121)], [7, true]);
  const [q] = (await sql.query("select used from api_quota where id = 'the-odds-api' and win = 'month'")) as Array<{ used: number }>;
  assert.equal(Number(q.used), 2, "a read of the scores is two of the month's credits");
  const s = await live.nbaStatus(sql, at);
  assert.deepEqual([s.source.creditsThisMonth, s.source.teamsWithTen], [{ month: "2027-02", n: 8 }, 30]);
  assert.ok(!/came|won|verdict/i.test(JSON.stringify(s.rows)));
});

test("no chance before both teams have ten results, and the game is counted with that reason", async () => {
  const sql = await ready(9);
  await on(sql);
  const run = await live.makeNba(sql, START - 30 * MIN, { get: source() as never });
  assert.deepEqual([run.games, run.withChance, (await rowsOf(sql)).length], [3, 0, 0]);
  assert.deepEqual((await live.nbaStatus(sql, START - 29 * MIN)).gamesWithoutAChance, { [live.TOO_FEW]: 1 });
  assert.match((await cards.nbaView(sql, START - 29 * MIN))!.why, /^We have no chance of our own for NBA games yet\./);
});

test("when the scores are asked for: at first, every second day in the morning, within the month's credits, and not without a new game", () => {
  const games = [{ id: "x", day: "2027-02-10", start: NOW, home: "MIA", away: "BOS" }], base = { at: iso(NOW - DAY), games: [], credits: { month: "2027-02", n: 0 }, holes: 0, missed: {} }, t = Date.parse("2027-02-12T09:05:00Z");
  assert.equal(live.resultsDue({ ...base, at: null }, [], NOW), true);
  assert.deepEqual([live.resultsDue(base, games, t), live.resultsDue(base, games, NOW + 5 * HOUR), live.resultsDue(base, [], t), live.resultsDue({ ...base, credits: { month: "2027-02", n: 31 } }, games, t), live.resultsDue({ ...base, tried: t - HOUR }, games, t)], [true, false, false, false, false]);
  // Never longer than the three days an answer reaches back.
  let last = NOW - DAY; for (let x = last; x < NOW + 9 * DAY; x += 30 * MIN) if (live.resultsDue({ ...base, at: iso(last) }, [{ ...games[0], start: x - 5 * HOUR }], x)) { assert.ok(x - last < 2.6 * DAY); last = x; }
});

test("a refusal stops every request for a day; a list with an unknown name leaves that game out", async () => {
  const sql = await ready();
  await on(sql);
  const no = await live.makeNba(sql, NOW, { get: source({ status: 429 }) as never });
  assert.match(no.note, /refused/);
  await live.makeNba(sql, NOW + 7 * HOUR, { get: source() as never });
  assert.equal(calls.length, 1);
  await live.makeNba(sql, NOW + 25 * HOUR, { get: source() as never });
  assert.ok(calls.length > 1);
  // The health row: none while off, green just after a read, amber when nothing has been read for long.
  const at = NOW + 25 * HOUR;
  assert.deepEqual([(await live.nbaCheck(sql, at + HOUR))?.level, (await live.nbaCheck(sql, at + 19 * HOUR))?.level], ["green", "amber"]);
  assert.equal(live.scoresLate({ at: null, games: [{ id: "x", day: "2027-02-01", start: at - 5 * DAY, home: "MIA", away: "BOS" }] }, { at: iso(at - 6 * DAY), games: [], credits: { month: "", n: 0 }, holes: 0, missed: {} }, at), true);
  // An answer that cannot be read waits its six hours as well.
  await live.makeNba(sql, at + 20 * HOUR, { get: source({ status: 500 }) as never });
  const n = calls.filter((u) => u.includes("/events")).length;
  await live.makeNba(sql, at + 21 * HOUR, { get: source() as never });
  assert.equal(calls.filter((u) => u.includes("/events")).length, n);
  await live.setRecord(sql, false);
  assert.equal(await live.nbaCheck(sql, at), null);
  const g = live.gamesOf([event("a", "MIA", "BOS", START), { id: "b", commence_time: iso(START), home_team: "Team Stars", away_team: "Team Stripes" }]);
  assert.deepEqual([g.games.length, g.unknown], [1, ["Team Stripes at Team Stars"]]);
  assert.deepEqual(live.finalsOf([{ ...event("a", "MIA", "BOS", START), completed: true, scores: [{ name: "Boston Celtics", score: "100" }, { name: "Miami Heat", score: "100" }] }]), [], "a level score is no result");
});

test("cards: one a game with the most room, written first, apart from hockey's counts; none while a switch is off", async () => {
  const sql = await ready();
  await live.setRecord(sql, true);
  await store.setCardSwitch(sql, true);
  await live.makeNba(sql, NOW, { get: source() as never });
  assert.deepEqual([(await shown(sql)).length, await cards.nbaView(sql, NOW)], [0, null]);
  await cards.setNbaCards(sql, true);
  const c = (await live.makeNba(sql, NOW, { get: source() as never })).cards as Awaited<ReturnType<typeof cards.makeNbaCards>>;
  const [row, ...more] = await shown(sql);
  assert.deepEqual([more.length, c.counts!.written, c.counts!.programsDiffer, row.unit, row.rule, row.subject, String(row.held_until instanceof Date ? iso(row.held_until.getTime()) : row.held_until).slice(0, 10)], [0, 1, 0, "NBA|2027-02-10|BOS|MIA", NBA_CARDS_ID, "Sports", "2027-06-30"], JSON.stringify(c.counts));
  assert.match(row.words.part, /^nba-/);
  assert.deepEqual([await store.soFar(sql, NOW), await store.soFar(sql, NOW, "nba"), (await store.shownBefore(sql, NOW)).length], [{ cards: 0, games: 0, over: 0 }, { cards: 1, games: 1, over: 0 }, 0]);
  const v = (await store.cardsView(sql, NOW + 3 * MIN))!;
  assert.deepEqual([v.cards.length, v.cards[0].state, v.nbaSoFar], [1, "PRACTICE ONLY", { cards: 1, games: 1, over: 0 }]);
  // Ten minutes before the start it is off; after the game it waits for its own day.
  const late = (await cards.nbaView(sql, START - 5 * MIN))!;
  assert.deepEqual([late.cards.length, late.past[0].stateWhy], [0, "Too late: the game is starting or has begun."]);
  assert.equal((await cards.nbaView(sql, START + 4 * HOUR))!.past[0].stateWhy, "Over. We will show how these cards did on July 1, 2028.");
  const status = (await store.cardsStatus(sql, NOW)).nba as Awaited<ReturnType<typeof cards.nbaCardStatus>>;
  assert.deepEqual([status.on, status.cardsNow], [true, 1]);
});

test("the ceiling of twenty cards a day: what does not fit is counted and not shown", async () => {
  const sql = await ready();
  await on(sql);
  await sql.query("insert into bet_shown (what, venue, id, side, kind, rule, day, first_at, last_at, unit, unit_day, price, fee, cost, shares, words) select 'card', 'kalshi', 'X' || n, 'yes', 'nba-winner', '', '2027-02-10', $1::timestamptz, $1::timestamptz, 'u' || n, '2027-02-10', 0.5, 0.02, 0, 0, '{}' from generate_series(1, $2::int) n", [iso(NOW - HOUR), LIVE.cardRowsPerDay]);
  const c = (await live.makeNba(sql, NOW, { get: source() as never })).cards as Awaited<ReturnType<typeof cards.makeNbaCards>>;
  assert.deepEqual([c.counts!.written, c.counts!.notWritten, (await cards.nbaView(sql, NOW))!.cards.length], [0, 1, 0]);
});

test("the judges: counts only until their day, then once; hockey's parts never count an NBA card", async () => {
  const sql = await ready();
  await on(sql);
  await live.makeNba(sql, NOW, { get: source() as never });
  await sql.query("update own_game_chances set final_home = 110, final_away = 121");
  const early = await readOnce(sql, [...nbaJudge(sql, 0), ...cardJudges(sql, 0)], Date.parse("2027-06-30T12:00:00Z")), of = (xs: typeof early, id: string) => xs.filter((e) => e.registerId === id);
  assert.deepEqual(of(early, RECORD_ID).map((e) => [e.part, e.look, e.counts.units, e.counts.graded]), [["winner", null, 1, 1], ["spread", null, 1, 1], ["total", null, 0, 0]]);
  assert.deepEqual([of(early, NBA_CARDS_ID).length, of(early, NBA_CARDS_ID).reduce((a, e) => a + e.counts.units, 0)], [4, 1]);
  const due = await readOnce(sql, [...nbaJudge(sql, 0), ...cardJudges(sql, 0)], Date.parse("2027-07-01T12:00:00Z"));
  assert.ok(of(due, RECORD_ID).every((e) => e.look?.cell.own?.verdict === "TOO FEW TO TELL"), JSON.stringify(due.map((e) => e.counts.note)));
  assert.ok(of(due, NBA_CARDS_ID).every((e) => e.look === null));
  assert.ok(due.filter((e) => ![RECORD_ID, NBA_CARDS_ID].includes(e.registerId)).every((e) => e.counts.units === 0));
  const last = of(await readOnce(sql, cardJudges(sql, 0), Date.parse("2028-07-01T12:00:00Z")), NBA_CARDS_ID);
  assert.ok(last.every((e) => e.look?.cell.own?.verdict === "TOO FEW TO TELL"));
  // Kept until 90 days after each day.
  await live.makeNba(sql, Date.parse("2027-10-05T00:05:00Z"), { get: source({ events: [] }) as never });
  assert.deepEqual([(await rowsOf(sql)).length, (await shown(sql)).length], [0, 1]);
  await live.makeNba(sql, Date.parse("2028-10-05T00:05:00Z"), { get: source({ events: [] }) as never });
  assert.equal((await shown(sql)).length, 0);
});
