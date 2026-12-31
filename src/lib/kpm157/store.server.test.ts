// kpm157, kpm159 against an in-memory Postgres with every migration: nothing while the switch is off, rows before the picture, a
// first showing that is never changed, the ceilings, the first later price, the judges and kpm151's reader. All made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import type { KeptLines } from "../algo29/show.ts";
import { readOnce } from "../algo11/once.server.ts";
import { BEST_TOP_N } from "../best-bets-record.ts";
import type { Kind } from "../kpm151/row.ts";

aliasImports();
const store = await import("./store.server.ts");
const { cardJudges, cellOf, endOf, mapRow, practiceCurve, rowsForMap } = await import("./judge.server.ts");
type Row = import("./judge.server.ts").Row;
const { LEANS_FROM, leanRows } = await import("./shown.ts");
const { BUYS_ID, CARDS_ID, heldUntil } = await import("./kinds.ts");
const { otherQuestion, plainQuestion } = await import("./questions.ts");

const NOW = Date.now(), MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const ago = (min: number, now = NOW) => new Date(now - min * 60_000).toISOString();
const kv = (sql: Sql, key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
const starts = new Date(NOW + 60 * 60_000).toISOString(), day = new Date(starts).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const [yy, mm, dd] = [day.slice(2, 4), MONTHS[Number(day.slice(5, 7)) - 1], day.slice(8, 10)];

async function seeded(): Promise<Sql> {
  const sql = await migratedDb(), id = `KXNHLSPREAD-${yy}${mm}${dd}BOSFLA-FLA1`;
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, settles, bid_size, ask_size, exclusive, seen_at)
    values ('kalshi', $1, 'E1', 'Boston at Florida: Spread', 'Florida wins by over 1.5 goals', 'Sports', 0.4, 0.39, 0.4, 5000, 5000, $2, '', '', null, '', 900, 900, false, $3)`, [id, new Date(NOW + 20 * 86400_000).toISOString(), ago(5)]);
  const g = { league: "NHL" as const, day, home: "FLA", away: "BOS", startsAt: starts };
  await kv(sql, "algo29-switch", { record: true, show: true });
  await kv(sql, "algo29-lines", { at: ago(2), games: [{ g, pre: true, home: null, away: null, homeName: "Panthers", awayName: "Bruins", clock: "", scoreAt: null, why: null, passed: ["spread"] }], lines: { [`kalshi|${id}`]: [0, "spread", 0.6] } } satisfies KeptLines);
  return sql;
}

test("off: nothing is written and nothing is shown, but a dry run counts", async () => {
  const sql = await seeded();
  assert.deepEqual([(await store.makeCards(sql, NOW)).counts, await store.cardsView(sql, NOW)], [undefined, null]);
  const dry = await store.makeCards(sql, NOW, { dry: true });
  assert.deepEqual([dry.counts?.checked, dry.counts?.cards, dry.counts?.programsDiffer], [{ "nhl-spread-before": 1 }, { "nhl-spread-before": 1 }, 0]);
  assert.equal(((await sql.query(`select 1 from bet_shown`)) as unknown[]).length, 0);
});

test("on: the row first, then the card; its first showing stays, the price can only turn it to PASS, and the later price is kept once", async () => {
  const sql = await seeded();
  assert.equal((await store.setCardSwitch(sql, true)).ok, true);
  const run = await store.makeCards(sql, NOW);
  assert.deepEqual([run.counts?.written, run.counts?.notWritten], [{ card: 1 }, 0]);
  const view = (await store.cardsView(sql, NOW))!;
  assert.deepEqual([view.cards.length, view.cards[0].state, view.cards[0].what, view.cards[0].limit], [1, "PRACTICE ONLY", "Will the Panthers beat the Bruins by 2 goals or more?", 0.48]);
  const read = async () => ((await sql.query(`select price, limit_price, shares, cost, times, got_price, words from bet_shown`)) as Array<Record<string, any>>)[0];
  const first = await read();
  assert.deepEqual([first.price, first.limit_price, first.times, first.got_price, first.words.state], [0.4, 0.48, 1, null, "PRACTICE ONLY"]);
  // Ten minutes on, a dearer price: the same row, the first price and amount kept, the later price beside it.
  const t = NOW + 10 * 60_000;
  await sql.query(`insert into bet_snaps (venue, id, at, price, bid, ask, src) select 'kalshi', id, $1::timestamptz, 0.45, 0.44, 0.45, 'hot' from bets`, [ago(1, t)]);
  await store.makeCards(sql, t);
  const second = await read();
  assert.deepEqual([second.price, second.shares, second.cost, second.times, second.got_price], [0.4, first.shares, first.cost, 2, 0.45]);
  const status = await store.cardsStatus(sql, t);
  assert.equal(status.kinds.filter((k) => !k.mayHaveACard && k.cards > 0).length, 0);
  assert.ok(status.kinds.some((k) => k.kind === "Weather" && typeof k.whyNot === "string"));
});

test("the day's ceiling: what does not fit is not written, is counted, and is not shown", async () => {
  const sql = await seeded();
  await store.setCardSwitch(sql, true);
  await sql.query(`insert into bet_shown (what, venue, id, side, kind, rule, day, first_at, last_at, unit, price, fee) select 'buy', 'kalshi', 'X' || n, 'yes', 'fair', '', ($1::timestamptz at time zone 'America/New_York')::date, $1::timestamptz, $1::timestamptz, 'u' || n, 0.5, 0.02 from generate_series(1, 200) n`, [new Date(NOW).toISOString()]);
  const run = await store.makeCards(sql, NOW);
  assert.deepEqual([run.counts?.notWritten, (await store.cardsView(sql, NOW))?.cards.length], [1, 0]);
  assert.equal(run.counts?.none["nhl-spread-before"].recordFull, 1);
});

test("the leans start where Best bets' own record ends, and what others hold longer is marked", () => {
  assert.equal(LEANS_FROM, BEST_TOP_N);
  const b = (i: number) => ({ rank: i, eventKey: `e${i}`, name: `n${i}`, leg: { venue: "kalshi", id: `i${i}`, side: "yes", url: "", price: 0.5, fee: 0.02, cost: 0.52, size: 10, quoteAt: null }, second: null, closesAt: null, lead: "", reason: { type: "outside-view", sentence: "", label: "" }, tested: { testId: null, badge: "Untested" } });
  assert.deepEqual(leanRows(Array.from({ length: 23 }, (_, i) => b(i + 1)) as never, () => null, BUYS_ID).map((r) => r.id), ["i21", "i22", "i23"]);
  assert.deepEqual([{ id: "KXNFLGAME-1", subject: "Sports" }, { id: "KXHIGHNY-1", subject: "Weather" }, { id: "KXNHLGAME-1", subject: "Sports" }].map((x) => heldUntil({ venue: "kalshi", event: "", ...x })), ["2028-02-20", "2027-12-31", "2027-06-30"]);
  assert.equal(plainQuestion({ kind: "spread", side: "away", line: -1.5 }, "Bears", "Foxes"), "Will the Foxes win, or lose by no more than 1 goal?");
  assert.equal(plainQuestion({ kind: "total", side: "over", line: 6.5 }, "Bears", "Foxes"), "Will the Foxes and the Bears score 7 goals or more in all?");
  assert.equal(otherQuestion({ kind: "total", side: "over", line: 6.5 }, "Bears", "Foxes"), "Will the Foxes and the Bears score 6 goals or fewer in all?");
  assert.equal(otherQuestion({ kind: "spread", side: "home", line: 1.5 }, "Bears", "Foxes"), "Will the Foxes win, or lose by no more than 1 goal?");
});

const row = (i: number, won: boolean, o: Partial<Row> = {}): Row => ({ what: "card", venue: "kalshi", id: `c${i}`, side: "yes", kind: "nhl-spread-before", part: "spread-before", unit: `g${i}`, unit_day: `2027-0${1 + (i % 4)}-${String(1 + (i % 25)).padStart(2, "0")}`, subject: "Sports", held_until: "2027-06-30", first_at: "2027-01-10T20:00:00.000Z", ends_at: null, closes_at: "2027-01-11T02:00:00.000Z", start_state: "over an hour before", price: 0.5, fee: 0.02, fee_rate: null, price_at: "2027-01-10T19:50:00.000Z", chance: 0.6, limit_price: 0.55, shares: 2, cost: 1.04, got_price: 0.51, got_at: null, edges: [], yes: won, has: true, other_yes: null, other_has: false, ...o });

test("the judge's sums: one game one case, too few, a pass, the later price, the curve and its worst fall", () => {
  const wins = Array.from({ length: 200 }, (_, i) => row(i, i % 10 < 7));
  assert.deepEqual(cellOf(wins, true).own, { verdict: "PASSES" });
  assert.deepEqual(cellOf(wins.slice(0, 90), true).own, { verdict: "TOO FEW TO TELL" });
  assert.deepEqual(cellOf(wins.map((r, i) => ({ ...r, yes: i % 2 === 0 })), true).own, { verdict: "DID NOT PASS" });
  assert.deepEqual(cellOf(wins.map((r) => ({ ...r, got_price: 0.6 })), true).own, { verdict: "DID NOT PASS" }, "nobody could buy later at or under the limit");
  assert.equal(cellOf([row(1, true), row(2, true, { unit: "g1" })], false).rows, 1);
  const c = practiceCurve([row(1, false), row(2, false), row(3, true)]);
  assert.deepEqual([c.end, c.worstFall], [98.88, 2.08]);
  assert.equal(endOf(row(1, true, { kind: "cross", edges: [] })), "no second leg");
  const pair = row(1, true, { kind: "cross", edges: [{ kind: "cross", cost: 0.52, other: { venue: "polymarket", id: "p", side: "no", cost: 0.4 } }], other_has: true, other_yes: true });
  assert.deepEqual(endOf(pair), { paid: 1, cost: 0.92, got: null });
});

test("counts only until the day; then each part is read once and kept", async () => {
  const sql = await migratedDb();
  await sql.query(`insert into bet_shown (what, venue, id, side, kind, rule, day, first_at, last_at, unit, unit_day, held_until, closes_at, price, fee, words) values ('card', 'kalshi', 'A', 'yes', 'nhl-spread-before', '', '2027-01-10', '2027-01-10T20:00Z', '2027-01-10T20:00Z', 'g', '2027-01-10', '2027-06-30', '2027-01-11T02:00Z', 0.5, 0.02, '{"part":"spread-before"}'),
    ('buy', 'kalshi', 'B', 'yes', 'fair', '', '2027-01-10', '2027-01-10T20:00Z', '2027-01-10T20:00Z', 'q', '2027-01-10', '2027-06-30', '2027-01-11T02:00Z', 0.5, 0.02, '{}'), ('buy', 'kalshi', 'W', 'yes', 'fair', '', '2027-01-10', '2027-01-10T20:00Z', '2027-01-10T20:00Z', 'w', '2027-01-10', '2027-12-31', '2027-01-11T02:00Z', 0.5, 0.02, '{}')`);
  await sql.query(`insert into bet_results (venue, id, yes, checked_at) values ('kalshi', 'A', true, '2027-01-11'), ('kalshi', 'B', true, '2027-01-11'), ('kalshi', 'W', true, '2027-01-11')`);
  // The two entries of this file; the coin cards' own parts are judged later (card1/coins.server.test.ts).
  const ours = () => cardJudges(sql, 0).filter((e) => e.id === CARDS_ID || e.id === BUYS_ID);
  const early = await readOnce(sql, ours(), Date.parse("2027-06-30T23:00:00Z"));
  assert.ok(early.every((e) => e.look === null) && early.length === 8);
  assert.deepEqual(early.filter((e) => e.part === "fair" || e.part === "spread-before").map((e) => e.counts.units), [1, 1], "weather, held longer, is not in the count");
  const due = await readOnce(sql, ours(), Date.parse("2027-07-01T12:00:00Z"));
  assert.ok(due.every((e) => e.look?.cell.own?.verdict === "TOO FEW TO TELL"), JSON.stringify(due.map((e) => e.counts.note)));
  assert.deepEqual([...new Set(due.map((e) => e.registerId))], [CARDS_ID, BUYS_ID]);
  assert.deepEqual(await rowsForMap(sql, "2027-06-30", new Set<Kind>(["fair"])), [], "not before the day");
  assert.deepEqual(await rowsForMap(sql, "2027-07-01", new Set<Kind>()), [], "not before the kind's judge has spoken");
  const rows = await rowsForMap(sql, "2027-07-01", new Set<Kind>(["fair"]));
  assert.deepEqual(rows.map((r) => [r.kind, r.unit, r.paid, r.costWritten]), [["fair", "q", 1, 0.52]]);
  assert.equal(mapRow(row(1, true)), null, "a card is no kind of the map");
});
