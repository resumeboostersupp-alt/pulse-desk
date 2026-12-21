// bets11 part b (needs its two register entries first): the mark-fill study's floored re-read and the exchanges' closing
// line for the NFL figures. Made-up quotes and an in-memory Postgres; no network.
//   node --experimental-strip-types --test src/lib/bets11-b.server.test.ts
// Dates are relative to the test's own clock, so the file passes under scripts/clock-ahead.mjs too.
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";

aliasImports();

// ---------------------------------------------------------------- item 3: the exchanges' own closing line

const HOUR = 3600_000;
const game = (id: string, kickoff: number, week = 16) => ({ id, season: 2026, week, kickoff, played: false, home: { team: "BUF" } });

test("item 3: market ids are learnt only before kickoff; the close is the newest quote at or before kickoff within three hours, as the home chance", async () => {
  const x = await import("./nfl-exchange-close.ts");
  const now = Date.now();
  const store: import("./nfl-exchange-close.ts").ExchangeCloseStore = { games: {} };
  const ko = now + 2 * HOUR;
  assert.equal(x.learnMarkets(store, [game("G1", ko)], { G1: { kalshi: { id: "KXNFLGAME-X-NE", side: "NE" }, polymarket: { id: "77", side: "BUF" } } }, now), 1);
  assert.deepEqual(store.games.G1.markets, { kalshi: { id: "KXNFLGAME-X-NE", side: "NE" }, polymarket: { id: "77", side: "BUF" } });
  // After kickoff the ids are never changed.
  assert.equal(x.learnMarkets(store, [game("G1", ko)], { G1: { kalshi: { id: "OTHER", side: "BUF" } } }, ko + 1), 0);
  assert.equal(store.games.G1.markets.kalshi?.id, "KXNFLGAME-X-NE");
  const quotes = [
    { venue: "kalshi", id: "KXNFLGAME-X-NE", at: ko - 4 * HOUR, price: 0.5 }, // too old
    { venue: "kalshi", id: "KXNFLGAME-X-NE", at: ko - 20 * 60_000, price: 0.4 }, // the close: NE 40%, so BUF 60%
    { venue: "kalshi", id: "KXNFLGAME-X-NE", at: ko + 30 * 60_000, price: 0.1 }, // after kickoff: never the close
    { venue: "polymarket", id: "77", at: ko - 2 * HOUR, price: 0.55 },
    { venue: "polymarket", id: "77", at: ko - HOUR, price: null },
  ];
  x.applyCloses(store, quotes, ko + 40 * 60_000);
  assert.ok(Math.abs((store.games.G1.close.kalshi?.home ?? 0) - 0.6) < 1e-12);
  assert.equal(store.games.G1.close.kalshi?.at, ko - 20 * 60_000);
  assert.equal(store.games.G1.close.polymarket?.home, 0.55);
  assert.notEqual(store.games.G1.frozen, true);
  x.applyCloses(store, [], ko + 3 * HOUR);
  assert.equal(store.games.G1.frozen, true);
  // Frozen: a later quote changes nothing.
  assert.equal(x.applyCloses(store, [{ venue: "polymarket", id: "77", at: ko - 1, price: 0.9 }], ko + 4 * HOUR), 0);
  assert.equal(store.games.G1.close.polymarket?.home, 0.55);
});

test("item 3: the summary signs the exchange's move from its written price to its close toward the figure's lean, t with the G/(G-1) correction", async () => {
  const x = await import("./nfl-exchange-close.ts");
  const ko = Date.now() - 5 * HOUR;
  const store: import("./nfl-exchange-close.ts").ExchangeCloseStore = { games: {} };
  const rows: import("./nfl-exchange-close.ts").ExchangeClvRow[] = [];
  const moves = [0.02, 0.01, -0.005, 0.03];
  moves.forEach((mv, i) => {
    const id = `G${i}`;
    store.games[id] = { id, season: 2026, week: 14 + (i % 2), kickoff: ko, home: "BUF", markets: { kalshi: { id: `K${i}`, side: "BUF" } }, close: { kalshi: { home: 0.5 + mv, at: ko - 10 * 60_000 } }, frozen: true };
    rows.push({ id, season: 2026, week: 14 + (i % 2), written: 0.5, figure: 0.55 }); // every row leans home
  });
  rows.push({ id: "G9", season: 2026, week: 16, written: 0.5, figure: 0.6 }); // no close yet
  rows.push({ id: "G0", season: 2026, week: 14, written: 0.5, figure: 0.505 }); // does not lean (duplicate id is fine for the join)
  const s = x.exchangeClvSummary("model", "kalshi", rows, store);
  assert.equal(s.joined, 5);
  assert.equal(s.leaned, 4);
  assert.equal(s.waiting, 1);
  assert.deepEqual([s.toward, s.against, s.unmoved], [3, 1, 0]);
  assert.ok(Math.abs((s.mean ?? 0) - 0.01375) < 1e-12);
  assert.equal(s.closeAgeMin, 10);
  // CR1 by hand: weeks 14 {0.02, -0.005}, 15 {0.01, 0.03}; deviations from 0.01375.
  const d14 = 0.02 - 0.01375 + (-0.005 - 0.01375);
  const d15 = 0.01 - 0.01375 + (0.03 - 0.01375);
  const se = Math.sqrt(2 * (d14 * d14 + d15 * d15)) / 4;
  assert.ok(Math.abs((s.t ?? 0) - 0.01375 / se) < 1e-9);
  assert.equal(x.exchangeClvSummary("model", "polymarket", rows, store).joined, 0);
  const p = x.exchangeClvPlacebo(rows, store, "kalshi", 20);
  assert.ok(p >= 0 && p <= 1);
});

