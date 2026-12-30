// sig25: the rules read nothing after their day, the readings find what was planted, and the verdict lines hold.
//   node --experimental-strip-types --test src/lib/sig25/batch.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Name, World } from "../buytest/bench.ts";
import { blank, calendar, lots } from "../buytest/worlds.ts";
import * as S from "./batch.ts";

const T = 900;
/** Sixty made-up stocks in three sectors; `after` bends a day's gain knowing the stock, the day and what came before. */
function world(seed: number, bend: (i: number, t: number, c: Float64Array) => number = () => 0): World {
  const r = lots(seed), cal = calendar("2012-01-03", T), names = new Map<string, Name>(), lay = (s: string, sector: string | null, sd: number, f: (t: number, c: Float64Array) => number, kind: "stock" | "fund" = "stock") => {
    const n = blank(T, kind, sector); let p = 50;
    for (let t = 0; t < T; t++) { n.o[t] = p * (1 + 0.2 * sd * r.normal()); p = n.c[t] = n.o[t] * Math.max(0.5, 1 + sd * r.normal() + f(t, n.c)); n.h[t] = Math.max(n.o[t], p) * (1 + 0.3 * sd * r.u()); n.l[t] = Math.min(n.o[t], p) * (1 - 0.3 * sd * r.u()); n.traded[t] = 50; n.vol[t] = 1e6; }
    names.set(s, n);
  };
  lay("SPY", null, 0.008, () => 0, "fund");
  for (let i = 0; i < 60; i++) lay(`S${String(i).padStart(2, "0")}`, `Sector ${i % 3}`, 0.012 + 0.0002 * i, (t, c) => bend(i, t, c));
  return { ...cal, asOf: T - 1, spy: "SPY", cash: null, names, sizesHeld: false };
}
const later = (w: World, t: number): World => ({ ...w, names: new Map([...w.names].map(([s, n], i) => { const b = (y: Float64Array) => y.map((u, j) => (j > t ? u * (1 + 0.3 * Math.sin(j * 7.1 + i)) : u)); return [s, { ...n, o: b(n.o), h: b(n.h), l: b(n.l), c: b(n.c) }]; })) });

test("no rule changes what it says of a day when later prices change", () => {
  const w = world(1), g = S.ground(w), ends = g.monthEnds.filter((t) => t >= g.first && t < T - 80);
  assert.ok(ends.length > 20);
  for (const t of ends.filter((_, i) => i % 8 === 0)) {
    const q = S.ground(later(w, t)), m = g.monthEnds.indexOf(t), say = (x: S.Ground) => { const all = S.eligible(x, t); return JSON.stringify([all, S.maxPicks(x, t, all), S.wildest(x, t, all), S.strongPicks(x, t, all), all.map((i) => S.trendAge(x, i, m)), S.monthSpread(x.N[3].c, t), S.atrAt(x.N[3], t), x.N.map((n) => S.bounceDays(n, t + 1).length), S.likeOf(x, all[0], t, new Set(), all)]); };
    assert.equal(say(g), say(q), w.days[t]);
  }
  // and the check can fail: the same question of a later day does change
  const t = ends[4], q = S.ground(later(w, t)); assert.notEqual(S.biggestDay(g.N[5].c, t + 5, 21), S.biggestDay(q.N[5].c, t + 5, 21));
});

test("a planted fall after a big day is found as something to stay away from, and nothing is found where nothing is", () => {
  const fall = S.readMax(S.ground(world(2, (_i, t, c) => { let m = 0; for (let s = Math.max(1, t - 21); s < t; s++) m = Math.max(m, c[s] / c[s - 1] - 1); return m > 0.05 ? -0.004 : 0; })));
  assert.ok((fall.judged?.mean ?? 0) > 0.02 && (fall.judged?.t ?? 0) > 2, JSON.stringify(fall.judged));
  const none = S.readMax(S.ground(world(3)));
  assert.ok(Math.abs(none.judged?.t ?? 9) < 3.2);
});

