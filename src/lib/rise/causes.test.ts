// rise7: what is named beside a rise, on made-up days (causes.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import * as Z from "./causes.ts";
import type { Kind } from "./events.ts";

const T = 80, row = (o: Record<number, number> = {}, base = 100) => { const c = new Float64Array(T); let p = base; for (let t = 0; t < T; t++) { p *= 1 + (o[t] ?? 0); c[t] = p; } return c; };
const ev = (o: Partial<Record<Kind, number[]>>) => new Map(Object.entries(o)) as Map<Kind, number[]>;
const none = () => new Array(7).fill(undefined);
const held = (o: Partial<Z.Held> = {}): Z.Held => ({ C: [row({ 70: 0.3 }), row(), row(), row(), row(), row(), row()], spy: row(), events: none(), industry: new Array(7).fill("Metal Mining"), peers: new Map([["Metal Mining", [0, 1, 2, 3, 4, 5, 6]]]), funds: { CPER: row() }, coin: new Array(7).fill(false), crowd: new Int32Array(T), fed: new Set(), reports: none(), warnings: none(), dividends: none(), cover: none(), first: new Int32Array(7), line: 0.15, ...o });
const one: Z.Case = { i: 0, w: 1, a: 69, t: 70, spots: { peak: 70, low: 69, days: [69, 70] } };

test("nothing held beside a rise gives nothing", () => assert.deepEqual(Z.beside(held(), one), { news: [], joins: [] }));

test("news counts on the day and the session before; a paper of the next four sessions is named apart", () => {
  assert.deepEqual(Z.beside(held({ events: [ev({ "other-news": [69] })] }), one).news, ["other-news"]);
  const after = (s: number) => Z.beside(held({ events: [ev({ "other-news": [s] })] }), one);
  assert.deepEqual([after(71), after(74), after(75), after(68)].map((x) => [x.news.length, x.joins.includes("later")]), [[0, true], [0, true], [0, false], [0, false]]);
  assert.deepEqual(Z.beside(held({ events: [ev({ results: [72] })] }), one).joins, [], "results filed later are not a paper about the day");
});

test("the industry's middle leaves the stock itself out, takes SPY off and needs five others", () => {
  const up = (n: number, spy = row()) => held({ C: [row({ 70: 0.3 }), ...Array.from({ length: 6 }, (_, k) => row(k < n ? { 70: 0.05 } : {}))], spy });
  assert.ok(Z.beside(up(4), one).joins.includes("group"));
  assert.ok(!Z.beside(up(3), one).joins.includes("group"), "half of six at 5% has its middle at 2.5%");
  assert.ok(!Z.beside(up(6, row({ 70: 0.04 })), one).joins.includes("group"), "SPY rose 4% of it");
  assert.equal(Z.groupMove(up(6).C, row(), [0, 1, 2, 3, 4], 0, 69, 70), null);
  assert.ok(Math.abs(Z.groupLine(21, 0.4) - 0.4 / 3) < 1e-12);
});

test("goods, SPY, the crowd, the Fed and the stock's own papers", () => {
  const all = Z.beside(held({ funds: { CPER: row({ 70: 0.03 }) }, spy: row({ 70: 0.021 }), crowd: Int32Array.from({ length: T }, (_, t) => (t === 70 ? 21 : 0)), fed: new Set([70]), reports: [[70]], warnings: [[69]], dividends: [[70]], events: [ev({ split: [70], "insider-forms": [69], offering: [70] })] }), one).joins;
  assert.deepEqual(all, ["goods", "market", "crowd", "fed", "report", "warning", "split", "dividend", "stake", "sale"]);
  assert.ok(!Z.beside(held({ crowd: Int32Array.from({ length: T }, () => 20) }), one).joins.includes("crowd"), "the stock itself is not its own crowd");
  const gap = row({ 70: 0.03 }); gap[69] = 0;
  assert.ok(!Z.beside(held({ funds: { CPER: gap } }), one).joins.includes("goods"), "a fund with no price the day before says nothing");
  assert.ok(Z.beside(held({ coin: [true], funds: { GBTC: row({ 70: 0.05 }) } }), one).joins.includes("goods"));
});

test("short interest is read only once it was public; a stock is new for 60 sessions", () => {
  const cover = (s: number, d: number) => Z.beside(held({ cover: [[[s, d]]] }), one).joins.includes("short");
  assert.deepEqual([cover(61, 5), cover(62, 9), cover(50, 4.9)], [true, false, false]);
  const fresh = (f: number) => Z.beside(held({ first: Int32Array.from([f, 0, 0, 0, 0, 0, 0]) }), one).joins.includes("fresh");
  assert.deepEqual([fresh(10), fresh(9)], [true, false]);
});

test("longer rises are set beside company news and their industry only", () => {
  const h = held({ C: [row({ 30: 0.6 }), ...Array.from({ length: 6 }, () => row({ 25: 0.2 }))], spy: row(), line: 0.4, reports: [[30]], fed: new Set([30]) });
  assert.deepEqual(Z.beside(h, { i: 0, w: 21, a: 20, t: 41, spots: { peak: 30, low: 20, days: [29, 30] } }).joins, ["group"]);
});

test("luck is taken off, and a cause earns its place only past the line", () => {
  assert.equal(Z.beyond(0.2, 0.2), 0);
  assert.ok(Math.abs(Z.beyond(0.5, 0.2) - 0.375) < 1e-12);
  assert.equal(Z.earns("group", { x: 0.1, y: 0.04, from: 0.05 }), true);
  assert.equal(Z.earns("group", { x: 0.1, y: 0.06, from: 0.02 }), false);
  assert.equal(Z.earns("fed", { x: 0.03, y: 0.01, from: 0.009 }), false);
  assert.equal(Z.earns("short", { x: 0.5, y: 0.1, from: 0.3 }), false, "a state of the stock is not a cause of the day");
});

test("ordinary days: each start once, only those let through, five at most", () => {
  let k = 0;
  const lot = () => [0.1, 0.9, 0.5, 0.3, 0.7][k++ % 5], got = Z.ordinary([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], lot, (a) => a % 2 === 0);
  assert.equal(got.length, 5); assert.equal(new Set(got).size, 5); assert.ok(got.every((a) => a % 2 === 0));
  assert.equal(Z.ordinary([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], lot, () => true).length, 5);
});

test("company value then: the last count known before the day, right across a split", () => {
  const C = row(), P = Float64Array.from({ length: T }, (_, t) => (t < 40 ? 200 : 100)); // a two-for-one split at 40
  assert.equal(Math.round(Z.valueThen([[20, 18, 1e6], [60, 58, 5e6]], C, P, 50) as number), 2e8);
  assert.equal(Z.valueThen([[50, 18, 1e6]], C, P, 50), null, "not known before the day");
  assert.deepEqual([Z.valueBand(null), Z.valueBand(2.9e8), Z.valueBand(1e10), Z.priceBand(4.99), Z.riseBand(0.3, 0.15)], ["not known", "under $300M", "$10B or more", "$1 to $5", "1.5 to 2.5 times"]);
});
