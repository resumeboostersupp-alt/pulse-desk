// sig22: follows the BUY shown on coin, commodity and currency pages over past prices (register
// 2026-12-30-sig22-pages-buy-*-history). Reads only the project's own kept charts (data/cache); asks no host.
//
//   node --experimental-strip-types scripts/sig22-pages.mjs madeup <out.json> [worlds] [market]   invented prices only: checks and how sure history can be
//   node --experimental-strip-types scripts/sig22-pages.mjs world <market> <kind> <seed> <out.json>   one invented world and this code's figures, for the second code
//   node --experimental-strip-types scripts/sig22-pages.mjs score <out.json>             the one reading; stops unless all three entries are registered
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as R from "../src/lib/sig22/pages-rule.ts";
import { bhAdjust } from "../src/lib/multiple-testing.ts";
import { breakoutForwardList } from "../src/lib/breakout-forward-list.ts";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = (process.env.PULSE_CACHE ?? here("../data/cache")).replace(/\/?$/, "/");
/** Each future whose page shows the BUY, and the fund that holds it: a fund pays for its own contract changes, so no join is ever a gain. */
export const HELD_BY = { "GC=F": "GLD", "SI=F": "SLV", "PL=F": "PPLT", "HG=F": "CPER", "CL=F": "USO", "NG=F": "UNG", "ZC=F": "CORN", "ZW=F": "WEAT" };
const MAJORS = ["EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "USDJPY", "USDCAD", "USDCHF"];
const CROSSES = ["EURGBP", "EURJPY", "GBPJPY", "EURCHF", "AUDJPY", "EURAUD", "EURCAD", "GBPCHF", "CADJPY", "CHFJPY", "AUDNZD", "NZDJPY", "GBPAUD", "EURNZD", "AUDCAD", "GBPCAD"];
const hashes = {};

function chart(file, adjusted = false) {
  const buf = readFileSync(CACHE + file), r = JSON.parse(buf.toString("utf8")).chart.result[0], px = adjusted ? r.indicators.adjclose[0].adjclose : r.indicators.quote[0].close;
  hashes[file] = createHash("sha256").update(buf).digest("hex");
  // The day is the exchange's own date, summer time included (a fixed clock offset dates summer bars a day early).
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: r.meta.exchangeTimezoneName, year: "numeric", month: "2-digit", day: "2-digit" }), by = new Map();
  r.timestamp.forEach((t, i) => { if (px[i] > 0) by.set(f.format(new Date(t * 1000)), px[i]); });
  const d = [...by.keys()].filter((x) => x <= R.SET.end && ![0, 6].includes(r.meta.exchangeTimezoneName === "UTC" ? 1 : new Date(`${x}T00:00:00Z`).getUTCDay())).sort();
  return { d, c: d.map((x) => by.get(x)) };
}
const nameOf = (id, read, paid, cost) => ({ id, rd: read.d, rc: read.c, td: paid.d, tc: paid.c, cost });

/** The three markets from the kept charts. */
export function load() {
  const spyC = chart("entry-oc-yahoo-SPY.json"), spy = spyC.d.map((day, i) => ({ day, close: spyC.c[i] })), faults = {};
  const bill = JSON.parse(readFileSync(CACHE + "below-line-swing-yahoo-BIL.json", "utf8")).filter((x) => x[1] > 0), cash = { d: bill.map((x) => x[0]), v: bill.map((x) => x[1]) };
  hashes["below-line-swing-yahoo-BIL.json"] = createHash("sha256").update(readFileSync(CACHE + "below-line-swing-yahoo-BIL.json")).digest("hex");
  const clean = (m, id, s) => { const k = R.withoutFaults(s.d, s.c, R.SET[m].badMove); if (k.out.length) faults[id] = k.out; return k; };
  const coins = breakoutForwardList.markets.filter((x) => x[3] === "crypto").map(([id, y]) => { const s = chart(`breakout/yahoo-${y}.json`); return nameOf(id, s, clean("coins", id, s), 0.01); });
  const commodities = Object.entries(HELD_BY).map(([id, fund]) => nameOf(id, chart(`models4/yahoo-1d-${id.replace("=", "_")}.json`), clean("commodities", id, chart(`entry-oc-yahoo-${fund}.json`, true)), 0.001));
  const raw = Object.fromEntries(MAJORS.map((p) => [p, chart(`entry-oc-yahoo-${p === "USDJPY" ? "JPY" : p}=X.json`)]));
  const fixed = Object.fromEntries(MAJORS.map((p) => [p, clean("currencies", p, raw[p])]));
  // What one unit of a currency is worth in dollars, then one pair against another on days both have a close.
  const usd = (from, cur) => { const direct = from[`${cur}USD`], s = direct ?? from[`USD${cur}`]; return new Map(s.d.map((d, i) => [d, direct ? s.c[i] : 1 / s.c[i]])); };
  const cross = (from, p) => { const a = usd(from, p.slice(0, 3)), b = usd(from, p.slice(3)), d = [...a.keys()].filter((x) => b.has(x)); return { d, c: d.map((x) => a.get(x) / b.get(x)) }; };
  const currencies = [...MAJORS.map((p) => nameOf(p, raw[p], fixed[p], 0.0005)), ...CROSSES.map((p) => nameOf(p, cross(raw, p), cross(fixed, p), 0.0005))];
  const none = { d: [], v: [] };
  return { worlds: { coins: { market: "coins", names: coins, spy, cash }, commodities: { market: "commodities", names: commodities, spy, cash }, currencies: { market: "currencies", names: currencies, spy, cash: none } }, faults };
}

