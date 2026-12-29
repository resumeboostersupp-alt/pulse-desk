// bets7: the history v2 backtest (cells by hours to close, walk-forward), the time-decay grid and the boards' history
// gate, on made-up rows.
//   node --experimental-strip-types --test src/lib/bets7.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Obs, V1Mark, HistoryGate } from "./bets7.ts";
import type { Verdict, Edge, VerdictMarket } from "./bet-verdict.ts";

const H = 3_600_000;
const D = 24 * H;
const T0 = Date.parse("2026-11-25T00:30:00Z");

/** A small deterministic random stream. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/**
 * Settled bets marked each day for `days` days, `perDay` a day, all in hours band `hb`, priced `price` (bid/ask one cent
 * either side, no fee rate: Polymarket's 0.05 ceiling applies), Yes coming true with chance `pYes`. Each its own question.
 */
function bets(o: { days: number; perDay: number; hb: number; price: number; pYes: number; seed: number; venue?: string; tag?: string; settleAfterH?: number }): Obs[] {
  const r = rng(o.seed);
  const out: Obs[] = [];
  const hours = [12, 48, 120, 240, 600][o.hb];
  for (let d = 0; d < o.days; d++)
    for (let i = 0; i < o.perDay; i++) {
      const markedAt = T0 + d * D;
      const closesAt = markedAt + hours * H;
      out.push({ venue: o.venue ?? "polymarket", id: `${o.tag ?? "b"}${o.hb}-${d}-${i}`, question: `${o.tag ?? "q"}${o.hb}-${d}-${i}`, subject: "Sports", hb: o.hb, markedAt, closesAt, checkedAt: closesAt + (o.settleAfterH ?? 2) * H, price: o.price, bid: o.price - 0.01, ask: o.price + 0.01, feeRate: 0, yes: r() < o.pYes });
    }
  return out;
}

test("hours bands: 6 h to 45 days, edges as registered", async () => {
  const { hoursBandOf } = await import("./bets7.ts");
  assert.equal(hoursBandOf(5.9), -1);
  assert.equal(hoursBandOf(6), 0);
  assert.equal(hoursBandOf(23.99), 0);
  assert.equal(hoursBandOf(24), 1);
  assert.equal(hoursBandOf(72), 2);
  assert.equal(hoursBandOf(168), 3);
  assert.equal(hoursBandOf(336), 4);
  assert.equal(hoursBandOf(1080), 4);
  assert.equal(hoursBandOf(1080.1), -1);
  assert.equal(hoursBandOf(null), -1);
});

test("replay: a verdict reads only bets whose result was written before 00:00 UTC of its day (no look-ahead)", async () => {
  const { replay } = await import("./bets7.ts");
  // 40 bets on day 0 that ALL came true at 40¢, settled 30 days later: no cell exists on any test day before then.
  const late = bets({ days: 1, perDay: 40, hb: 0, price: 0.4, pYes: 1, seed: 1, settleAfterH: 30 * 24 });
  const probes = bets({ days: 20, perDay: 1, hb: 0, price: 0.4, pYes: 1, seed: 2, tag: "p" }).map((o) => ({ ...o, checkedAt: o.checkedAt + 400 * D }));
  const r = replay([...late, ...probes], []);
  assert.equal(r.v2.length, 0, "no BUY may rest on results not yet written");
  // The same bets settled two hours after their close: from day 1 on the cell is read (40 sides, all won at 40¢).
  const early = bets({ days: 1, perDay: 40, hb: 0, price: 0.4, pYes: 1, seed: 1 });
  const r2 = replay([...early, ...probes], []);
  assert.ok(r2.v2.length > 0);
  assert.ok(r2.v2.every((x) => x.side === "yes" && x.hb === 0));
  assert.equal(r2.testFrom, "2026-12-02", "a 7-day burn-in from the first mark day");
});

test("replay: cells are kept apart by hours band (a band's history does not price another band)", async () => {
  const { replay } = await import("./bets7.ts");
  const near = bets({ days: 20, perDay: 6, hb: 0, price: 0.4, pYes: 0.9, seed: 3 });
  const far = bets({ days: 20, perDay: 6, hb: 4, price: 0.4, pYes: 0.4, seed: 4 });
  const r = replay([...near, ...far], []);
  assert.ok(r.v2.some((x) => x.hb === 0));
  assert.ok(!r.v2.some((x) => x.hb === 4), "the far band's 40% Yes rate is no edge at 41¢");
});

