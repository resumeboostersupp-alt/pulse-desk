// card2 against an in-memory Postgres with every migration and a made-up answer of The Odds API: no request while off, none without
// a game, one for a league about to start; nothing of it reaches the older readers or their records; the card, its row, its place
// behind our own cards, the judge on its day; and a refusal stops the reads for a day. No network.
import "../../../scripts/no-real-fetch.mjs";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { readOnce } from "../algo11/once.server.ts";
import { heldEvents, resetOddsApiState, setListKeeper, setOddsQuotaGate } from "../outside/the-odds-api.ts";
import { takeQuota } from "../ingest/quota.server.ts";
import { keepLines, runLineStep, setLineSwitch } from "../kpm166/lines.server.ts";

aliasImports();
const read = await import("./read.server.ts"), cards = await import("./cards.server.ts"), store = await import("../kpm157/store.server.ts");
const { cardJudges } = await import("../kpm157/judge.server.ts");
const { LINE_CARDS_ID } = await import("./ids.ts");
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, NOW = Date.parse("2027-01-12T23:10:00Z"), START = NOW + 60 * MIN, iso = (t: number) => new Date(t).toISOString();

let calls: string[] = [], status = 200, home = 1.4;
const real = globalThis.fetch, hadKey = process.env.THE_ODDS_API_KEY;
process.env.THE_ODDS_API_KEY = "made-up";
let kept = 0;
setListKeeper(async () => { kept += 1; });
const events = (sport: string, now: number) => (sport !== "basketball_nba" ? [] : [{ id: "e1", sport_key: sport, commence_time: iso(START), home_team: "Boston Celtics", away_team: "Chicago Bulls", bookmakers: [1, 2, 3, 4].map((n) => ({ key: `b${n}`, title: `B${n}`, last_update: iso(now - MIN), markets: [{ key: "h2h", last_update: iso(now - MIN), outcomes: [{ name: "Boston Celtics", price: home }, { name: "Chicago Bulls", price: 3.2 }] }] })) }]);
let clock = NOW;
globalThis.fetch = (async (u: unknown) => { calls.push(new URL(String(u)).pathname + new URL(String(u)).search); return new Response(JSON.stringify(status === 200 ? events(/sports\/([^/]+)/.exec(String(u))![1], clock) : { message: "no" }), { status, headers: { "x-requests-used": "101", "x-requests-remaining": "399" } }); }) as typeof fetch;
after(() => { globalThis.fetch = real; setListKeeper(null); setOddsQuotaGate(null); if (hadKey == null) delete process.env.THE_ODDS_API_KEY; else process.env.THE_ODDS_API_KEY = hadKey; });

async function bet(sql: Sql, venue: string, id: string, event: string, outcome: string, bid: number, ask: number, rule: string, closes: number, game?: number) {
  await sql.query("insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, bid_size, ask_size, closes_at, seen_at) values ($1, $2, 'E', $3, $4, 'Sports', 0.5, $5, $6, 9000, 9000, $7, $8)", [venue, id, event, outcome, bid, ask, iso(closes), iso(NOW - 4 * MIN)]);
  await sql.query("insert into bet_rules (venue, id, rule, terms) values ($1, $2, $3, $4::jsonb)", [venue, id, rule, JSON.stringify(game ? { v: 1, game: iso(game) } : { v: 1 })]);
}
async function ready(switches = true) {
  calls = []; status = 200; clock = NOW; kept = 0; home = 1.4;
  resetOddsApiState();
  const sql = await migratedDb();
  setOddsQuotaGate({ take: async (now) => (await takeQuota(sql as never, "the-odds-api", now)).ok, note: async () => undefined });
  const K = (side: string, team: string, bid: number, ask: number) => bet(sql, "kalshi", `KXNBAGAME-27JAN12CHIBOS-${side}`, "Chicago vs Boston (CHI vs BOS (Jan 12))", team, bid, ask, `If ${team} wins the Chicago vs Boston Pro Basketball game originally scheduled for Jan 12, 2027, then the market resolves to Yes.`, START + 48 * HOUR);
  await K("BOS", "Boston", 0.53, 0.54);
  await K("CHI", "Chicago", 0.46, 0.47);
  await bet(sql, "polymarket", "501", "Bulls vs. Celtics", "Bulls", 0.45, 0.46, 'This market will resolve to "Bulls" if Bulls wins the game.', START, START);
  if (switches) { await store.setCardSwitch(sql, true); await read.setReadSwitch(sql, true); await cards.setLineCards(sql, true); }
  return sql;
}
const lines = (sql: Sql) => sql.query<Record<string, any>>("select * from game_lines order by game");
const used = async (sql: Sql) => (await read.usedOf(sql, NOW)).day;

