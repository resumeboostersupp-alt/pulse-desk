// bets8: the two forward records, the time-decay picks, the two-book pair fill and the day's poll average, on made-up
// rows.
//   node --experimental-strip-types --test src/lib/bets8.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { VerdictMarket } from "./bet-verdict.ts";

const NOW = Date.parse("2026-12-22T12:00:00Z");

function graded(n: number, o: { kind: string; won: (i: number) => boolean; price: number; venue?: string; startDay?: number }) {
  return Array.from({ length: n }, (_, i) => {
    const day = new Date(Date.parse("2026-12-01T00:00:00Z") + ((o.startDay ?? 0) + (i % 25)) * 86_400_000).toISOString();
    const won = o.won(i);
    return { kind: o.kind, result: (won ? 1 : 0) - o.price - 0.01, placebo: (won ? 0 : 1) - (1 - o.price) - 0.01, edge: 0.03, closeDay: day.slice(0, 10), closesAt: day, venue: o.venue ?? "kalshi", price: o.price, won };
  });
}

test("forwardRecord: its own kind only, collecting before 2027-06-30, the hit rate against the prices paid", async () => {
  const { forwardRecord } = await import("./bets8.ts");
  const rows = [...graded(40, { kind: "history-v2", won: (i) => i % 2 === 0, price: 0.4 }), ...graded(30, { kind: "history", won: () => true, price: 0.4 }), ...graded(10, { kind: "decay", won: () => false, price: 0.6, venue: "polymarket" })];
  const v2 = forwardRecord(rows, "history-v2", 45, NOW);
  assert.equal(v2.registerId, "2026-12-20-bets8-history-v2-forward");
  assert.equal(v2.graded, 40);
  assert.equal(v2.written, 45);
  assert.equal(v2.state, "collecting");
  assert.equal(v2.hits.hitRate, 0.5);
  assert.ok(Math.abs((v2.hits.implied as number) - 0.4) < 1e-9);
  assert.match(v2.line, /^forward record: 40 graded, won 50% vs 40% its prices implied, \+9¢ a share after fees, judged 2027-06-30$/);
  assert.deepEqual(Object.keys(v2.byVenue), ["kalshi"]);
  const decay = forwardRecord(rows, "decay", 10, NOW);
  assert.equal(decay.graded, 10);
  assert.deepEqual(Object.keys(decay.byVenue), ["polymarket"]);
  // Nothing written: said so, and judged as never collected on the date.
  const none = forwardRecord([], "decay", 0, NOW);
  assert.equal(none.line, "forward record: none written yet, judged 2027-06-30");
  assert.equal(forwardRecord([], "decay", 0, Date.parse("2027-06-30T01:00:00Z")).state, "never collected");
});

test("forwardRecord: judged once due; too few under 100 rows or 20 days; passes only with t >= 2 and both halves", async () => {
  const { forwardRecord } = await import("./bets8.ts");
  const due = Date.parse("2027-06-30T01:00:00Z");
  assert.equal(forwardRecord(graded(99, { kind: "history-v2", won: () => true, price: 0.4 }), "history-v2", 99, due).state, "too few to tell");
  // Wins 3 in 4 at 40¢ over 25 close days: clearly above its cost.
  const good = forwardRecord(graded(200, { kind: "history-v2", won: (i) => i % 4 !== 0, price: 0.4 }), "history-v2", 200, due);
  assert.equal(good.state, "passed");
  // Wins 1 in 4 at 40¢: did not pass (no placebo kept) or void (its opposite side paid clearly).
  const losing = graded(200, { kind: "history-v2", won: (i) => i % 4 === 0, price: 0.4 });
  assert.equal(forwardRecord(losing.map((r) => ({ ...r, placebo: null })), "history-v2", 200, due).state, "did not pass");
  assert.equal(forwardRecord(losing, "history-v2", 200, due).state, "void");
});

const market = (o: Partial<VerdictMarket> = {}): VerdictMarket => ({ venue: "kalshi", id: "KX-1", event: "e", category: "Economics", price: 0.15, bid: 0.14, ask: 0.16, bidSize: 500, askSize: 500, feeRate: null, closesAt: new Date(NOW + 48 * 3_600_000).toISOString(), seenAt: new Date(NOW - 5 * 60_000).toISOString(), ...o });

