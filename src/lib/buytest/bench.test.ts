// buytest2: the twenty planted mistakes of research/buytest/round1.md section 4, each a made-up world with a known answer.
// Every test shows what the mistake would have given and what the bench says instead.
//   node --experimental-strip-types --test src/lib/buytest/bench.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedBars } from "../rise/bars.ts";
import { callsOf, costFor, looksAhead, priceCall, runBench, statOf, studentTail, type Call, type Name, type Strategy, type World } from "./bench.ts";
import { OTHER, priceBet, priceCloses, pricePair, restingFill, type Leg, type Quote } from "./bench-other.ts";
import { blank, buyMarked, calendar, lots, made, markedWorld, roughWorld } from "./worlds.ts";
import { legFee } from "../bets-strategy.ts";
import { run } from "../../../scripts/bench.mjs";

const HOUR = 3_600_000, FROM = "2025-01-06";
const flat = (n: number, x = 100) => new Array<number>(n).fill(x);
function world(T: number, names: Record<string, Name>, x: Partial<World> = {}): World {
  return { ...calendar(FROM, T), asOf: T - 1, spy: "SPY", cash: null, names: new Map([["SPY", made(flat(T), flat(T), { kind: "fund", sector: null, shares: 1e8 })], ...Object.entries(names)]), ...x };
}
const call = (w: World, name: string, a: number, hold: number, x: Partial<Call> = {}): Call => ({ id: `${name} ${a}`, name, seenAt: w.close[a] + 7 * HOUR, hold, ...x });
const near = (x: number | null, y: number, by = 1e-9) => assert.ok(x != null && Math.abs(x - y) <= by, `${x} is not ${y}`);
const after = (g: number, k: number) => (g * (1 - k / 2)) / (1 + k / 2) - 1;

test("1. a jump every night after a call: the gone close would have made 1%, the bench makes 0 less costs", () => {
  const T = 60, o: number[] = [], c: number[] = []; let p = 50;
  for (let t = 0; t < T; t++) { if (t % 5 === 1 && t > 1) p *= 1.01; o.push(p); c.push(p); }
  const w = world(T, { A: made(o, c) }), calls = [20, 25, 30, 35, 40].map((a) => call(w, "A", a, 3)), r = runBench(w, calls);
  near(c[23] / c[20] - 1, 0.01);
  for (const x of r.calls) { near(x.before, 0); near(x.after, after(1, 0.005)); }
});

test("2. seen two minutes before the open: the next session's open", () => {
  const w = world(20, { A: made(flat(20), flat(20)) });
  assert.equal(priceCall(w, { id: "x", name: "A", seenAt: w.open[6] - 2 * 60_000, hold: 2 }).e, 7);
  assert.equal(priceCall(w, { id: "x", name: "A", seenAt: w.open[6] - 30 * 60_000, hold: 2 }).e, 6);
});

test("3. a call written after the price it asks for is refused and counted", () => {
  const w = world(20, { A: made(flat(20), flat(20)) });
  const r = runBench(w, [call(w, "A", 5, 2, { asks: { t: 5, at: "close" } }), call(w, "A", 5, 2, { writtenAt: w.close[6] }), call(w, "A", 5, 2)]);
  assert.deepEqual(r.whole.refused, { "asks for a price from before it was seen": 1, "written after it says it was seen": 1 });
  assert.equal(r.whole.counts.bought, 1);
});

/** Through the one checked reader, as every real run goes. */
function read(T: number, raw: (t: number) => number, sf: (t: number) => number, shares: (t: number) => number): Name {
  const cal = calendar(FROM, T), v = cal.days.map((_, t) => raw(t)), b = checkedBars("A", { d: cal.days, o: v, h: v, l: v, c: v, vol: cal.days.map((_, t) => shares(t)), sf: cal.days.map((_, t) => sf(t)) }), n = blank(T), at = new Map(cal.days.map((d, i) => [d, i]));
  b.d.forEach((d, i) => { const t = at.get(d) as number; n.c[t] = b.c[i]; n.o[t] = b.o[i] ?? Number.NaN; n.h[t] = b.h[i] ?? Number.NaN; n.l[t] = b.l[i] ?? Number.NaN; n.traded[t] = b.traded[i]; n.vol[t] = 1e6; });
  n.doubts = b.doubts.map((x) => [at.get(x.day) as number, x.kind] as const);
  return n;
}
test("4. a stored 2 for 1 split gives no loss or gain; a 1 for 20 with none stored is left out and counted", () => {
  const T = 80, step = (r: number) => read(T, (t) => (t < 45 ? 3 : 3 * r), () => 1, (t) => (t < 45 ? 2e6 : 2e6 / r));
  const w = world(T, { A: read(T, (t) => (t < 45 ? 100 : 50), (t) => (t === 45 ? 2 : 1), (t) => (t < 45 ? 1e6 : 2e6)), B: step(20), C: step(1.7) });
  const r = runBench(w, [call(w, "A", 40, 20), call(w, "B", 40, 20), call(w, "C", 40, 20), call(w, "C", 5, 20), call(w, "B", 47, 20)]);
  near(r.calls[0].before, 0);
  // the reader gives out nothing from before a step of 20; a smaller one it leaves in and marks
  assert.deepEqual(r.whole.refused, { "no price before it": 1, "doubt: step without trading": 1 });
  for (const i of [3, 4]) { assert.equal(r.calls[i].state, "bought", "a window away from the step stays in"); near(r.calls[i].before, 0); }
});