test("off: no request, no row, nothing on the page; a dry run says what it would read and asks nobody", async () => {
  const sql = await ready(false);
  assert.deepEqual(await read.readLines(sql, NOW), { ok: true, on: false, asked: 0, lines: 0, note: "off: nothing is asked" });
  assert.match((await read.readLines(sql, NOW, { dry: true })).note, /^dry: would read NBA/);
  assert.equal((await cards.makeLineCards(sql, NOW)).on, false);
  assert.deepEqual([await read.onTimeKalshiIds(sql, NOW), await read.readCheck(sql, NOW), await cards.lineView(sql, NOW, [])], [[], null, null]);
  assert.deepEqual([calls.length, (await lines(sql)).length, (await sql.query("select 1 from kv where key like 'card2%'")).length], [0, 0, 0]);
});

test("on: one request for the one league about to start, counted once, and none on the next look or without games", async () => {
  const sql = await ready();
  const r = await read.readLines(sql, NOW);
  assert.deepEqual([r.asked, r.lines, r.note, calls], [1, 1, "read 1", ["/v4/sports/basketball_nba/odds?regions=us&markets=h2h&oddsFormat=decimal&dateFormat=iso"]]);
  assert.equal(await used(sql), 1, "from the one shared count");
  assert.deepEqual([(await read.readLines(sql, NOW + 5 * MIN)).asked, calls.length], [0, 1]);
  assert.equal((await read.readStatus(sql, NOW)).readToday[0].withLine, 1);
  assert.equal((await read.readCheck(sql, NOW))!.level, "green");
  assert.equal((await read.readCheck(sql, NOW + 4 * HOUR))!.level, "amber");
  const none = await ready();
  await none.query("delete from bets");
  assert.deepEqual([(await read.readLines(none, NOW)).asked, calls.length], [0, 0]);
});

test("the answer goes nowhere else: no kept list, no keeper, no row or count of the older records", async () => {
  const sql = await ready();
  await setLineSwitch(sql, "record", true);
  await read.readLines(sql, NOW);
  assert.deepEqual([heldEvents().length, kept], [0, 0], "the older reader holds no list from it");
  const [row, ...more] = await lines(sql);
  assert.deepEqual([row.game, more.length], ["card2|e1", 0]);
  assert.equal(await keepLines(sql, NOW), 0);
  const step = await runLineStep(sql, NOW);
  assert.deepEqual([step.lines, step.matched, step.written], [0, 0, 0], step.note);
  for (const t of ["game_line_marks", "outside_marks", "bet_refs", "bet_marks"]) assert.equal((await sql.query(`select 1 from ${t}`)).length, 0, t);
});

test("the free places of the price re-read: one side of the game before the read, none after it", async () => {
  const sql = await ready();
  assert.deepEqual(await read.onTimeKalshiIds(sql, NOW - 7 * MIN), ["KXNBAGAME-27JAN12CHIBOS-BOS"]);
  await read.readLines(sql, NOW);
  assert.deepEqual(await read.onTimeKalshiIds(sql, NOW + 20 * MIN), []);
});