// ------------------------------------------------------------------------------------------------ made-up prices
/** Swings, links between names and spans like each market's (sig23 power.json; dates counted from the kept charts). No real return is used. */
const LIKE = { coins: { names: 28, days: 3310, vol: 0.95, link: 0.6, cost: 0.01 }, commodities: { names: 8, days: 4900, vol: 0.32, link: 0.25, cost: 0.001 }, currencies: { names: 23, days: 5180, vol: 0.09, link: 0.45, cost: 0.0005 } };
/** kind: none (no pattern at all), trends (each name drifts up or down for months at a time: a rule that follows trends must gain), gaps (as none, with missing days and faulty closes). */
export function madeUp(market, kind, seed, years) {
  const L = LIKE[market], S = R.SET[market], u = R.mulberry(seed), T = years ? Math.round(years * S.year) : L.days;
  const g = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()), t5 = () => { let s = 0; for (let k = 0; k < 5; k++) s += g() ** 2; return g() / Math.sqrt(s / 5) / Math.sqrt(5 / 3); };
  const days = [];
  for (let t = Date.parse(`${R.SET.end}T00:00:00Z`); days.length < T; t -= 86_400_000) { const w = new Date(t).getUTCDay(); if (market === "coins" || (w && w < 6)) days.push(new Date(t).toISOString().slice(0, 10)); }
  days.reverse();
  const shared = days.map(t5), sd = L.vol / Math.sqrt(S.year);
  let p = 100, v = 50;
  const spy = [], cash = { d: [], v: [] };
  days.forEach((day) => { const w = new Date(`${day}T00:00:00Z`).getUTCDay(); if (w && w < 6) { spy.push({ day, close: (p *= Math.exp(0.01 * g())) }); if (market !== "currencies") { cash.d.push(day); cash.v.push((v *= 1 + 0.02 / 252)); } } });
  const names = Array.from({ length: L.names }, (_, i) => {
    const from = i < S.minNames ? 0 : Math.floor(u() * T * 0.55), own = sd * (0.6 + 0.8 * u()), side = market === "currencies" && u() < 0.5 ? -1 : 1;
    let c = 10, held = 20, drift = 0;
    const n = { id: `N${i}`, rd: [], rc: [], td: [], tc: [], cost: L.cost };
    for (let t = from; t < T; t++) {
      if (kind === "trends" && (t - from) % 120 === 0) drift = (u() < 0.5 ? -1 : 1) * own * 0.35;
      const x = Math.max(-0.6, Math.min(0.9, own * (side * Math.sqrt(L.link) * shared[t] + Math.sqrt(1 - L.link) * t5()) + drift));
      c *= 1 + x; held *= 1 + x + (market === "commodities" ? 0.002 * g() : 0);
      if (kind === "gaps" && u() < 0.01) continue;
      const wrong = kind === "gaps" && u() < 0.002 ? 1 + 3 * S.badMove : 1;
      n.rd.push(days[t]); n.rc.push(c * wrong); n.td.push(days[t]); n.tc.push((market === "commodities" ? held : c) * wrong);
    }
    if (kind === "gaps") { const k = R.withoutFaults(n.td, n.tc, S.badMove); n.td = k.d; n.tc = k.c; }
    return n;
  });
  return { market, names, spy, cash };
}
const r4 = (x) => (typeof x === "number" ? (Number.isFinite(x) ? Math.round(x * 1e4) / 1e4 : null) : Array.isArray(x) ? x.map(r4) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, r4(v)])) : x);
const avg = (x) => x.reduce((a, b) => a + b, 0) / x.length, sdOf = (x) => { const m = avg(x); return Math.sqrt(avg(x.map((y) => (y - m) ** 2))); };