test("a way out fixed beforehand: never in for longer, and the trade without it is the same buy", () => {
  const r = S.readExit(S.ground(world(4)), "STOP");
  assert.ok((r.more["mean sessions held"] ?? 99) < 60 && (r.more["share sold early"] ?? 0) > 0.05);
  assert.ok(r.more["random days as good, of 100"] != null);
  // steady falls after the purchase: getting out pays
  const g = S.ground(world(5, () => -0.004)), down = S.readExit(g, "STOP");
  assert.ok((down.judged?.mean ?? 0) > 0.02);
});

test("the weight by calmness: past months only, at most 1.5, none before 24 months; cost goes by the change", () => {
  const flat = Array.from({ length: 24 }, () => 1);
  assert.equal(S.calmWeight(flat), null);
  assert.equal(S.calmWeight([...flat, 2]), 0.5);
  assert.equal(S.calmWeight([...flat, 0.1]), 1.5);
  const G: S.Group = { month: Array.from({ length: 60 }, (_, i) => String(i)), spread: Array.from({ length: 60 }, () => 1), gain: Array.from({ length: 60 }, () => 0.01), cash: Array.from({ length: 60 }, () => 0) }, r = S.readGroupCalm("VMS", G);
  assert.equal(r.judged?.mean, 0);
  // wild months followed by falls: owning less pays
  G.spread.forEach((_, i) => { if (i % 5 === 4) { G.spread[i] = 4; if (i + 1 < 60) G.gain[i + 1] = -0.1; } });
  assert.ok((S.readGroupCalm("VMS", G).judged?.mean ?? 0) > 0.005);
});

test("a day oversold with a reversal bar is found, and only then", () => {
  const n = blank(80); let p = 100;
  for (let t = 0; t < 80; t++) { const was = p; p = t >= 50 && t < 60 ? p * 0.96 : t === 60 ? p * 1.03 : t < 50 ? 100 + (t % 2) : p * 1.001; n.o[t] = t === 60 ? was * 1.001 : was; n.c[t] = p; n.h[t] = Math.max(n.o[t], p) * 1.001; n.l[t] = Math.min(n.o[t], p) * 0.999; }
  assert.deepEqual(S.bounceDays(n, 80).map((x) => x.t), [60]);
});

test("the verdict lines", () => {
  const s = (mean: number, error: number) => ({ days: 100, mean, error, degrees: 60, t: mean / error, p: mean > 3 * error ? 1e-9 : 0.4, calls: 1000, middle: mean, shareAhead: 0.5, worstTenth: -0.1 }), one = (id: S.CellId, mean: number, error: number, x: Partial<S.Reading> = {}): S.Reading => ({ id, hold: 20, calls: 1000, notPriced: {}, judged: s(mean, error), early: s(mean, error), late: s(mean, error), halfAt: 1, callsHalf: [500, 500], twoSided: id === "AGE", besides: { "over SPY before costs": s(mean, error), "over like names after costs": s(mean, error) }, goneCost: 0.03, more: {}, ...x });
  assert.equal(S.judge(one("STRONG", 0.02, 0.003), 0.001).verdict, "passed");
  assert.deepEqual(S.judge(one("STRONG", 0.02, 0.003), 0.2).fails, ["does not survive the correction"]);
  assert.equal(S.judge(one("STRONG", 0.02, 0.003), 0.2).verdict, "cannot tell");
  assert.equal(S.judge(one("STRONG", 0.001, 0.003), 1).verdict, "did not pass");
  assert.equal(S.judge(one("STRONG", 0.02, 0.003, { goneCost: 0.008 }), 0.001).verdict, "cannot tell");
  assert.equal(S.judge(one("AGE", -0.02, 0.003), 0.001).verdict, "passed");
  assert.equal(S.judge(one("STRONG", 0.02, 0.003, { callsHalf: [500, 39] }), 0.001).verdict, "cannot tell");
  // a warning that falls just short stays open while a few unseen failures could make it; one far behind does not
  assert.equal(S.judge(one("MAX", 0.0002, 0.0011), 1).verdict, "cannot tell");
  assert.equal(S.judge(one("MAX", -0.01, 0.002), 1).verdict, "did not pass");
});

test("no rule here reads shares traded", () => {
  const code = readFileSync(new URL("./batch.ts", import.meta.url), "utf8").replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(code, /\.vol\b|usualDollars|\.dollars/);
});
