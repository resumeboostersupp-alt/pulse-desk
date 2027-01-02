// fund2b: the last look at the lists, on made-up markets built after the three faults of the lists of 1 January 2027: a split
// taken for a purchase (as with CrowdStrike), a new number taken for a sale and a purchase (as with Exxon), and a row that one
// wrong report made (as with the ten most sold). The lists here are made without the mended rules on purpose.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Basis } from "./basis.ts";
import { changesOf, noBasis, shapeChanges, type Blob } from "./changes.ts";
import { refusals } from "./guard.ts";
import type { Line, Quarter } from "./moves.ts";

const N = 60, trade = (i: number) => 0.9 + ((i * 37) % 100) / 400;
/** Sixty managers with a quiet stock 9 each, and what the case adds. */
const q = (ref: Record<number, number>, more: (i: number) => Record<number, number>): Quarter => ({ ref: new Map(Object.entries({ 9: 100, ...ref }).map(([s, p]) => [Number(s), p])), funds: new Map(Array.from({ length: N }, (_, i) => [`${i}`, new Map<number, Line>(Object.entries({ 9: 1_000_000, ...more(i) }).map(([s, sh]) => [Number(s), { sh, val: sh * 100 }]))])) });
const look = (a: Quarter, b: Quarter, basis: Basis = noBasis(), unfit: Blob["unfit"] = { now: [], before: [] }) => { const c = changesOf(a, b, basis); return refusals(a, b, c, shapeChanges("2026-09-30", "2026-06-30", c, [], [], 0, unfit).blob); };
const base = (i: number) => 20_000 + 137 * i;

test("lists with nothing wrong pass: everybody trades a little", () => {
  assert.deepEqual(look(q({ 1: 50 }, (i) => ({ 1: base(i) })), q({ 1: 52 }, (i) => ({ 1: Math.round(base(i) * trade(i)) }))), []);
});

test("a split that was not taken out is refused, and passes once it is", () => {
  const a = q({ 1: 400 }, (i) => ({ 1: base(i) })), b = q({ 1: 104 }, (i) => ({ 1: Math.round(4 * base(i) * trade(i)) }));
  assert.deepEqual(look(a, b), ["1 stocks in the lists look split and no split was taken out"]); assert.deepEqual(look(a, b, { ...noBasis(), factor: new Map([[1, 4]]) }), []);
  assert.deepEqual(look(b, a), ["1 stocks in the lists look split and no split was taken out"], "the other way round too");
  assert.deepEqual(look(a, q({ 1: 410 }, (i) => ({ 1: Math.round(4 * base(i) * trade(i)) }))), [], "four times as many at the same price is a purchase");
});

test("a new number that was taken for a sale and a purchase is refused, and passes once it is followed", () => {
  const a = q({ 1: 100 }, (i) => ({ 1: base(i) })), b = q({ 2: 110 }, (i) => ({ 2: Math.round(base(i) * trade(i)) }));
  assert.deepEqual(look(a, b), ["1 new positions look like another stock under a new number"]); assert.deepEqual(look(a, b, { ...noBasis(), renamed: new Map([[1, { to: 2, f: 1 }]]) }), []);
  assert.deepEqual(look(a, q({ 2: 10 }, (i) => ({ 2: Math.round(base(i) * trade(i)) }))), [], "worth a tenth: another stock");
});

test("a row that one manager makes, too much left unclear, too many reports not fit: each refused by itself", () => {
  const a = q({ 1: 50 }, (i) => ({ 1: i ? base(i) : 90_000_000 })), b = q({ 1: 50 }, (i) => ({ 1: i ? Math.round(base(i) * trade(i)) : 90_000 })), c = changesOf(a, b, noBasis()), blob = shapeChanges("2026-09-30", "2026-06-30", c, [], [], 0, { now: [], before: [] }).blob;
  assert.deepEqual(blob.lists.stocks.mostSold, [], "the lists' own rule leaves it out"); assert.equal(blob.oneManager, 1);
  const put = { ...blob, lists: { ...blob.lists, stocks: { ...blob.lists.stocks, mostSold: blob.lists.stocks.widelyHeld!.filter((r) => r.s === 1) } } }; assert.deepEqual(refusals(a, b, c, put), ["1 rows of the money lists rest on one manager"], "and if it did not, the last look would");
  assert.match(look(a, b, { ...noBasis(), unclear: new Set([1]) }).join(), /^stocks left unclear hold \d+\.\d% of the earlier quarter's value, over 1%/);
  const some = (n: number) => Array.from({ length: n }, (_, i) => `x${i}`), fine = q({}, () => ({})); assert.deepEqual(look(fine, fine, noBasis(), { now: some(1), before: some(1) }), []); assert.deepEqual(look(fine, fine, noBasis(), { now: some(2), before: [] }), ["2 first reports of the newest quarter are not fit, over 2 in 100"]);
});
