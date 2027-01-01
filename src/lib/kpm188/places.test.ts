// kpm188 (register 2027-01-01-kpm188-grading-places): the pure side. No clock, store or network.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { CardIn } from "../kpm157/card.ts";
import { addAges, emptied, GRADING, gradingFill, gradingHeard, laterAnswers, merged, saidNoPrice, type Ages } from "./places.ts";

const NOW = Date.parse("2027-01-10T18:03:00Z"), MIN = 60_000, iso = (t: number) => new Date(t).toISOString();
const names = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i}`);

test("names stand only in places left, never over a hundred, never in a request with no name of its own", () => {
  const wants = names("G", 50);
  assert.deepEqual(gradingFill(wants, [], null, NOW), []);
  assert.equal(gradingFill(wants, names("D", 1), null, NOW).length, 50);
  assert.equal(gradingFill(wants, names("D", 70), null, NOW).length, 30);
  assert.deepEqual(gradingFill(wants, names("D", 100), null, NOW), []);
  assert.deepEqual(gradingFill(["A", "A", "D0", "B"], ["D0"], null, NOW), ["A", "B"], "once each, and never one that stands there already");
});

test("a name asked in the call before stands behind the others; twenty minutes later it does not", () => {
  const had = merged(null, ["A", "B"], {}, 40, NOW);
  assert.deepEqual(gradingFill(["A", "B", "C", "D"], ["X"], had, NOW + MIN), ["C", "D", "A", "B"]);
  assert.deepEqual(gradingFill(["A", "B", "C", "D"], ["X"], had, NOW + GRADING.againMin * MIN), ["A", "B", "C", "D"]);
});

test("only our own names that still trade are heard; one that is over leaves no trace of how it ended", () => {
  const m = (ticker: string, more: Record<string, unknown> = {}) => ({ ticker, status: "active", yes_bid_dollars: "0.4000", yes_ask_dollars: "0.4200", yes_bid_size_fp: "300.00", yes_ask_size_fp: "0.00", ...more });
  const got = gradingHeard(["A", "B", "C", "D", "E"], [m("A"), m("B", { status: "finalized", result: "yes" }), m("C", { yes_ask_dollars: "1.0000" }), m("D", { yes_ask_dollars: "0.3000" }), m("OTHER"), null, "x"], NOW);
  assert.deepEqual(got, {
    "kalshi|A": { at: iso(NOW), price: (0.4 + 0.42) / 2, bid: 0.4, ask: 0.42, bidSize: 300, askSize: null },
    "kalshi|C": { at: iso(NOW), price: null, bid: 0.4, ask: null, bidSize: 300, askSize: null },
  });
  assert.deepEqual(gradingHeard(["A"], undefined, NOW), {});
});

test("answers of several calls are put together, keep their own moment, and leave when they are old", () => {
  const q = (at: number, bid = 0.4) => ({ at: iso(at), price: bid + 0.01, bid, ask: bid + 0.02, bidSize: 1, askSize: 1 });
  const a = merged(null, ["A", "B"], { "kalshi|A": q(NOW), "kalshi|B": q(NOW) }, 40, NOW), b = merged(a, ["C", "B"], { "kalshi|C": q(NOW + MIN) }, 30, NOW + MIN);
  assert.deepEqual([b.quotes["kalshi|A"].at, b.quotes["kalshi|B"].at, b.quotes["kalshi|C"].at], [iso(NOW), iso(NOW), iso(NOW + MIN)], "no answer, no new moment");
  assert.deepEqual([b.asked["kalshi|A"], b.asked["kalshi|B"], b.last], [NOW, NOW + MIN, { free: 30, asked: 2, answered: 1 }]);
  assert.deepEqual(Object.keys(merged(b, [], {}, 0, NOW + (GRADING.keepMin + 0.5) * MIN).quotes), ["kalshi|C"]);
  const later = laterAnswers({ "kalshi|A": q(NOW + 5 * MIN, 0.5), "polymarket|1": q(NOW) }, a.quotes);
  assert.deepEqual([later["kalshi|A"].bid, later["kalshi|B"].bid, later["polymarket|1"].bid], [0.5, 0.4, 0.4], "the later of the two");
  const gap = { "kalshi|A": q(NOW) };
  assert.equal(laterAnswers(gap, {}), gap);
});

test("an answer without both sides counts only when it is the later read", () => {
  const one = { at: iso(NOW), price: null, bid: 0.4, ask: null };
  assert.deepEqual([emptied(one, iso(NOW - MIN), NOW), emptied(one, null, NOW), emptied(one, iso(NOW), NOW), emptied(one, iso(NOW + MIN), NOW), emptied(undefined, null, NOW), emptied({ ...one, ask: 0.5 }, null, NOW)], [true, true, false, false, false, false]);
});

test("the coin reason: only 'too old' is put right, only by a later answer of the last fifteen minutes", () => {
  const x = { venue: "kalshi", id: "C", priceAt: iso(NOW - 60 * MIN) } as CardIn, say = (why: "oldPrice" | "tooDear", at: string | null, priceAt = x.priceAt) => saidNoPrice(() => ({ why }), at ? { "kalshi|C": at } : {})({ ...x, priceAt }, NOW);
  assert.deepEqual(say("oldPrice", iso(NOW - MIN)), { why: "noPrice" });
  assert.deepEqual(say("tooDear", iso(NOW - MIN)), { why: "tooDear" });
  assert.deepEqual(say("oldPrice", null), { why: "oldPrice" });
  assert.deepEqual(say("oldPrice", iso(NOW - 16 * MIN)), { why: "oldPrice" });
  assert.deepEqual(say("oldPrice", iso(NOW - 2 * MIN), iso(NOW - MIN)), { why: "oldPrice" });
  const card = { card: {} } as never;
  assert.equal(saidNoPrice(() => card, { "kalshi|C": iso(NOW) })(x, NOW), card, "a card stays a card");
});

test("the count of ages: by day, kind, exchange and switch, eight days at most", () => {
  const bet = (min: number | null) => ({ kind: "nhl-spread-before", venue: "kalshi", priceAt: min == null ? null : iso(NOW - min * MIN) });
  let a: Ages | null = addAges(null, [bet(3), bet(77), bet(400), bet(null)], false, NOW);
  a = addAges(a, [bet(5)], false, NOW);
  a = addAges(a, [bet(2)], true, NOW);
  assert.deepEqual(a.days["2027-01-10"], {
    "nhl-spread-before|kalshi|off": { looks: 2, bets: 5, noTime: 1, bins: [2, 0, 0, 0, 1, 0, 1] },
    "nhl-spread-before|kalshi|on": { looks: 1, bets: 1, noTime: 0, bins: [1, 0, 0, 0, 0, 0, 0] },
  });
  for (let d = 1; d < 12; d += 1) a = addAges(a, [bet(3)], false, NOW + d * 24 * 60 * MIN);
  assert.equal(Object.keys(a.days).length, 8);
});
