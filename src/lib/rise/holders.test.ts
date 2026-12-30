// rise2 item a: earlier companies under a ticker, gaps and splits stored twice, on made-up histories (holders.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { sessionNumber } from "./bars.ts";
import * as H from "./holders.ts";

const days = H.tradingDays("2024-01-02", "2025-06-30");
/** A close for each day of a made-up company: every day moves a little, by the company's own pattern. */
const path = (n: number, from: number, seed: number) => { let x = from; return Array.from({ length: n }, (_, i) => (x *= 1 + (((i * seed) % 7) - 3) / 100)); };
const series = (idx: number[], c: number[]): H.Series => ({ d: idx.map((i) => days[i]), no: idx.map((i) => sessionNumber(days[i])), c });
const upTo = (n: number, from = 0) => Array.from({ length: n - from }, (_, i) => from + i);
const file = (first: string | null, idx: number[], c: number[]): H.Second => ({ first, close: new Map(idx.map((i, k) => [days[i], c[k]])) });
const none: ReadonlySet<string> = new Set();
const one = path(300, 50, 5), two = path(300, 20, 3);

test("trading days leave out weekends and holidays, and number them one apart", () => {
  assert.ok(!days.includes("2024-01-15") && !days.includes("2024-01-06") && !days.includes("2025-01-09"));
  assert.ok(days.every((d, i) => !i || sessionNumber(d) - sessionNumber(days[i - 1]) === 1));
});

test("a first trade day after a long gap cuts the history, and the stretch before is an earlier company", () => {
  const idx = [...upTo(100), ...upTo(300, 200)], s = series(idx, idx.map((i) => (i < 100 ? one[i] : two[i])));
  const cuts = H.cutsOf(s, file(days[200], [], []), none);
  assert.deepEqual(cuts, [{ at: 100, why: "first trade day", before: "earlier" }]);
  assert.deepEqual(H.stretchesOf(s.d.length, cuts), [{ from: 0, to: 100, holder: "earlier" }, { from: 100, to: 200, holder: "today" }]);
});

test("a late first trade day with no gap and no step says nothing certain", () => {
  const s = series(upTo(300), one);
  assert.deepEqual(H.cutsOf(s, file(days[60], [], []), none).map((c) => [c.at, c.before]), [[60, "not settled"]]);
  assert.deepEqual(H.cutsOf(s, file(days[3], [], []), none), [], "a few days are no other company");
});

test("a long gap: the same company when the second source moved alike before it, another when not, open without one", () => {
  const idx = [...upTo(100), ...upTo(300, 200)], same = series(idx, idx.map((i) => one[i]));
  assert.deepEqual(H.cutsOf(same, file("1990-01-02", upTo(300), one), none), []);
  assert.deepEqual(H.gapKinds(same, file("1990-01-02", upTo(300), one), none, [], days).map((g) => [g.sessions, g.kind]), [[100, "lost data"]]);
  assert.deepEqual(H.cutsOf(same, file("1990-01-02", upTo(300), two), none).map((c) => [c.at, c.before]).at(-1), [100, "earlier"]);
  assert.deepEqual(H.cutsOf(same, null, none).map((c) => [c.at, c.before]), [[100, "not settled"]]);
});

test("a gap that ten listings share to the day is the store's own and cuts nothing", () => {
  const idx = [...upTo(100), ...upTo(300, 200)], s = series(idx, idx.map((i) => one[i]));
  const out = H.outages(Array.from({ length: 10 }, () => s));
  assert.equal(out.size, 1);
  assert.deepEqual(H.cutsOf(s, null, out), []);
  assert.equal(H.gapKinds(s, null, out, [], days)[0].kind, "store outage");
  assert.equal(H.outages(Array.from({ length: 9 }, () => s)).size, 0);
});

test("a ticker that passed on with no gap is cut where the prices become today's company's", () => {
  const s = series(upTo(300), upTo(300).map((i) => (i < 150 ? one[i] : two[i])));
  assert.deepEqual(H.cutsOf(s, file("1990-01-02", upTo(300), two), none), [{ at: 150, why: "other prices", before: "earlier" }]);
});

test("wrong prices inside a good history are named, not taken for another company", () => {
  const c = one.map((x, i) => (i >= 200 && i < 240 ? two[i] : x)), s = series(upTo(300), c), y = file("1990-01-02", upTo(300), one);
  const o = H.otherPrices(s, y!.close);
  assert.deepEqual([o?.between, o?.days.length, o?.days[0]], [true, 40, 200]);
  assert.deepEqual(H.cutsOf(s, y, none), []);
});

test("a stock stored to the cent and a wrong share basis are the same company still", () => {
  const cheap = path(300, 0.4, 5), y = file("1990-01-02", upTo(300), cheap);
  assert.deepEqual(H.cutsOf(series(upTo(300), cheap.map((x) => Math.round(x * 100) / 100)), y, none), []);
  assert.equal(H.otherPrices(series(upTo(300), one.map((x) => x * 4)), file(null, upTo(300), one)!.close), null);
});

test("what lies before an earlier company is an earlier company's too", () => {
  assert.deepEqual(H.stretchesOf(9, [{ at: 3, why: "long gap", before: "not settled" }, { at: 6, why: "first trade day", before: "earlier" }]).map((x) => x.holder), ["earlier", "earlier", "today"]);
  assert.deepEqual(H.stretchesOf(9, [{ at: 3, why: "long gap", before: "earlier" }, { at: 6, why: "long gap", before: "not settled" }]).map((x) => x.holder), ["earlier", "not settled", "today"]);
});

test("a split stored twice counts once; two different ones and two far apart stay", () => {
  assert.deepEqual(H.splitsOnce([1, 2, 14, 15], [1, 2, 2, 1]), [1, 1, 2, 1]);
  assert.deepEqual(H.splitsOnce([1, 2], [2, 3]), [2, 3]);
  assert.deepEqual(H.splitsOnce([1, 40], [2, 2]), [2, 2]);
});

test("SPY's missing day takes the second source's close only where the two agree around it", () => {
  const d = days.slice(0, 20), spy = path(20, 400, 5), y = new Map(d.map((x, i) => [x, spy[i]])), store = new Map([...y].filter(([x]) => x !== d[10]));
  assert.deepEqual(H.spyOn(d, store, y).filled, [d[10]]);
  assert.equal(H.spyOn(d, store, y).c[10], spy[10]);
  const off = H.spyOn(d, store, new Map([...y].map(([x, c]) => [x, x === d[12] ? c * 1.01 : c])));
  assert.deepEqual([off.empty, Number.isNaN(off.c[10])], [[d[10]], true]);
});

test("the second source speaks only when it holds both ends", () => {
  const y = new Map([[days[0], 10], [days[5], 10.4]]);
  assert.equal(H.growthApart(y, days[0], days[5], 0.8), true);
  assert.equal(H.growthApart(y, days[0], days[5], 0.05), false);
  assert.equal(H.growthApart(y, days[0], days[6], 0.8), false);
});