test("5. a $3 stock that later merged its shares is a $3 stock", () => {
  const T = 80, w = world(T, { A: made(flat(T, 60), flat(T, 60), { traded: Float64Array.from({ length: T }, (_, t) => (t < 60 ? 3 : 60)) }) });
  near(priceCall(w, call(w, "A", 40, 5)).k, 0.01);
  near(priceCall(w, call(w, "A", 65, 5)).k, 0.005);
  const seen: number[] = [];
  callsOf(w, (v) => { seen.push((v.past("A", 5) as { c: Float64Array }).c[4]); return []; }, [40, 65]);
  assert.deepEqual(seen, [3, 60], "a strategy reads the price as it stood, so it cannot tell that a merger is coming");
});

test("6. one name in ten stops at 40% of its price: kept at the last trade, shown again at nothing, none dropped", () => {
  const T = 60, stop = (gone: boolean) => { const p = Array.from({ length: T }, (_, t) => (gone && t >= 30 ? Number.NaN : gone && t === 29 ? 40 : 100)); return made(p, p, { ended: gone }); };
  const w = world(T, Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`N${i}`, stop(i === 0)]))), r = runBench(w, Array.from({ length: 10 }, (_, i) => call(w, `N${i}`, 25, 20)));
  assert.equal(r.whole.counts.bought, 10);
  assert.equal(r.calls[0].exit, "ended");
  near(r.whole.spy.before?.mean ?? null, -0.06);
  near(r.calls[0].after, (0.4 * (1 - 0.0025)) / (1 + 0.0025) - 1);
  near(r.whole.spyIfEndedAreWorthNothing?.mean ?? null, (9 * after(1, 0.005) - 1) / 10);
  const t = made(flat(T).map((x, i) => (i < 30 ? x : Number.NaN)), flat(T).map((x, i) => (i < 30 ? x : Number.NaN)), { ended: true, takeover: 130 });
  near(priceCall(world(T, { A: t }), call(w, "A", 25, 20)).afterTakeover, after(1.3, 0.005));
});

test("7. a halt on the first session buys at the next trade; on the last it sells at the next trade, and says so; six sessions without one is no purchase", () => {
  const p = Array.from({ length: 60 }, (_, t) => 100 + t), hole = (...h: number[]) => made(p.map((x, t) => (h.includes(t) ? Number.NaN : x)), p.map((x, t) => (h.includes(t) ? Number.NaN : x)));
  const w = world(60, { A: hole(21, 22), B: hole(25, 26), C: hole(21, 22, 23, 24, 25, 26) });
  const [a, b, c] = runBench(w, [call(w, "A", 20, 5), call(w, "B", 20, 5), call(w, "C", 20, 5)]).calls;
  assert.deepEqual([a.e, a.last, a.exit], [23, 27, "time"]);
  assert.deepEqual([b.e, b.last, b.exit, b.q], [21, 27, "sold late", 127]);
  assert.deepEqual([c.state, c.after], ["could not be bought", 0]);
});

test("8. a fund that pays 1% a month: refused without its dividends, ahead by what it paid with them", () => {
  const T = 130, divs = [30, 51, 72, 93].map((t) => [t, 1] as const), of = (x: Partial<Name>) => made(flat(T), flat(T), { kind: "fund-other", divs: [], ...x });
  const w = world(T, { PAYS: of({ divs }), NOT: of({}), UNKNOWN: of({ divs: null }) });
  (w.names.get("SPY") as Name).divs = [];
  const [p, n, u] = runBench(w, [call(w, "PAYS", 25, 80), call(w, "NOT", 25, 80), call(w, "UNKNOWN", 25, 80)]).calls;
  assert.equal(u.why, "dividends not held");
  near((p.before as number) - (n.before as number), 0.04);
});

