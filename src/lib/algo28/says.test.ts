// algo28: the exchanges' other times beside known starts, a bound that is only a bound, price ages, and BUYs made after a start.
import "../../../scripts/no-real-fetch.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { addStart, emptyBook, startBounds, bookFacts } from "../game-start.ts";
import { asTerms, kalshiTerms, polymarketTerms } from "../bet-terms.ts";

aliasImports();
const { agesOf, bounds, boundsOf, BUY_AGES_SQL, countStarts, gaps, PICK_AGES_SQL, sinceWord, single } = await import("./says.server.ts");
const { keepSays } = await import("../game-start.server.ts");
const { countPrices } = await import("../algo27/prices.server.ts");

const START = Date.parse("2026-12-09T00:30:00Z"); // 7:30 PM on 8 December in New York
const MIN = 60_000;
const pair = (i: number) => `AA${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}ZZ`;
/** `n` games with known starts, each due 150 minutes after it plus what `extra` adds. */
function world(n: number, extra: (i: number) => number) {
  const book = emptyBook();
  const says = Array.from({ length: n }, (_, i) => {
    const game = `NBA|26DEC08${pair(i)}`;
    addStart(book, game, START);
    return { game, series: "KXNBAGAME", field: "due", at: START + (150 + extra(i)) * MIN };
  });
  return { book, says };
}
const lone = { game: "NBA|26DEC08LALBOS", series: "KXNBAGAME", field: "due", at: START + 200 * MIN };

test("an expected result time bounds a start only with 100 games and under 30 minutes between the gaps", () => {
  const good = world(100, (i) => i % 30);
  assert.deepEqual(gaps(good.says, good.book).due.KXNBAGAME, { games: 100, shortestMin: 150, middleMin: 163, longestMin: 179 });
  const b = boundsOf([...good.says, lone], good.book);
  assert.deepEqual([...b], [["KXNBAGAME~NBA|26DEC08LALBOS", START + 50 * MIN]], "due less the shortest gap, and only for the game whose start is not known");
  assert.equal(startBounds(bookFacts(good.book, "kalshi", "KXNBAGAME-26DEC08LALBOS-LAL")).known, "day", "the bound never becomes a start");
  const few = world(99, () => 0), wide = world(100, (i) => (i === 7 ? 30 : 0));
  assert.equal(boundsOf([...few.says, lone], few.book).size, 0);
  assert.equal(boundsOf([...wide.says, lone], wide.book).size, 0, "one game out of line ends it");
  assert.equal(bounds({ games: 100, shortestMin: 0, middleMin: 0, longestMin: 30 }), false);
});

test("a game given two expected times is left out; the same time twice is one", () => {
  assert.equal(single([lone, { ...lone }]).length, 1);
  assert.equal(single([lone, { ...lone, at: lone.at + MIN }, lone]).length, 0);
});

test("the other times are kept with a listing's terms and are no start of it", () => {
  const k = kalshiTerms({ rules_primary: "If A wins, then the market resolves to Yes.", occurrence_datetime: "2026-12-09T00:30:00Z", expected_expiration_time: "2026-12-09T03:30:00Z" });
  assert.deepEqual([k?.occ, k?.due, k?.starts], ["2026-12-09T00:30:00.000Z", "2026-12-09T03:30:00.000Z", undefined]);
  const p = polymarketTerms({ description: "This market will resolve to A if A wins.", gameStartTime: "2026-12-09 00:30:00+00" });
  assert.deepEqual([p?.game, p?.starts], ["2026-12-09T00:30:00.000Z", undefined]);
  assert.equal(polymarketTerms({ description: "This market will resolve to A if A wins." })?.game, undefined);
  assert.ok(asTerms(JSON.stringify(k)));
});

test("price ages: middle, nine in ten, oldest, and how many over a line", () => {
  assert.deepEqual(agesOf([1, 2, 3, 4, 5, 6, 7, 8, 9, 61]), { rows: 10, middleMin: 5, nineInTenMin: 9, oldestMin: 61, over10: 1, over30: 1, over60: 1 });
  assert.equal(agesOf([NaN]).middleMin, null);
  assert.deepEqual([0, 1, 2.5, 3, 5, 6, 12].map((h) => sinceWord(0, h * 60 * MIN)), ["under 1 hour", "1 to 2 hours", "2 to 3 hours", "3 to 4 hours", "4 to 6 hours", "6 to 12 hours", "12 hours or more"]);
  assert.match(sinceWord(null, 0), /not known to the minute/);
});