function checksAndPower(count, markets = R.MARKETS) {
  const out = { about: "Invented prices only: no real price is read. Yearly points of all the money, after costs.", worlds: count };
  for (const market of markets) {
    const S = R.SET[market], rows = { right: [], sameClose: [], ahead: [], noCost: [], trends: [] }, spread = { cash: [], days: [], hold: [] }, pass = { none: 0 }, edges = { coins: [0.5, 1, 2, 4], commodities: [0.1, 0.2, 0.4, 0.8], currencies: [0.02, 0.04, 0.08, 0.16] }[market];
    const seen = Object.fromEntries(edges.map((e) => [e, 0])), costs = [], shares = [], calm = Object.fromEntries(R.RULES.map((r) => [r, []]));
    for (let k = 0; k < count; k++) {
      const w = madeUp(market, "none", 100 + k), five = w.names.map((n) => R.readingsOf(n, w.spy, S.kind)), laid = R.layAll(w, 1, five), c = R.scoreRule(w, laid, "shown", k, 0);
      rows.right.push(c.cash.whole.t); rows.sameClose.push(R.scoreRule(w, R.layAll(w, 0, five), "shown", k, 0).cash.whole.t); rows.ahead.push(R.scoreRule(w, R.layAll(w, -1, five), "shown", k, 0).cash.whole.t);
      rows.noCost.push(R.scoreRule(w, laid, "shown", k, 0, 0).cash.whole.t);
      costs.push(c.costAYear); shares.push(c.share);
      const se = (f) => Math.abs(f.aYear / f.t); spread.cash.push(se(c.cash.whole)); spread.days.push(se(c.daysPicked.whole)); spread.hold.push(se(c.hold.whole));
      const clears = (z) => z.cash.whole.t >= 2 && z.daysPicked.whole.t >= 2 && z.hold.whole.aYear > 0 && [z.cash.early, z.cash.late, z.daysPicked.early, z.daysPicked.late].every((f) => f.aYear > 0);
      if (clears(c)) pass.none++;
      for (const r of R.RULES) calm[r].push(r === "shown" ? c.changesAYear : R.scoreRule(w, laid, r, k, 0).changesAYear);
      for (const e of edges) { const l2 = laid.map((L) => ({ ...L, x: L.x.map((x, j) => x + (L.p.shown[j] ? e / S.year : 0)) })); if (clears(R.scoreRule(w, l2, "shown", k, 0))) seen[e]++; }
      if (k < Math.min(count, 10)) { const w2 = madeUp(market, "trends", 900 + k); rows.trends.push(R.scoreRule(w2, R.layAll(w2), "shown", k, 0).cash.whole.t); }
      process.stderr.write(`${market} ${k + 1}/${count}\r`);
    }
    const share = avg(shares), cost = avg(costs), err = avg(spread.cash);
    out[market] = {
      averageT: Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v.length ? avg(v) : null])), spreadOfRightT: sdOf(rows.right), share, costAYear: cost, changesAYear: Object.fromEntries(Object.entries(calm).map(([k, v]) => [k, avg(v)])),
      standardErrorAYear: { cash: err, days: avg(spread.days), hold: avg(spread.hold) }, clearsWithNoEdge: pass.none / count, clearsByEdgeAYearOnDaysIn: Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v / count])),
      edgeOnDaysInForAnEvenChance: (2 * err + cost) / share, edgeOnDaysInForFourInFive: (2.84 * err + cost) / share,
    };
  }
  return r4(out);
}

