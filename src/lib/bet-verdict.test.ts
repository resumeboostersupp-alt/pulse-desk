// bets5 (2026-12-14): one verdict per Kalshi or Polymarket market (BUY YES, BUY NO or NO BET), from three edges
// measured after fees, with vetoes for stale, closing, one-sided and empty books. Pure rules on made-up rows.
import { test } from "node:test";
import assert from "node:assert/strict";

const NOW = Date.parse("2026-12-14T18:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60000).toISOString();
const ahead = (min: number) => new Date(NOW + min * 60000).toISOString();

const market = (over: Record<string, unknown> = {}) => ({
  venue: "kalshi",
  id: "K-1",
  event: "Highest temperature in Chicago today?",
  category: "Climate and Weather",
  price: 0.2,
  bid: 0.19,
  ask: 0.21,
  bidSize: 2000,
  askSize: 2000,
  feeRate: 0.07,
  closesAt: ahead(3 * 24 * 60),
  seenAt: ago(10),
  volumeDay: 5000,
  ...over,
});

type Cell = import("./bet-value.ts").RecordCell;
const cell = (over: Partial<Cell>): Cell => ({ venue: "kalshi", subject: "Weather", band: 1, n: 400, questions: 150, won: 0.34, wonLo: 0.3, wonHi: 0.38, price: 0.18, paid: 0.2, result: 0.14, resultLo: 0.05, resultHi: 0.2, verdict: "beat", from: "2026-12-09", to: "2026-12-13", ...over });

test("cross: a locked gap after both fees names the side here, cents, percent and the contracts resting on both books", async () => {
  const { crossEdge } = await import("./bet-verdict.ts");
  // Yes here at 45¢ (2,000 resting), No on Polymarket at 1 - 0.52 = 48¢ (bid 52¢ with 300 resting), PM fee rate 0.
  const e = crossEdge(market({ price: 0.44, bid: 0.43, ask: 0.45 }), { venue: "polymarket", bid: 0.52, ask: 0.53, bidSize: 300, askSize: 300, feeRate: 0, seenAt: ago(12) }, NOW);
  assert.ok(e);
  assert.equal(e.kind, "cross");
  assert.equal(e.side, "yes");
  assert.equal(e.contracts, 300);
  // Kalshi fee on 300 contracts at 45¢: ceil(0.07 x 300 x 0.45 x 0.55 x 100) cents = 520 cents = 1.7333¢ a contract.
  assert.ok(Math.abs(e.edge - (1 - 0.45 - 5.2 / 300 - 0.48)) < 1e-9, String(e.edge));
  assert.match(e.reason, /locked gap after fees 5\.3¢ a pair \(5\.6%\) for 300 contracts: Yes here at 45¢ \+ No on Polymarket at 48¢/);
});

test("cross: no gap when the other leg's quote is stale, one-sided, idle, or wider than two listings of one bet can be", async () => {
  const { crossEdge } = await import("./bet-verdict.ts");
  const here = market({ price: 0.44, bid: 0.43, ask: 0.45 });
  const there = { venue: "polymarket", bid: 0.52, ask: 0.53, feeRate: 0, seenAt: ago(12) };
  assert.ok(crossEdge(here, there, NOW));
  assert.equal(crossEdge(here, { ...there, seenAt: ago(90) }, NOW), null, "stale other leg");
  assert.equal(crossEdge(here, { ...there, bid: null }, NOW), null, "one-sided other leg");
  assert.equal(crossEdge(here, { ...there, volumeDay: 0 }, NOW), null, "no trade in a day");
  assert.equal(crossEdge(here, { ...there, bid: 0.9, ask: 0.92 }, NOW), null, "a 40-cent gap is two different bets");
  // Polymarket's own rate unknown: charged at its 0.05 ceiling, so a thin gap disappears.
  const thin = crossEdge(market({ price: 0.49, bid: 0.48, ask: 0.49 }), { venue: "polymarket", bid: 0.505, ask: 0.51, feeRate: null, seenAt: ago(5) }, NOW);
  assert.equal(thin, null);
});

test("cross: neither exchange lists a size: the fee is charged on a 100-contract order and the reason says so", async () => {
  const { crossEdge } = await import("./bet-verdict.ts");
  const e = crossEdge(market({ price: 0.44, bid: 0.43, ask: 0.45, askSize: null, bidSize: null }), { venue: "polymarket", bid: 0.52, ask: 0.53, feeRate: 0, seenAt: ago(12) }, NOW);
  assert.ok(e);
  assert.equal(e.contracts, null);
  assert.match(e.reason, /on a 100-contract order \(neither exchange lists the size\)/);
});

test("history: an edge only when the LOW end of the band's win rate beats today's cost with the fee", async () => {
  const { historyEdge } = await import("./bet-verdict.ts");
  // Yes priced 20¢ (band 10-25), bought at 21¢ + Kalshi's fee on a 100-contract order: ceil(0.07 x 100 x 0.21 x 0.79 x 100)
  // cents = 117 cents for the order = 1.17¢ a contract -> 22.17¢.
  const e = historyEdge(market(), [cell({})]);
  assert.ok(e);
  assert.equal(e.side, "yes");
  assert.ok(Math.abs(e.cost - 0.2217) < 1e-9, String(e.cost));
  assert.ok(Math.abs(e.edge - (0.34 - 0.2217)) < 1e-9);
  assert.match(e.reason, /history: Kalshi Weather sides priced 10 to 25¢ won 34\.0% \(95%: 30\.0%–38\.0%, 400 sides\); Yes costs 22\.2¢ with the fee/);
  // Low end 22% is under the 22.17¢ cost: no edge, even though the centre beats it.
  assert.equal(historyEdge(market(), [cell({ wonLo: 0.22 })]), null);
  // Too few sides in the subject and in every subject: no edge.
  assert.equal(historyEdge(market(), [cell({ verdict: "too few" })]), null);
  // The subject's cell too few, every subject's cell beats: pooled and said so.
  const pooled = historyEdge(market(), [cell({ verdict: "too few" }), cell({ subject: "All" })]);
  assert.ok(pooled);
  assert.match(pooled.reason, /Kalshi sides \(all subjects\)/);
  // A spread over 10 cents is not a price.
  assert.equal(historyEdge(market({ bid: 0.1, ask: 0.21 }), [cell({})]), null);
});

test("fair: the registered flag rule on today's quote, from a fresh reference, names the source and its age", async () => {
  const { fairEdge } = await import("./bet-verdict.ts");
  const ref = { family: "weather", p: 0.4, low: 0.33, high: 0.47, at: ago(20), asOf: ago(120), sources: ["NWS model blend"] };
  const e = fairEdge(market(), ref, NOW);
  assert.ok(e);
  assert.equal(e.side, "yes");
  // 40% less (21¢ + 1.17¢ fee) = 17.8¢; near end 33% less 22.17¢ = 10.8¢.
  assert.match(e.reason, /fair value 40\.0% for Yes \(NWS model blend, 2 h old\) vs 22\.2¢ with the fee: 17\.8¢ after fees, 10\.8¢ at the range's near end/);
  assert.equal(fairEdge(market(), { ...ref, at: ago(400) }, NOW), null, "reference too old");
  assert.equal(fairEdge(market(), { ...ref, asOf: ago(26 * 60) }, NOW), null, "source figure over a day old");
  assert.equal(fairEdge(market(), { ...ref, low: 0.22 }, NOW), null, "the range's low end does not clear the fee and 2 cents");
});

test("verdict: BUY YES or BUY NO from the largest edge, with its reason and a 'not tested yet' record line", async () => {
  const { verdictFor } = await import("./bet-verdict.ts");
  const v = verdictFor(market(), { cells: [cell({})] }, NOW);
  assert.equal(v.call, "BUY YES");
  assert.equal(v.kind, "history");
  assert.match(v.record, /^not tested yet \(judged 2027-06-30\)/);
  // The No side: a band of Yes at 80¢ whose No sides (20¢) won 34% -> BUY NO.
  const no = verdictFor(market({ price: 0.8, bid: 0.79, ask: 0.81 }), { cells: [cell({})] }, NOW);
  assert.equal(no.call, "BUY NO");
  // Related tests are quoted beside the record when given.
  const rel = verdictFor(market(), { cells: [cell({})], record: { related: { "2026-11-30-likelier-side": { name: "Buying the likelier side a day out", verdict: "did not pass" } } } }, NOW);
  assert.match(rel.record, /Buying the likelier side a day out: did not pass/);
  // The rule's own graded record, once it has one, replaces "not tested yet (judged …)".
  const own = verdictFor(market(), { cells: [cell({})], record: { own: { history: { graded: 41, mean: -0.012, state: "collecting" } } } }, NOW);
  assert.match(own.record, /^not tested yet: 41 graded so far, -1\.2¢ a share, judged 2027-06-30/);
});

test("verdict: NO BET with the reason for stale, closing, one-sided, empty books and disagreeing edges", async () => {
  const { verdictFor } = await import("./bet-verdict.ts");
  const ctx = { cells: [cell({})] };
  assert.equal(verdictFor(market({ seenAt: ago(120) }), ctx, NOW).reason, "quote 2 h old: not acted on");
  assert.equal(verdictFor(market({ closesAt: ahead(5) }), ctx, NOW).reason, "closes in 5 min: not acted on");
  assert.equal(verdictFor(market({ bid: null }), ctx, NOW).reason, "no bid: a one-sided book: not acted on");
  assert.equal(verdictFor(market({ price: null, bid: null, ask: null }), ctx, NOW).reason, "no quote to read");
  assert.equal(verdictFor(market({ closesAt: ago(5) }), ctx, NOW).reason, "past its close: not acted on");
  const empty = verdictFor(market({ askSize: 20 }), ctx, NOW);
  assert.equal(empty.call, "NO BET");
  assert.match(empty.reason, /^only thin: \$4 resting at the price: not acted on$/);
  // History says Yes; an outside fair value says No.
  const clash = verdictFor(market(), { cells: [cell({})], ref: { family: "weather", p: 0.05, low: 0.02, high: 0.08, at: ago(10), asOf: ago(30), sources: ["NWS"] } }, NOW);
  assert.equal(clash.call, "NO BET");
  assert.match(clash.reason, /^edges disagree: /);
  const nothing = verdictFor(market(), {}, NOW);
  assert.equal(nothing.call, "NO BET");
  assert.equal(nothing.reason, "no edge after fees (checked history at this price)");
});

test("flags: thin books, wide spreads, near closes and old quotes are flagged on every verdict", async () => {
  const { marketFlags } = await import("./bet-verdict.ts");
  const f = marketFlags(market({ bid: 0.05, ask: 0.21, bidSize: 100, closesAt: ahead(120), seenAt: ago(50) }), NOW);
  assert.deepEqual(f.flags, ["quote 50 min old", "spread 16¢", "closes in 2 h", "thin: $95 resting"]);
  assert.equal(f.veto, "quote 50 min old");
});

test("bets only: rows sort by edge after fees, NO BET last", async () => {
  const { byEdge } = await import("./bet-verdict.ts");
  const rows = [{ id: "a", verdict: { edge: null }, dollarsDay: 9 }, { id: "b", verdict: { edge: 0.03 }, dollarsDay: 1 }, { id: "c", verdict: { edge: 0.11 }, dollarsDay: 1 }];
  assert.deepEqual(byEdge(rows).map((r) => r.id), ["c", "b", "a"]);
});
