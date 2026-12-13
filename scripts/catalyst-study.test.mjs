// Fixtures for the event study of register entries 2026-12-13-catalysts4-event-study and -after-the-news
// (scripts/catalyst-study-lib.mjs). Synthetic price series only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addBase, afterNet, afterPart, cellFigures, dvBucket, eventAt, h1Cell, judgeCells, judgeParts, listingRows, matchSurprise, priceBucket, windowAt } from "./catalyst-study-lib.mjs";

function series(n, { from = "2015-01-01", price = 20, volume = 100_000 } = {}) {
  const dates = [], close = [], vol = [];
  let d = Date.parse(`${from}T00:00:00Z`);
  for (let i = 0; i < n; i++) {
    dates.push(new Date(d).toISOString().slice(0, 10));
    close.push(price * (1 + 0.005 * Math.sin(i)));
    vol.push(volume);
    d += 86400000;
  }
  return { symbol: "T", dates, close, volume: vol };
}

test("buckets: dollar volume and price edges", () => {
  assert.equal(dvBucket(999_999), 0);
  assert.equal(dvBucket(1e6), 1);
  assert.equal(dvBucket(5e7), 2);
  assert.equal(dvBucket(1e8), 3);
  assert.equal(priceBucket(9.99), 0);
  assert.equal(priceBucket(10), 1);
});

test("a window needs 20 rows of close and volume before it, a close after, and $1+", () => {
  const p = series(60);
  assert.equal(windowAt(p, 19), null, "too early");
  assert.ok(windowAt(p, 20));
  assert.equal(windowAt(p, 59), null, "no row after");
  p.volume[15] = null;
  assert.equal(windowAt(p, 30), null, "a missing volume in the 20 rows refuses the window");
  const cheap = series(60, { price: 0.8 });
  assert.equal(windowAt(cheap, 30), null, "under $1");
  const w = windowAt(series(60, { price: 20, volume: 100_000 }), 30);
  assert.ok(Math.abs(w.dv - 2_000_000) < 20_000, "dollar volume is close x volume averaged");
});

test("an event: reaction, run-up share, held, volume ratio, placebo", () => {
  const p = series(80);
  const k = 40;
  for (let i = k; i < 80; i++) p.close[i] = p.close[i] * 1.3; // a 30% jump from day k that holds
  p.volume[k] = 500_000; p.volume[k + 1] = 300_000;
  const e = eventAt(p, k);
  assert.ok(Math.abs(e.R - Math.log(1.3 * p.close[k + 1] / 1.3 / p.close[k - 1])) < 1e-9);
  assert.ok(e.R > 0.25);
  assert.equal(e.held5, true);
  assert.equal(e.held20, true);
  assert.ok(e.runup < 0.2, "little of the move came before");
  assert.equal(e.volRatio, 4);
  assert.ok(Math.abs(e.placebo) < 0.05, "ten sessions later is an ordinary window");
  const fade = series(80);
  for (let i = k; i < k + 3; i++) fade.close[i] *= 1.3;
  assert.equal(eventAt(fade, k).held5, false, "a move that is given back did not hold");
});

test("base windows skip rows within 5 sessions of a listing and are counted per bucket and quarter", () => {
  const p = series(100);
  const acc = { total: {}, byQ: {} };
  addBase(acc, p, [50]);
  const all = { total: {}, byQ: {} };
  addBase(all, p, []);
  assert.equal(all.total.dv1.n - acc.total.dv1.n, 11);
  assert.equal(acc.total.p1.n, acc.total.dv1.n);
});

test("listings: repeats dropped, missing rows counted; surprises matched within 3 days", () => {
  const p = series(100);
  const lr = listingRows(p, [p.dates[30], p.dates[35], "1999-01-01", p.dates[70]]);
  assert.equal(lr.repeat, 1);
  assert.equal(lr.noRow, 1);
  assert.deepEqual(lr.rows, [30, 70]);
  const m = matchSurprise(p, lr.kept, [{ date: p.dates[32], pct: 4 }, { date: p.dates[70], pct: -2 }, { date: p.dates[90], pct: 0 }]);
  assert.deepEqual(m.out, [{ k: 30, kind: "beat" }, { k: 70, kind: "miss" }]);
  assert.equal(m.unmatched, 1);
});