test("a card: written down, then shown; one a game over both exchanges; the other counts do not see it", async () => {
  const sql = await ready();
  await read.readLines(sql, NOW);
  const c = (await cards.makeLineCards(sql, NOW + MIN)).counts!;
  assert.deepEqual([c.questions, c.gamesToday, c.lines, c.matched, c.matchedGames, c.checked, c.cards, c.written, c.none.sameEvent, c.programsDiffer], [3, 1, 1, 3, 1, 3, 1, 1, 2, 0], JSON.stringify(c));
  assert.deepEqual([c.gaps.under15, c.gaps.left], [3, [3, 3, 3]]);
  const [row] = await sql.query<Record<string, any>>("select * from bet_shown");
  assert.deepEqual([row.kind, row.rule, row.unit, row.sources, row.words.part], ["line-winner", LINE_CARDS_ID, "GAME|NBA|2027-01-12|BOS|CHI", ["the bookmakers"], "line-winner"]);
  assert.match(row.words.note, /^This chance is the bookmakers', not ours\./);
  const v = (await store.cardsView(sql, NOW + 2 * MIN))!;
  assert.deepEqual([v.cards.length, v.cards[0].state, v.linesSoFar], [1, "PRACTICE ONLY", { cards: 1, games: 1, over: 0 }]);
  assert.deepEqual([await store.soFar(sql, NOW), (await store.shownBefore(sql, NOW)).length, (await store.shownBefore(sql, NOW, "lines")).length], [{ cards: 0, games: 0, over: 0 }, 0, 1]);
  const s = (await store.cardsStatus(sql, NOW + 2 * MIN)).lines as Awaited<ReturnType<typeof cards.lineCardStatus>>;
  assert.deepEqual([s.cardsNow, s.totals?.runs, s.totals?.cards], [1, 1, 1]);
  // Half an hour on: no line younger than a quarter of an hour, so no new card; the old one stands to the end of its 40 minutes.
  await cards.makeLineCards(sql, NOW + 30 * MIN);
  assert.equal((await cards.lineView(sql, NOW + 31 * MIN, []))!.cards.length, 1);
  const later = (await cards.lineView(sql, NOW + 40 * MIN, []))!;
  assert.deepEqual([later.cards.length, later.past[0].state], [0, "PASS"]);
});

test("a game with a card of our own, a price above the limit: no card stands", async () => {
  const sql = await ready();
  await read.readLines(sql, NOW);
  await cards.makeLineCards(sql, NOW + MIN);
  const [mine] = (await cards.lineView(sql, NOW + 2 * MIN, []))!.cards, ours = { ...mine, kind: "nba-winner" as never, line: undefined };
  const v = (await cards.lineView(sql, NOW + 2 * MIN, [ours]))!;
  assert.deepEqual([v.cards.length, v.past[0].stateWhy], [0, "Another card took its place."]);
  await store.put(sql, "card7-nba-cards", { v: 1, at: iso(NOW), cards: [ours], past: [] });
  const c = (await cards.makeLineCards(sql, NOW + 2 * MIN, { dry: true })).counts!;
  assert.deepEqual([c.cards, c.none.sameEvent], [0, 3]);
  await sql.query("update bets set bid = 0.8, ask = 0.82, seen_at = $1", [iso(NOW + 3 * MIN)]);
  await cards.makeLineCards(sql, NOW + 4 * MIN);
  assert.equal((await cards.lineView(sql, NOW + 5 * MIN, []))!.cards.length, 0);
});

test("the judge: counts only until 2028-07-08, then each part once; the other parts never see these cards", async () => {
  const sql = await ready();
  await read.readLines(sql, NOW);
  await cards.makeLineCards(sql, NOW + MIN);
  const [row] = await sql.query<Record<string, any>>("select * from bet_shown");
  await sql.query("insert into bet_results (venue, id, yes, checked_at) values ($1, $2, true, '2027-01-14T23:00:00Z')", [row.venue, row.id]);
  await cards.makeLineCards(sql, NOW + 5 * HOUR);
  assert.deepEqual((await cards.lineView(sql, NOW + 5 * HOUR, []))!.past.map((c) => [c.state, c.stateWhy]), [["DONE", "Over. On July 8, 2028 we will show how these cards did."]]);
  const at = async (t: string) => await readOnce(sql, cardJudges(sql, 0), Date.parse(t)), mine = (xs: Awaited<ReturnType<typeof at>>) => xs.filter((e) => e.registerId === LINE_CARDS_ID);
  const early = await at("2028-07-07T12:00:00Z");
  assert.deepEqual(mine(early).map((e) => [e.part, e.look, e.counts.units]), [["line-winner", null, 1], ["line-long-shot", null, 0]]);
  assert.ok(early.filter((e) => e.registerId !== LINE_CARDS_ID).every((e) => e.counts.units === 0));
  await store.makeCards(sql, Date.parse("2027-10-15T01:10:00Z"));
  assert.equal((await sql.query("select 1 from bet_shown")).length, 1, "the clearing of the others leaves it");
  assert.deepEqual(mine(await at("2028-07-08T12:00:00Z")).map((e) => e.look?.cell.own?.verdict), ["TOO FEW TO TELL", "TOO FEW TO TELL"]);
  await cards.makeLineCards(sql, Date.parse("2028-10-08T01:10:00Z"));
  assert.equal((await sql.query("select 1 from bet_shown")).length, 0, "cleared 90 days after its day");
});

test("the month's allowance ends these reads before the older ones", async () => {
  const sql = await ready();
  await sql.query("insert into api_quota (id, win, period, used, cap) values ('the-odds-api', 'month', '2027-01', 200, 400)");
  const r = await read.readLines(sql, NOW);
  assert.deepEqual([r.asked, r.why!.NBA, calls.length], [0, "the month's allowance is kept for the older readers", 0]);
  assert.deepEqual(await read.onTimeKalshiIds(sql, NOW - 7 * MIN), []);
});

test("a refusal: these reads stop for a day, also in a new process, and the host's other reads in this one", async () => {
  const sql = await ready();
  status = 429;
  assert.match((await read.readLines(sql, NOW)).note, /refused/);
  resetOddsApiState(); // a new process
  status = 200;
  await sql.query("update kv set value = jsonb_set(value, '{reads}', '[]') where key = $1", [read.READ_KEY]);
  assert.match((await read.readLines(sql, NOW + 10 * MIN)).note, /refused within the last day/);
  assert.equal(calls.length, 1);
  assert.equal((await read.readCheck(sql, NOW + 10 * MIN))!.level, "amber");
  status = 200;
  assert.equal((await read.readLines(sql, NOW + DAY + MIN)).note, "nothing is due", "a day later it looks again");
});

test("kpm186: the games whose odds are read soon are kept for the next gap check, 15 to 110 minutes before the start, and its answer gives a size", async () => {
  const places = await import("../kpm186/places.server.ts"), sql = await ready(), names = async () => (await places.gamePlacesStatus(sql, NOW)).names.odds;
  await cards.makeLineCards(sql, NOW);
  assert.equal(await names(), null, "off: nothing is kept");
  await places.setGamePlaces(sql, true);
  await cards.makeLineCards(sql, NOW);
  assert.deepEqual(await names(), { minutesOld: 0, kalshi: 2, polymarket: 1, aCardButForSizeOrAge: 0 });
  assert.deepEqual([(await places.openGamePlaces(sql, NOW))?.wanted, await places.openGamePlaces(sql, START - 14 * MIN), await places.openGamePlaces(sql, NOW + 2 * HOUR)], [{ kalshi: 2, polymarket: 1 }, null, null]);
  // Only Polymarket's bet is left, and its listing has no size: no card, until the check's answer brings one.
  await sql.query("delete from bets where venue = 'kalshi'");
  await sql.query("update bets set bid_size = null, ask_size = null");
  await read.readLines(sql, NOW);
  const run = async () => (await cards.makeLineCards(sql, NOW + MIN, { dry: true })).counts!, a = await run(), p = (await places.openGamePlaces(sql, NOW))!;
  p.fill("polymarket", ["1"]);
  p.hear("polymarket", "501", { bid: 0.45, ask: 0.46, bidSize: 900, askSize: 800 });
  for (const q of Object.values(p.quotes)) q.at = iso(NOW - MIN);
  await places.keepAnswers(sql, p, NOW);
  const b = await run();
  assert.deepEqual([a.checked, a.none.thin ?? 0, b.checked, b.none.thin ?? 0], [1, 1, 1, 0]);
});

test("card47: the first bet leaves the list and another on the same game gets a card: only one stands", async () => {
  const sql = await ready();
  await read.readLines(sql, NOW);
  await cards.makeLineCards(sql, NOW + MIN);
  const [one] = (await cards.lineView(sql, NOW + 2 * MIN, []))!.cards;
  await sql.query("delete from bets where venue = $1 and id = $2", [one.venue, one.id]);
  await cards.makeLineCards(sql, NOW + 5 * MIN);
  const v = (await cards.lineView(sql, NOW + 6 * MIN, []))!;
  assert.equal(v.cards.length, 1);
  assert.notEqual(v.cards[0].key, one.key);
  assert.deepEqual(v.past.map((x) => [x.key, x.stateWhy]), [[one.key, "Another card took its place."]]);
});
