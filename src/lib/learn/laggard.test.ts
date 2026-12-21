// learn2 stage 2: the likely-laggard list (register 2026-12-20-learn2-laggard-forward). The live inputs must equal the
// history test's on the same series: the history code (scripts/learn2-wl.mjs buildRows with
// scripts/learn-wl-challenger.mjs makeExtra) and laggard.ts liveRows run here on one made-up panel.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as G from "./laggard.ts";
import { WINDOW } from "./wl-model.ts";

process.env.LEARN_CHALLENGER = "a2";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

function weekdays(from: string, n: number): string[] {
  const out: string[] = [];
  let t = Date.parse(`${from}T00:00:00Z`);
  while (out.length < n) { const d = new Date(t); if (d.getUTCDay() % 6) out.push(d.toISOString().slice(0, 10)); t += 86_400_000; }
  return out;
}

function panelOf(nStocks: number, nDays: number) {
  const r = rng(20261220);
  const days = weekdays("2025-01-06", nDays);
  const spyC: number[] = [];
  let p = 500;
  for (let i = 0; i < nDays; i++) { p *= 1 + (r() - 0.5) * 0.02; spyC.push(p); }
  const stocks: Array<{ id: string; d: string[]; c: number[]; v: number[]; ind: string | null; rep: number | null }> = [];
  for (let j = 0; j < nStocks; j++) {
    let q = 5 + r() * 60;
    const d: string[] = [], c: number[] = [], v: number[] = [];
    // Short gaps, and (j % 13 === 6) a 12-session gap inside the last year (out under the 10-session rule).
    const skip = new Set<number>(j % 7 === 3 ? [40, 41, 300] : j % 13 === 6 ? Array.from({ length: 12 }, (_, q) => nDays - 150 + q) : []);
    for (let i = 0; i < nDays; i++) {
      q *= 1 + (r() - 0.5) * 0.05 + (spyC[i] / (spyC[i - 1] ?? spyC[i]) - 1);
      if (skip.has(i)) continue;
      d.push(days[i]); c.push(q); v.push(j % 11 === 5 ? 1000 : 2e5 + r() * 1e6);
    }
    // Oil has exactly 5 eligible names (too few peers: no indRel63); a report on the decision day itself is not yet used.
    const ind = j % 3 === 0 ? "Banks" : j % 3 === 1 ? "Software" : j < 18 ? "Oil" : null;
    const lastM = WINDOW - 1 + 5 * Math.floor((nDays - WINDOW) / 5);
    const rep = j % 8 === 0 ? lastM : j % 4 === 0 ? lastM - 1 - Math.floor(r() * 50) : null;
    stocks.push({ id: `S${j}`, d, c, v, ind, rep });
  }
  return { days, spyC, stocks };
}

test("live inputs equal the history test's on the same series", async () => {
  const P = panelOf(60, 420);
  // The history scripts by URL (plain JavaScript, kept out of the type check).
  const script = (f: string) => new URL(`../../../scripts/${f}`, import.meta.url).href;
  const X = await import(script("learn-wl-challenger.mjs"));
  const L2 = await import(script("learn2-wl.mjs"));
  const W = await import("./wl-model.ts");
  const Q = await import("./learn2.ts");
  const C = await import("./wl-challengers.ts");
  const series = P.stocks.map((s) => ({ id: s.id, d: s.d, c: Float64Array.from(s.c), v: Float64Array.from(s.v) }));
  const panel = X.finishPanel(series, { d: P.days, c: Float64Array.from(P.spyC) });
  const earn = new Map(P.stocks.filter((s) => s.rep != null).map((s) => [s.id, [s.rep!]]));
  const { extra } = X.makeExtra(panel, { finra: new Map(), sv: new Map(), earn, files: {} }, { c5: P.stocks.map((s) => ({ s: s.id, ind: s.ind, ev: [] })), fl: [] }, []);
  extra.market = null;
  extra.minNames = 10;
  const names = [...W.FEATURES, ...C.A1_STOCK, ...C.A2_STOCK];
  const keep = new Set<string>(Q.INPUTS);
  const cols = [...W.FEATURES.map((f, a) => (keep.has(f) ? a : -1)), ...Q.INPUTS.filter((n) => !(W.FEATURES as readonly string[]).includes(n)).map((n) => names.indexOf(n))];
  const D = L2.buildRows(panel, extra, cols);
  const last = D.dates.at(-1)!;
  const k = D.dates.length - 1;
  const day = last.day;
  assert.ok(last.m > WINDOW + 50);
  const live = G.liveRows({
    day,
    series: new Map(P.stocks.map((s) => { const n = s.d.filter((x) => x <= day).length; return [s.id, { d: s.d.slice(0, n), c: s.c.slice(0, n), v: s.v.slice(0, n) }]; })),
    spy: { d: P.days.slice(0, last.m + 1), c: P.spyC.slice(0, last.m + 1) },
    reported: new Map(P.stocks.filter((s) => s.rep != null && s.rep <= last.m).map((s) => [s.id, P.days[s.rep!]])),
    industry: new Map(P.stocks.filter((s) => s.ind).map((s) => [s.id, s.ind!])),
  });
  const hist = new Map<string, { rank: Float32Array; cost: number }>();
  D.rows.k.forEach((kk: number, i: number) => { if (kk === k) hist.set(series[D.rows.s[i]].id, { rank: D.rows.ranks[i], cost: D.rows.cost[i] }); });
  assert.ok(hist.size >= 30, `history rows ${hist.size}`);
  assert.deepEqual(live.map((r) => r.symbol).sort(), [...hist.keys()].sort());
  let earnSeen = 0, indSeen = 0;
  for (const r of live) {
    const h = hist.get(r.symbol)!;
    assert.deepEqual([...r.rank], [...h.rank], r.symbol);
    assert.equal(r.cost, h.cost);
    if (Number.isFinite(r.raw[21 + G.EXTRA.indexOf("earnDrift")])) earnSeen++;
    if (Number.isFinite(r.raw[21 + G.EXTRA.indexOf("indRel63")])) indSeen++;
  }
  assert.ok(earnSeen > 0 && indSeen > 0, `earnings ${earnSeen}, industry ${indSeen}`);
});