test("judgeV2: a band with a real edge passes, a band without does not, and the record is kept per band", async () => {
  const { judgeV2 } = await import("./bets7.ts");
  const obs = [...bets({ days: 30, perDay: 8, hb: 1, price: 0.4, pYes: 0.75, seed: 5 }), ...bets({ days: 30, perDay: 8, hb: 3, price: 0.4, pYes: 0.4, seed: 6 })];
  const j = judgeV2(obs, []);
  assert.equal(j.void, false);
  assert.deepEqual(j.passed, [1]);
  assert.equal(j.bands[1].state, "passed");
  assert.ok((j.bands[1].mean as number) > 0.2);
  assert.ok(j.bands[3].state === "too few to tell" || j.bands[3].state === "did not pass");
  assert.equal(j.bands[0].state, "too few to tell");
  assert.match(j.line, /Passed at 1 to 3 days/);
});

test("judgeV2: the bets5 rule replayed making money at t 2 voids the whole entry (the replay does not reproduce the losses)", async () => {
  const { judgeV2 } = await import("./bets7.ts");
  const obs = bets({ days: 30, perDay: 8, hb: 1, price: 0.4, pYes: 0.75, seed: 7 });
  // v1 marks that say the same: sides priced at 40¢ won 75%.
  const v1: V1Mark[] = obs.slice(0, 200).map((o) => ({ venue: o.venue, question: `v1-${o.question}`, subject: o.subject, checkedAt: T0 - D, price: o.price, bid: o.bid, ask: o.ask, feeRate: 0, yes: o.yes }));
  const j = judgeV2(obs, v1);
  assert.ok((j.control.mean as number) > 0 && (j.control.t as number) >= 2);
  assert.equal(j.void, true);
  assert.deepEqual(j.passed, []);
  assert.ok(j.bands.every((b) => b.state === "void"));
  assert.match(j.line, /^Void/);
});

test("judgeV2: under 100 BUYs, 15 close days or 30 questions is too few to tell", async () => {
  const { judgeV2 } = await import("./bets7.ts");
  const j = judgeV2(bets({ days: 12, perDay: 8, hb: 2, price: 0.4, pYes: 0.8, seed: 8 }), []);
  assert.equal(j.bands[2].state, "too few to tell");
  assert.deepEqual(j.passed, []);
});

test("timeDecayGrid: a mispriced cell passes after fees, its mirror loses, an honest cell does not pass", async () => {
  const { timeDecayGrid } = await import("./bets7.ts");
  // Long shots at 20¢ that win 35% a day out: Yes in 10-25¢ pays; No in 75-90¢ (its mirror) loses.
  const obs = [...bets({ days: 40, perDay: 6, hb: 0, price: 0.2, pYes: 0.35, seed: 9 }), ...bets({ days: 40, perDay: 6, hb: 3, price: 0.5, pYes: 0.5, seed: 10 })];
  const g = timeDecayGrid(obs);
  const cell = (pb: number, hb: number) => g.cells.find((c) => c.venue === "polymarket" && c.pb === pb && c.hb === hb);
  assert.equal(cell(1, 0)?.pass, true);
  assert.equal(cell(4, 0)?.pass, false);
  assert.ok((cell(4, 0)?.mean as number) < 0);
  assert.equal(cell(2, 3)?.pass ?? false, false);
  assert.equal(cell(3, 3)?.pass ?? false, false);
  assert.equal(g.mirroredBoth, 0);
  assert.match(g.line, /Shown nowhere/);
});

// ------------------------------------------------------------------ the boards' gate

