// card5: the arithmetic of the 15-minute Bitcoin buys, by hand, and its figures against the entry's own words. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { finishOnce } from "../algo11/cells.ts";
import { alsoOf, buyOf, callOf, cellOf, feeEach, gains, payUpTo, quoteOf, type Ended, type Quote } from "./buys.ts";
import { BUYS_ID, JUDGE, RULE } from "./ids.ts";

const q = (bid: number | null, ask: number | null, bidSize: number | null = 50, askSize: number | null = 50): Quote => ({ bid, ask, bidSize, askSize });

test("the figures are the entry's own", () => {
  const e = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, unknown> & { id: string }> }).entries.find((x) => x.id === BUYS_ID)!;
  const rows = JSON.stringify(e.rows), pass = String(e.passRule);
  assert.match(rows, /2027-01-01 00:00 UTC/); assert.match(rows, /2027-07-01 00:00 UTC/); assert.match(rows, /20 to 120 seconds/); assert.match(rows, /at most 10 cents apart/); assert.match(rows, /5 to 95 cents/); assert.match(rows, /at least 10 contracts/); assert.match(rows, /at least 2 cents/); assert.match(rows, /at most 120 seconds/);
  assert.match(pass, /2027-07-08, on at least 1,800 buys on at least 120 days/); assert.match(pass, /t at least 2\.5/); assert.match(pass, /t at most -2/);
  assert.deepEqual([JUDGE.from, JUDGE.endsBy, JUDGE.on, JUDGE.buys, JUDGE.days, JUDGE.t, JUDGE.losesAt], ["2027-01-01T00:00:00Z", "2027-07-01T00:00:00Z", e.judgeOn!.toString().slice(0, 10), 1800, 120, 2.5, -2]);
  assert.ok(Date.parse(JUDGE.from) > Date.parse(`${e.registered as string}T00:00:00Z`), "the day after the entry's own day");
  assert.deepEqual([RULE.leaves, RULE.minPrice, RULE.maxPrice, RULE.maxSpread, RULE.contracts, RULE.firstWithinSec, RULE.laterFromSec, RULE.laterToSec], [0.02, 0.05, 0.95, 0.1, 10, 120, 20, 120]);
});

test("the days the entry says are needed follow from its own sum", () => {
  const e = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string; power?: { daysNeeded: Record<string, Record<string, number>> } }> }).entries.find((x) => x.id === BUYS_ID)!;
  for (const [m, by] of Object.entries(e.power!.daysNeeded)) for (const [g, days] of Object.entries(by)) assert.ok(Math.abs(((2.9 + 0.8416) ** 2 * 0.18) / parseInt(m) / (parseInt(g) / 100) ** 2 / days - 1) < 0.01, `${m} ${g}`);
});

test("the fee, the call and the most to pay, by hand", () => {
  // 7% x 0.5 x 0.5 x 10 = 17.5 cents, up to 18: 1.8 cents each. At 10 cents: 6.3 up to 7: 0.7 each.
  assert.deepEqual([feeEach(0.5), feeEach(0.1)].map((x) => Math.round(x * 1e6) / 1e6), [0.018, 0.007]);
  // 60 said, yes at 55: fee 7 x .2475 = 17.3 up to 18: 60 - 55 - 1.8 = 3.2. At 56 it leaves 2.2, at 57 only 1.2.
  assert.deepEqual(callOf(0.6, q(0.53, 0.55)), { side: "yes", price: 0.55, payUpTo: 0.56 });
  // 30 said, bid 35: no costs 65, fee 7 x .2275 = 15.9 up to 16: 70 - 65 - 1.6 = 3.4.
  assert.deepEqual(callOf(0.3, q(0.35, 0.37)), { side: "no", price: 0.65, payUpTo: 0.66 });
  assert.equal(payUpTo(0.02, "yes"), null);
  const why = (p: number, x: Quote) => { const c = callOf(p, x); return c.side ?? c.why; };
  assert.equal(why(0.55, q(0.53, 0.55)), "our chance leaves under 2 cents");
  assert.equal(why(0.6, q(null, 0.55)), "no bid or no ask");
  assert.equal(why(0.9, q(0.4, 0.51)), "bid and ask too far apart");
  assert.equal(why(0.9, q(0.4, 0.5)), "yes", "ten apart is allowed");
  assert.equal(why(0.6, q(0.53, 0.55, 50, 9)), "fewer than 10 on offer");
  assert.equal(why(0.6, q(0.53, 0.55, null, 10)), "yes", "only the side bought needs ten");
  assert.equal(why(0.2, q(0.02, 0.04)), "price outside 5 to 95 cents");
  assert.equal(why(NaN, q(0.4, 0.5)), "no chance of ours");
});