test("9. SPY with dividends in its prices beside a stock without is refused", () => {
  const w = world(40, { A: made(flat(40), flat(40)) });
  (w.names.get("SPY") as Name).basis = "dividends in";
  assert.equal(priceCall(w, call(w, "A", 5, 5)).why, "dividends on one side only");
});

test("10. a stock that opens 30% under where it was bought, with a stop at 10%, loses 30%", () => {
  const o = flat(40), c = flat(40); for (let t = 12; t < 40; t++) o[t] = c[t] = 70;
  const r = priceCall(world(40, { A: made(o, c) }), call(world(40, {}), "A", 8, 20, { stop: 0.1 }));
  assert.deepEqual([r.exit, r.last], ["stop at the open", 12]);
  near(r.before, -0.3);
});

test("11. a day that holds both the stop and the target counts as the stop", () => {
  const n = made(flat(40), flat(40)); n.h[12] = 125; n.l[12] = 85;
  const w = world(40, { A: n }), r = priceCall(w, call(w, "A", 8, 20, { stop: 0.1, target: 0.2 }));
  assert.equal(r.exit, "stop"); near(r.before, -0.1);
  near(priceCall(w, call(w, "A", 8, 20, { target: 0.2 })).before, 0.2);
});

test("12. a joined commodity chart that jumps 5% at the change of contract: 0 from the jump, one more cost", () => {
  const at = (t: number) => Date.parse("2026-01-05T22:00:00Z") + t * 24 * HOUR, rows = Array.from({ length: 20 }, (_, t) => ({ at: at(t), c: t < 10 ? 100 : 105, contract: t < 10 ? "H" : "K" }));
  const contracts = { H: new Map(rows.slice(0, 12).map((r) => [r.at, 100])), K: new Map(rows.map((r) => [r.at, 105])) };
  near(rows[12].c / rows[5].c - 1, 0.05);
  const r = priceCloses("commodity", rows, at(4), 7, OTHER.cost.commodity, contracts);
  assert.equal(r.changes, 1); near(r.before, 0); near(r.after, (after(1, 0.001) + 1) ** 2 - 1);
  assert.equal(priceCloses("commodity", rows.map((x) => ({ ...x, contract: null })), at(4), 7, 0.001, contracts).why, "no contract");
  // a coin waits an hour, and a currency for the next close
  assert.equal(priceCloses("coin", rows, at(4) - 30 * 60_000, 2, 0.01).first, at(5));
  assert.equal(priceCloses("currency", rows, at(4), 2, 0.0005).first, at(5));
});

test("13. a lead of 0.6% on a stock that trades $1M a day is gone after costs", () => {
  const T = 60, c = Array.from({ length: T }, (_, t) => (t < 40 ? 100 : 100.6)), w = world(T, { A: made(c, c, { shares: 1e4 }) }), r = runBench(w, [call(w, "A", 30, 20)]);
  near(r.whole.spy.before?.mean ?? null, 0.006); assert.ok((r.whole.spy.after?.mean ?? 1) < 0); near(r.whole.goneCost, 0.00598, 1e-5);
  assert.deepEqual([costFor(10, 1e8), costFor(10, 1e7), costFor(10, 1e6), costFor(4, 1e8), costFor(10, 1e5), costFor(10, Number.NaN)], [0.005, 0.0075, 0.01, 0.01, 0.02, 0.02]);
});

test("14. forty copies of one stock on 30 days are 30 cases, not 1,200", () => {
  const T = 200, r = lots(3), c: number[] = []; let p = 100; for (let t = 0; t < T; t++) c.push((p *= 1 + 0.02 * r.normal()));
  const w = world(T, Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`N${i}`, made(c, c)]))), days = Array.from({ length: 30 }, (_, i) => 25 + 5 * i);
  const all = runBench(w, days.flatMap((a) => Array.from({ length: 40 }, (_, i) => call(w, `N${i}`, a, 5)))).whole.spy.after, one = runBench(w, days.map((a) => call(w, "N0", a, 5))).whole.spy.after;
  assert.equal(all?.calls, 1200); assert.equal(all?.days, 30); near(all?.error ?? null, one?.error as number); near(all?.degrees ?? null, 29);
});

