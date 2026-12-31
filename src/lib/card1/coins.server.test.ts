// card1 against an in-memory Postgres with every migration: nothing while a switch is off, the row before the picture, hockey's
// counts untouched, a newer price that ends a card, the queue for results, and the judge on its own day. All made up.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { readOnce } from "../algo11/once.server.ts";
import { runCoinStep, setCoinSwitch } from "../kpm158/live.server.ts";

aliasImports();
const coins = await import("./coins.server.ts"), store = await import("../kpm157/store.server.ts");
const { cardJudges } = await import("../kpm157/judge.server.ts");
const { COIN_CARDS_ID } = await import("./ids.ts");
const MIN = 60_000, NOW = Date.parse("2027-01-12T01:10:00Z"), iso = (t: number) => new Date(t).toISOString();
const rule = (level: string) => `If the simple average of the sixty seconds of CF Benchmarks' Bitcoin Real-Time Index (BRTI) before 5 PM EST is above ${level} at 5 PM EST on Jan 12, 2027, then the market resolves to Yes.`;

async function price(sql: Sql, last: number, at: number) {
  await sql.query("insert into price_points (symbol, kind, at, price) values ('BTC-USD', 'crypto', $1, $2) on conflict do nothing", [iso(at), last]);
}
async function ready() {
  const sql = await migratedDb();
  const rows = Array.from({ length: 31 * 48 }, (_, k) => ({ at: iso(NOW - 32 * MIN - k * 30 * MIN), price: 50_600 * (1 + 0.004 * Math.sin(k * 1.7) + 0.002 * Math.cos(k * 0.61)) }));
  await sql.query("insert into price_points (symbol, kind, at, price) select 'BTC-USD', 'crypto', x.at, x.price from jsonb_to_recordset($1::jsonb) as x(at timestamptz, price float8)", [JSON.stringify(rows)]);
  for (const [id, level, bid, ask] of [["CHEAP", 50_000, 0.45, 0.47], ["LESS", 50_250, 0.46, 0.48], ["FAIR", 52_000, 0.15, 0.17]] as const) {
    await sql.query("insert into bets (venue, id, event_id, event, outcome, price, bid, ask, bid_size, ask_size, fee_rate, closes_at, seen_at) values ('kalshi', $1, 'E', 'BTC price on Jan 12, 2027 at 5pm EST?', $2, 0.5, $3, $4, 900, 900, null, '2027-01-12T22:00:00Z', $5)", [id, `$${level.toLocaleString("en-US")} or above`, bid, ask, iso(NOW - 2 * MIN)]);
    await sql.query("insert into bet_rules (venue, id, rule) values ('kalshi', $1, $2)", [id, rule(String(level - 0.01))]);
  }
  await setCoinSwitch(sql, "record", true);
  await runCoinStep(sql, [], NOW - 4 * MIN); // the older coin price, as on the site
  await price(sql, 50_600, NOW - 2 * MIN);
  return sql;
}
const on = async (sql: Sql) => { await setCoinSwitch(sql, "show", true); await store.setCardSwitch(sql, true); await coins.setCoinCards(sql, true); };
const rowsOf = async (sql: Sql) => (await sql.query("select * from bet_shown order by id")) as unknown as Array<Record<string, any>>;