test("no list when fewer names than the register's minimum are eligible", () => {
  const rows = Array.from({ length: G.MIN_NAMES - 1 }, (_, i) => ({ symbol: `X${i}`, close: 10, dvol: 1e8, cost: 0.005, raw: new Float64Array(0), rank: new Float32Array(24) }));
  assert.equal(G.laggardList(rows, { version: "t", champion: { family: "rank", members: [] } as never, exMap: { x: [0], p: [0], n: 1 } as never }), null);
});

test("list days: the first stored session of a month from January 2027", () => {
  const spy = ["2026-12-31", "2027-01-04", "2027-01-05", "2027-02-01"];
  assert.equal(G.isListDay("2026-12-31", spy), false);
  assert.equal(G.isListDay("2027-01-04", spy), true);
  assert.equal(G.isListDay("2027-01-05", spy), false);
  assert.equal(G.isListDay("2027-02-01", spy), true);
});

test("a list is graded against SPY after its own costs; the judgement follows the register", () => {
  const list: G.ListRow[] = [["A", 10, 0.01, 0.1], ["B", 20, 0.005, 0.1]];
  const closes = new Map<string, [number | null, number | null]>([["SPY", [100, 110]], ["A", [10, 9]], ["B", [20, null]]]);
  const o = G.gradeList("2027-01-04", list, [], closes)!;
  assert.equal(o.labelled, 1);
  assert.ok(Math.abs(o.L - (0.1 - -0.1 - 0.01)) < 1e-12);
  assert.equal(o.hit, 1);
  assert.equal(G.gradeList("2027-01-04", list, [], new Map([["A", [10, 9]]])), null);
  const mk = (L: number, i: number): G.ListOutcome => ({ day: `d${i}`, names: 10, labelled: 10, spy: 0, mean: 0, cost: 0, L, hit: 0.5, placeboL: (i % 2 ? 0.01 : -0.01) });
  assert.equal(G.judge(Array.from({ length: 11 }, (_, i) => mk(0.05, i)), "2029-12-31").verdict, "too few to tell");
  const good = Array.from({ length: 24 }, (_, i) => mk(0.05 + (i % 3) * 0.01, i));
  assert.equal(G.judge(good, "2028-01-01").verdict, "passed");
  const flat = Array.from({ length: 24 }, (_, i) => mk((i % 2 ? 1 : -1) * 0.05, i));
  assert.equal(G.judge(flat, "2028-01-01").verdict, "did not pass");
  assert.equal(G.isDue("2028-01-01", 23), false);
  assert.equal(G.isDue("2028-01-01", 24), true);
  assert.equal(G.isDue("2029-12-31", 0), true);
});

test("the warning words: never a buy or an order; gone once judged and not passed", () => {
  assert.equal(G.warningWords(null), "Likely laggard: led its history test but did not pass it; live record running");
  assert.equal(G.warningWords("passed"), "Likely laggard: passed live");
  assert.equal(G.warningWords("did not pass"), null);
  assert.equal(G.warningWords("too few to tell"), null);
  for (const w of [G.WORDING, G.WORDING_PASSED]) assert.doesNotMatch(w, /\bbuy\b|\border\b|\bshort\b|\bsell now\b/i);
  assert.equal(G.recordLine({ lists: 0, meanL: null, t: null, hit: null }), "no list graded yet");
});