/** The figures both codes must agree on. */
export const brief = (w, laid) => Object.fromEntries(R.RULES.map((r) => { const c = R.scoreRule(w, laid, r, 1, 0); return [r, { days: c.cash.whole.days, from: c.from, to: c.to, cash: c.cash.whole.aYear, cashT: c.cash.whole.t, early: c.cash.early.aYear, late: c.cash.late.aYear, hold: c.hold.whole.aYear, picked: c.daysPicked.whole.aYear, pickedT: c.daysPicked.whole.t, cost: c.costAYear, share: c.share, changes: c.changesAYear }]; }));

async function score(outFile) {
  const reg = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries, ids = Object.values(R.IDS), mine = ids.map((id) => reg.find((e) => e.id === id));
  if (mine.some((e) => !e)) throw new Error("all three entries must be in the register before any figure");
  const { registerPs } = await import("./sig21.mjs"), others = await registerPs(reg.filter((e) => !ids.includes(e.id)));
  const { worlds, faults } = load(), cells = [], also = {}, coverage = {};
  for (const m of R.MARKETS) {
    const w = worlds[m], S = R.SET[m], five = w.names.map((n) => R.readingsOf(n, w.spy, S.kind)), laid = R.layAll(w, 1, five);
    coverage[m] = w.names.map((n, i) => ({ id: n.id, from: n.rd[0], firstRead: n.rd[five[i].findIndex(Boolean)] ?? null, to: n.rd.at(-1), closes: n.rd.length }));
    R.RULES.forEach((r, k) => cells.push(R.scoreRule(w, laid, r, R.SET.seed + k)));
    const say = (c) => ({ cash: c.cash.whole, hold: c.hold.whole, daysPicked: c.daysPicked.whole, beforeCosts: c.beforeCosts });
    also[m] = {
      sameClose: say(R.scoreRule(w, R.layAll(w, 0, five), "shown", 1, 0)), doubleCosts: say(R.scoreRule(w, laid, "shown", 1, 0, 2)),
      onDaysIn: (() => { let s = 0, k = 0, a = 0, b = 0; for (const L of laid) { let on = false; L.x.forEach((x, j) => { if (!on && !L.can[j]) return; on = true; if (L.p.shown[j]) { s += x; k++; } else { a += x; b++; } }); } return { inAYear: (s / k) * S.year, outAYear: (a / b) * S.year }; })(),
      ...(m === "currencies" ? { majorsOnly: say(R.scoreRule({ ...w, names: w.names.slice(0, 7) }, laid.slice(0, 7), "shown", 1, 0)) } : {}),
      byName: laid.map((L, i) => { let s = 0, h = 0, n = 0, was = 0, on = false; L.x.forEach((x, j) => { if (!on && !L.can[j]) return; on = true; const p = L.p.shown[j]; s += p * x - (Math.abs(p - was) * L.cost) / 2; h += x; n++; was = p; }); return { id: w.names[i].id, follow: (s / n) * S.year, hold: (h / n) * S.year }; }),
      check: brief(w, laid),
    };
  }
  const own = cells.map((c) => (c.enough ? c.p : 1)), adj = bhAdjust([...own, ...others]);
  const res = {
    registerIds: R.IDS, entryHashes: mine.map((e) => createHash("sha256").update(JSON.stringify(e)).digest("hex")), scoredAt: new Date().toISOString(), family: { m: own.length + others.length, own: own.length, register: others.length },
    cells: cells.map((c, i) => ({ ...r4(c), p: Math.round(c.p * 1e6) / 1e6, adjusted: Math.round(adj[i] * 1e4) / 1e4, ...R.judge(c, adj[i]) })), also: r4(also), coverage, faults, files: hashes,
  };
  writeFileSync(outFile, JSON.stringify(res, null, 1) + "\n");
  return res;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [, , mode, a, b, c, d] = process.argv;
  if (mode === "madeup") writeFileSync(a, JSON.stringify(checksAndPower(Number(b ?? 40), c ? [c] : R.MARKETS), null, 1) + "\n");
  else if (mode === "world") { const w = madeUp(a, b, Number(c), a === "coins" ? 5 : 6); writeFileSync(d, JSON.stringify({ world: w, figures: brief(w, R.layAll(w)) })); }
  else if (mode === "score") { const res = await score(a); console.log(res.cells.map((x) => `${x.market} ${x.rule}: ${x.verdict} (${x.why})`).join("\n")); }
  else throw new Error("madeup, world or score");
}
