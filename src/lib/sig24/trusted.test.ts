// sig24: the shapes found in the store on 2026-12-30, with made-up prices (the stored rows are licensed): AAPL (a split
// applied twice), HDV (a split that is stored and not in the closes' basis at the join), PANW (a stretch at another basis that
// no stored split explains), RTX (another listing's rows on some days of 2026).
import assert from "node:assert/strict";
import { test } from "node:test";
import { olderPart, packBars, unpackBars, type Bar } from "../marketstack.ts";
import { historyNote, historyView } from "../ms-explorer.ts";
import { cutText, mayCopy, trustedCloses } from "./trusted.ts";

const dayAfter = (from: string, n: number) => { const out: string[] = []; for (let t = Date.parse(`${from}T00:00:00Z`); out.length < n; t += 86_400_000) { const w = new Date(t).getUTCDay(); if (w !== 0 && w !== 6) out.push(new Date(t).toISOString().slice(0, 10)); } return out; };
const bar = (day: string, close: number, x: Partial<Bar> = {}): Bar => ({ symbol: "T", day, open: close, high: close * 1.01, low: close * 0.99, close, volume: 1_000_000, adjClose: close, splitFactor: 1, dividend: 0, exchange: "XNYS", currency: "USD", ...x });
const wave = (i: number) => 100 + 3 * Math.sin(i / 5);
const D = dayAfter("2016-01-04", 200), JOIN = D[100];
const near = (a: number, b: number) => assert.ok(Math.abs(a / b - 1) < 1e-9, `${a} against ${b}`);

test("AAPL's shape: closes already on the new basis with the split factor applied again are put back, in the older part too", () => {
  // The 4-for-1 on day 150 is already in every stored close; its factor would divide them all by 4 once more.
  const bars = D.map((d, i) => bar(d, wave(i), i === 150 ? { splitFactor: 4 } : {}));
  const chart = new Map(D.slice(100).map((d, i) => [d, wave(i + 100)]));
  const p = olderPart(bars, JOIN, chart);
  assert.equal(p.cut, null);
  assert.equal(p.bars.length, 100);
  p.bars.forEach((b, i) => { near(b.c, wave(i)); assert.ok(b.h! >= b.c && b.l! <= b.c); });
});

test("HDV's shape: the older part is on another share basis than the chart at the join, so none of it is drawn, and the chart says so", () => {
  const bars = D.map((d, i) => bar(d, wave(i)));
  const chart = new Map(D.slice(100).map((d, i) => [d, wave(i + 100) * 5]));
  const p = olderPart(bars, JOIN, chart);
  assert.deepEqual([p.bars.length, p.cut?.why, p.cut?.days], [0, "basis", 100]);
  assert.match(cutText(p.cut, "Marketstack"), /^100 older closes from Marketstack left out: they do not agree/);
  assert.equal(olderPart(bars, JOIN, new Map()).bars.length, 100, "no chart closes: nothing to compare");
  assert.equal(olderPart(bars, JOIN, new Map([[D[100], wave(100)], [D[101], wave(101)]])).bars.length, 0, "two shared days confirm nothing");
});

test("PANW's shape: a stretch at a sixth of its price that no stored split explains starts the older part after it", () => {
  const bars = D.map((d, i) => bar(d, i >= 20 && i < 90 ? wave(i) / 5.9 : wave(i)));
  const p = olderPart(bars, JOIN, new Map(D.slice(100).map((d, i) => [d, wave(i + 100)])));
  assert.deepEqual([p.cut?.why, p.cut?.from, p.bars.length], ["step", D[90], 10]);
  assert.match(cutText(p.cut, "Marketstack"), new RegExp(`90 older closes from Marketstack left out, before ${D[90]}: a price step`));
});

