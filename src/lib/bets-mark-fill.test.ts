// learn7: the bets mark-fill study (register 2026-12-21-learn7-bets-mark-fill-study). Pure parts on made-up quotes and
// tapes, and the read against an in-memory Postgres with every migration.
//   node --experimental-strip-types --test src/lib/bets-mark-fill.test.ts
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { MARK_FILL, MARK_FILL_ID, markFills, markFillStudy, markQuotes, markResult } from "./bets-mark-fill.ts";
import type { TapeTrade, Tick } from "./bets-strategy.ts";
import { closeAfter } from "./test-pglite.ts";

const T0 = Date.UTC(2026, 11, 10, 15);
const MIN = 60_000;
const tick = (id: string, at: number, bid: number, ask: number, venue = "kalshi"): Tick => ({ venue, id, at, bid, ask });
const trade = (id: string, at: number, yesPrice: number, takerSide: "yes" | "no", venue = "kalshi"): TapeTrade => ({ venue, id, tradeId: `${id}-${at}-${yesPrice}-${takerSide}`, at, yesPrice, size: 1, takerSide });

test("the entry exists and names this rule", () => {
  const e = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")).entries as Array<Record<string, string>>).find((x) => x.id === MARK_FILL_ID);
  assert.ok(e, "registered before the code");
  assert.match(e.claim, /DESCRIPTIVE ONLY/);
  assert.match(e.rule, /2 to 10 cents/);
  assert.match(e.rule, /at most 30 minutes/);
  assert.match(e.forwardTrigger, /at least 60 in at least 15 markets/);
  assert.equal(MARK_FILL.trigger.minFills, 60);
  assert.equal(MARK_FILL.trigger.minMarkets, 15);
});

test("quotes at the mark sit strictly inside the spread, in whole cents; none outside 2 to 10 cents", () => {
  assert.deepEqual(markQuotes({ bid: 0.4, ask: 0.44 }), { bid: 0.42, ask: 0.42 });
  assert.deepEqual(markQuotes({ bid: 0.4, ask: 0.43 }), { bid: 0.41, ask: 0.42 });
  assert.deepEqual(markQuotes({ bid: 0.4, ask: 0.42 }), { bid: 0.41, ask: 0.41 });
  assert.equal(markQuotes({ bid: 0.4, ask: 0.41 }), null);
  assert.equal(markQuotes({ bid: 0.3, ask: 0.45 }), null);
  assert.equal(markQuotes({ bid: null, ask: 0.45 }), null);
  assert.equal(markQuotes({ bid: 0, ask: 0.05 }), null);
});

test("fills: the first later taker sale at or below the bid, the first taker buy at or above the offer, inside the quote's life", () => {
  const ticks = [tick("M", T0, 0.4, 0.44), tick("M", T0 + 20 * MIN, 0.4, 0.44)];
  const trades = [
    trade("M", T0 - MIN, 0.4, "no"), // before the quote
    trade("M", T0 + MIN, 0.43, "no"), // a sale above the bid: no fill
    trade("M", T0 + 2 * MIN, 0.42, "no"), // at the bid: fills (not strict)
    trade("M", T0 + 3 * MIN, 0.4, "no"), // a second sale: the quote already filled
    trade("M", T0 + 4 * MIN, 0.44, "yes"), // a buy through the offer: fills the offer (strict)
    trade("M", T0 + 21 * MIN, 0.41, "no"), // second quote: a sale through its bid (strict)
    trade("M", T0 + 55 * MIN, 0.45, "yes"), // past the second quote's 30 minutes
  ];
  const { quotes, fills } = markFills(ticks, trades);
  assert.equal(quotes, 2);
  assert.deepEqual(fills.map((f) => [f.side, f.price, f.strict, f.placed === T0 ? 1 : 2]), [["yes", 0.42, false, 1], ["no", 0.58, true, 1], ["yes", 0.42, true, 2]]);
  assert.deepEqual(fills.map((f) => f.takerPrice), [0.44, 0.6, 0.44]);
  // a market with no tape tells nothing
  assert.equal(markFills([tick("N", T0, 0.4, 0.44)], trades).quotes, 0);
});

