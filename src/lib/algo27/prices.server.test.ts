// algo27: the start of a game from every place the site keeps one, and the walk over the whole table of daily prices.
// In-memory Postgres (PGLite) with every migration applied. No network.
import "../../../scripts/no-real-fetch.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { addLine, addStart, bookFacts, emptyBook, gameKeys, priceMoment, startBounds, startFits, startState, tickerDate } from "../game-start.ts";
import { matchTwoWay } from "../outside/the-odds-api.ts";

aliasImports();
const { gatherStarts, keepStarts, scheduleFacts, startBook, startsFor } = await import("../game-start.server.ts");
const { BUYS_SQL, countPrices, MARKS_SQL, READS, weekOf } = await import("./prices.server.ts");

const H = 3600_000;
// A fixed week long past: nothing here reads the clock.
const START = "2026-12-09T00:30:00.000Z"; // 7:30 PM on 8 December in New York.
const at = (hours: number) => new Date(Date.parse(START) + hours * H).toISOString();

test("one game under many series has one key; another league's letters, another day and a ticker with a time do not run together", () => {
  const key = (id: string) => gameKeys("kalshi", id)?.untimed;
  assert.equal(key("KXNBAGAME-26DEC08LALBOS-LAL"), "NBA|26DEC08LALBOS");
  assert.equal(key("KXNBASPREAD-26DEC08LALBOS-LAL7"), "NBA|26DEC08LALBOS");
  assert.equal(key("KXWNBAGAME-26DEC08LALBOS-LAL"), "WNBA|26DEC08LALBOS");
  assert.equal(key("KXUCLWGAME-26DEC08ARSCHE-ARS"), "UCLW|26DEC08ARSCHE", "the women's cup is not the men's");
  assert.equal(key("KXNBA2KGAME-26DEC08LALBOS-LAL"), "NBA2K|26DEC08LALBOS");
  assert.deepEqual(gameKeys("kalshi", "KXMLBGAME-26APR051305NYYBOS-NYY"), { own: "MLB|26APR051305NYYBOS", untimed: "MLB|26APR05NYYBOS" });
  assert.equal(gameKeys("kalshi", "KXCPI-26DEC-T0.3"), null);
  assert.deepEqual(gameKeys("polymarket", "501"), { own: "polymarket|501", untimed: "polymarket|501" });
  assert.equal(tickerDate("2026-12-08"), "26DEC08");
});

test("two games on one day: an untimed ticker is not known, each timed one keeps its own time", () => {
  const book = emptyBook();
  for (const [id, t] of [["KXMLBGAME-26APR051305NYYBOS", "2026-04-05T17:05:00Z"], ["KXMLBGAME-26APR051905NYYBOS", "2026-04-05T23:05:00Z"]]) {
    const k = gameKeys("kalshi", id)!;
    addStart(book, k.own, t);
    addStart(book, k.untimed, t);
  }
  assert.equal(startBounds(bookFacts(book, "kalshi", "KXMLBSPREAD-26APR05NYYBOS-NYY2")).known, "clash");
  assert.equal(new Date(startBounds(bookFacts(book, "kalshi", "KXMLBGAME-26APR051905NYYBOS-NYY")).lo).toISOString(), "2026-04-05T23:05:00.000Z");
  addLine(book, "MLB|26APR05NYYBOS", "2026-04-05T10:00:00Z");
  addLine(book, "MLB|26APR05NYYBOS", "2026-04-05T09:00:00Z");
  assert.equal(book.lines.get("MLB|26APR05NYYBOS"), "2026-04-05T10:00:00.000Z", "the newest line is kept");
});

test("a stored price is called after the start only where that is known", () => {
  const f = { venue: "kalshi", id: "KXNBAGAME-26DEC08LALBOS-LAL" };
  assert.equal(priceMoment(f, at(1)), null, "only the day is known");
  assert.equal(priceMoment({ ...f, stated: [START] }, at(1)), "during or after");
  assert.equal(priceMoment({ ...f, stated: [START] }, at(-1)), "before");
  assert.equal(priceMoment(f, at(24)), "during or after", "the day is over");
  assert.equal(priceMoment({ ...f, stated: [START, at(-6)] }, at(24)), null, "two starts that disagree are not known");
  assert.equal(priceMoment(f, null), null);
});

