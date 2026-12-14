// The "Tightest Bollinger bands" list's math on fixtures (bbsqueeze stage a): width, the percentile against the stock's
// own past 250 sessions, the count of days in the squeeze, the filters and the sort. The percentile and day count are
// checked against a naive re-computation written here from the definitions, not against the library it calls.
//   node --experimental-strip-types --test src/lib/bb-squeeze.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { BB, bandPlace, buildView, byTightest, inPrice, meanVolume20, readingOf } from "./bb-squeeze.ts";

const days = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2025, 0, 1) + i * 86400_000).toISOString().slice(0, 10));

/** A seeded walk with a volatility schedule: amp(i) is the size of bar i's move. */
function walk(n: number, amp: (i: number) => number, seed = 7, start = 50): number[] {
  let x = seed;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const c: number[] = [start];
  for (let i = 1; i < n; i++) c.push(Math.max(1, c[i - 1] * (1 + amp(i) * (rnd() - 0.5))));
  return c;
}

/** The definitions, written out naively: width, percentile among the previous 250 widths, days at or under 20%. */
function naive(c: number[]) {
  const w: Array<number | null> = c.map((_, i) => {
    if (i < 19) return null;
    const win = c.slice(i - 19, i + 1);
    const m = win.reduce((s, v) => s + v, 0) / 20;
    const sd = Math.sqrt(win.reduce((s, v) => s + (v - m) ** 2, 0) / 20);
    return (4 * sd) / m;
  });
  const p = w.map((cur, i) => {
    if (cur == null) return null;
    const past = w.slice(Math.max(0, i - 250), i).filter((v): v is number => v != null);
    return past.length >= 250 ? past.filter((v) => v < cur).length / past.length : null;
  });
  let d = 0;
  for (let i = c.length - 1; i >= 0 && p[i] != null && p[i]! <= 0.2; i--) d++;
  return { w: w[c.length - 1], p: p[c.length - 1], d };
}

test("width is the band's span over its 20-session average: 10/12 alternating gives 4 x 1 / 11", () => {
  const c = Array.from({ length: 300 }, (_, i) => (i % 2 ? 12 : 10));
  const d = days(300);
  const got = readingOf({ d, c }, d[299]);
  assert.ok(got.ok);
  if (!got.ok) return;
  assert.ok(Math.abs(got.r.width - 4 / 11) < 1e-12, String(got.r.width));
  // %b of a close of 12 in a band 11 +/- 2: (12 - 9) / 4.
  assert.ok(Math.abs(got.r.pctB - 0.75) < 1e-12);
});

test("a quiet spell after a busy year: the last bar is narrower than nearly all of its past year, and the day count matches the definition", () => {
  const n = 320;
  const c = walk(n, (i) => (i < 290 ? 0.06 : 0.008));
  const d = days(n);
  const got = readingOf({ d, c }, d[n - 1]);
  assert.ok(got.ok);
  if (!got.ok) return;
  const want = naive(c);
  assert.ok(Math.abs(got.r.width - want.w!) < 1e-9);
  assert.equal(got.r.pct, want.p);
  assert.equal(got.r.days, want.d);
  assert.ok(got.r.pct <= 0.05, `pct ${got.r.pct}`);
  assert.ok(got.r.days >= 11 && got.r.days <= 31, `days ${got.r.days}`);
});

test("a busy spell after a quiet year: the widest of its year, 0 days in the squeeze", () => {
  const n = 320;
  const c = walk(n, (i) => (i < 290 ? 0.008 : 0.08), 11);
  const d = days(n);
  const got = readingOf({ d, c }, d[n - 1]);
  assert.ok(got.ok);
  if (!got.ok) return;
  const want = naive(c);
  assert.equal(got.r.pct, want.p);
  assert.ok(got.r.pct >= 0.9);
  assert.equal(got.r.days, 0);
});

test("random walks: percentile and day count agree with the naive definition on many seeds", () => {
  for (let seed = 1; seed <= 25; seed++) {
    const n = 280 + seed;
    const c = walk(n, (i) => 0.02 + 0.03 * Math.abs(Math.sin(i / (9 + seed))), seed);
    const d = days(n);
    const got = readingOf({ d, c }, d[n - 1]);
    const want = naive(c);
    assert.ok(got.ok, `seed ${seed}`);
    if (!got.ok) continue;
    assert.equal(got.r.pct, want.p, `seed ${seed}`);
    assert.equal(got.r.days, want.d, `seed ${seed}`);
  }
});