test("the route: sources, other times and ages; BUYs after a start by league, in parts", async () => {
  const sql = await migratedDb();
  const GAME = "KXNBAGAME-26DEC08LALBOS-LAL", TD = "KXNFLTD-26DEC08SEALAR-X", OPEN = "KXNCAAWBGAME-26DEC08AAABBB-AAA";
  await sql.query(`insert into game_start_facts (game, source, starts_at) values ('NBA|26DEC08LALBOS', 'rules', $1), ('KXNFLTD|26DEC08SEALAR', 'nfl', $1)`, [new Date(START).toISOString()]);
  await sql.query(`insert into bet_rules (venue, id, rule, terms) values ('kalshi', $1, 'r', $2::jsonb), ('polymarket', '77', 'r', '{"v":1,"game":"2026-12-09T00:30:00Z","due":"2026-12-09T03:00:00Z"}'::jsonb), ('kalshi', 'KXCPI-26DEC-T0.3', 'r', '{"v":1,"due":"2026-12-09T03:00:00Z"}'::jsonb)`, [GAME, JSON.stringify({ v: 1, due: "2026-12-09T03:00:00Z", occ: "2026-12-09T00:30:00Z" })]);
  assert.equal(await keepSays(sql), 3, "the game's two times and Polymarket's one; no inflation bet");
  assert.equal(await keepSays(sql), 0);
  const buy = (id: string, minutes: number, age: number | null, other: number | null) => {
    const at = START + minutes * MIN;
    const back = (m: number | null) => (m == null ? null : new Date(at - m * MIN).toISOString());
    return sql.query(`insert into bet_verdicts (venue, id, kind, side, event_id, subject, closes_at, price, fee, cost, edge, reason, at, quote_at, other_quote_at) values ('kalshi', $1, 'cross', 'yes', 'e', 'Sports', $2, 0.4, 0.01, 0.41, 0.05, 'r', $3, $4, $5)`, [id, new Date(START + 72 * 60 * MIN).toISOString(), new Date(at).toISOString(), back(age), back(other)]);
  };
  await buy(GAME, 90, 2, 12);
  await buy(TD, -200, 5, null);
  await buy(`${TD}2`, 30, null, null);
  await buy(OPEN, 20, null, null);
  await buy(`${OPEN}B`, 60 * 30, null, null);
  const got = await countStarts(sql, null, null);
  assert.ok(got.what === "sources");
  const g = got as Extract<typeof got, { beside: unknown }>;
  assert.deepEqual(g.beside.due.KXNBAGAME, { games: 1, shortestMin: 150, middleMin: 150, longestMin: 150 });
  assert.equal(g.beside.occurrence.KXNBAGAME.longestMin, 0);
  assert.deepEqual(g.bound, { series: [], games: 0 });
  assert.deepEqual([g.priceAges.boardBuys.cross.firstPrice.rows, g.priceAges.boardBuys.cross.apart.oldestMin], [2, 10]);
  const late = await countStarts(sql, "late", null);
  const l = (late as Extract<typeof late, { leagues: unknown }>).leagues;
  assert.deepEqual(l, { NBA: { rows: 1, since: { "1 to 2 hours": 1 } }, NFL: { rows: 1, since: { "under 1 hour": 1 } }, NCAAWB: { rows: 1, since: { "the day is over, start not known to the minute": 1 } } });
  let after: string | null = null, rows = 0, calls = 0;
  do {
    const p = (await countStarts(sql, "late", after, { rows: 2, ms: 0 })) as Extract<typeof late, { leagues: unknown }>;
    rows += Object.values(p.leagues).reduce((s, x) => s + x.rows, 0);
    after = p.next;
    calls += 1;
  } while (after && calls < 20);
  assert.equal(rows, 3);
  assert.equal((await countPrices(sql, null, null)).counts!.afterBound, 0);
});

test("no statement of this round reads a result, a side, a price or a profit, and the count writes nothing", () => {
  for (const q of [BUY_AGES_SQL, PICK_AGES_SQL]) assert.doesNotMatch(q, /bet_results|graded|\bhit\b|\boutcome\b|\bresult|\byes\b|\bprofit|\bside\b|\bprice\b|\bwon\b/i);
  assert.doesNotMatch(readFileSync(new URL("./says.server.ts", import.meta.url), "utf8"), /bet_results|insert into|update |delete from/i);
  assert.doesNotMatch(readFileSync(new URL("./lists.server.ts", import.meta.url), "utf8"), /bet_results|\bfetch\(|politeFetch|\bclosing\b/i);
});