test("the schedules the site keeps: teams in either order and in Kalshi's codes; a game put off gives no start", () => {
  const facts = scheduleFacts(new Map<string, unknown>([
    ["nfl-game-forward", { rows: { a: { kickoff: Date.parse(START), home: "LA", away: "SEA" } } }],
    ["nfl-exchange-close", JSON.stringify({ games: { a: { kickoff: Date.parse(START), markets: { polymarket: { id: "77" }, kalshi: { id: "KXNFLGAME-26DEC08SEALAR-SEA" } } } } })],
    ["sports-favourites-forward", { rows: { g: { start: Date.parse(START), home: "FLA", away: "BOS" } } }],
    ["feed:sports-nhl", { data: { games: [{ start: START, scheduleState: "PPD", home: { abbrev: "NYR" }, away: { abbrev: "NJD" } }, { start: START, scheduleState: "OK", home: { abbrev: "DAL" }, away: { abbrev: "COL" } }] } }],
    ["broken", "{"],
  ]));
  const games = new Set(facts.map((f) => f.game));
  for (const g of ["NFL|26DEC08SEALAR", "NFL|26DEC08SEALA", "polymarket|77", "NHL|26DEC08BOSFLA", "NHL|26DEC08COLDAL"]) assert.ok(games.has(g), g);
  assert.ok(![...games].some((g) => g.includes("NYR")));
  assert.ok(facts.every((f) => f.startsAt === START));
});

const bet = (sql: Sql, id: string, venue = "kalshi") =>
  sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, seen_at) values ($1, $2, $2, 'A vs B', 'A', 'Sports', 0.41, 0.40, 0.42, 1000, 0, $3, 'https://x', '', $4)`, [venue, id, at(72), at(-1)]);
const mark = (sql: Sql, id: string, hours: number, closes = 72) =>
  sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at, marked_at) values ('kalshi', $1, ($2::timestamptz at time zone 'UTC')::date, 0.4, 0.39, 0.41, 'Sports', $3, $2)`, [id, at(hours), at(closes)]);
const GAME = "KXNBAGAME-26DEC08LALBOS-LAL", SPREAD = "KXNBASPREAD-26DEC08LALBOS-LAL7", LONE = "KXNCAABGAME-26DEC08AAABBB-AAA", TIMED = "KXATPMATCH-26DEC081930ALCSIN-ALC";

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  // One start, stated by a bookmaker for the winner's question, serves the spread of the same game.
  await sql.query(
    `insert into outside_marks (venue, id, source, day, at, event_id, event, outcome, url, chance, bid, ask, closes_at, rev, method, source_as_of, starts_at) values ('kalshi', $1, 'the-odds-api', '2026-12-08', $2, 'e', 'A vs B', 'A', 'https://x', 0.7, 0.69, 0.71, $3, 2, 'how', '', $4)`,
    [GAME, at(-30), at(72), START],
  );
  await bet(sql, TIMED);
  for (const h of [-24, -0.5, 24]) for (const id of [GAME, SPREAD, LONE]) await mark(sql, id, h);
  await mark(sql, TIMED, 2);
  await mark(sql, "KXCPI-26DEC-T0.3", 2);
  return sql;
}

test("the start is kept by game, once, and read back after the listing is gone", async () => {
  const sql = await seeded();
  const n = await keepStarts(sql);
  assert.ok(n >= 2);
  assert.equal(await keepStarts(sql), 0, "nothing is written twice");
  await sql.query(`delete from bets`);
  await sql.query(`delete from outside_marks`);
  assert.deepEqual((await gatherStarts(sql)).filter((f) => f.source !== "nfl"), [], "only the season file's kick-offs are left");
  assert.equal(startState(bookFacts(await startBook(sql), "kalshi", SPREAD), Date.parse(at(1))), "started");
  assert.equal(startBounds(bookFacts(await startsFor(sql, "kalshi", [SPREAD]), "kalshi", SPREAD)).known, "time");
  await sql.query(`drop table game_start_facts`);
  assert.equal(await keepStarts(sql), 0, "before the migration it writes nothing and fails nothing");
  assert.equal(startBounds(bookFacts(await startsFor(sql, "kalshi", [SPREAD]), "kalshi", SPREAD)).known, "day");
});