test("H1: a cell with many 25% moves against a quiet base passes; a quiet cell does not; under 30 is too few", () => {
  const base = { total: { dv1: { n: 1000, big: 10 } }, byQ: { dv1: {} } };
  for (let y = 2015; y < 2025; y++) for (let q = 1; q <= 4; q++) base.byQ.dv1[`${y}Q${q}`] = { n: 100, big: 1 };
  const ev = (i, R) => ({ d: `${2015 + Math.floor(i / 40) % 10}-${String(1 + (i % 12)).padStart(2, "0")}-15`, q: `${2015 + Math.floor(i / 40) % 10}Q${1 + Math.floor((i % 12) / 3)}`, R });
  const loud = Array.from({ length: 400 }, (_, i) => ev(i, i % 4 === 0 ? 0.4 : 0.02));
  const quiet = Array.from({ length: 400 }, (_, i) => ev(i, 0.02));
  const few = Array.from({ length: 20 }, (_, i) => ev(i, 0.4));
  const cells = judgeCells([{ h1: h1Cell(loud, base, "dv1") }, { h1: h1Cell(quiet, base, "dv1") }, { h1: h1Cell(few, base, "dv1") }]);
  assert.equal(cells[0].h1.verdict, "passed");
  assert.equal(cells[1].h1.verdict, "did not pass");
  assert.equal(cells[2].h1.verdict, "too few to tell");
  assert.ok(cells[0].h1.ratio > 20);
});

test("after the news: net is signed, SPY-relative and costed; under 8 quarters is too few", () => {
  const p = series(60, { price: 20 });
  const spy = new Map(p.dates.map((d) => [d, 100]));
  p.close[30 + 1 + 20] = p.close[31] * Math.exp(0.1);
  const long = afterNet(p, spy, 30, 1, 20);
  assert.ok(Math.abs(long - (0.1 - 0.005)) < 1e-9);
  const short = afterNet(p, spy, 30, -1, 20);
  assert.ok(Math.abs(short - (-0.1 - 0.005)) < 1e-9);
  const under = series(60, { price: 5 });
  assert.ok(Math.abs(afterNet(under, spy, 30, 1, 20) - (Math.log(under.close[51] / under.close[31]) - 0.02)) < 1e-9, "2% under $10");
  const rows = (qs, net) => qs.flatMap((q) => Array.from({ length: 12 }, () => ({ q, net })));
  const few = afterPart(rows(["2020Q1", "2020Q2"], 0.05));
  assert.equal(few.tested, false);
  const qs = Array.from({ length: 12 }, (_, i) => `${2015 + Math.floor(i / 4)}Q${1 + (i % 4)}`);
  const good = afterPart(rows(qs, 0.05).map((r, i) => ({ ...r, net: r.net + (i % 2 ? 0.01 : -0.01) * (1 + (i % 5)) })));
  const parts = [{ r20: good }, { r20: few }];
  assert.equal(judgeParts(parts), "passed in part");
  assert.equal(parts[0].verdict, "passed");
  assert.equal(parts[1].verdict, "too few to tell");
});

test("cell figures: shares, held, run-up", () => {
  const f = cellFigures([
    { d: "2020-01-02", R: 0.3, m5: 0.3, m20: 0.2, held5: true, held20: false, runup: 0.1, volRatio: 3 },
    { d: "2020-02-02", R: -0.12, m5: -0.1, m20: -0.05, held5: true, held20: null, runup: 0.5, volRatio: 2 },
    { d: "2020-03-02", R: 0.01, m5: 0.0, m20: 0.01, held5: null, held20: null, runup: null, volRatio: null },
  ]);
  assert.equal(f.n, 3);
  assert.equal(f.share25, 0.3333);
  assert.equal(f.share10, 0.6667);
  assert.equal(f.big25Up, 1);
  assert.equal(f.held5, 1);
  assert.equal(f.held20N, 1);
  assert.equal(f.first, "2020-01-02");
  assert.equal(f.last, "2020-03-02");
});