const NOW = Date.parse("2026-12-22T12:00:00Z");
const market = (over: Partial<VerdictMarket> = {}): VerdictMarket => ({ venue: "polymarket", id: "M1", event: "Lakers vs Celtics", category: "Sports", price: 0.4, bid: 0.39, ask: 0.41, bidSize: 1000, askSize: 1000, feeRate: 0, closesAt: new Date(NOW + 48 * H).toISOString(), seenAt: new Date(NOW - 5 * 60_000).toISOString(), ...over });
const edge = (kind: Edge["kind"], side: "yes" | "no", e: number): Edge => ({ kind, side, edge: e, price: 0.41, fee: 0, cost: 0.41, reason: `${kind} reason`, oppositeCost: 0.61 });
const verdict = (edges: Edge[], call?: Verdict["call"]): Verdict => {
  const sides = new Set(edges.map((x) => x.side));
  const c = call ?? (sides.size === 1 ? (edges[0].side === "yes" ? "BUY YES" : "BUY NO") : "NO BET");
  return c === "NO BET" ? { call: c, kind: null, edge: null, reason: sides.size > 1 ? "edges disagree: …" : "no edge after fees", record: "", flags: [], edges } : { call: c, kind: edges[0].kind, edge: edges[0].edge, reason: edges[0].reason, record: "rec", flags: [], edges };
};
const recordOf = (k: string) => `record of ${k}`;
const forward = { graded: 872, mean: -0.036 };

test("gateHistory: a BUY resting only on history is NO BET until the backtest passes its hours band, with the forward record in the reason", async () => {
  const { gateHistory } = await import("./bets7.ts");
  const g = gateHistory(verdict([edge("history", "yes", 0.05)]), market(), null, NOW, forward, recordOf);
  assert.equal(g.call, "NO BET");
  assert.equal(g.edges.length, 0, "no edges left, so a ladder pair may still make the call (bets6)");
  assert.match(g.reason, /history at this price is not called a BUY: 872 of its BUYs graded so far, judged 2027-06-30; its backtest by hours to close is not judged yet/);
  assert.match(gateHistory(verdict([edge("history", "yes", 0.05)]), market(), null, NOW, { ...forward, state: "did not pass" }, recordOf).reason, /its BUYs made -3\.6¢ a share after fees on 872/, "tests1: the result once it is judged");
  const failed: HistoryGate = { judged: true, void: false, passed: [0], cells: {}, line: null };
  assert.match(gateHistory(verdict([edge("history", "yes", 0.05)]), market(), failed, NOW, forward, recordOf).reason, /did not pass at 1 to 3 days before the close/);
  assert.match(gateHistory(verdict([edge("history", "yes", 0.05)]), market(), { ...failed, void: true }, NOW, forward, recordOf).reason, /is void/);
});

test("gateHistory: other edges keep their call; a disagreement that only history made is resolved", async () => {
  const { gateHistory } = await import("./bets7.ts");
  const both = gateHistory(verdict([edge("history", "yes", 0.06), edge("fair", "yes", 0.03)]), market(), null, NOW, forward, recordOf);
  assert.equal(both.call, "BUY YES");
  assert.equal(both.kind, "fair");
  assert.equal(both.record, "record of fair");
  assert.equal(both.edges.length, 1);
  const split = gateHistory(verdict([edge("history", "no", 0.06), edge("fair", "yes", 0.03)]), market(), null, NOW, forward, recordOf);
  assert.equal(split.call, "BUY YES");
  // A veto or thin-book NO BET is left alone; a verdict with no history edge is returned as it was.
  const thin: Verdict = { call: "NO BET", kind: null, edge: null, reason: "only thin: $4 resting at the price: not acted on", record: "", flags: [], edges: [edge("history", "yes", 0.05)] };
  assert.equal(gateHistory(thin, market(), null, NOW, forward, recordOf), thin);
  const cross = verdict([edge("cross", "yes", 0.01)]);
  assert.equal(gateHistory(cross, market(), null, NOW, forward, recordOf), cross);
});