test("the walk: any size of part gives the same whole count, and each row stands in one place", async () => {
  const sql = await seeded();
  const whole = await countPrices(sql, null, null);
  assert.equal(whole.done, true);
  const c = whole.counts!;
  assert.equal(c.all.rows, 10, "nine prices on three games and one on a timed one; the inflation bet is no game");
  for (const t of [c.all, c.alone, ...Object.values(c.byTest), ...Object.values(c.bySeries), ...Object.values(c.byWeek)]) assert.equal(t.before + t.inside + t.started + t.unknown, t.rows);
  assert.deepEqual(c.bySeries.KXNBASPREAD, { rows: 3, before: 1, inside: 1, started: 1, unknown: 0 }, "the spread's start comes from the winner's question");
  assert.deepEqual(c.bySeries.KXNCAABGAME, { rows: 3, before: 1, inside: 0, started: 1, unknown: 1 });
  assert.ok(c.alone.unknown > c.all.unknown);
  assert.deepEqual(Object.keys(c.byTest).sort(), READS.map((r) => r.name).sort());
  // Four rows a read and no time to go on: one read a call, joined by `next`.
  const parts: Array<Awaited<ReturnType<typeof countPrices>>> = [];
  let after: string | null = null;
  do {
    const p = await countPrices(sql, null, after, { rows: 4, ms: 0 });
    parts.push(p);
    after = p.next;
  } while (after && parts.length < 20);
  assert.ok(parts.length > 2 && parts.at(-1)!.done);
  const sum = (k: "before" | "inside" | "started" | "unknown" | "rows") => parts.reduce((s, p) => s + p.counts!.all[k], 0);
  assert.deepEqual({ rows: sum("rows"), before: sum("before"), inside: sum("inside"), started: sum("started"), unknown: sum("unknown") }, c.all);
  await assert.rejects(countPrices(sql, null, TIMED, { rows: 2, ms: 0 }), /one bet holds more/);
});

test("the boards' BUY rows by week, and no statement reads a result, a side or a price", async () => {
  const sql = await seeded();
  for (const [id, h] of [[GAME, -5], [SPREAD, 2]] as const) await sql.query(`insert into bet_verdicts (venue, id, kind, side, event_id, subject, closes_at, price, fee, cost, edge, reason, at) values ('kalshi', $1, 'history', 'yes', 'e', 'Sports', $2, 0.4, 0.01, 0.41, 0.03, 'r', $3)`, [id, at(72), at(h)]);
  const got = await countPrices(sql, "buys", null);
  assert.deepEqual(got.buys, { history: { "2026-12-07": { rows: 2, before: 1, inside: 0, started: 1, unknown: 0 } } });
  assert.deepEqual([weekOf(Date.parse("2026-12-07T00:00:00Z")), weekOf(Date.parse("2026-12-13T23:59:00Z")), weekOf(Date.parse("2026-12-14T00:00:00Z"))], ["2026-12-07", "2026-12-07", "2026-12-14"]);
  for (const q of [MARKS_SQL, BUYS_SQL]) assert.doesNotMatch(q, /bet_results|graded|\bhit\b|\boutcome\b|\bresult|\byes\b|\bprofit|\bside\b|\bprice\b|\bwon\b/i);
  const file = readFileSync(new URL("./prices.server.ts", import.meta.url), "utf8");
  assert.doesNotMatch(file, /bet_results|insert into|update |delete from/i);
});

test("two games on one day: a bet with the start in its ticker is never given the other game's line", () => {
  const game = (id: string, commence: string) => ({ id, sport_key: "baseball_mlb", commence, home: "Boston Red Sox", away: "New York Yankees", books: [] });
  const events = [game("late", "2026-04-05T23:05:00Z")] as unknown as Parameters<typeof matchTwoWay>[1];
  const q = (id: string) => ({ venue: "kalshi", title: "New York Yankees vs Boston Red Sox", category: "Sports", closesAt: "2026-04-08T23:00:00Z", rules: "If the Yankees win the game originally scheduled for Apr 5, 2026", outcomes: [{ label: "New York Yankees", price: 0.5 }], start: { venue: "kalshi", id } });
  const now = Date.parse("2026-04-05T14:00:00Z");
  assert.equal(matchTwoWay(q("KXMLBGAME-26APR051305NYYBOS-NYY"), events, now), null, "the first game's bet, the second game's line");
  assert.equal(matchTwoWay(q("KXMLBGAME-26APR051905NYYBOS-NYY"), events, now)?.event.id, "late");
  assert.equal(matchTwoWay({ ...q(""), start: undefined }, events, now)?.event.id, "late", "without an id it matches as before");
  assert.equal(startFits({ venue: "kalshi", id: "KXMLBGAME-26APR05NYYBOS-NYY" }, "2026-04-06T23:05:00Z"), false);
});