test("rows left out: not on the stored day, under $5, short of a year of widths, or with an unexplained 30% jump", () => {
  const d = days(300);
  const ok = walk(300, () => 0.02);
  assert.equal(readingOf({ d, c: ok }, "2099-01-01").ok, false);
  const cheap = ok.map((v) => v / 20);
  assert.deepEqual(readingOf({ d, c: cheap }, d[299]), { ok: false, why: "under5" });
  const shortC = ok.slice(0, BB.n + BB.minPast - 1);
  const shortD = d.slice(0, shortC.length);
  assert.deepEqual(readingOf({ d: shortD, c: shortC }, shortD[shortD.length - 1]), { ok: false, why: "short" });
  const fullD = d.slice(0, BB.n + BB.minPast);
  assert.equal(readingOf({ d: fullD, c: ok.slice(0, fullD.length) }, fullD[fullD.length - 1]).ok, true, "20 + 250 sessions is enough");
  const jump = ok.map((v, i) => (i >= 150 ? v * 2 : v));
  assert.deepEqual(readingOf({ d, c: jump }, d[299]), { ok: false, why: "suspect" });
});

test("sort: the lowest percentile first, then the narrowest band, then the symbol", () => {
  const rows = [
    { s: "B", pct: 0.1, width: 0.05 },
    { s: "A", pct: 0.1, width: 0.05 },
    { s: "C", pct: 0, width: 0.2 },
    { s: "D", pct: 0.1, width: 0.01 },
  ];
  assert.deepEqual([...rows].sort(byTightest).map((r) => r.s), ["C", "D", "A", "B"]);
});

test("the view: universe members only, counts of what was left out, the tightest first, volume from 20 stored days", () => {
  const n = 300;
  const d = days(n);
  const day = d[n - 1];
  const series = new Map([
    ["QUIET", { d, c: walk(n, (i) => (i < 280 ? 0.05 : 0.005), 3) }],
    ["BUSY", { d, c: walk(n, (i) => (i < 280 ? 0.005 : 0.05), 4) }],
    ["CHEAP", { d, c: walk(n, () => 0.02, 5, 2) }],
    ["GONE", { d: d.slice(0, n - 1), c: walk(n - 1, () => 0.02, 6) }],
    ["NOTLISTED", { d, c: walk(n, () => 0.02, 8) }],
  ]);
  const markets = ["QUIET", "BUSY", "CHEAP", "GONE"].map((s) => ({ s, n: `${s} Inc.`, sec: "Technology" }));
  const vols = new Map([["QUIET", Array.from({ length: 25 }, (_, i) => (i < 5 ? 1e9 : 1000))], ["BUSY", [1, 2, 3]]]);
  const v = buildView(series, markets, day, vols, new Date("2026-12-14T23:00:00Z"));
  assert.equal(v.scanned, 3);
  assert.equal(v.eligible, 2);
  assert.equal(v.under5, 1);
  assert.deepEqual(v.rows.map((r) => r.s), ["QUIET", "BUSY"]);
  assert.equal(v.rows[0].vol20, 1000, "the last 20 stored volumes only");
  assert.equal(v.rows[1].vol20, null, "fewer than 20 stored: none shown");
  assert.equal(v.inSqueeze, 1);
});

test("filters and words: price bands and where the close sits in the band", () => {
  assert.equal(inPrice(19.99, "5-20"), true);
  assert.equal(inPrice(20, "5-20"), false);
  assert.equal(inPrice(20, "20-100"), true);
  assert.equal(inPrice(100, "100+"), true);
  assert.equal(inPrice(7, "any"), true);
  assert.equal(bandPlace(1.2), "above the upper band");
  assert.equal(bandPlace(-0.1), "below the lower band");
  assert.equal(bandPlace(0.5), "mid-band");
  assert.equal(meanVolume20(Array.from({ length: 19 }, () => 5)), null);
});