test("decayPick: the side in a passed cell (venue, price band of the side, hours band), with the bets5 vetoes", async () => {
  const { decayPick, decayCellsOf } = await import("./bets8.ts");
  // 10-25¢ band (index 1), 1 to 3 days (index 1), Kalshi.
  const cells = [{ venue: "kalshi", pb: 1, hb: 1, mean: 0.02 }];
  const p = decayPick(market(), cells, NOW);
  assert.ok(p);
  assert.equal(p.side, "yes");
  assert.equal(p.price, 0.16);
  assert.ok(p.cost > 0.16 && p.edge === 0.02);
  assert.match(p.reason, /time decay: Yes at 10-25¢, 1 to 3 days before the close/);
  // The No side of an 85¢ market is 15¢: picked as No, bought at one less the bid.
  const no = decayPick(market({ price: 0.85, bid: 0.84, ask: 0.86 }), cells, NOW);
  assert.equal(no?.side, "no");
  assert.ok(Math.abs((no?.price as number) - 0.16) < 1e-9);
  // Another exchange, another hours band, a stale quote, a wide spread, under $10 resting: none.
  assert.equal(decayPick(market({ venue: "polymarket" }), cells, NOW), null);
  assert.equal(decayPick(market({ closesAt: new Date(NOW + 10 * 3_600_000).toISOString() }), cells, NOW), null);
  assert.equal(decayPick(market({ seenAt: new Date(NOW - 60 * 60_000).toISOString() }), cells, NOW), null);
  assert.equal(decayPick(market({ bid: 0.05, ask: 0.2 }), cells, NOW), null);
  assert.equal(decayPick(market({ askSize: 20 }), cells, NOW), null);
  // Both sides in passed cells: they disagree, none.
  assert.equal(decayPick(market({ price: 0.5, bid: 0.49, ask: 0.51 }), [{ venue: "kalshi", pb: 3, hb: 1, mean: 0.01 }, { venue: "kalshi", pb: 2, hb: 1, mean: 0.01 }], NOW), null);
  // The kept judgement read field by field; another register id or shape: no cells.
  assert.deepEqual(decayCellsOf({ grid: { registerId: "2026-12-20-bets7-time-decay-backtest", passed: [{ venue: "kalshi", pb: 1, hb: 1, mean: 0.02 }, { venue: 3 }] } }), cells);
  assert.deepEqual(decayCellsOf({ grid: { registerId: "other", passed: cells } }), []);
  assert.deepEqual(decayCellsOf(null), []);
});

test("pairFill: equal contracts on both legs, walking both books; fees per leg and level; the dollar locked in", async () => {
  const { pairFill, pairFillSentence } = await import("./bets8.ts");
  // Polymarket Yes offered 100 at 40¢ then 1000 at 43¢; Kalshi No (one less each Yes bid) 30 at 55¢, then 500 at 56¢.
  const poly = { book: { bids: [], asks: [{ price: 0.4, size: 100 }, { price: 0.43, size: 1000 }] }, side: "yes" as const, venue: "polymarket", feeRate: 0 };
  const kal = { book: { bids: [{ price: 0.45, size: 30 }, { price: 0.44, size: 500 }], asks: [] }, side: "no" as const, venue: "kalshi", feeRate: 0 };
  const small = pairFill(poly, kal, 25, { edge: 0.05, cost: 0.4, otherCost: 0.55 });
  assert.ok(small);
  // 95¢ a pair at the best: 26 whole pairs for $24.70.
  assert.equal(small.pairs, 26);
  assert.ok(Math.abs(small.avgPair - 0.95) < 1e-9);
  assert.ok(Math.abs(small.lockedAfter - 0.05) < 1e-9);
  assert.equal(small.short, false);
  const big = pairFill(poly, kal, 100, { edge: 0.05, cost: 0.4, otherCost: 0.55 });
  assert.ok(big);
  // 30 pairs at 95¢ ($28.50), then 70 at 96¢ ($67.20): $4.30 left buys 4 more at 99¢ (43 + 56).
  assert.equal(big.pairs, 104);
  assert.ok(Math.abs(big.avgPair * big.pairs - (28.5 + 67.2 + 3.96)) < 1e-6);
  assert.ok(big.slip > 0);
  assert.ok(Math.abs((big.edgeAfter as number) - (0.05 - (big.avgPairCost - 0.95))) < 1e-9);
  // A book that runs out is said to.
  const thin = pairFill(poly, { ...kal, book: { bids: [{ price: 0.45, size: 5 }], asks: [] } }, 100, null);
  assert.equal(thin?.short, true);
  assert.equal(thin?.pairs, 5);
  // No book on either leg: nothing.
  assert.equal(pairFill(poly, { ...kal, book: null }, 25, null), null);
  assert.match(pairFillSentence([small, big], false) as string, /^Buying both legs from the two order books just read: \$25 buys 26 pairs at 95¢ a pair on average \(the best prices\): locks in 5¢ a pair after fees; \$100 buys 104 pairs at /);
  assert.match(pairFillSentence([thin], true) as string, /\(a ladder pair pays at least \$1\).*only 5 pairs/);
});

test("pairFill: Kalshi's rounded-up fee is charged on each leg's order at each level", async () => {
  const { pairFill } = await import("./bets8.ts");
  const { legFee } = await import("./bets-strategy.ts");
  const a = { book: { bids: [], asks: [{ price: 0.3, size: 1000 }] }, side: "yes" as const, venue: "kalshi", feeRate: null };
  const b = { book: { bids: [{ price: 0.33, size: 1000 }], asks: [] }, side: "no" as const, venue: "kalshi", feeRate: null };
  const f = pairFill(a, b, 25, null);
  assert.ok(f);
  // 97¢ a pair: 25 whole pairs.
  assert.equal(f.pairs, 25);
  const fees = legFee("kalshi", 0.3, null, 25) * 25 + legFee("kalshi", 0.67, null, 25) * 25;
  assert.ok(Math.abs(f.avgPairCost - (0.97 * 25 + fees) / 25) < 1e-9);
});