test("a large move both sources show stays, and a small split's step cuts even with no second source", () => {
  const rows = D.map((d, i) => ({ day: d, close: i < 120 ? 100 : 40 }));
  assert.equal(trustedCloses(rows, new Map(), new Map(rows.slice(100).map((r) => [r.day, r.close]))).cut, null);
  assert.equal(trustedCloses(rows, new Map(), null).cut, null, "nothing to compare with: a real fall may be real");
  const step = D.map((d, i) => ({ day: d, close: i < 50 ? 150 : 100 }));
  assert.equal(trustedCloses(step, new Map([[D[50], [1.5]]]), null).cut?.from, D[50]);
});

test("RTX's shape: days at another listing's price are left out of the explorer and named; the good days between them stay", () => {
  const days = dayAfter("2026-01-05", 120);
  const odd = (i: number) => i >= 40 && i < 100 && i % 3 !== 0;
  const bars = days.map((d, i) => bar(d, odd(i) ? wave(i) * 0.86 : wave(i), odd(i) ? { volume: 200 } : {}));
  const own = new Map(days.map((d, i) => [d, wave(i)]));
  const h = historyView(bars, own);
  assert.equal(h.rows.length, 80);
  h.rows.forEach((r) => near(r.c, own.get(r.day)!));
  assert.equal(h.dropped.reduce((n, x) => n + x.sessions, 0), 40);
  assert.match(historyNote(h), /^40 sessions in \d+ stretches left out as another listing's prices/);
  assert.equal(historyView(bars).rows.length, 120, "without a second source the explorer cannot tell");
});

test("the explorer names a large step nothing explains and keeps the closes before it", () => {
  const h = historyView(D.map((d, i) => bar(d, i < 30 ? 20 : wave(i))), new Map(D.slice(100).map((d, i) => [d, wave(i + 100)])));
  assert.deepEqual([h.rows.length, h.unsure], [200, D[30]]);
  assert.match(historyNote(h), new RegExp(`Closes before ${D[30]} are not confirmed`));
});

test("copying closes into the Screener's store judges every added day, not the middle one", () => {
  const days = dayAfter("2025-10-01", 200);
  const own = new Map(days.slice(120).map((d, i) => [d, wave(i + 120)]));
  own.delete(days[170]);
  const ms = days.map((d, i) => ({ day: d, close: i === 60 ? wave(i) * 0.86 : wave(i) }));
  const mixed = days.filter((d) => d >= "2026-02-25" && !own.has(d));
  assert.ok(mixed.length > 0);
  const alone = mayCopy(own, ms, null);
  for (const d of mixed) assert.ok(!alone.has(d), `${d}: from the stretch where other listings' rows were mixed in, so a third store has to confirm it`);
  assert.ok(alone.has(days[10]));
  const third = new Map(days.map((d, i) => [d, wave(i)]));
  const all = mayCopy(own, ms, third);
  assert.ok(!all.has(days[60]), "a wrong day is refused by itself");
  assert.equal(all.size, 120);
  assert.equal(mayCopy(new Map([...own].map(([d, c]) => [d, c * 2])), ms, null).size, 0, "another basis at the join: nothing");
});

test("a gap day far outside the closes either side is not copied", () => {
  const own = new Map(D.filter((_, i) => i !== 100).map((d) => [d, 50]));
  const ms = (c: number) => D.map((d, i) => ({ day: d, close: i === 100 ? c : 50 }));
  assert.equal(mayCopy(own, ms(43), null).size, 0);
  assert.equal(mayCopy(own, ms(51), null).size, 1);
});

test("the exchange and currency Marketstack sends are kept with the history, and older packs still read", () => {
  const b = [bar(D[0], 10), bar(D[1], 9, { exchange: "XETRA", currency: "EUR" }), bar(D[2], 10, { exchange: null, currency: null })];
  const p = packBars("T", b);
  assert.deepEqual(unpackBars(JSON.parse(JSON.stringify(p))).map((x) => [x.exchange, x.currency]), [["XNYS", "USD"], ["XETRA", "EUR"], [null, null]]);
  const { ex, xi, cu, ci, ...old } = p;
  assert.ok(ex && xi && cu && ci);
  assert.deepEqual(unpackBars(old).map((x) => x.exchange), [null, null, null]);
});
