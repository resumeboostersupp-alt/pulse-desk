// sig22: the study that follows the pages' BUY over past prices, on made-up prices only.
import assert from "node:assert/strict";
import { test } from "node:test";
import { coinSignalOf } from "../signals/asset-signal.ts";
import * as R from "./pages-rule.ts";

const day = (i: number) => new Date(Date.parse("2020-01-01T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10);
const u = R.mulberry(3);
const path = (n: number, up = 0) => { let p = 100; return Array.from({ length: n }, () => (p *= 1 + 0.05 * (u() - 0.5) + up)); };
const N = 700, days = Array.from({ length: N }, (_, i) => day(i));
const name = (id: string, c: number[]): R.Name => ({ id, rd: days, rc: c, td: days, tc: c, cost: 0.01 });
const spy = path(N).map((close, i) => ({ day: days[i], close }));
const five = (ok: number, under = false): R.Five => ({ ok: [0, 1, 2, 3, 4].map((k) => k < ok) as [boolean, boolean, boolean, boolean, boolean], buy: ok === 5, under });

test("sig22: every reading is the page's own word for that close", () => {
  const c = path(N, 0.001), f = R.readingsOf(name("A", c), spy, "crypto");
  let read = 0, buys = 0;
  for (let i = 205; i < N; i += 7) {
    const from = Math.max(0, i - 730), got = coinSignalOf({ id: "A", name: "A", source: "x", bars: c.slice(from, i + 1).map((close, k) => ({ day: days[from + k], close })) }, spy.slice(0, i + 1), days[i]);
    if ("why" in got) { assert.equal(f[i], null); continue; }
    read++; if (got.row.r === "buy") buys++;
    assert.equal(f[i]!.buy, got.row.r === "buy"); assert.equal(f[i]!.ok.every(Boolean), f[i]!.buy);
  }
  assert.ok(read > 50 && buys > 3, `${read} read, ${buys} buys`);
});

test("sig22: a later price never changes an earlier reading or what an earlier day earned", () => {
  const c = path(N, 0.001), cut = 500, wild = c.map((x, i) => (i > cut ? x * (1 + 40 * u()) : x));
  const w = (x: number[]): R.World => ({ market: "coins", names: [name("A", x)], spy, cash: { d: [], v: [] } });
  const a = R.layAll(w(c))[0], b = R.layAll(w(wild))[0];
  assert.deepEqual(a.p.shown.slice(0, cut + 1), b.p.shown.slice(0, cut + 1));
  assert.deepEqual(a.x.slice(0, cut), b.x.slice(0, cut));
});

test("sig22: in from the close after the reading, out the same way, half the round trip at each change", () => {
  const c = Array.from({ length: 8 }, (_, i) => 100 * 1.1 ** i), n = { ...name("A", c), rd: days.slice(0, 8), td: days.slice(0, 8) };
  const w: R.World = { market: "coins", names: [n], spy, cash: { d: [], v: [] } };
  // Read BUY on closes 2 and 3 only: in from close 3, out at close 5, so two days earn 10%.
  const L = R.lay(n, w, [five(2), five(2), five(5), five(5), five(2), five(2), five(2), five(2)]);
  assert.deepEqual(L.p.shown, [0, 0, 0, 1, 1, 0, 0]);
  const q = R.pool([L], "shown", 1);
  assert.deepEqual(q.days, days.slice(2, 8));
  assert.ok(Math.abs(q.gross.reduce((a, b) => a + b, 0) - 0.2) < 1e-9);
  assert.ok(Math.abs(q.cost.reduce((a, b) => a + b, 0) - 0.01) < 1e-12);
});

test("sig22: the calmer versions leave as registered", () => {
  // 2020-01-06 is a Monday (index 5).
  const f = [five(5), five(4), five(3), five(5, true), five(4), five(5), five(1), five(1), null, five(4)];
  const s = R.statesOf(days.slice(0, 10), f);
  assert.deepEqual(s.shown.map(Number), [1, 0, 0, 1, 0, 1, 0, 0, 0, 0]);
  assert.deepEqual(s.two.map(Number), [1, 1, 0, 1, 1, 1, 0, 0, 0, 0]);
  assert.deepEqual(s.weekly.map(Number), [1, 1, 1, 1, 1, 1, 1, 1, 0, 0]);
  assert.deepEqual(s.band.map(Number), [1, 1, 1, 0, 0, 1, 1, 1, 0, 0]);
});

test("sig22: a faulty print is left out, a real jump stays", () => {
  assert.deepEqual(R.withoutFaults(["a", "b", "c", "d"], [100, 107, 100.5, 101], 0.05).out, ["b"]);
  assert.deepEqual(R.withoutFaults(["a", "b", "c", "d"], [100, 107, 106, 107], 0.05).out, []);
});

test("sig22: planted money on BUY days is found, none is not, and cost comes off", () => {
  const mk = () => ({ market: "coins", names: Array.from({ length: 8 }, (_, i) => name(`N${i}`, path(N, 0.0005))), spy, cash: { d: [], v: [] } }) as R.World;
  const w = mk(), laid = R.layAll(w), none = R.scoreRule(w, laid, "shown", 1, 20), free = R.scoreRule(w, laid, "shown", 1, 0, 0);
  assert.ok(Math.abs(free.cash.whole.aYear - none.cash.whole.aYear - none.costAYear) < 1e-9);
  const rich = laid.map((L) => ({ ...L, x: L.x.map((x, j) => x + (L.p.shown[j] ? 0.02 : 0)) }));
  const got = R.scoreRule(w, rich, "shown", 1, 100);
  assert.ok(got.cash.whole.t > 4 && got.daysPicked.whole.t > 4 && got.beat === 1);
  const all = { ...got, enough: true, cash: { whole: got.cash.whole, early: got.cash.whole, late: got.cash.whole }, daysPicked: { whole: got.daysPicked.whole, early: got.daysPicked.whole, late: got.daysPicked.whole } };
  assert.equal(R.judge(all, 0.01).verdict, "passed");
  assert.equal(R.judge(all, 0.9).verdict, "did not pass");
  assert.equal(R.judge({ ...all, beat: 0.9 }, 0.01).verdict, "did not pass");
  assert.equal(R.judge({ ...all, cash: none.cash.whole.t < 2 ? none.cash : all.cash }, 0.01).verdict, "did not pass");
  assert.equal(R.judge({ ...got, enough: false }, 0).verdict, "too few to tell");
});
