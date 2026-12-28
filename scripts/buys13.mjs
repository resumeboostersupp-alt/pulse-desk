// buys13 (accurate BUY ratings, round 13, 2026-12-28): what makes a stock list slow to judge against SPY, and how steadily
// one fixed list built from the older BUY moves beside SPY. Registers 2026-12-28-buys13-noise-split and
// 2026-12-28-buys13-steady-buy-noise, both pushed before this script. GitHub Actions only (.github/workflows/buys13-run.yml);
// no market-data host is asked; raw rows stay in the runner and are deleted. NO AVERAGE GAIN OR LOSS is printed, stored or
// logged: swings, shares, months, weights and counts only (scripts/buys13-suite.test.mjs checks the output's names).
//
//   LEARN_PARTS=<dir> node ... scripts/buys13.mjs run <out>
//   LEARN_SMOKE=1 LEARN_SMOKE_DAYS=900 ... on made-up random walks (mechanics only; marked smoke)
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as W from "../src/lib/learn/wl-model.ts";
import * as S6 from "../src/lib/ratings6/study.ts";
import { priceOnly } from "../src/lib/buys3/study.ts";
import { factsOf, indicatorRule, strongBuy } from "../src/lib/signals/asset-signal.ts";
import { F } from "../src/lib/learn/learn5.ts";
import { B2, isAcceleration, newestAt } from "../src/lib/learn/buys2.ts";
import { FEATURES } from "../src/lib/revgrowth.ts";
import { S1, marketUp, nearHigh } from "../src/lib/buys1/strict.ts";
import { A1 } from "../src/lib/buys7/accel.ts";
import { fnv1a } from "../src/lib/signals/forward.ts";
import { normInv } from "../src/lib/bp7/sequential.ts";
import { universe as listed } from "../src/lib/universe-data.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import { buys12Results } from "../src/lib/buys12/results.ts";
import * as B from "../src/lib/buys13/study.ts";
import * as X from "./learn-wl-challenger.mjs";
import { load } from "./buys2.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const SMOKE = process.env.LEARN_SMOKE === "1";
const t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r1 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const q = (xs, p) => { const a = xs.filter(Number.isFinite).sort((x, y) => x - y); return a.length ? r4(a[Math.floor(p * (a.length - 1))]) : null; };
const mid = (xs) => ({ low: q(xs, 0.25), median: q(xs, 0.5), high: q(xs, 0.75) });
const K = B.K13;