test("bought only at the later price, at or under the most to pay", () => {
  const c = { side: "yes" as const, payUpTo: 0.56 };
  assert.deepEqual(buyOf(c, q(0.54, 0.56), 25), { price: 0.56, fee: feeEach(0.56) });
  assert.deepEqual(buyOf(c, q(0.4, 0.5), 20), { price: 0.5, fee: 0.018 }, "a better price is taken as it is");
  const why = (x: Quote | null, s: number | null) => (buyOf(c, x, s) as { why?: string }).why;
  assert.deepEqual([why(q(0.55, 0.57), 25), why(null, null), why(q(0.5, 0.5), 19), why(q(0.5, 0.5), 121), why(q(0.5, null), 25), why(q(0.5, 0.5, 50, 3), 25)], ["the price had gone", "no later price", "later price read too soon or too late", "later price read too soon or too late", "nothing on offer later", "fewer than 10 on offer later"]);
  assert.deepEqual(buyOf({ side: "no", payUpTo: 0.66 }, q(0.35, 0.37), 30), { price: 0.65, fee: 0.016 });
});

test("an answer is read by its ticker; a bid of nothing or an ask of a dollar is no price", () => {
  const m = { ticker: "A", yes_bid_dollars: "0.5300", yes_ask_dollars: "0.5500", yes_bid_size_fp: "12.00", yes_ask_size_fp: "0.00" };
  assert.deepEqual(quoteOf({ markets: [{ ticker: "B" }, m] }, "A"), q(0.53, 0.55, 12, null));
  assert.deepEqual(quoteOf({ markets: [{ ...m, yes_bid_dollars: "0.0000", yes_ask_dollars: "1.0000" }] }, "A"), q(null, null, 12, null));
  assert.deepEqual([quoteOf({ markets: [m] }, "C"), quoteOf(null, "A"), quoteOf({}, "A")], [null, null, null]);
});

const ended = (n: number, days: number, won: (i: number) => boolean): Ended[] => Array.from({ length: n }, (_, i) => ({ day: new Date(Date.parse("2027-01-01T00:00:00Z") + (i % days) * 86_400_000).toISOString().slice(0, 10), side: i % 2 ? "no" : "yes", firstPrice: 0.49, price: 0.5, fee: 0.018, yes: won(i) === (i % 2 === 0), off: 0.0001 }));
test("the word: passes, loses money, did not pass, too few; and what stands beside it", () => {
  const word = (rows: Ended[]) => finishOnce(cellOf(rows), []).verdict;
  const hash = (i: number) => ((i * 2654435761) % 4294967296) / 4294967296;
  assert.equal(word(ended(3600, 180, (i) => hash(i + 1) < 0.62)), "PASSES");
  assert.equal(word(ended(3600, 180, (i) => hash(i + 1) < 0.4)), "LOSES MONEY");
  assert.equal(word(ended(3600, 180, (i) => hash(i + 1) < 0.52)), "DID NOT PASS");
  assert.equal(word(ended(1799, 180, (i) => hash(i + 1) < 0.4)), "TOO FEW TO TELL");
  assert.equal(word(ended(3600, 119, (i) => hash(i + 1) < 0.62)), "TOO FEW TO TELL");
  const four: Ended[] = [...ended(3, 3, () => true), { ...ended(1, 1, () => false)[0], price: null, fee: null }];
  assert.ok(gains(four).length === 3 && gains(four).every((g) => Math.abs(g.d - 0.482) < 1e-12), "a call not bought is no case");
  const a = alsoOf(four);
  assert.deepEqual([a.atFirstPrice.buys, a.notBoughtAtFirstPrice.buys, a.perDollarPutIn, a.yes.buys, a.no.buys, a.under20.buys, a.from20to80.buys], [3, 1, Math.round((0.482 / 0.518) * 1e4) / 1e4, 2, 1, 0, 3]);
  assert.doesNotMatch(JSON.stringify([a, alsoOf([]), cellOf([])]), /NaN|Infinity/);
});
