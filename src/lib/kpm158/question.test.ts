// kpm158: the two readings of a coin question on real titles kept from the site's own boards on 30 and 31 December 2026. What
// each should be was taken from the exchange's own ticker (Kalshi) or worked out by hand by kind of title, not from the readers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isRead, readCoin, type CoinQuestion } from "./question.ts";
import { readA } from "./read-a.ts";
import { readB } from "./read-b.ts";

type Want = "no" | [coin: string, lo: number | null, hi: number | null, end: string, source: string];
const CASES = (JSON.parse(readFileSync(new URL("./fixtures/coin-questions.json", import.meta.url), "utf8")) as Array<[string, string, string, string, string, Want]>)
  .map(([venue, event, outcome, closes, rule, want]) => ({ q: { venue, event, outcome, closes, rule }, want }));

test("over 300 real titles: every one that ends at a time is read right by both programs, and none of the others is read", () => {
  assert.ok(CASES.length >= 300, `${CASES.length}`);
  assert.ok(CASES.filter((c) => c.want !== "no").length >= 200);
  for (const { q, want } of CASES) {
    const got = readCoin(q), b = readB(q);
    if (want === "no") { assert.ok(!isRead(got), `${q.event} | ${q.outcome}`); assert.equal(b, null, `B: ${q.event} | ${q.outcome}`); continue; }
    const w = { coin: want[0], lo: want[1], hi: want[2], end: Date.parse(want[3]), source: want[4] };
    assert.deepEqual(got, w, `${q.event} | ${q.outcome}`);
    assert.deepEqual(b, w);
  }
});

const cf = (over: Partial<CoinQuestion> = {}): CoinQuestion => ({ venue: "kalshi", event: "BTC price on Jul 1, 2027 at 5pm EDT? (On Jul 1, 2027 at 5pm EDT)", outcome: "$46,250 or above", closes: "2027-07-01T21:00:00.000Z", rule: "If the simple average of the sixty seconds of CF Benchmarks' Bitcoin Real-Time Index (BRTI) before 5 PM EDT is above 46249.99 at 5 PM EDT on Jul 1, 2027, then the market resolves to Yes.", ...over });
const bn = (over: Partial<CoinQuestion> = {}): CoinQuestion => ({ venue: "polymarket", event: "Bitcoin above ___ on July 1?", outcome: "52,000", closes: "2027-07-01T16:00:00.000Z", rule: 'This market will resolve to "Yes" if the Binance 1 minute candle for BTC/USDT closing at 12:00 in the ET timezone (noon) on the date specified in the title has a final "Close" price higher than the price specified in the title. Otherwise, this market will resolve to "No".', ...over });

test("summer time, a price under a level, and the full stored rule", () => {
  assert.deepEqual(readCoin(cf()), { coin: "BTC", lo: 46249.99, hi: null, end: Date.parse("2027-07-01T21:00Z"), source: "cf" });
  assert.deepEqual(readCoin(bn()), { coin: "BTC", lo: 52000, hi: null, end: Date.parse("2027-07-01T16:00Z"), source: "binance" });
  assert.deepEqual(readCoin(cf({ outcome: "$44,999.99 or below", rule: cf().rule!.replace("above 46249.99", "below 45000.00") })), { coin: "BTC", lo: null, hi: 45000, end: Date.parse("2027-07-01T21:00Z"), source: "cf" });
});

test("not sure is an answer: whatever is missing, cut off or does not agree gets no chance", () => {
  const no = (q: CoinQuestion, why: string) => assert.ok(!isRead(readCoin(q)), why);
  no(cf({ rule: null }), "no rule");
  no(cf({ rule: cf().rule!.slice(0, 120) + "…" }), "cut before the level");
  no(cf({ outcome: "$47,250 or above" }), "title and rule differ");
  no(cf({ outcome: "$46,250 or below" }), "the side differs");
  no(cf({ closes: "2027-07-01T20:00:00.000Z" }), "an hour apart");
  no(cf({ closes: "2027-07-02T21:00:00.000Z" }), "a day apart");
  no(cf({ closes: null }), "no close");
  no(cf({ event: "ETH price on Jul 1, 2027 at 5pm EDT?" }), "two coins");
  no(cf({ rule: cf().rule!.replace("CF Benchmarks'", "Coinbase's") }), "another source");
  no(cf({ rule: cf().rule!.replace("sixty seconds", "whole day") }), "another average");
  no(bn({ rule: bn().rule!.replace("12:00 in the ET timezone (noon)", "12:00 in the UTC timezone") }), "another time zone");
  no(bn({ rule: bn().rule!.replace("BTC/USDT", "ETH/USDT") }), "another coin in the rule");
  no(bn({ outcome: "No" }), "no level");
  no(bn({ event: "Bitcoin above ___ in July?" }), "no day");
  no(bn({ rule: 'This market will resolve to "Yes" if any Binance 1 minute candle for BTC/USDT on the date specified in the title has a final "High" price above it.' }), "touches");
  no({ ...cf(), venue: "another" }, "another exchange");
});

test("what is left out is named", () => {
  const left = (event: string, rule = "x") => readA({ venue: "kalshi", event, outcome: "Yes", closes: "2027-01-01T05:00:00Z", rule });
  assert.deepEqual(left("Will BTC hit $45,000 before $55,000?"), { left: "which is reached first" });
  assert.deepEqual(left("What price will Bitcoin hit in December?"), { left: "touches at any time" });
  assert.deepEqual(left("Bitcoin Up or Down on December 30?"), { left: "up or down" });
  assert.deepEqual(left("SOL price on Dec 30, 2026 at 5pm EST?"), { left: "another coin" });
});