test("item 3: the collector copies each kicked-off game's close from bet_snaps into kv before the snaps age out", async () => {
  const sql = await migratedDb();
  const { captureExchangeCloses } = await import("./nfl-data.server.ts");
  const x = await import("./nfl-exchange-close.ts");
  const now = Date.now();
  const ko = now + HOUR;
  const core = { matchups: [{ ...game("G1", ko), away: { team: "NE" } }] } as unknown as import("./nfl-data.ts").NflCore;
  const prices = { G1: { kalshi: { id: "KXNFLGAME-26X-BUF", home: 0.6, price: 0.6, side: "BUF", bid: null, ask: null, changeDay: null, homeChangeDay: null, seenAt: null, url: "" }, polymarket: null } };
  assert.match(await captureExchangeCloses(core, prices, now, { sql: sql as never }), /exchange closes 0 of 1 games/);
  await sql.query(`insert into bet_snaps (venue, id, at, price, bid, ask, src) values ('kalshi', 'KXNFLGAME-26X-BUF', $1, 0.63, 0.62, 0.64, 'hot'), ('kalshi', 'KXNFLGAME-26X-BUF', $2, 0.9, 0.89, 0.91, 'hot')`, [new Date(ko - 15 * 60_000).toISOString(), new Date(ko + 15 * 60_000).toISOString()]);
  assert.match(await captureExchangeCloses(core, prices, ko + 30 * 60_000, { sql: sql as never }), /exchange closes 1 of 1 games/);
  const [row] = await sql.query<{ value: unknown }>(`select value from kv where key = $1`, [x.EXCHANGE_CLOSE_KEY]);
  const kept = (typeof row.value === "string" ? JSON.parse(row.value) : row.value) as import("./nfl-exchange-close.ts").ExchangeCloseStore;
  assert.equal(kept.games.G1.close.kalshi?.home, 0.63);
  // Nothing changed: no write, empty note.
  assert.equal(await captureExchangeCloses(core, prices, ko + 31 * 60_000, { sql: sql as never }), "");
});

test("item 2: the floored re-read keeps learn7's cells and trigger, and a one-way cell no longer clears on count rules alone", async () => {
  const { markFillFloorRead, MARK_FILL_FLOOR } = await import("./bets11-mark-fill.ts");
  const { markFillStudy } = await import("./bets-mark-fill.ts");
  const MIN = 60_000;
  const T0 = Date.now() - 10 * 86400_000;
  const ticks: import("./bets-strategy.ts").Tick[] = [];
  const trades: import("./bets-strategy.ts").TapeTrade[] = [];
  const results = new Map<string, boolean>();
  // 20 Polymarket markets quoted 0.90/0.96 (mark 0.93); each tape sells yes through the bid: a yes bid at 0.93 fills.
  // Four fills a market over four ticks; every market settles yes, so every fill wins.
  for (let m = 0; m < 20; m++) {
    const id = `p${m}`;
    for (let k = 0; k < 4; k++) {
      const at = T0 + (m * 10 + k) * 40 * MIN;
      ticks.push({ venue: "polymarket", id, at, bid: 0.9, ask: 0.96 });
      trades.push({ venue: "polymarket", id, tradeId: `${id}-${k}`, at: at + MIN, yesPrice: 0.92, size: 1, takerSide: "no" });
    }
    results.set(`polymarket|${id}`, true);
  }
  const learn7 = markFillStudy(ticks, trades, results);
  const old = learn7.cells.find((c) => c.venue === "polymarket" && c.band === "90-98¢");
  assert.ok(old?.clears, "learn7's trigger fires on count rules alone");
  const r = markFillFloorRead(ticks, trades, results);
  const cell = r.cells.find((c) => c.venue === "polymarket" && c.band === "90-98¢")!;
  assert.equal(cell.fills, 80);
  assert.equal(cell.markets, 20);
  assert.equal(cell.all.oneWay, "won");
  assert.equal(cell.all.mean, old!.all.mean);
  assert.equal(cell.learn7Se, old!.all.se);
  assert.ok((cell.all.t ?? 99) < MARK_FILL_FLOOR.t);
  assert.equal(cell.clears, false);
  assert.match(cell.words, /^Every market settled one way \(every fill won, 20 markets\)/);
  assert.equal(r.verdict.met, false);
  assert.deepEqual(r.oneWay, ["polymarket 90-98¢"]);
  // learn7's own study is unchanged by this read (its trigger still says what it said).
  assert.equal(markFillStudy(ticks, trades, results).trigger.met, learn7.trigger.met);
});
