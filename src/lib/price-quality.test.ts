// The shared bad-print filter and quote check, on hand-written Yahoo chart answers. Pure.
//
//   node --experimental-strip-types --test src/lib/price-quality.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanBars, parseYahooDaily, quoteCheck, sourceTime, SPIKE_RATIO } from "./price-quality.ts";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/price-quality/${name}`, import.meta.url), "utf8")) as unknown;
const D = 86400_000;

test("a Yahoo answer with every kind of bad print: missing and zero closes, a spike, a repeated and out-of-order row", () => {
  const got = parseYahooDaily(fixture("yahoo-bad-prints.json"))!;
  assert.deepEqual(got.bars.map((b) => b.c), [100, 101, 102, 103, 104]);
  // Oldest first, strictly increasing times.
  for (let i = 1; i < got.bars.length; i++) assert.ok(got.bars[i].t > got.bars[i - 1].t);
  assert.deepEqual(got.dropped.map((d) => d.why).sort(), ["not a price", "not a price", "repeated time", "spike"]);
  assert.equal(got.dropped.find((d) => d.why === "spike")!.c, 520);
  // The repeated row is the earlier one sent (103.5); the later one (104) is kept.
  assert.equal(got.dropped.find((d) => d.why === "repeated time")!.c, 103.5);
  // A high under the close is bounded by the close.
  assert.equal(got.bars[1].h, 101);
  assert.equal(got.price, 104);
  assert.equal(got.previousClose, 103);
  assert.equal(got.timezone, "America/New_York");
  assert.ok(got.time != null && got.time > got.bars[got.bars.length - 1].t);
});

test("a spike next to a split the answer reports is kept; a zero price and time read as missing, never 1970", () => {
  const got = parseYahooDaily(fixture("yahoo-split-spike.json"))!;
  assert.deepEqual(got.bars.map((b) => b.c), [2, 2.1, 21, 2.2]);
  assert.equal(got.dropped.length, 0);
  assert.equal(got.price, null);
  assert.equal(got.time, null);
  assert.equal(parseYahooDaily({ chart: { result: [] } }), null);
  assert.equal(parseYahooDaily(null), null);
});

test("cleanBars: a real jump that holds is kept, a one-day drop to a fifth is not, edge bars are never judged", () => {
  const bars = (cs: number[]) => cs.map((c, i) => ({ t: i * D, c }));
  // A stock that quintuples and stays there: the next close stays near the jump, so it is real.
  assert.deepEqual(cleanBars(bars([10, 10, 55, 54, 56])).bars.map((b) => b.c), [10, 10, 55, 54, 56]);
  // A print at a fifth of both neighbours.
  const dip = cleanBars(bars([10, 10.2, 2, 10.1, 10.3]));
  assert.deepEqual(dip.bars.map((b) => b.c), [10, 10.2, 10.1, 10.3]);
  assert.equal(dip.dropped[0].why, "spike");
  // First and last bars have one neighbour: left alone (the quote check covers the newest).
  assert.deepEqual(cleanBars(bars([60, 10, 10, 10, 1])).bars.length, 5);
  // Just under the ratio stays.
  assert.equal(cleanBars(bars([10, 10, 10 * SPIKE_RATIO - 0.01, 10, 10])).dropped.length, 0);
  // NaN, Infinity and negative closes.
  assert.equal(cleanBars([{ t: 0, c: NaN }, { t: D, c: -1 }, { t: 2 * D, c: Infinity }, { t: 3 * D, c: 5 }]).bars.length, 1);
  // Two spikes in a row are both judged against the last kept bar and the next bar.
  assert.deepEqual(cleanBars(bars([10, 10, 80, 10, 10])).bars.map((b) => b.c), [10, 10, 10, 10]);
});

test("quoteCheck: a quote five times or a fifth of the close is a bad print; ordinary moves pass; no close passes", () => {
  assert.deepEqual(quoteCheck(100, 98), { ok: true });
  assert.deepEqual(quoteCheck(49, 100), { ok: true });
  assert.equal(quoteCheck(500, 100).ok, false);
  assert.match((quoteCheck(500, 100) as { why: string }).why, /5\.0 times the last close/);
  assert.match((quoteCheck(10, 100) as { why: string }).why, /10% of the last close/);
  assert.equal(quoteCheck(0, 100).ok, false);
  assert.equal(quoteCheck(NaN, 100).ok, false);
  assert.deepEqual(quoteCheck(100, null), { ok: true });
});

test("sourceTime: zero, missing and pre-2000 times are null", () => {
  assert.equal(sourceTime(0), null);
  assert.equal(sourceTime(undefined), null);
  assert.equal(sourceTime(1000), null);
  assert.equal(sourceTime(Date.parse("2026-12-05T00:00:00Z")), Date.parse("2026-12-05T00:00:00Z"));
});

test("open, volume, splits and dividends are read when the answer gives them; an open outside the day's range is bounded", () => {
  const got = parseYahooDaily({
    chart: {
      result: [
        {
          meta: {},
          timestamp: [1000, 87400],
          events: { splits: { a: { date: 87400, numerator: 4, denominator: 1 } }, dividends: { b: { date: 1000, amount: 0.25 }, c: { date: 5, amount: 0 } } },
          indicators: { quote: [{ open: [9.5, 30], high: [11, 12], low: [9, 10], close: [10, 11], volume: [500, null] }] },
        },
      ],
    },
  })!;
  assert.equal(got.bars[0].o, 9.5);
  assert.equal(got.bars[0].v, 500);
  assert.equal(got.bars[1].o, 12);
  assert.equal(got.bars[1].v, undefined);
  assert.deepEqual(got.events.splits, [{ t: 87400_000, ratio: 4 }]);
  assert.deepEqual(got.events.dividends, [{ t: 1000_000, amount: 0.25 }]);
});