test("off: nothing is written or shown, whichever switch is missing; a dry run counts", async () => {
  const sql = await ready();
  assert.deepEqual(await coins.makeCoinCards(sql, NOW), { ok: true, on: false, note: "off: nothing is written or shown" });
  await store.setCardSwitch(sql, true);
  assert.equal((await coins.makeCoinCards(sql, NOW)).on, false);
  assert.equal(await coins.coinView(sql, NOW), null);
  const view = await store.cardsView(sql, NOW);
  assert.deepEqual([view!.cards.length, view!.why.includes("Bitcoin"), "coinsSoFar" in view!], [0, false, false], "the hockey part reads as before");
  await coins.setCoinCards(sql, true);
  assert.match((await coins.makeCoinCards(sql, NOW, { dry: true })).counts!.note, /kpm158's switches is off/);
  await setCoinSwitch(sql, "show", true);
  const dry = (await coins.makeCoinCards(sql, NOW, { dry: true })).counts!;
  assert.deepEqual([dry.listed, dry.checked, dry.cards, dry.none.sameEvent, dry.coinPriceMinutes.BTC, dry.programsDiffer], [3, 3, 1, 1, 2, 0]);
  assert.equal((await rowsOf(sql)).length, 0);
});

test("on: one row, then the card; kpm158's own rows and value are not touched, and hockey's day does not count it", async () => {
  const sql = await ready();
  await on(sql);
  const before = JSON.stringify(await sql.query("select value, at from kv where key = 'kpm158-coins'")), chances = JSON.stringify(await sql.query("select * from coin_chances"));
  const run = await coins.makeCoinCards(sql, NOW);
  assert.deepEqual([run.counts!.written, run.counts!.notWritten], [1, 0]);
  const [row, ...more] = await rowsOf(sql);
  assert.equal(more.length, 0);
  assert.deepEqual([row.what, row.kind, row.unit, row.subject, row.rule, row.words.part], ["card", "coin-day", "COIN|BTC|2027-01-12T22:00:00.000Z", "Crypto", "2026-12-31-card1-coin-cards-rule", "coin-day"]);
  assert.ok(row.words.coin.from < 50_600 && row.words.note.startsWith("Check first: Bitcoin must be above $"));
  assert.equal(JSON.stringify(await sql.query("select value, at from kv where key = 'kpm158-coins'")), before);
  assert.equal(JSON.stringify(await sql.query("select * from coin_chances")), chances);
  const view = (await store.cardsView(sql, NOW))!;
  assert.deepEqual([view.cards.length, view.cards[0].state, view.coinsSoFar], [1, "PRACTICE ONLY", { cards: 1, games: 1, over: 0 }]);
  assert.deepEqual([await store.soFar(sql, NOW), (await store.shownBefore(sql, NOW)).length, (await store.shownBefore(sql, NOW, "coins")).length], [{ cards: 0, games: 0, over: 0 }, 0, 1]);
  // The ceilings are apart: 200 rows of the others leave the coins' own places free, and the other way round.
  assert.equal((await store.writeShown(sql, [{ ...(row as any), id: "Z", what: "buy", kind: "fair", sources: [], edges: [] }], NOW, 1)).left, 0);
  // Half an hour on: the same row, its first price kept.
  await price(sql, 50_650, NOW + 28 * MIN);
  await sql.query("update bets set ask = 0.48, bid = 0.46, seen_at = $1", [iso(NOW + 28 * MIN)]);
  await coins.makeCoinCards(sql, NOW + 30 * MIN);
  const again = (await rowsOf(sql)).find((r) => r.what === "card")!;
  assert.deepEqual([again.price, again.shares, again.times], [row.price, row.shares, 2]);
  const status = (await store.cardsStatus(sql, NOW + 31 * MIN)).coins as Awaited<ReturnType<typeof coins.coinCardStatus>>;
  assert.deepEqual([status.on, status.cardsNow, status.lastRun?.checked], [true, 1, 3]);
});

test("card11: a BUY shown lately on the same coin and minute marks the card for the page; an old one does not", async () => {
  const sql = await ready();
  await on(sql);
  await coins.makeCoinCards(sql, NOW);
  assert.equal((await coins.coinView(sql, NOW))!.cards[0].boardBuy, undefined);
  const [row] = await rowsOf(sql), buy = { ...(row as any), what: "buy", kind: "fair", sources: [], edges: [] };
  await store.writeShown(sql, [buy], NOW - 80 * MIN, 9);
  await coins.makeCoinCards(sql, NOW);
  assert.equal((await coins.coinView(sql, NOW))!.cards[0].boardBuy, undefined);
  await store.writeShown(sql, [buy], NOW - 5 * MIN, 9);
  await coins.makeCoinCards(sql, NOW);
  assert.equal((await coins.coinView(sql, NOW))!.cards[0].boardBuy, true);
});

test("a newer price of the coin past the line, or of the bet above the limit, turns the card to PASS before the next run", async () => {
  const sql = await ready();
  await on(sql);
  await coins.makeCoinCards(sql, NOW);
  assert.equal((await coins.coinView(sql, NOW + 5 * MIN))!.cards.length, 1);
  await price(sql, 49_900, NOW + 6 * MIN);
  const v = (await coins.coinView(sql, NOW + 7 * MIN))!;
  assert.deepEqual([v.cards.length, v.past[0].state, v.past[0].stateWhy], [0, "PASS", "Bitcoin has moved too far since we looked."]);
  const old = (await coins.coinView(sql, NOW + 80 * MIN))!;
  assert.deepEqual([old.cards.length, old.why], [0, "Our last look at the Bitcoin and Ether bets is too old to use."]);
});

test("an old coin price beside a fresh bet price makes no card, and the empty list says so", async () => {
  const sql = await ready();
  await on(sql);
  await sql.query("delete from price_points where at > $1", [iso(NOW - 20 * MIN)]);
  const run = await coins.makeCoinCards(sql, NOW);
  assert.deepEqual([run.counts!.cards, run.counts!.none.chance], [0, 3]);
  assert.equal((await coins.coinView(sql, NOW))!.why, "We checked 3 Bitcoin and Ether bets just now. For all of them our prices were too old.");
});

test("card3: a bet read by the gap check's empty places gets its card, and a newer price there above the limit ends it", async () => {
  const sql = await ready(), { COIN_QUOTES_KEY } = await import("../card3/places.server.ts");
  await on(sql);
  await sql.query("update bets set seen_at = $1", [iso(NOW - 180 * MIN)]);
  assert.deepEqual((await coins.makeCoinCards(sql, NOW, { dry: true })).counts!.none, { oldPrice: 3 }, "the lists read it three hours ago: no card");
  const keep = (at: number, bid: number, ask: number, bidSize: number | null = 900) => sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value", [COIN_QUOTES_KEY, JSON.stringify({ v: 1, at: iso(at), wanted: {}, asked: {}, quotes: { "kalshi|CHEAP": { at: iso(at), price: (bid + ask) / 2, bid, ask, bidSize, askSize: bidSize } } })]);
  await keep(NOW - MIN, 0.45, 0.47, null);
  assert.equal((await coins.makeCoinCards(sql, NOW, { dry: true })).counts!.none.thin, 1, "with no known size there is still no card");
  await keep(NOW - MIN, 0.45, 0.47);
  const run = await coins.makeCoinCards(sql, NOW);
  assert.deepEqual([run.counts!.cards, run.counts!.none], [1, { oldPrice: 2 }]);
  assert.equal((await coins.coinView(sql, NOW + 2 * MIN))!.cards.length, 1);
  await keep(NOW + 4 * MIN, 0.6, 0.62);
  assert.equal((await coins.coinView(sql, NOW + 5 * MIN))!.past[0].stateWhy, "The price is now too high.");
});

test("a card that is over waits for its day: no result is told, and it stands in the queue for one", async () => {
  const sql = await ready();
  await on(sql);
  await coins.makeCoinCards(sql, NOW);
  const [row] = await rowsOf(sql), after = Date.parse("2027-01-13T01:10:00Z");
  await sql.query("insert into bet_results (venue, id, yes, checked_at) values ('kalshi', $1, true, '2027-01-12T23:00:00Z')", [row.id]);
  await coins.makeCoinCards(sql, after);
  const v = (await coins.coinView(sql, after))!;
  assert.deepEqual([v.past[0].state, v.past[0].stateWhy], ["DONE", "Over. On January 8, 2028 we will show how these cards did."]);
  const { waitingSql } = await import("../bets-health.server.ts");
  assert.ok(waitingSql().includes("from bet_shown where what = 'card'") && !waitingSql(true, false).includes("bet_shown"));
});

test("the judge: counts only until 2028-01-08, then each part once; hockey's parts never see a coin card, and its clearing keeps them", async () => {
  const sql = await ready();
  await on(sql);
  await coins.makeCoinCards(sql, NOW);
  const [row] = await rowsOf(sql);
  await sql.query("insert into bet_results (venue, id, yes, checked_at) values ('kalshi', $1, true, '2027-01-12T23:00:00Z')", [row.id]);
  const july = await readOnce(sql, cardJudges(sql, 0), Date.parse("2027-07-01T12:00:00Z")), mine = (xs: typeof july) => xs.filter((e) => e.registerId === COIN_CARDS_ID);
  assert.deepEqual(mine(july).map((e) => [e.part, e.look, e.counts.units]), [["coin-day", null, 1], ["coin-long-shot", null, 0]]);
  assert.ok(july.filter((e) => e.registerId !== COIN_CARDS_ID).every((e) => e.counts.units === 0));
  await store.makeCards(sql, Date.parse("2027-10-15T01:10:00Z"));
  assert.equal((await rowsOf(sql)).length, 1, "still there after the others are cleared");
  const due = mine(await readOnce(sql, cardJudges(sql, 0), Date.parse("2028-01-08T12:00:00Z")));
  assert.deepEqual(due.map((e) => e.look?.cell.own?.verdict), ["TOO FEW TO TELL", "TOO FEW TO TELL"]);
  await coins.makeCoinCards(sql, Date.parse("2028-04-10T01:10:00Z"));
  assert.equal((await rowsOf(sql)).length, 0, "cleared 90 days after its day");
});