test("15. like names are the bench's own, from what was known; a list made with later prices is refused", () => {
  const T = 120, r = lots(9), walk = (sd: number, late: number) => { const c: number[] = []; let p = 50; for (let t = 0; t < T; t++) c.push((p *= 1 + (t > 90 ? late : 0) + sd * r.normal())); return made(c, c); };
  // six names alike to day 90; three of them then soar. One wild name is nothing like the others until it calms down later.
  const names = { A: walk(0.02, 0), ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`L${i}`, walk(0.02, i < 3 ? 0.02 : 0)])), W: walk(0.08, 0) }, w = world(T, names), x = priceCall(w, call(w, "A", 90, 20));
  assert.equal(x.likeIds?.length, 5); assert.ok(!x.likeIds?.includes("W"));
  assert.ok((x.like as number) > 0.05, "the ones that soared are not left out for soaring");
  assert.equal(priceCall(w, call(w, "A", 90, 20, { likeAsOf: 110 })).why, "like names chosen with later prices");
  // changing every price after the call changes no choice
  const bent = new Map([...w.names].map(([s, n]) => [s, { ...n, c: n.c.map((v, t) => (t > 90 ? v * (1 + 0.2 * Math.sin(t)) : v)) }]));
  assert.deepEqual(priceCall({ ...w, names: bent }, call(w, "A", 90, 20)).likeIds, x.likeIds);
});

const NOW = Date.parse("2026-03-02T15:00:00Z"), quote = (x: Partial<Quote> = {}): Quote => ({ at: NOW, bid: 0.4, ask: 0.46, bidSize: 500, askSize: 500, ...x }), leg = (x: Partial<Leg> = {}): Leg => ({ quotes: [quote()], seenAt: NOW, side: "yes", venue: "kalshi", settled: { at: NOW + 24 * HOUR, yes: true }, ...x });
test("16. a bet pays the asking price, for the shares on offer; half a pair is no pair", () => {
  const a = priceBet(leg());
  assert.equal(a.price, 0.46); near(a.result, 1 - 0.46 - legFee("kalshi", 0.46, null, 100));
  const three = priceBet(leg({ quotes: [quote({ askSize: 3 })] }));
  assert.deepEqual([three.shares, three.group], [3, "part"]); near(three.fee, legFee("kalshi", 0.46, null, 3)); assert.ok((three.fee as number) > (a.fee as number));
  assert.equal(priceBet(leg({ side: "no" })).price, 0.6);
  const other = leg({ side: "no", quotes: [quote({ bid: 0.6, ask: 0.62, bidSize: 40 })] });
  assert.equal(pricePair(leg(), { ...other, quotes: [quote({ bid: null })] }).state, "no pair");
  assert.equal(pricePair(leg(), { ...other, quotes: [quote({ at: NOW + 61 * 60_000 })] }).state, "no pair");
  assert.equal(pricePair(leg(), other).shares, 40);
  const blind = priceBet(leg({ quotes: [quote({ askSize: null })] }));
  assert.deepEqual([blind.group, blind.filled], ["size not known", false]);
});

test("17. an order left at a price is not filled by trades at that price", () => {
  assert.equal(restingFill(0.4, NOW, [{ at: NOW + 1, price: 0.4 }, { at: NOW + 2, price: 0.41 }]), null);
  assert.equal(restingFill(0.4, NOW, [{ at: NOW - 1, price: 0.3 }, { at: NOW + 5, price: 0.39 }]), NOW + 5);
});

test("18. a bet that pays 1% after 60 days is behind cash when bills pay 7%", () => {
  const x = leg({ venue: "polymarket", rate: 0, quotes: [quote({ bid: 0.98, ask: 0.99 })], settled: { at: NOW + 60 * 24 * HOUR, yes: true } }), r = priceBet(x, 0.07);
  near(r.overCost, 0.01 / 0.99, 1e-9); assert.ok((r.overCash as number) < 0); assert.ok((priceBet(x, 0.04).overCash as number) > 0);
});