test("pollAverages: per poll type, subject and answer, the plain mean with the count and dates", async () => {
  const { pollAverages } = await import("./bets8.ts");
  const out = pollAverages([
    { type: "approval", subject: "Donald Trump", pollster: "A", end: "2026-12-18", answers: [{ choice: "Approve", pct: 42 }, { choice: "Disapprove", pct: 55 }] },
    { type: "approval", subject: "Donald Trump", pollster: "B", end: "2026-12-10", answers: [{ choice: "Approve", pct: 45 }, { choice: "Disapprove", pct: 52 }] },
    { type: "generic-ballot", subject: "2026", pollster: "A", end: "2026-12-15", answers: [{ choice: "Dem", pct: 47 }, { choice: "Rep", pct: 44.5 }] },
    { type: "approval", subject: "Donald Trump", pollster: "C", end: "2026-12-12", answers: [{ choice: "Approve", pct: Number.NaN }] },
  ]);
  assert.deepEqual(out, [
    { type: "approval", subject: "Donald Trump", choice: "Approve", pct: 43.5, polls: 2, newest: "2026-12-18", oldest: "2026-12-10" },
    { type: "approval", subject: "Donald Trump", choice: "Disapprove", pct: 53.5, polls: 2, newest: "2026-12-18", oldest: "2026-12-10" },
    { type: "generic-ballot", subject: "2026", choice: "Dem", pct: 47, polls: 1, newest: "2026-12-15", oldest: "2026-12-15" },
    { type: "generic-ballot", subject: "2026", choice: "Rep", pct: 44.5, polls: 1, newest: "2026-12-15", oldest: "2026-12-15" },
  ]);
});

// ------------------------------------------------------------------ history v3

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Settled Polymarket bets (no fee), 1 to 3 days out, priced uniformly in [lo, hi), Yes true with chance price + bias. */
function marks(o: { days: number; perDay: number; lo: number; hi: number; bias: number; seed: number }) {
  const r = rng(o.seed);
  const T0 = Date.parse("2026-11-25T00:30:00Z");
  const out = [];
  for (let d = 0; d < o.days; d++)
    for (let k = 0; k < o.perDay; k++) {
      const price = Math.round((o.lo + (o.hi - o.lo) * r()) * 100) / 100;
      const marked = T0 + d * 86_400_000 + k * 1000;
      const closes = marked + 48 * 3_600_000;
      out.push({ venue: "polymarket", id: `P${d}-${k}`, question: `Q${d}-${k}`, subject: "Sports" as const, hb: 1, markedAt: marked, closesAt: closes, checkedAt: closes + 3_600_000, price, bid: price - 0.01, ask: price + 0.01, feeRate: 0, yes: r() < price + o.bias });
    }
  return out;
}

test("history v3: on calibrated prices v2 buys the bottom of the band and loses; v3 buys almost nothing", async () => {
  const { judgeV3, bandPosition } = await import("./bets8.ts");
  const { replay } = await import("./bets7.ts");
  const obs = marks({ days: 40, perDay: 60, lo: 0.5, hi: 0.75, bias: 0, seed: 7 });
  const v2 = replay(obs, []).v2;
  assert.ok(v2.length > 300, `v2 bought ${v2.length}`);
  const v2pos = v2.reduce((a, x) => a + (bandPosition(x.price) as number), 0) / v2.length;
  assert.ok(v2pos < 0.35, `v2 position ${v2pos}`);
  const v2mean = v2.reduce((a, x) => a + x.result, 0) / v2.length;
  assert.ok(v2mean < 0.01, `v2 mean ${v2mean}`);
  const j = judgeV3(obs, v2);
  const buys = j.bands.reduce((a, b) => a + b.buys, 0);
  assert.ok(buys < v2.length / 10, `v3 bought ${buys}`);
  assert.deepEqual(j.passed, []);
  assert.ok(j.v2Position != null && j.v2Position < 0.35);
  assert.match(j.line, /^No hours band passed after fees .*Position in the price band: v3 BUYs .*, v2 BUYs 0\.\d\d/);
});

test("history v3: where sides really beat their own prices by 10 points, v3 buys across the band and passes", async () => {
  const { judgeV3, bandPosition, HISTORY_V3_ID } = await import("./bets8.ts");
  const obs = marks({ days: 40, perDay: 60, lo: 0.3, hi: 0.45, bias: 0.1, seed: 11 });
  const j = judgeV3(obs);
  assert.equal(j.registerId, HISTORY_V3_ID);
  const b = j.bands[1];
  assert.ok(b.buys > 300, `bought ${b.buys}`);
  assert.equal(b.state, "passed");
  assert.deepEqual(j.passed, [1]);
  assert.ok((b.position as number) > 0.25, `position ${b.position}`);
  assert.equal(bandPosition(0.01), null);
});
