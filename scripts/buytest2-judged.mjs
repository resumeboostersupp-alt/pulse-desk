// buytest2: two judged tests priced again by the bench, to check the BENCH (2026-12-30-buytest2-bench-check). No verdict
// changes and nothing new is asked of either strategy. Files outside the repository are read; only totals are written.
//   node --max-old-space-size=3000 --experimental-strip-types scripts/buytest2-judged.mjs results <rise list dir> <bars dir> <out.json>
//   node --max-old-space-size=2500 --experimental-strip-types scripts/buytest2-judged.mjs buy <kept charts dir> <sig24 readings> <out.json>
import { readFileSync, writeFileSync } from "node:fs";
import { priceCall, runBench } from "../src/lib/buytest/bench.ts";
import { asJson } from "../src/lib/buytest/worlds.ts";
import { NIGHT, barsWorld, boardWorld, chartWorld } from "./buytest2-lib.mjs";
import { differences, second } from "./buytest2-compare.mjs";
import { registered } from "./buytest2-worlds.mjs";
import { eventsOf } from "./rise3-after.mjs";
import { readEvents } from "./rise2-events.mjs";
import { siteStocks } from "./rise1-list.mjs";

const mean = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null), byDay = (rows) => { const d = new Map(); for (const [a, x] of rows) { const z = d.get(a) ?? [0, 0]; z[0] += x; z[1]++; d.set(a, z); } return mean([...d.values()].map(([s, n]) => s / n)); };
const save = (file, key, value) => { let old = {}; try { old = JSON.parse(readFileSync(file, "utf8")); } catch { /* the first */ } writeFileSync(file, `${JSON.stringify({ ...old, judgedAgain: { ...(old.judgedAgain ?? {}), [key]: value } }, null, 1)}\n`); console.log(JSON.stringify(value, null, 1)); };
const thin = (w) => ({ counts: w.counts, refused: w.refused, open: w.open, exits: w.exits, tooThin: w.thin, overSpy: w.spy, overLike: w.like, costAtWhichTheLeadIsGone: w.goneCost });
/** Both programs on one world; what they differ in. */
function both(world, calls) {
  const one = runBench(world, calls), [two] = second([asJson(world, calls)]);
  return { calls: calls.length, bought: one.whole.counts.bought, withLike: one.calls.filter((c) => c.like != null).length, different: differences(one, two) };
}
const sum = (list) => ({ calls: list.reduce((s, x) => s + x.calls, 0), bought: list.reduce((s, x) => s + x.bought, 0), withLike: list.reduce((s, x) => s + x.withLike, 0), different: list.reduce((s, x) => s + x.different.length, 0), first: list.flatMap((x) => x.different).slice(0, 5) });

function results(dir, bars, out) {
  const { m, world } = boardWorld(dir), h = 21, list = eventsOf(m, readEvents(dir), () => {}), calls = [], own = [], theirs = [];
  for (const e of list) {
    const { base, entry } = e.x, t = entry + h - 1, seen = entry - 1;
    // the judge's own rows: priced its way from its own words, for the like-with-like comparison
    if (t < m.days.length && m.days[t] <= "2026-12-14" && !(m.days[base] <= "2024-12-31" && m.days[t] >= "2023-01-01")) {
      calls.push({ id: `${m.syms[e.i]} ${m.days[entry]}`, name: m.syms[e.i], seenAt: world.close[seen] + NIGHT, hold: h });
      own.push(m.C[e.i][t] / m.O[e.i][entry] - m.spy[t] / m.spyO[entry]);
      // the judge's like stocks: chosen before the news, none with results of its own within 20 sessions
      const g = (e.like?.ids ?? []).map((j) => m.C[j][t] / m.O[j][entry] - 1).filter(Number.isFinite);
      theirs.push(g.length >= 3 ? mean(g) : null);
    }
  }
  const r = runBench(world, calls), bought = r.calls.filter((c) => c.state === "bought"), pairs = r.calls.flatMap((c, i) => (c.state === "bought" && Number.isFinite(own[i]) ? [[c.before - c.spy, own[i]]] : []));
  // the second program: every results day seen in three stretches, from the reader's own rows
  const known = siteStocks(), parts = [];
  for (const [from, on, off, to] of [["2014-01-02", "2014-04-28", "2014-04-30", "2014-07-15"], ["2019-01-02", "2019-04-29", "2019-05-01", "2019-07-15"], ["2025-04-01", "2025-07-29", "2025-07-31", "2025-10-15"]]) {
    const w = barsWorld(bars, from, to, known), at = new Map(w.days.map((d, i) => [d, i]));
    const some = calls.filter((_, i) => i % 3 === 0).flatMap((c) => { const d = c.id.split(" ")[1]; return d >= on && d <= off && at.has(d) && w.names.has(c.name) ? [{ ...c, seenAt: w.close[at.get(d) - 1] + NIGHT }] : []; });
    parts.push(both(w, some)); console.log(from, JSON.stringify({ ...parts.at(-1), different: parts.at(-1).different.slice(0, 5) }));
  }
  // how many calls were refused, and why, stays on the screen: it describes the stored prices, not the strategy
  console.log(JSON.stringify({ asked: calls.length, counts: r.whole.counts, refused: r.whole.refused }));
  save(out, "results", {
    registerId: "2026-12-30-rise3-after-results", verdict: "did not pass (unchanged)", hold: h, bench: { bought: r.whole.counts.bought, overSpy: r.whole.spy, overLike: r.whole.like, costAtWhichTheLeadIsGone: r.whole.goneCost },
    byCall: { beforeOverSpy: mean(bought.map((c) => c.before - c.spy)), beforeOverLike: mean(bought.filter((c) => c.like != null).map((c) => c.before - c.like)), afterOverSpy: mean(bought.map((c) => c.after - c.spy)), cost: mean(bought.map((c) => c.k)) },
    published: { n: 95314, meanOverSpy: 0.0010162288260305073, withLike: 78044, meanOverLike: 0.002016447162300707 },
    sameRows: { n: pairs.length, largestDifference: pairs.reduce((s, [x, y]) => Math.max(s, Math.abs(x - y)), 0) },
    likeStocks: (() => { const z = r.calls.flatMap((c, i) => (c.state === "bought" && c.like != null && theirs[i] != null ? [[c.before - theirs[i], c.before - c.like]] : [])); return { n: z.length, overTheJudgesChoice: mean(z.map((x) => x[0])), overTheBenchsChoice: mean(z.map((x) => x[1])) }; })(),
    twoPrograms: sum(parts),
  });
}