test("gateHistory: in a passed band the v2 edge from the kept cells makes the call, with the backtest named", async () => {
  const { gateHistory } = await import("./bets7.ts");
  // Polymarket Sports sides priced 25-50¢ at 1 to 3 days won 60% (low end 52%): Yes at 41¢ clears it.
  const cells = { "polymarket|Sports|2|1": { n: 300, questions: 200, won: 0.6, wonLo: 0.52 } };
  const gate: HistoryGate = { judged: true, void: false, passed: [1], cells, line: "Passed" };
  const g = gateHistory(verdict([edge("history", "yes", 0.05)]), market(), gate, NOW, forward, recordOf);
  assert.equal(g.call, "BUY YES");
  assert.equal(g.kind, "history");
  assert.ok(Math.abs((g.edge as number) - (0.6 - 0.41)) < 1e-9);
  assert.match(g.record, /backtest passed \(2026-12-20-bets7-history-v2-backtest\); no forward record yet/);
  assert.match(g.reason, /history 1 to 3 days before the close: Sports sides priced like this won 60\.0%/);
  // Outside the passed band (closes in 10 days): NO BET.
  const far = gateHistory(verdict([edge("history", "yes", 0.05)]), market({ closesAt: new Date(NOW + 240 * H).toISOString() }), gate, NOW, forward, recordOf);
  assert.equal(far.call, "NO BET");
  assert.match(far.reason, /did not pass at 7 to 14 days/);
});

// ------------------------------------------------------------------ the price a BUY really fills at

test("bookFill: $25 at the best price, $100 walks the book; fees per level; the edge left after the fill", async () => {
  const { bookFill, fillSentence } = await import("./bets7.ts");
  // Polymarket, no fee: 100 shares offered at 40¢, 100 at 42¢, 1000 at 45¢.
  const book = { bids: [{ price: 0.38, size: 500 }], asks: [{ price: 0.4, size: 100 }, { price: 0.42, size: 100 }, { price: 0.45, size: 1000 }] };
  const small = bookFill(book, "yes", "polymarket", 0, 25, { edge: 0.05, cost: 0.4 });
  assert.ok(small);
  assert.ok(Math.abs(small.avg - 0.4) < 1e-9);
  assert.ok(Math.abs(small.slip) < 1e-9);
  assert.ok(Math.abs((small.edgeAfter as number) - 0.05) < 1e-9);
  assert.equal(small.short, false);
  const big = bookFill(book, "yes", "polymarket", 0, 100, { edge: 0.05, cost: 0.4 });
  assert.ok(big);
  // $40 buys 100 at 40¢, $42 buys 100 at 42¢, $18 buys 40 at 45¢: 240 shares for $100.
  assert.ok(Math.abs(big.contracts - 240) < 1e-6);
  assert.ok(Math.abs(big.avg - 100 / big.contracts) < 1e-9);
  assert.ok(Math.abs(big.slip - (100 / 240 - 0.4)) < 1e-9);
  assert.ok(Math.abs((big.edgeAfter as number) - (0.05 - (big.avgCost - 0.4))) < 1e-9);
  // No is bought down the bids: one less 38¢ = 62¢.
  const no = bookFill(book, "no", "polymarket", 0, 25, null);
  assert.ok(no && Math.abs(no.avg - 0.62) < 1e-9);
  // A book that runs out is said to.
  const thin = bookFill({ bids: [], asks: [{ price: 0.4, size: 10 }] }, "yes", "polymarket", 0, 100, null);
  assert.equal(thin?.short, true);
  assert.match(fillSentence([small, big], "yes") as string, /^Buying Yes from the order book just read: \$25 fills at 40¢ on average \(the best price\): edge after fees 5¢; \$100 fills at 41\.7¢ on average \(1\.7¢ above the best\): edge after fees 3\.3¢\.$/);
});

test("bookFill: Kalshi buys whole contracts and charges its rounded-up fee on each level's order", async () => {
  const { bookFill } = await import("./bets7.ts");
  const { legFee } = await import("./bets-strategy.ts");
  const book = { bids: [], asks: [{ price: 0.5, size: 30 }, { price: 0.55, size: 500 }] };
  const f = bookFill(book, "yes", "kalshi", null, 25, null);
  assert.ok(f);
  // $15 buys 30 at 50¢; the $10 left buys 18 whole contracts at 55¢.
  assert.equal(f.contracts, 48);
  assert.equal(f.short, false);
  const fee = legFee("kalshi", 0.5, null, 30) * 30 + legFee("kalshi", 0.55, null, 18) * 18;
  assert.ok(Math.abs(f.avgCost - (30 * 0.5 + 18 * 0.55 + fee) / 48) < 1e-9);
});
