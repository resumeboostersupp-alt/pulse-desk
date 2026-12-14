// betsnext stage C (2026-12-14): money near the best price, Kalshi candle volume, and "what moved it" in one line.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nearDollars, parseKalshiBook } from "./bets-board.ts";
import { biggestMove, candleVolumes, whatMoved } from "./bet-moves.ts";

test("money near the best price: dollars of Yes on offer within 2 cents of the best ask, and wanted within 2 cents of the best bid", () => {
  const depth = parseKalshiBook({ orderbook_fp: { yes_dollars: [["0.40", "100"], ["0.39", "50"], ["0.30", "1000"]], no_dollars: [["0.58", "10"], ["0.57", "20"], ["0.50", "500"]] } })!;
  // Asks: 0.42 x 10, 0.43 x 20, 0.50 x 500. Within 2 cents of 0.42: 0.42 and 0.43 (0.50 is not).
  // Bids: 0.40 x 100, 0.39 x 50, 0.30 x 1000. Within 2 cents of 0.40: 0.40 and 0.39.
  const n = nearDollars(depth)!;
  assert.equal(n.within, 0.02);
  assert.equal(Math.round(n.ask * 100) / 100, Math.round((0.42 * 10 + 0.43 * 20) * 100) / 100);
  assert.equal(Math.round(n.bid * 100) / 100, Math.round((0.4 * 100 + 0.39 * 50) * 100) / 100);
  assert.equal(n.bestAsk, 0.42);
  assert.equal(n.bestBid, 0.4);
  // A level exactly 2 cents away counts, despite float noise (0.42 + 0.02 = 0.44000000000000006).
  const edge = nearDollars({ bids: [], asks: [{ price: 0.42, size: 1, total: 1 }, { price: 0.44, size: 1, total: 2 }] })!;
  assert.equal(Math.round(edge.ask * 100), 86);
  assert.equal(edge.bid, 0);
  assert.equal(edge.bestBid, null);
  assert.equal(nearDollars(null), null);
  assert.equal(nearDollars({ bids: [], asks: [] }), null);
});

test("Kalshi daily candles carry their volume (contracts), in either shape", () => {
  const v = candleVolumes({ candlesticks: [{ end_period_ts: 200, volume: 12 }, { end_period_ts: 100, volume_fp: "3.50" }, { end_period_ts: 300 }, null, { end_period_ts: 400, volume: -1 }] });
  assert.deepEqual([...v.entries()], [[200, 12], [100, 3.5]]);
  assert.equal(candleVolumes(null).size, 0);
});

const D = 86400;
test("the biggest move: the largest change between two days' last prices in the window, with both days", () => {
  const pts = [
    { t: 1 * D, p: 0.3 },
    { t: 1 * D + 3600, p: 0.31 },
    { t: 2 * D, p: 0.33 },
    { t: 3 * D, p: 0.52 },
    { t: 4 * D, p: 0.5 },
  ];
  const m = biggestMove(pts)!;
  assert.equal(m.to, new Date(3 * D * 1000).toISOString().slice(0, 10));
  assert.equal(m.from, new Date(2 * D * 1000).toISOString().slice(0, 10));
  assert.equal(Math.round(m.points * 1000) / 1000, 0.19);
  assert.equal(m.before, 0.33);
  assert.equal(m.after, 0.52);
  // Too short to tell, or nothing moved by a point.
  assert.equal(biggestMove(pts.slice(0, 1)), null);
  assert.equal(biggestMove([{ t: D, p: 0.5 }, { t: 2 * D, p: 0.505 }]), null);
});

test("what moved it: the biggest day and what the site had stored for that day, said as timing and never as cause", () => {
  const pts = [{ t: 1 * D, p: 0.3 }, { t: 2 * D, p: 0.33 }, { t: 3 * D, p: 0.52 }, { t: 4 * D, p: 0.5 }];
  const day3 = new Date(3 * D * 1000).toISOString().slice(0, 10);
  const day1 = new Date(1 * D * 1000).toISOString().slice(0, 10);
  const events = [
    { id: "a", title: "Fed signals a cut", source: "Reuters", date: day3, session: day3 },
    { id: "b", title: "Old story", source: "AP", date: day1, session: day1 },
    { id: "c", title: "CPI release", source: "BLS", date: day3, session: day3 },
  ];
  const w = whatMoved(pts, events)!;
  assert.equal(w.move.to, day3);
  assert.deepEqual(w.events.map((e) => e.id), ["a", "c"]);
  assert.match(w.sentence, /33 to 52 in 100/);
  assert.match(w.sentence, /2 stories or events/);
  assert.match(w.sentence, /same day, which is timing, not proof that they moved it/);
  assert.doesNotMatch(w.sentence, /because|caused|due to/i);
  // A move with nothing stored that day says so.
  const none = whatMoved(pts, [events[1]])!;
  assert.match(none.sentence, /nothing stored for that day/);
  assert.equal(whatMoved(pts.slice(0, 1), events), null);
});

test("the money-near line in words names both sides, the width and that it is one moment's book", async () => {
  const { nearSentence } = await import("./bets-board.ts");
  const s = nearSentence({ within: 0.02, bestBid: 0.4, bestAsk: 0.42, bid: 59.5, ask: 12800 }, "Yes");
  assert.equal(s, 'Money within 2¢ of the best price for "Yes": $13K of Yes offered from 42¢ to 44¢; $60 bid from 40¢ down to 38¢. Read from the order book just now; it changes by the second.');
  assert.match(nearSentence({ within: 0.02, bestBid: null, bestAsk: 0.95, bid: 0, ask: 5 }), /nothing bid/);
});

test("the record by subject and band: one row per exchange and subject, All first, the exchange chosen only", async () => {
  const { subjectGrid, VALUE_BANDS } = await import("./bet-value.ts");
  const cell = (venue: string, subject: string, band: number, n: number) => ({ venue, subject, band, n, questions: n, won: 0.5, wonLo: 0.4, wonHi: 0.6, price: 0.5, paid: 0.51, result: -0.01, resultLo: -0.1, resultHi: 0.08, verdict: "even", from: null, to: null }) as never;
  const cells = [cell("kalshi", "Sports", 2, 40), cell("kalshi", "All", 2, 90), cell("kalshi", "Politics", 1, 50), cell("kalshi", "Politics", 3, 10), cell("polymarket", "All", 0, 5), cell("kalshi", "All", 9, 3)];
  const g = subjectGrid(cells, "kalshi");
  assert.deepEqual(g.map((r) => [r.subject, r.n]), [["All", 90], ["Politics", 60], ["Sports", 40]]);
  assert.equal(g[0].cells.length, VALUE_BANDS.length);
  assert.equal(g[1].cells[1]?.n, 50);
  assert.equal(g[1].cells[0], null);
  assert.equal(subjectGrid(cells, "both").length, 4);
});