function buy(cache, readings, out) {
  const world = chartWorld(cache, "2016-12-01"), at = new Map(world.days.map((d, i) => [d, i])), spy = world.names.get("SPY"), rows = [];
  const avg = (t) => { let s = 0; for (let i = t - 199; i <= t; i++) s += spy.c[i]; return s / 200; }, up = world.days.map((_, t) => t >= 199 && spy.c[t] > avg(t));
  for (const l of readFileSync(readings, "utf8").split("\n")) { const [s, day, r, strong, near] = l.split("|"); if (r === "buy") rows.push({ s, t: at.get(day), strong: strong === "1", near: near === "1" }); }
  const priced = rows.map((x) => {
    const call = { id: `${x.s} ${world.days[x.t]}`, name: x.s, seenAt: world.close[x.t] + NIGHT, hold: 20 }, p = priceCall(world, call), n = world.names.get(x.s);
    // the judge's way, from the entry's words: the decision close, 20 of the stock's own sessions, 0.5% or 1% under $5
    let z = x.t, left = 20; while (left && ++z < world.days.length) if (n.c[z] > 0) left--;
    let u = x.t + 1; while (u < world.days.length && !(n.c[u] > 0)) u++;
    let bad = left > 0 || z - x.t > 23, last = n.c[x.t]; for (let i = x.t + 1; i <= z && !bad; i++) if (n.c[i] > 0) { if (n.c[i] / last > 3 || n.c[i] / last < 1 / 3) bad = true; last = n.c[i]; }
    const k = n.c[x.t] < 5 ? 0.01 : 0.005, judge = bad ? null : n.c[z] / n.c[x.t] - spy.c[z] / spy.c[x.t] - k;
    return { ...x, call, p, judge, k, gap: bad ? null : n.o[u] / n.c[x.t] - spy.o[u] / spy.c[x.t] };
  });
  const usual = (x) => { const n = world.names.get(x.s), v = []; for (let i = x.t, c = 0; i >= 0 && c < 20; i--) if (n.c[i] > 0) { v.push(n.c[i] * n.vol[i]); c++; } v.sort((p, q) => p - q); return v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2; };
  const tell = (list, least) => {
    const days = new Map(); for (const x of list) if (x.judge != null) days.set(x.t, (days.get(x.t) ?? 0) + 1);
    const use = list.filter((x) => (days.get(x.t) ?? 0) >= least), w = runBench(world, use.map((x) => x.call)), ok = use.filter((x) => x.judge != null && x.p.state === "bought");
    return {
      judgesWay: { names: use.filter((x) => x.judge != null).length, days: new Set(use.map((x) => x.t)).size, meanOverSpy: byDay(use.filter((x) => x.judge != null).map((x) => [x.t, x.judge])) }, bench: thin(w.whole),
      whyTheyDiffer: { sameCalls: ok.length, judge: byDay(ok.map((x) => [x.t, x.judge])), bench: byDay(ok.map((x) => [x.t, x.p.after - x.p.spy])), startingAtTheOpen: byDay(ok.map((x) => [x.t, (x.p.before - x.p.spy) - (x.judge + x.k)])), theCost: byDay(ok.map((x) => [x.t, (x.p.after - x.p.before) + x.k])), overnightMoveOverSpy: byDay(ok.map((x) => [x.t, x.gap])) },
    };
  };
  const strict = priced.filter((x) => x.strong && x.near && up[x.t] && world.names.get(x.s).c[x.t] >= 5 && usual(x) >= 20e6);
  // the second program: every strict call, and every tenth plain one, eighty names at a time
  const asked = [...new Set([...strict, ...priced.filter((_, i) => i % 10 === 0)])], syms = [...new Set(asked.map((x) => x.s))].sort(), parts = [];
  for (let i = 0; i < syms.length; i += 80) { const set = new Set(syms.slice(i, i + 80)), names = new Map([...world.names].filter(([s]) => s === "SPY" || set.has(s))); parts.push(both({ ...world, names }, asked.filter((x) => set.has(x.s)).map((x) => x.call))); }
  save(out, "buy", {
    registerId: "2026-12-27-buys1-strict-buy-history", verdict: "did not pass (unchanged)", years: [world.days[Math.min(...priced.map((x) => x.t))], world.days[Math.max(...priced.map((x) => x.t))]],
    published: { plain: -0.010937, strict: -0.009281, note: "sig24's second program on the same kept charts" }, plain: tell(priced, 5), strict: tell(strict, 1), twoPrograms: sum(parts),
  });
}
registered();
const [mode, a, b, c] = process.argv.slice(2);
if (mode === "results") results(a, b, c);
else if (mode === "buy") buy(a, b, c);
else { console.error("usage: buytest2-judged.mjs results <list dir> <bars dir> <out.json> | buy <charts dir> <readings> <out.json>"); process.exit(2); }