function entryHash(id) {
  if (SMOKE) return "smoke";
  const e = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing: register before running`);
  return createHash("sha256").update(JSON.stringify(e)).digest("hex");
}

const LIST = new Map();
for (const x of [...cheapUniverse.markets, ...listed.markets]) LIST.set(X.norm(x.s), x);
const SCAN = new Set(listed.markets.map((x) => X.norm(x.s)));

function companiesOf({ panel, cikOf, splits, stores }) {
  const reports = new Set(stores.fl.filter((r) => r.kind === "periodic" && r.cik).map((r) => String(Number(r.cik)))), out = [];
  for (const [k, s] of panel.series.entries()) {
    const id = X.norm(s.id), l = LIST.get(id);
    if (!cikOf.has(id)) continue;
    const sp = (splits.get(id) ?? []).slice().sort((a, b) => (a[0] < b[0] ? 1 : -1)), later = new Float64Array(s.d.length), jump = new Int32Array(s.d.length).fill(2 ** 30);
    let j = 0, f = 1;
    for (let i = s.d.length - 1; i >= 0; i--) { while (j < sp.length && sp[j][0] > s.d[i]) f *= sp[j++][1]; later[i] = f; }
    for (let i = s.d.length - 2; i >= 0; i--) { const r = s.c[i + 1] / s.c[i]; jump[i] = r > S6.R6.jump || r < 1 / S6.R6.jump ? i + 1 : jump[i + 1]; }
    // The listing's value belongs to its own day: the last close stored on or before it.
    let at = s.d.length - 1;
    while (at > 0 && s.d[at] > listed.builtAt.slice(0, 10)) at--;
    const cap = SMOKE ? 5000 / (k + 1) * 100 : (l?.cap ?? 0), company = cikOf.get(id);
    out.push({ s, id, later, jump, c: Array.from(s.c), company, files: SMOKE || reports.has(company), sector: (SMOKE ? ["A", "B", "C"][k % 3] : l?.sec) || "Other", scan: SMOKE ? k % 2 === 0 : SCAN.has(id), capPer: cap > 0 && s.c[at] > 0 ? cap / s.c[at] : null });
  }
  return out;
}

/** One session: every eligible stock with what the lists need. */
function readSession(D, cos, spyC, bench, up, m) {
  const { master } = D.panel, rows = [];
  for (const x of cos) {
    const { s, c } = x, t = s.at[m];
    if (!(t >= S1.bars - 1) || !(s.mi[t - (S1.bars - 1)] >= m - (S1.bars - 1) - 10)) continue;
    const traded = c[t] * x.later[t], dv = S6.medDv(s.c, s.v, t), wide = traded >= 1 && dv >= 1e6;
    if (!x.scan && !wide) continue;
    const u = t + K.h, whole = u < c.length && s.mi[u] >= 0 && s.mi[u] - m <= K.h + 3 && x.jump[t] > u, ret = whole ? c[u] / c[t] - 1 : NaN;
    const a = [], b = [];
    let v1 = 0, v2 = 0, n = 0;
    for (let j = t - K.beta + 2; j <= t; j++) {
      const p = s.mi[j - 1], o = s.mi[j], r = c[j] / c[j - 1];
      if (p < 0 || o < 0 || r > S6.R6.jump || r < 1 / S6.R6.jump) continue;
      a.push(r - 1); b.push(spyC[o] / spyC[p] - 1);
      if (j > t - K.vol) { const g = Math.log(r); v1 += g; v2 += g * g; n++; }
    }
    const beta = B.betaOf(a, b), vol = n > 1 ? Math.sqrt(Math.max(0, v2 / n - (v1 / n) ** 2)) : 0;
    if (beta == null) continue;
    const bars = [];
    for (let j = Math.max(0, t - F.barsForRule + 1); j <= t; j++) bars.push({ day: s.d[j], close: c[j], volume: s.v[j] });
    const f = factsOf(bars, "equity", bench), buy = (f ? indicatorRule(f, bars.length) : null)?.reading === "buy", easy = traded >= S1.close && dv >= S1.dv;
    rows.push({ x, id: x.id, ret, beta, vol, dv, wide, easy, buy, cap: x.capPer == null ? null : x.capPer * c[t], strict: up && easy && buy && strongBuy(f) && nearHigh(c.slice(t - S1.bars + 1, t + 1)) === true });
  }
  return rows;
}

function fastest(D, rows, m) {
  const g0 = FEATURES.indexOf("g0"), g1 = FEATURES.indexOf("g1"), out = [];
  for (const r of rows) {
    if (!r.easy) continue;
    const c = D.rev.get(D.cikOf.get(r.id)), row = c ? newestAt(c.at, m, B2.revMaxAge)?.row : null;
    if (row && isAcceleration(row)) out.push([row.x[g0] - row.x[g1], r]);
  }
  return out.sort((a, b) => b[0] - a[0] || (a[1].id < b[1].id ? -1 : 1)).slice(0, A1.names).map((x) => x[1]);
}

function run(outDir) {
  const hashes = Object.fromEntries(Object.values(B.IDS_B13).map((id) => [id, entryHash(id)]));
  const D = load(), { master, spy } = D.panel, cos = companiesOf(D), first = Math.max(S1.bars, SMOKE ? 0 : master.findIndex((d) => d >= K.from));
  const spyC = SMOKE ? Float64Array.from(spy.c) : priceOnly(master, spy.c, JSON.parse(readFileSync(here("../research/buys3/spy-dividends.json"), "utf8")).steps);
  const benchDays = master.map((d, i) => ({ day: d, close: spyC[i] }));
  log(`${master[0]} to ${master.at(-1)}, ${cos.length} companies`);

  const LISTS = ["strict", "scan", "wide", "fastest", ...Array.from({ length: K.tenDraws }, (_, d) => `ten-${d}`)], values = new Map(LISTS.map((l) => [l, []])), facts = new Map(LISTS.map((l) => [l, []]));
  const steady = [], lots = Array.from({ length: K.lotDraws }, () => []), poolRows = [], shape = [], past = [], left = { noReturn: 0, sessions: 0, shortPool: 0 };
  for (let m = first; m + K.h < master.length; m += K.step) {
    const block = Math.floor((m - first) / K.h), spy20 = spyC[m + K.h] / spyC[m] - 1, up = marketUp(Array.from(spyC.slice(m - S1.sma + 1, m + 1)));
    const rows = readSession(D, cos, spyC, benchDays.slice(Math.max(0, m - F.barsForRule + 1), m + 1), up, m), by = new Map(rows.map((r) => [r.id, r]));
    left.sessions++;
    const pool = B.poolOf(rows.filter((r) => r.easy && r.x.files && r.cap > 0).map((r) => ({ id: r.id, company: r.x.company, cap: r.cap, dv: r.dv, sector: r.x.sector })));
    if (!SMOKE && pool.length < K.pool) { left.shortPool++; }
    const free = (r) => r.ret - r.beta * spy20, ok = (r) => Number.isFinite(r.ret);

    // the pool's sectors, and every eligible stock's sector and size cell
    const sectors = new Map();
    for (const p of pool) { const r = by.get(p.id), e = sectors.get(p.sector) ?? { v: 0, w: 0, share: 0 }; e.share += p.share; if (ok(r)) { e.v += p.share * free(r); e.w += p.share; } sectors.set(p.sector, e); }
    for (const e of sectors.values()) e.ret = e.w ? e.v / e.w : 0;
    const cell = new Map(), band = new Map(), put = (map, k, v) => { const e = map.get(k) ?? [0, 0]; e[0] += v; e[1]++; map.set(k, e); };
    for (const r of rows) if (r.wide && ok(r)) { const b = B.bandOf(r.cap); put(cell, `${r.x.sector}|${b}`, free(r)); put(band, b, free(r)); }
    const cellOf = (r) => { const b = B.bandOf(r.cap), a = cell.get(`${r.x.sector}|${b}`), e = a && a[1] >= K.minCell ? a : band.get(b); return e ? e[0] / e[1] : 0; };

    const read = (list, names) => {
      const got = names.filter(ok);
      left.noReturn += names.length - got.length;
      if (got.length < K.minNames) return;
      const p = B.splitOf(got.map((r) => ({ weight: 1 / got.length, ret: r.ret, beta: r.beta, sector: r.x.sector, cell: cellOf(r) })), spy20, sectors);
      values.get(list).push({ m, value: mean(got.map((r) => r.ret)) - spy20, ...p });
      const w = new Map(); for (const r of names) w.set(r.x.sector, (w.get(r.x.sector) ?? 0) + 1 / names.length);
      const gaps = [...new Set([...w.keys(), ...sectors.keys()])].map((s) => (w.get(s) ?? 0) - (sectors.get(s)?.share ?? 0));
      facts.get(list).push({ n: names.length, beta: mean(names.map((r) => r.beta)), gap: Math.max(...gaps), bands: [0, 1, 2, 3].map((b) => names.filter((r) => B.bandOf(r.cap) === b).length / names.length) });
    };
    read("strict", rows.filter((r) => r.strict));
    read("scan", rows.filter((r) => r.x.scan && r.buy));
    read("wide", rows.filter((r) => !r.x.scan && r.wide && r.buy));
    read("fastest", fastest(D, rows, m));
    const all = rows.filter((r) => r.wide && r.buy);
    for (let d = 0; d < K.tenDraws; d++) read(`ten-${d}`, all.length < K.ten ? [] : all.map((r) => [fnv1a(`${r.id}|${block}|${d}`, K.tenSeed), r]).sort((a, b) => a[0] - b[0] || (a[1].id < b[1].id ? -1 : 1)).slice(0, K.ten).map((x) => x[1]));

    // steady-v1, and the same with companies drawn by lot
    const named = pool.map((p) => ({ ...p, buy: by.get(p.id).buy, vol: by.get(p.id).vol }));
    const held = (w) => {
      const xs = [...w].map(([id, weight]) => ({ r: by.get(id), weight })).filter((h) => h.weight > 0), beta = xs.reduce((a, h) => a + h.weight * h.r.beta, 0), got = xs.filter((h) => ok(h.r)), all1 = got.reduce((a, h) => a + h.weight, 0);
      return { m, value: got.reduce((a, h) => a + h.weight * h.r.ret, 0) / all1 - beta * spy20, beta, lost: 1 - all1 };
    };
    const w = B.steadyWeights(named), S = held(w);
    steady.push(S);
    const flat = held(new Map(pool.map((p) => [p.id, p.share]))), P0 = pool.reduce((a, p) => a + (ok(by.get(p.id)) ? p.share : 0), 0);
    poolRows.push({ ...flat, plain: pool.reduce((a, p) => a + (ok(by.get(p.id)) ? p.share * by.get(p.id).ret : 0), 0) / P0 - spy20 });
    for (let d = 0; d < K.lotDraws; d++) {
      const want = new Map(); for (const x of named) if (x.buy) want.set(x.cell, (want.get(x.cell) ?? 0) + 1);
      const drawn = new Set();
      for (const [c, n] of want) for (const [, id] of named.filter((x) => x.cell === c).map((x) => [fnv1a(`${x.id}|${block}|${d}`, K.lotSeed), x.id]).sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1)).slice(0, n)) drawn.add(id);
      lots[d].push(held(B.steadyWeights(named.map((x) => ({ ...x, buy: drawn.has(x.id) })))));
    }
    const active = B.activeShare(w, pool), buys = named.filter((x) => x.buy), grew = new Map(rows.map((r) => [r.id, ok(r) ? 1 + r.ret : 1])), old = past.length >= K.h / K.step ? past[past.length - K.h / K.step] : null;
    past.push({ w, grew });
    shape.push({ m, pool: pool.length, buys: buys.length, held: [...w.values()].filter((v) => v > 1e-9).length, active, beta: S.beta, lost: S.lost, top: Math.max(...w.values()), most: Math.max(...pool.map((p) => p.share)), inBuys: buys.reduce((a, x) => a + w.get(x.id), 0), poolInBuys: buys.reduce((a, x) => a + x.share, 0), turn: old ? B.turnover(old.w, w, (id) => old.grew.get(id) ?? 1) : NaN });
    if (left.sessions % 50 === 0) log(`${master[m]}: ${rows.length} eligible, pool ${pool.length}, ${buys.length} BUYs in it, strict ${rows.filter((r) => r.strict).length}`);
  }

  // ---- 1. the split
  const recent = SMOKE ? first + 200 : master.findIndex((d) => d >= K.recentFrom), KEYS = ["value", ...B.PARTS], months = (x) => ({ half: r1(x.half), one: r1(x.one) });
  const allBlocks = (from) => Math.floor((master.length - K.h - 1 - from) / K.h) + 1;
  const tidy = (s) => ({ blocks: s.blocks, noise: r4(s.noise), months: months(s.months), shares: Object.fromEntries(Object.entries(s.shares).map(([k, v]) => [k, r4(v)])), without: Object.fromEntries(Object.entries(s.without).map(([k, v]) => [k, { noise: r4(v.noise), months: months(v.months) }])) });
  const splitOn = (lists, from) => {
    const each = lists.map((l) => B.readSplit(B.blocksOf(values.get(l).filter((r) => r.m >= from), from, KEYS)));
    if (each.length === 1) return each[0];
    // draws: variances are averaged, then read as one list
    const v = (f) => Math.sqrt(mean(each.map((e) => f(e) ** 2))), noise = v((e) => e.noise);
    return { blocks: each[0].blocks, noise, months: B.monthsOf(noise), shares: Object.fromEntries(B.PARTS.map((p) => [p, mean(each.map((e) => e.shares[p]))])), without: Object.fromEntries(Object.keys(each[0].without).map((p) => { const n = v((e) => e.without[p].noise); return [p, { noise: n, months: B.monthsOf(n) }]; })) };
  };
  const listOut = (id, label, records, lists) => {
    const s = splitOn(lists, first), rs = lists.flatMap((l) => values.get(l)), f = lists.flatMap((l) => facts.get(l)), one = rs.map((r) => r.single), c = mean(one), v1 = mean(one.map((x) => (x - c) ** 2));
    return { id, label, records, readings: values.get(lists[0]).length, ...tidy(s), recent: tidy(splitOn(lists, recent)), shortens: B.shortens(s), waited: months({ half: (s.months.half * allBlocks(first)) / s.blocks, one: (s.months.one * allBlocks(first)) / s.blocks }), blocksInAll: allBlocks(first), ownMoves: r4(Math.min(1, mean(rs.map((r) => r.separate)) / v1)), names: mid(f.map((x) => x.n)), beta: q(f.map((x) => x.beta), 0.5), sectorGap: q(f.map((x) => x.gap), 0.5), bands: [0, 1, 2, 3].map((b) => r4(mean(f.map((x) => x.bands[b])))) };
  };
  const tens = LISTS.filter((l) => l.startsWith("ten-"));
  const cells = JSON.parse(readFileSync(here("../research/buys12/league-cells.json"), "utf8"));
  const stored = (records, entry, label, h) => { const c = cells.find((x) => x.entry === entry && x.label === label && x.h === h && x.cmp === "spy"); if (!c) throw new Error(`no stored cell ${entry} ${label}`); return { records, entry, label, h, stretches: c.stretches, months: months(B.monthsFromStored(c.finds, h, c.stretches)) }; };
  const swing = (l, h) => stored(["2026-12-08-swing-setups-forward"], "2026-12-08-swing-setups-history", l, h);
  const split = {
    registerId: B.IDS_B13.split, data: { from: master[first], to: master.at(-1), companies: cos.length, ...left },
    lists: [
      listOut("strict", "the stock BUY every page shows", ["2026-12-27-buys1-strict-buy-forward", "2026-12-28-buys8-strict-buy-stopped-forward"], ["strict"]),
      listOut("scan", "the older rule's BUYs on the $1 billion list", ["2026-12-14-signals1-indicator-rule-forward"], ["scan"]),
      listOut("wide", "the older rule's BUYs outside it", ["2026-12-20-screener2-wide-indicator-forward"], ["wide"]),
      listOut("ten", "ten BUYs drawn by lot", ["2026-12-21-screener4-best-buys-forward", "2026-12-20-learn5-best-buy-formula"], tens),
      listOut("fastest", "the ten fastest revenue accelerations", ["2026-12-28-buys7-ten-fastest-forward-60", "2026-12-28-buys7-ten-fastest-forward-120"], ["fastest"]),
    ],
    storedOnly: [
      stored(["2026-12-20-learn2-laggard-forward", "2026-12-22-ratings6-lag-short-forward"], "2026-12-22-ratings5-edge-family", "likely laggards, sold short", 120),
      stored(["2026-12-07-congress-trades-forward"], "2026-12-07-congress-trades-history", "buys vs SPY, 60 sessions", 60),
      stored(["2026-12-12-congress-lean-forward"], "2026-12-12-congress-lean-history", "most bought, 63 sessions", 63),
      swing("Pullback in an uptrend", 5), swing("Breakout from a tight range", 15), swing("Gap and hold", 10), swing("Rebound after an extreme fall", 5), swing("Relative-strength leader", 20),
    ],
    noFigure: ["2026-12-14-value1-value-score-forward", "2026-12-20-screener3-opportunities-forward", "2026-12-12-sw2-ensemble-forward-v2", "2026-12-22-ratings4-buy-challengers-forward", "2026-12-22-ratings5-insider-cluster-forward", "2026-12-20-media7-pdufa-runup-forward", "2026-12-14-learn1-wl-model-forward"],
  };

  // ---- 2. the steadier list
  const noise = (rows, from, key = "value") => { const b = B.blocksOf(rows.filter((r) => r.m >= from), from, [key]); return { blocks: b.length, noise: B.noiseOf(b.map((x) => x[key])) }; };
  const both = (rows, key) => { const a = noise(rows, first, key), b = noise(rows, recent, key), out = (x) => ({ blocks: x.blocks, noise: r4(x.noise), months: months(B.monthsOf(x.noise)) }); return { whole: out(a), recent: out(b), decides: Math.max(a.noise, b.noise) }; };
  const st = both(steady), lot = lots.map((l) => both(l)), pw = both(poolRows), pp = both(poolRows, "plain"), dec = B.monthsOf(st.decides), m0 = buys12Results.league.m, zLone = normInv(1 - 0.05 / m0);
  const col = (k) => mid(shape.map((s) => s[k])), act = q(shape.map((s) => s.active), 0.5), turn = q(shape.map((s) => s.turn), 0.5);
  const strip = (x) => ({ whole: x.whole, recent: x.recent });
  const out = {
    registerId: B.IDS_B13.steady, version: "steady-v1", data: split.data, noise: strip(st), decidingNoise: r4(st.decides), decidingMonths: months(dec), forwardFollows: B.forwardFollows(dec.half),
    monthsAtLonePassBar: { tries: m0, z: r4(zLone), half: r1(B.monthsFor(st.decides, K.gains.half, zLone)) },
    pool: { names: col("pool"), withItsMarketTilt: strip(pp), marketTiltOff: strip(pw) }, byLot: { whole: r4(Math.sqrt(mean(lot.map((l) => l.whole.noise ** 2)))), recent: r4(Math.sqrt(mean(lot.map((l) => l.recent.noise ** 2)))) },
    buys: col("buys"), fewestBuys: Math.min(...shape.map((s) => s.buys)), noBuys: shape.filter((s) => !s.buys).length, held: col("held"), fewestHeld: Math.min(...shape.map((s) => s.held)), active: col("active"), moneyInBuys: col("inBuys"), poolMoneyInBuys: col("poolInBuys"), beta: col("beta"), largestWeight: col("top"), poolLargest: col("most"), moneyWithNoReturn: q(shape.map((s) => s.lost), 0.9),
    turnover: { ...col("turn"), costPer20: r4(turn * K.cost) }, neededGainOfBuys: r4(K.gains.half / act),
  };
  const res = { entries: hashes, generatedAt: new Date().toISOString(), smoke: SMOKE, split, steady: out };
  mkdirSync(outDir, { recursive: true });
  const text = JSON.stringify(res);
  writeFileSync(`${outDir}/buys13-results.json`, text);
  writeFileSync(`${outDir}/results.ts`, `// Generated by scripts/buys13.mjs run (registers ${Object.values(B.IDS_B13).join(", ")}). Copied from the Actions artifact unchanged.\n/* eslint-disable */\nexport const buys13Results: Record<string, any> = ${text};\n`);
  log(text);
}

const [mode, a] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported: no command */ }
else if (mode === "run") run(a ?? "buys13-out");
else throw new Error("mode is run");
