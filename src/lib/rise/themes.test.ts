// rise8: like movers from prices alone, on a made-up market with four planted themes, a market, industries and wild days.
import assert from "node:assert/strict";
import { test } from "node:test";
import { lots } from "../buytest/worlds.ts";
import * as M from "./themes.ts";

const N = 400, T = 420, DAY = 400, THEMED = 25;
/** Stocks 0-24 are theme 0, 25-49 theme 1 ... to 99; the industry is the row number modulo 20, so a theme spans them all. */
function world(o: { market?: number; wild?: number; theme?: number; industry?: number } = {}, seed = 7) {
  const lot = lots(seed), bell = () => Math.sqrt(-2 * Math.log(1 - lot.u())) * Math.cos(2 * Math.PI * lot.u());
  const swing = Array.from({ length: N }, (_, i) => 0.01 + 0.04 * ((i * 37) % N) / N), C = swing.map(() => new Float64Array(T).fill(50)), spy = new Float64Array(T).fill(100);
  for (let t = 1; t < T; t++) {
    const m = t === DAY ? o.market ?? 0 : 0.008 * bell(), w = t === DAY ? o.wild ?? 0 : 0.6 * bell(), th = [0, 1, 2, 3].map((k) => (t === DAY ? (k === 0 ? o.theme ?? 0 : 0) : 0.012 * bell())), ind = Array.from({ length: 20 }, (_, k) => (t === DAY ? (k === 5 ? o.industry ?? 0 : 0) : 0.006 * bell()));
    spy[t] = spy[t - 1] * Math.exp(m);
    for (let i = 0; i < N; i++) C[i][t] = C[i][t - 1] * Math.exp(m + w * swing[i] + (i < 4 * THEMED ? th[Math.floor(i / THEMED)] : 0) + ind[i % 20] + (t === DAY ? 0.1 : 0.7) * swing[i] * bell());
  }
  return M.movesOf({ C, spy, may: () => true, shut: () => false, company: C.map((_, i) => `c${i}`), industry: C.map((_, i) => `i${i % 20}`) });
}
const lot = () => lots(3).u;

test("the stocks of a planted theme find each other across industries", () => {
  const x = world(), hit = [3, 30, 60, 90].map((i) => M.nearest(x, i, DAY - 1)!.ids.filter((j) => Math.floor(j / THEMED) === Math.floor(i / THEMED)).length);
  for (const h of hit) assert.ok(h >= 15, `${hit}`);
});
test("a theme's day is seen; a market day, a wild day and an industry's day are not taken for one", () => {
  const u = lot(), share = (x: M.Moves, ids: number[], f: (l: M.Look) => boolean | null) => ids.filter((i) => f(M.look(x, i, DAY, u)!)).length / ids.length, first = Array.from({ length: 25 }, (_, i) => i), rest = Array.from({ length: 60 }, (_, k) => 120 + k * 4);
  const themed = world({ theme: 0.06 });
  assert.ok(share(themed, first, (l) => l.theme) >= 0.95); assert.ok(share(themed, first, (l) => l.outside) >= 0.95); assert.equal(share(themed, first, (l) => l.lot), 0);
  assert.ok(share(themed, rest, (l) => l.theme) <= 0.05);
  assert.equal(share(world({ market: 0.06 }), [...first, ...rest], (l) => l.theme), 0, "the market is not a theme");
  // the wildest stocks up 10% each on nothing but a lively day: over SPY alone every one of them would have a "theme"
  const wild = world({ wild: 2.5 }), top = Array.from({ length: N }, (_, i) => i).filter((i) => (i * 37) % N > 330);
  assert.ok(top.filter((i) => M.look(wild, i, DAY, u)!.over >= 0.03).length / top.length > 0.8); assert.ok(share(wild, top, (l) => l.theme) <= 0.02);
  const kin = world({ industry: 0.06 }), five = Array.from({ length: 14 }, (_, k) => 105 + 20 * k);
  assert.ok(share(kin, five, (l) => l.outside) <= 0.1, "without its own industry nothing is left of an industry's day");
});
test("nothing of the day itself chooses the stocks, and shut sessions are not read", () => {
  const a = world({ theme: 0.06 }), b = world({ theme: -0.2, wild: 3 });
  assert.deepEqual(M.nearest(a, 3, DAY - 1), M.nearest(b, 3, DAY - 1));
  const x = world(), shut = M.movesOf({ ...x, shut: (t) => t >= 100 && t < 300 });
  for (let t = 100; t < 300; t++) assert.ok(Number.isNaN(shut.Z[5 * T + t]) && shut.fifth[5 * T + t] === 255);
  assert.equal(M.nearest(shut, 5, 320), null, "after the shut years a stock waits for 100 open sessions of its own");
  const C = x.C.map((c) => Float64Array.from(c)); for (const c of C) for (let t = 100; t < 299; t++) c[t] *= 1 + ((t * 7919) % 13) / 100;
  assert.deepEqual(M.nearest(M.movesOf({ ...x, C, shut: (t) => t >= 100 && t < 300 }), 5, DAY - 1), M.nearest(shut, 5, DAY - 1), "closes inside them change nothing");
});
test("a company's other share class, stocks that may not stand and short histories are left out", () => {
  const x = world(), company = x.company.map((c, i) => (i === 7 ? "c3" : c)), y: M.Moves = { ...x, company, may: (j) => j !== 9 };
  const ids = M.nearest(y, 3, DAY - 1)!.ids;
  assert.ok(!ids.includes(3) && !ids.includes(7) && !ids.includes(9));
  assert.equal(M.nearest(x, 3, 120), null);
  assert.equal(M.companyOf("Alphabet Inc. Class C Capital Stock"), M.companyOf("Alphabet Inc.")); assert.notEqual(M.companyOf("Oklo Inc."), M.companyOf("Okta Inc."));
});
test("one wild day of two stocks does not make them alike", () => {
  const x = world(), C = x.C.map((c) => Float64Array.from(c)); for (const i of [200, 311]) for (let t = 350; t < T; t++) C[i][t] *= 4;
  const z = M.movesOf({ ...x, C }); assert.ok(!M.nearest(z, 200, DAY - 1)!.ids.includes(311));
  assert.ok(z.Z.every((v) => !(Math.abs(v) > 3)));
});
test("too few prices on the day: no answer; the registered line", () => {
  const x = world({ theme: 0.06 }), ids = M.nearest(x, 3, DAY - 1)!.ids, C = x.C.map((c) => Float64Array.from(c)); for (const j of ids.slice(0, 6)) C[j][DAY] = Number.NaN;
  assert.equal(M.rose({ ...x, C }, ids, DAY), null);
  assert.deepEqual([[0.1, 0.04, 0.02], [0.1, 0.06, 0.02], [0.03, 0.01, 0.009]].map(([a, b, from]) => M.clears({ x: a, y: b, from })), [true, false, false]);
});