const yes = (lead: number, runs: number, sessions: number, seed: number, free = false) => { let n = 0, mean = 0; for (let i = 0; i < runs; i++) { const m = markedWorld({ seed: seed + i, sessions, lead, free }), s = runBench(m.world, callsOf(m.world, buyMarked, m.sessions, m.notes)).whole.spy.after; mean += (s?.mean ?? 0) / runs; if ((s?.p ?? 1) < 0.05) n++; } return { share: n / runs, mean }; };
test("19. a rule that picks at random makes 0 less costs, and is called ahead no more often than stated", () => {
  // a small copy of the registered run (research/buytest/round2.json holds the 1,000 worlds)
  const r = yes(0, 60, 250, 7000, true);
  near(r.mean, -0.005, 0.004); assert.ok(r.share <= 0.05, `${r.share}`);
});
test("20. a true lead of 3 points is found, and the mean is what was planted", () => {
  const r = yes(0.03, 40, 500, 8000);
  near(r.mean, 0.03, 0.004); assert.ok(r.share >= 0.9, `${r.share}`);
});

test("a strategy is handed nothing from after the close, and one that holds the world itself is found out", () => {
  const m = markedWorld({ seed: 5, sessions: 60, lead: 0 });
  callsOf(m.world, (v) => {
    const p = v.past("S1", 10) as { c: Float64Array };
    assert.equal(p.c.length, 10); assert.equal(p.c[9], (m.world.names.get("S1") as Name).c[v.t] * (50 / (m.world.names.get("S1") as Name).c[v.t]));
    assert.equal(p.c.buffer.byteLength, 80, "a copy, not a window onto the whole history");
    assert.ok(v.notes.every((q) => q.at <= m.world.close[v.t]));
    return [];
  }, m.sessions);
  const honest = (): Strategy => (v) => v.names.filter((s) => { const p = v.past(s, 2); return p != null && p.c[1] > p.c[0] * 1.02; }).map((name) => ({ name, hold: 5 }));
  const peeks = (w: World): Strategy => (v) => v.names.filter((s) => { const n = w.names.get(s) as Name; return n.c[v.t + 5] > n.c[v.t] * 1.05; }).map((name) => ({ name, hold: 5 }));
  assert.equal(looksAhead(m.world, honest, m.sessions), null);
  assert.notEqual(looksAhead(m.world, peeks, m.sessions), null);
});

test("where sizes are not held the cost goes by price alone, no like names are chosen, and it says so", () => {
  const w = world(40, { A: made(flat(40), flat(40), { shares: Number.NaN }), B: made(flat(40, 3), flat(40, 3), { shares: Number.NaN }) }, { sizesHeld: false }), r = runBench(w, [call(w, "A", 25, 5), call(w, "B", 25, 5)]);
  assert.deepEqual(r.calls.map((x) => [x.k, x.thin, x.sizeKnown, x.likeIds]), [[0.005, false, false, null], [0.01, false, false, null]]);
  assert.equal(r.whole.sizeNotKnown, 2);
});

test("the command runs a strategy given as a function, and refuses one that looks ahead", () => {
  const w = markedWorld({ seed: 6, sessions: 120, lead: 0 }).world, ok = run(w, () => (v) => v.names.slice(0, 3).map((name) => ({ name, hold: 5 })));
  assert.ok((ok.counts?.bought ?? 0) > 20 && ok.spy?.after);
  const peek = run(w, (x) => (v) => v.names.filter((s) => { const n = x.names.get(s) as Name; return n.c[v.t + 5] > n.c[v.t] * 1.02; }).map((name) => ({ name, hold: 5 })));
  assert.match(String(peek.refused), /looks ahead/);
});

test("every call is counted once, and the parts add up", () => {
  const { world: w, calls } = roughWorld(11), r = runBench(w, calls), sum = (o: Record<string, number>) => Object.values(o).reduce((p, q) => p + q, 0);
  assert.equal(sum(r.whole.counts), calls.length); assert.equal(sum(r.whole.refused), r.whole.counts.refused); assert.equal(sum(r.whole.open), r.whole.counts.open);
  assert.equal(r.whole.spy.after?.calls, r.whole.counts.bought + r.whole.counts["could not be bought"]);
});

test("the error: days apart are plain, days that overlap are not, too few give none; Student's t is right", () => {
  const x = [1, 2, 4, 3, 6].map((v, i) => ({ a: i * 10, x: v })), s = statOf(x, 10);
  near(s?.error ?? null, Math.sqrt(3.7 / 5)); near(s?.degrees ?? null, 4);
  assert.equal(statOf(x, 60)?.error, null); assert.equal(statOf(x.slice(0, 1), 5)?.p, null);
  near(studentTail(2.015048, 5), 0.05, 1e-6); near(studentTail(1.697261, 30), 0.05, 1e-6); near(studentTail(-1, 1), 0.75, 1e-9); near(studentTail(0, 9), 0.5, 1e-9);
});