test("a fill held to settlement pays the maker fee on Kalshi only", () => {
  assert.ok(Math.abs(markResult({ venue: "kalshi", side: "yes", price: 0.42 }, true) - (0.58 - 0.0175 * 0.42 * 0.58)) < 1e-12);
  assert.ok(Math.abs(markResult({ venue: "polymarket", side: "no", price: 0.58 }, false) - 0.42) < 1e-12);
  assert.equal(markResult({ venue: "polymarket", side: "no", price: 0.58 }, true), -0.58);
});

test("the study: cells by exchange and price band, the adverse-selection control and the fixed trigger", () => {
  const ticks: Tick[] = [];
  const trades: TapeTrade[] = [];
  const results = new Map<string, boolean>();
  // 20 Polymarket markets, 4 quotes each, every bid filled at 0.42; 12 of 20 settle yes (won 60% at 42 cents)
  for (let k = 0; k < 20; k++) {
    const id = `P${k}`;
    for (let i = 0; i < 4; i++) {
      ticks.push(tick(id, T0 + i * 10 * MIN + k * 1000, 0.4, 0.44, "polymarket"));
      trades.push(trade(id, T0 + i * 10 * MIN + k * 1000 + MIN, 0.41, "no", "polymarket"));
    }
    results.set(`polymarket|${id}`, k % 5 < 3);
  }
  const s = markFillStudy(ticks, trades, results);
  assert.equal(s.registerId, MARK_FILL_ID);
  assert.equal(s.quotes, 80);
  assert.equal(s.fills, 80);
  assert.equal(s.settled, 80);
  assert.equal(s.cells.length, 1);
  const c = s.cells[0];
  assert.equal(c.venue, "polymarket");
  assert.equal(c.band, "25-50¢");
  assert.equal(c.markets, 20);
  assert.equal(c.all.n, 80);
  assert.equal(c.all.mean, 18);
  assert.equal(c.edgeC, 18);
  assert.equal(c.takerC, 16);
  // early and late halves: the results alternate by market, both above 0 here
  assert.equal(c.clears, true);
  assert.equal(s.trigger.met, true);
  // the same with too few markets does not clear
  const few = markFillStudy(ticks.filter((t) => Number(t.id.slice(1)) < 10), trades, results);
  assert.equal(few.cells[0].clears, false);
  assert.equal(few.trigger.met, false);
});

test("the read: only markets with a tape, results joined, nothing written", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../migrations/", import.meta.url);
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) {
    try {
      await pg.exec(readFileSync(new URL(f, root), "utf8"));
    } catch {
      /* an extension PGlite lacks; these tables need none */
    }
  }
  const run = async <T,>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows;
  const sql = { query: run } as unknown as Parameters<typeof import("./bets-mark-fill.server.ts").readMarkFillStudy>[0];
  const at = (m: number) => new Date(T0 + m * MIN).toISOString();
  await run(`insert into bet_ticks (venue, id, at, bid, ask) values ('kalshi', 'A', $1, 0.4, 0.44), ('kalshi', 'B', $1, 0.4, 0.44)`, [at(0)]);
  await run(`insert into bet_trades (venue, id, trade_id, at, yes_price, size, taker_side) values ('kalshi', 'A', 't1', $1, 0.42, 3, 'no')`, [at(1)]);
  await run(`insert into bet_results (venue, id, yes) values ('kalshi', 'A', true), ('kalshi', 'B', false)`);
  const { readMarkFillStudy } = await import("./bets-mark-fill.server.ts");
  const s = await readMarkFillStudy(sql, T0 + 60 * MIN);
  assert.equal(s.quotes, 1);
  assert.equal(s.fills, 1);
  assert.equal(s.settled, 1);
  assert.deepEqual(s.markets, { quoted: 1, withTape: 1, settledWithFill: 1 });
  assert.equal(s.since, "2026-12-10");
  assert.equal(s.cells[0].band, "25-50¢");
});
