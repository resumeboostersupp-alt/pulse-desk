// The history tests of explosive round 3, registered as research/register.json entries
// 2026-12-07-explosive-v3-history (stocks: R1-R12 on top of the frozen v1 score; boosted trees vs a logistic baseline;
// regime split; 1- and 90-session horizons), 2026-12-07-explosive-downside-history (D1-D6: telling rises from falls),
// 2026-12-07-explosive-assets-history (coins and futures: A1-A10) and 2026-12-07-pead-history (post-earnings drift).
// Writes src/lib/explosive-v3-results.ts. Reads only caches (no host is contacted). Every definition is in the
// register entries and in src/lib/explosive-v3.ts (imported, never copied); v1 is exploder-forward.ts scoreDay,
// unchanged; the matched test, judging and verdict words are explosive-v2's (src/lib/explosive-v2.ts).
//
//   PULSE_CACHE=/path/to/data/cache/ node --max-old-space-size=8192 --experimental-strip-types scripts/backtest-explosive-v3.mjs
//
// Choices the entries left to the script, fixed here before any outcome was computed:
// - As in explosive-v2: a row's exit for a target is its own bar t+h; months are calendar months of t; the two JUDGE
//   halves split the JUDGE months in order; in the matched test a null flag leaves the row out, in fits a null is 0.
// - R12/A10: a source counts only when at least 90% of its 250 earlier values are finite.
// - Boosted trees: lambda 1 on leaf weights; a split must leave 200 rows each side; the tree's second level splits
//   each child separately; features with no finite training value are skipped.
// - Assets: a Wednesday is the UTC weekday of the bar's date; the regime of a Wednesday is the regime of the nearest
//   NYSE session at or before it among the stock part's sessions (null before the stock cache has eligible stocks).
// - PEAD: a symbol is matched to the cheap-stock cache by the same normalisation as explosive-v2 (dots and slashes to
//   dashes); months with fewer than 25 events are skipped.
// - The register-hash files live in EXPLOSIVE_V3_STATE (default: <cache>/explosive-v3/).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseBars, parseCloses, scoreDay, READ_IDS } from "../src/lib/exploder-forward.ts";
import { parseYahooBars } from "../src/lib/breakout-rules.ts";
import { breakoutForwardList } from "../src/lib/breakout-forward-list.ts";
import { companyValues, SECTOR_FUND } from "./exploder-lib.mjs";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import { nextSession } from "../src/lib/nyse-calendar.ts";
import * as V from "../src/lib/explosive-v2.ts";
import * as X3 from "../src/lib/explosive-v3.ts";

const L = V.LINES;
const T3 = X3.LINES3;
const CUTOFF = "2026-12-01";
const PUBLISH_LAG = 8;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.PULSE_CACHE ?? at("../data/cache/");
const STATE = process.env.EXPLOSIVE_V3_STATE ?? `${CACHE}explosive-v3/`;
const OUT = at("../src/lib/explosive-v3-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const norm = (s) => String(s).trim().toUpperCase().replace(/[./ ]/g, "-");
const ALLT = [...V.TARGETS, ...V.REPORTED]; // 0..2 targets, 3 DOWN25_10, 4 COLLAPSE60
const ING = X3.R_IDS;
const mean = (xs) => {
  const f = xs.filter((x) => x != null && Number.isFinite(x));
  return f.length ? f.reduce((a, b) => a + b, 0) / f.length : null;
};

function guard(id, file) {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing`);
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(STATE, { recursive: true });
  const f = `${STATE}${file}`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${id} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id, hash }));
  return hash;
}

function addSessions(day, n) {
  let d = day;
  for (let k = 0; k < n; k++) d = nextSession(d);
  return d;
}

// ------------------------------------------------------------------ loading

function cut(b, day) {
  let n = b.days.length;
  while (n > 0 && b.days[n - 1] > day) n--;
  return { days: b.days.slice(0, n), closes: b.closes.slice(0, n), volumes: b.volumes ? b.volumes.slice(0, n) : undefined };
}

function readSeries(sym) {
  const f = `${CACHE}exploder/yahoo-${sym}.json`;
  return existsSync(f) ? cut(parseCloses(JSON.parse(readFileSync(f, "utf8"))), CUTOFF) : null;
}

function loadMarket() {
  const spy = readSeries("SPY");
  const vix = readSeries("_VIX");
  const funds = {};
  for (const f of new Set(Object.values(SECTOR_FUND))) funds[f] = readSeries(f);
  return { spy, vix, funds, spyIdx: new Map(spy.days.map((d, i) => [d, i])), vixMap: new Map(vix ? vix.days.map((d, i) => [d, vix.closes[i]]) : []) };
}

function align(days, series) {
  if (!series) return null;
  const m = new Map(series.days.map((d, k) => [d, series.closes[k]]));
  return days.map((d) => m.get(d) ?? NaN);
}

function loadStocks(market) {
  const meta = new Map(cheapUniverse.markets.map((m) => [norm(m.s), m]));
  const files = readdirSync(CACHE).filter((f) => f.startsWith("cheap-stocks-yahoo-") && f.endsWith(".json"));
  const out = [];
  for (const f of files) {
    let json;
    try {
      json = JSON.parse(readFileSync(CACHE + f, "utf8"));
    } catch {
      continue;
    }
    const b = cut(parseBars(json), CUTOFF);
    if (b.closes.length < L.minBars) continue;
    const sym = norm(f.slice("cheap-stocks-yahoo-".length, -5));
    const m = meta.get(sym) ?? null;
    const c = Float64Array.from(b.closes);
    const v = Float64Array.from(b.volumes);
    const n = c.length;
    const ohl = parseYahooBars(json, "equity", CUTOFF);
    const hm = new Map();
    if (ohl) ohl.days.forEach((d, k) => hm.set(d, k));
    const h = new Float64Array(n).fill(NaN);
    const l = new Float64Array(n).fill(NaN);
    const o = new Float64Array(n).fill(NaN);
    b.days.forEach((d, i) => {
      const k = hm.get(d);
      if (k == null) return;
      h[i] = ohl.high[k];
      l[i] = ohl.low[k];
      o[i] = ohl.open[k];
    });
    const dv20 = new Float64Array(n).fill(NaN);
    let s = 0;
    for (let i = 0; i < n; i++) {
      s += c[i] * v[i];
      if (i >= 20) s -= c[i - 20] * v[i - 20];
      if (i >= 19) dv20[i] = s / 20;
    }
    const fundSym = m ? SECTOR_FUND[m.sec] ?? null : null;
    const prep = X3.prepare({ c, h, l, o, v });
    out.push({
      big: (m?.cap ?? 0) >= 10_000,
      sym, ind: m?.ind || null, sec: m?.sec || null, days: b.days, c, v, h, l, o, dv20, prep,
      cArr: b.closes, vArr: b.volumes,
      spy: align(b.days, market.spy), fund: fundSym ? align(b.days, market.funds[fundSym]) : null,
      idx: new Map(b.days.map((d, i) => [d, i])),
    });
  }
  return { listed: files.length, stocks: out };
}

function finraReports() {
  const dir = `${CACHE}explosive/finra/`;
  return readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(dir + f, "utf8")));
}

// ------------------------------------------------------------------ breadth and regime

/** Share of eligible stocks (as v2: 271 bars, $1, $1M) above their own 50-session mean, per session. */
function breadthByDay(stocks) {
  const acc = new Map();
  for (const s of stocks) {
    const c = s.c;
    let s50 = 0;
    for (let i = 0; i < c.length; i++) {
      s50 += c[i];
      if (i >= 50) s50 -= c[i - 50];
      if (i < L.minBars - 1) continue;
      if (!(c[i] >= L.minPrice) || !(s.dv20[i] >= L.minDollarVolume)) continue;
      const a = acc.get(s.days[i]) ?? [0, 0];
      a[0]++;
      if (c[i] > s50 / 50) a[1]++;
      acc.set(s.days[i], a);
    }
  }
  const out = new Map();
  for (const [d, [n, up]] of acc) if (n >= L.minPerDate) out.set(d, up / n);
  return out;
}

function regimeOn(market, breadth, day) {
  const i = market.spyIdx.get(day);
  if (i == null) return null;
  return X3.regimeAt(market.spy.closes, i, market.vixMap.get(day) ?? NaN, breadth.get(day) ?? NaN);
}

// ------------------------------------------------------------------ stock rows

const FEATURES = ["v1", "rsSpy", "rsSector", "rsAccel", "rocAccel", "macdPerClose", "rvol20", "rvol50", "rvol100", "dollarRatio", "obvPlace", "cmf", "mfi", "squeezeRatio", "atrPct", "lowsTests", "mom12", "anomalyCount"];

function stockReadings(s, i) {
  const c = s.c;
  const v = s.v;
  const spy = s.spy;
  const fund = s.fund;
  const rel = (arr, n, k = i) => (arr && arr[k - n] > 0 && fin(arr[k]) ? arr[k] / arr[k - n] - 1 : NaN);
  const r63 = X3.ret(c, i, T3.rsLong);
  const rsSpy = r63 - rel(spy, T3.rsLong);
  const rsSector = fund ? r63 - rel(fund, T3.rsLong) : NaN;
  const lead20 = X3.ret(c, i, T3.rsShort) - rel(spy, T3.rsShort);
  const lead20p = X3.ret(c, i - T3.rsShort, T3.rsShort) - rel(spy, T3.rsShort, i - T3.rsShort);
  const r10 = X3.ret(c, i, T3.roc);
  const rocAccel = r10 - X3.ret(c, i - T3.roc, T3.roc);
  const fast = (() => {
    let x = 0;
    for (let k = i - 4; k <= i; k++) x += v[k];
    return x / 5;
  })();
  const slow = (n) => {
    if (i - 5 - n + 1 < 0) return NaN;
    let x = 0;
    for (let k = i - 5 - n + 1; k <= i - 5; k++) x += v[k];
    return x / n;
  };
  let dvA = 0;
  let dvP = 0;
  for (let k = i - 19; k <= i; k++) dvA += c[k] * v[k];
  for (let k = i - 39; k <= i - 20; k++) dvP += c[k] * v[k];
  const cmf = X3.cmfAt(s.prep.b, i);
  const mfi = X3.mfiAt(s.prep.b, i);
  const r20 = X3.ret(c, i, 20);
  const lt = X3.lowsAndTests(s.prep.b, i);
  const an = X3.anomalyAt(s.prep.b, i, true);
  const feats = {
    rsSpy, rsSector, rsAccel: lead20 - lead20p, rocAccel,
    macdPerClose: s.prep.macd[i] / c[i],
    rvol20: fast / slow(20), rvol50: fast / slow(50), rvol100: fast / slow(100),
    dollarRatio: dvP > 0 ? dvA / dvP : NaN,
    obvPlace: X3.obvPlace(s.prep.b, i), cmf, mfi,
    squeezeRatio: X3.squeezeRatio(s.prep, i), atrPct: X3.atrPercentile(s.prep, i),
    lowsTests: lt ? lt.higher + lt.tests : NaN,
    mom12: X3.mom12_1(c, i),
    anomalyCount: an ? an.count : NaN,
  };
  const own = {
    R3ok: fin(lead20) ? lead20 > 0 : null,
    R4ok: fin(r10) ? r10 > 0 && X3.macdRising(s.prep, i) === true : null,
    R5: X3.rvolAt(s.prep.b, i),
    R6: X3.obvDivergenceAt(s.prep.b, i),
    R7: fin(cmf) && fin(r20) ? cmf >= T3.cmfMin && Math.abs(r20) < T3.cmfFlat : null,
    R8: fin(mfi) && fin(r10) ? mfi >= T3.mfiMin && Math.abs(r10) < T3.mfiFlat : null,
    R9: X3.keltnerSqueezeAt(s.prep, i),
    R10: X3.higherLowsAt(s.prep.b, i),
    R12: X3.anomalyFlag(an),
  };
  return { feats, own, lead20 };
}

function buildRows(stocks, reports, market, breadth) {
  const rows = [];
  let dates = 0;
  for (const rep of reports) {
    const t = addSessions(rep.date, PUBLISH_LAG);
    if (t < L.search[0] || t > CUTOFF) continue;
    const members = [];
    const live = [];
    for (const s of stocks) {
      const i = s.idx.get(t);
      if (i == null || i < L.minBars - 1) continue;
      if (!(s.c[i] >= L.minPrice) || !(s.dv20[i] >= L.minDollarVolume)) continue;
      const vals = companyValues(s.cArr, s.vArr, i, s.spy, s.fund);
      members.push({ symbol: s.sym, close: s.c[i], reading: READ_IDS.map((id) => (Number.isFinite(vals[id - 1]) ? vals[id - 1] : null)) });
      live.push({ s, i });
    }
    if (members.length < L.minPerDate) continue;
    dates++;
    const { ranked } = scoreDay(members, t);
    const v1 = new Map(ranked.map((r, k) => [r.symbol, { score: r.score, rank: k }]));
    const topN = Math.floor(ranked.length * 0.1);
    const regime = regimeOn(market, breadth, t);
    const reads = live.map(({ s, i }) => stockReadings(s, i));
    const R1 = X3.topShare(reads.map((x) => x.feats.rsSpy), T3.topFifth);
    const R2 = X3.topShare(reads.map((x) => x.feats.rsSector), T3.topFifth);
    const R3 = X3.topShare(reads.map((x) => x.feats.rsAccel), T3.topFifth);
    const R4 = X3.topShare(reads.map((x) => x.feats.rocAccel), T3.topFifth);
    const R11 = X3.topShare(reads.map((x) => x.feats.mom12), T3.topTenth);
    live.forEach(({ s, i }, k) => {
      const c = s.c;
      const rd = reads[k];
      const sc = v1.get(s.sym);
      const and = (a, b) => (a == null || b == null ? null : a && b);
      const flags = [R1[k], R2[k], and(R3[k], rd.own.R3ok), and(R4[k], rd.own.R4ok), rd.own.R5, rd.own.R6, rd.own.R7, rd.own.R8, rd.own.R9, rd.own.R10, R11[k], rd.own.R12];
      const y = ALLT.map((tg) => V.reached(s.cArr, i, tg.h, tg.move));
      const exit = ALLT.map((tg) => (i + tg.h < s.days.length ? s.days[i + tg.h] : null));
      const m1 = s.big ? 0.05 : 0.1;
      const m90 = s.big ? 0.2 : 0.4;
      const hz = {
        up1: X3.reachedBy(c, i, 1, m1), down1: X3.reachedBy(c, i, 1, -m1),
        up90: X3.reachedBy(c, i, 90, m90), down90: X3.reachedBy(c, i, 90, -m90),
      };
      const D = [X3.aboveSma200(c, i), fin(rd.feats.rsSpy) ? rd.feats.rsSpy > 0 : null, X3.nearHigh60(c, i), X3.notRan(c, i), regime == null ? null : regime === "trending" || regime === "ranging", fin(X3.ret(c, i, 20)) ? X3.ret(c, i, 20) > 0 : null];
      rows.push({
        sym: s.sym, day: t, month: t.slice(0, 7), big: s.big, regime,
        v1: sc.score, v1Rank: sc.rank, v1Top: sc.rank < topN, n: ranked.length,
        flags, D, y, exit, hz,
        feats: FEATURES.map((f) => (f === "v1" ? sc.score : rd.feats[f])),
      });
    });
  }
  return { rows, dates };
}

// ------------------------------------------------------------------ stretches

const inSearch = (r, k) => r.day >= L.search[0] && r.day <= L.search[1] && r.y[k] != null && r.exit[k] < L.check[0];
const inCheck = (r, k) => r.day >= L.check[0] && r.day <= L.check[1] && r.y[k] != null && r.exit[k] < L.judgeFrom;
const inJudge = (r, k) => r.day >= L.judgeFrom && r.y[k] != null;

// ------------------------------------------------------------------ the matched ingredient test (explosive-v2's)

function matched(rows, g, k, keep, regime = null) {
  const byDate = new Map();
  for (const r of rows) {
    if (!keep(r, k) || r.flags[g] == null) continue;
    if (regime && r.regime !== regime) continue;
    const a = byDate.get(r.day) ?? [];
    a.push(r);
    byDate.set(r.day, a);
  }
  const months = new Map();
  let n = 0;
  let hits = 0;
  let all = 0;
  let allHits = 0;
  for (const [day, list] of byDate) {
    const ranks = list.map((r) => r.v1).slice().sort((a, b) => a - b);
    const tenthOf = (x) => {
      let lo = 0;
      let hi = ranks.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (ranks[mid] < x) lo = mid + 1;
        else hi = mid;
      }
      return Math.min(9, Math.floor((10 * lo) / ranks.length));
    };
    const cells = Array.from({ length: 10 }, () => ({ fn: 0, fy: 0, un: 0, uy: 0 }));
    for (const r of list) {
      const c = cells[tenthOf(r.v1)];
      const y = r.y[k] ? 1 : 0;
      all++;
      allHits += y;
      if (r.flags[g]) {
        c.fn++;
        c.fy += y;
        n++;
        hits += y;
      } else {
        c.un++;
        c.uy += y;
      }
    }
    let w = 0;
    let s = 0;
    for (const c of cells) {
      if (!c.fn || !c.un) continue;
      s += c.fn * (c.fy / c.fn - c.uy / c.un);
      w += c.fn;
    }
    if (!w) continue;
    const m = day.slice(0, 7);
    const cur = months.get(m) ?? { s: 0, w: 0 };
    cur.s += s;
    cur.w += w;
    months.set(m, cur);
  }
  const series = [...months.values()].map((x) => x.s / x.w);
  const ts = V.tStat(series);
  const rate = n ? hits / n : null;
  const base = all ? allHits / all : null;
  return { n, months: series.length, mean: r6(ts.mean), t: r3(ts.t), rate: r6(rate), base: r6(base), lift: rate != null && base ? r3(rate / base) : null };
}

// ------------------------------------------------------------------ fits and judging (explosive-v2's, R for N)

const featuresOf = (r, uses) => [r.v1, ...uses.map((id) => (r.flags[ING.indexOf(id)] === true ? 1 : 0))];

function fitFor(rows, k, uses, keep, flagsOverride = null) {
  const Xs = [];
  const y = [];
  for (let j = 0; j < rows.length; j++) {
    const r = rows[j];
    if (!keep(r)) continue;
    Xs.push(flagsOverride ? [r.v1, ...flagsOverride[j]] : featuresOf(r, uses));
    y.push(r.y[k] ? 1 : 0);
  }
  return { beta: V.fitLogit(Xs, y), n: y.length, base: y.length ? y.reduce((a, b) => a + b, 0) / y.length : null };
}

const boundaryKeep = (k, boundary) => (r) => r.y[k] != null && r.day < boundary && r.exit[k] < boundary;

function monthlyGain(P, a, b) {
  const m = new Map();
  for (let q = 0; q < P.y.length; q++) {
    if (!Number.isFinite(a[q]) || !Number.isFinite(b[q])) continue;
    const g = V.brier(b[q], P.y[q]) - V.brier(a[q], P.y[q]);
    const c = m.get(P.month[q]) ?? { s: 0, n: 0 };
    c.s += g;
    c.n++;
    m.set(P.month[q], c);
  }
  return [...m.keys()].sort().map((month) => m.get(month).s / m.get(month).n);
}

function gainOf(series) {
  const ts = V.tStat(series);
  const h = Math.floor(series.length / 2);
  return { mean: r6(ts.mean), t: r3(ts.t), p: r6(V.pTwo(ts.t)), months: series.length, halves: [r6(mean(series.slice(0, h))), r6(mean(series.slice(h)))] };
}

function judgeTarget(rows, k, uses, placeboFlags) {
  const judge = [];
  rows.forEach((r, j) => {
    if (inJudge(r, k)) judge.push(j);
  });
  const fits = {};
  for (const b of [L.judgeFrom, L.refitAt]) {
    const keep = boundaryKeep(k, b);
    fits[b] = { v3: fitFor(rows, k, uses, keep), v1: fitFor(rows, k, [], keep), placebo: placeboFlags ? fitFor(rows, k, uses, keep, placeboFlags) : null };
  }
  const which = (r) => (r.day < L.refitAt ? fits[L.judgeFrom] : fits[L.refitAt]);
  const P = { v3: [], v1: [], base: [], placebo: [], y: [], month: [], day: [], j: [] };
  for (const j of judge) {
    const r = rows[j];
    const f = which(r);
    P.v3.push(V.predictLogit(f.v3.beta, featuresOf(r, uses)));
    P.v1.push(V.predictLogit(f.v1.beta, [r.v1]));
    P.base.push(f.v3.base);
    P.placebo.push(f.placebo ? V.predictLogit(f.placebo.beta, [r.v1, ...placeboFlags[j]]) : NaN);
    P.y.push(r.y[k] ? 1 : 0);
    P.month.push(r.month);
    P.day.push(r.day);
    P.j.push(j);
  }
  const avg = (p, f) => {
    let s = 0;
    for (let q = 0; q < P.y.length; q++) s += f(p[q], P.y[q]);
    return P.y.length ? r6(s / P.y.length) : null;
  };
  const gV1 = gainOf(monthlyGain(P, P.v3, P.v1));
  const gBase = gainOf(monthlyGain(P, P.v3, P.base));
  const gPlacebo = placeboFlags ? gainOf(monthlyGain(P, P.placebo, P.v1)) : null;
  const cal = V.calibration(P.v3, P.y);
  const byDay = new Map();
  P.day.forEach((d, q) => byDay.set(d, [...(byDay.get(d) ?? []), q]));
  const top = { v3: [], v1: [], base: [], v3Down: [], v1Down: [], baseDown: [], diff: [] };
  const byRegime = new Map();
  for (const [, qs] of [...byDay.entries()].sort()) {
    if (qs.length < L.top * 5) continue;
    const rate = (sel, kk) => {
      const ys = sel.map((q) => rows[P.j[q]].y[kk]).filter((x) => x != null);
      return ys.length ? ys.filter(Boolean).length / ys.length : null;
    };
    const byV3 = [...qs].sort((a, b) => P.v3[b] - P.v3[a] || (rows[P.j[a]].sym < rows[P.j[b]].sym ? -1 : 1)).slice(0, L.top);
    const byV1 = [...qs].sort((a, b) => rows[P.j[b]].v1 - rows[P.j[a]].v1 || (rows[P.j[a]].sym < rows[P.j[b]].sym ? -1 : 1)).slice(0, L.top);
    const a = rate(byV3, k);
    const b = rate(byV1, k);
    top.v3.push(a);
    top.v1.push(b);
    top.base.push(rate(qs, k));
    top.v3Down.push(rate(byV3, 3));
    top.v1Down.push(rate(byV1, 3));
    top.baseDown.push(rate(qs, 3));
    if (a != null && b != null) top.diff.push(a - b);
    const reg = rows[P.j[qs[0]]].regime ?? "unknown";
    const g = byRegime.get(reg) ?? { dates: 0, v3: [], v1: [], base: [], v3Down: [], v1Down: [], baseDown: [] };
    g.dates++;
    g.v3.push(a);
    g.v1.push(b);
    g.base.push(rate(qs, k));
    g.v3Down.push(rate(byV3, 3));
    g.v1Down.push(rate(byV1, 3));
    g.baseDown.push(rate(qs, 3));
    byRegime.set(reg, g);
  }
  const dts = V.tStat(top.diff);
  const dec = Array.from({ length: 10 }, () => ({ n: 0, y: 0, down: 0, downN: 0 }));
  let baseAll = 0;
  for (const [, qs] of byDay) {
    const sorted = [...qs].sort((a, b) => P.v3[a] - P.v3[b]);
    sorted.forEach((q, pos) => {
      const g = Math.min(9, Math.floor((10 * pos) / sorted.length));
      const r = rows[P.j[q]];
      dec[g].n++;
      dec[g].y += P.y[q];
      if (r.y[3] != null) {
        dec[g].downN++;
        dec[g].down += r.y[3] ? 1 : 0;
      }
      baseAll += P.y[q];
    });
  }
  const baseRate = P.y.length ? baseAll / P.y.length : null;
  return {
    P, byDay,
    out: {
      target: ALLT[k].id,
      rows: P.y.length,
      dates: byDay.size,
      months: gV1.months,
      from: P.month[0] ?? null,
      to: P.month[P.month.length - 1] ?? null,
      baseRate: r6(baseRate),
      brier: { v3: avg(P.v3, V.brier), v1: avg(P.v1, V.brier), base: avg(P.base, V.brier) },
      logLoss: { v3: avg(P.v3, V.logLoss), v1: avg(P.v1, V.logLoss), base: avg(P.base, V.logLoss) },
      gainV1: gV1,
      gainBase: gBase,
      placebo: gPlacebo,
      calibration: { slope: r3(cal.slope), intercept: r3(cal.intercept) },
      top20: { dates: top.v3.length, v3: r4(mean(top.v3)), v1: r4(mean(top.v1)), base: r4(mean(top.base)), diffT: r3(dts.t), v3Down: r4(mean(top.v3Down)), v1Down: r4(mean(top.v1Down)), baseDown: r4(mean(top.baseDown)) },
      top20ByRegime: [...byRegime.entries()].sort().map(([regime, g]) => ({ regime, dates: g.dates, v3: r4(mean(g.v3)), v1: r4(mean(g.v1)), base: r4(mean(g.base)), v3Down: r4(mean(g.v3Down)), v1Down: r4(mean(g.v1Down)), baseDown: r4(mean(g.baseDown)) })),
      deciles: dec.map((d, g) => ({ decile: g + 1, n: d.n, rate: d.n ? r4(d.y / d.n) : null, lift: d.n && baseRate ? r3(d.y / d.n / baseRate) : null, downRate: d.downN ? r4(d.down / d.downN) : null })),
      fits: Object.fromEntries(Object.entries(fits).map(([b, f]) => [b, { v3: f.v3.beta.map(r6), v1: f.v1.beta.map(r6), base: r6(f.v3.base), n: f.v3.n }])),
    },
  };
}

function shuffledFlags(rows, uses, seed) {
  const rnd = V.mulberry32(seed);
  const out = rows.map((r) => uses.map((id) => (r.flags[ING.indexOf(id)] === true ? 1 : 0)));
  const byDay = new Map();
  rows.forEach((r, j) => byDay.set(r.day, [...(byDay.get(r.day) ?? []), j]));
  for (const day of [...byDay.keys()].sort()) {
    const ids = byDay.get(day);
    for (let u = 0; u < uses.length; u++) {
      const vals = ids.map((j) => out[j][u]);
      for (let i = vals.length - 1; i > 0; i--) {
        const r = Math.floor(rnd() * (i + 1));
        [vals[i], vals[r]] = [vals[r], vals[i]];
      }
      ids.forEach((j, q) => (out[j][u] = vals[q]));
    }
  }
  return out;
}

// ------------------------------------------------------------------ boosted trees vs a logistic baseline

const GBT = { depth: 2, rounds: 150, lr: 0.05, bins: 32, minLeaf: 200, lambda: 1 };

function binner(X, idx) {
  const F = X[0].length;
  const cuts = [];
  for (let f = 0; f < F; f++) {
    const vals = [];
    for (const j of idx) if (Number.isFinite(X[j][f])) vals.push(X[j][f]);
    vals.sort((a, b) => a - b);
    const cs = [];
    if (vals.length) for (let b = 1; b < GBT.bins; b++) cs.push(vals[Math.floor((b * vals.length) / GBT.bins)]);
    cuts.push([...new Set(cs)]);
  }
  const binOf = (f, x) => {
    if (!Number.isFinite(x)) return GBT.bins; // missing: its own bin, always on the right
    const cs = cuts[f];
    let lo = 0;
    let hi = cs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cs[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return { cuts, binOf, F };
}

function fitGbt(X, y, idx) {
  const { binOf, F, cuts } = binner(X, idx);
  const N = idx.length;
  const B = new Uint8Array(N * F);
  for (let q = 0; q < N; q++) for (let f = 0; f < F; f++) B[q * F + f] = binOf(f, X[idx[q]][f]);
  const Y = Float64Array.from(idx, (j) => y[j]);
  const base = Y.reduce((a, b) => a + b, 0) / N;
  const f0 = Math.log(base / (1 - base));
  const Fz = new Float64Array(N).fill(f0);
  const trees = [];
  const NB = GBT.bins + 1;
  const bestSplit = (members, g, hss) => {
    let G = 0;
    let H = 0;
    for (const q of members) {
      G += g[q];
      H += hss[q];
    }
    let best = null;
    for (let f = 0; f < F; f++) {
      if (!cuts[f].length) continue;
      const hg = new Float64Array(NB);
      const hh = new Float64Array(NB);
      const hc = new Int32Array(NB);
      for (const q of members) {
        const b = B[q * F + f];
        hg[b] += g[q];
        hh[b] += hss[q];
        hc[b]++;
      }
      let gl = 0;
      let hl = 0;
      let cl = 0;
      for (let b = 0; b < GBT.bins - 1; b++) {
        gl += hg[b];
        hl += hh[b];
        cl += hc[b];
        const cr = members.length - cl;
        if (cl < GBT.minLeaf || cr < GBT.minLeaf) continue;
        const gr = G - gl;
        const hr = H - hl;
        const gain = (gl * gl) / (hl + GBT.lambda) + (gr * gr) / (hr + GBT.lambda) - (G * G) / (H + GBT.lambda);
        if (!best || gain > best.gain) best = { f, b, gain };
      }
    }
    return { best, G, H };
  };
  const leafW = (G, H) => (-G / (H + GBT.lambda)) * GBT.lr;
  for (let round = 0; round < GBT.rounds; round++) {
    const g = new Float64Array(N);
    const hss = new Float64Array(N);
    for (let q = 0; q < N; q++) {
      const p = V.sigmoid(Fz[q]);
      g[q] = p - Y[q];
      hss[q] = Math.max(1e-6, p * (1 - p));
    }
    const all = Array.from({ length: N }, (_, q) => q);
    const root = bestSplit(all, g, hss);
    if (!root.best) break;
    const left = [];
    const right = [];
    for (const q of all) (B[q * F + root.best.f] <= root.best.b ? left : right).push(q);
    const node = { f: root.best.f, b: root.best.b, kids: [] };
    for (const side of [left, right]) {
      const s = bestSplit(side, g, hss);
      if (s.best) {
        const a = [];
        const c = [];
        for (const q of side) (B[q * F + s.best.f] <= s.best.b ? a : c).push(q);
        const sum = (list) => list.reduce((acc, q) => [acc[0] + g[q], acc[1] + hss[q]], [0, 0]);
        const [ga, ha] = sum(a);
        const [gc, hc] = sum(c);
        const wa = leafW(ga, ha);
        const wc = leafW(gc, hc);
        for (const q of a) Fz[q] += wa;
        for (const q of c) Fz[q] += wc;
        node.kids.push({ f: s.best.f, b: s.best.b, w: [wa, wc] });
      } else {
        const w = leafW(s.G, s.H);
        for (const q of side) Fz[q] += w;
        node.kids.push({ f: -1, b: 0, w: [w, w] });
      }
    }
    trees.push(node);
  }
  return {
    predict: (x) => {
      let z = f0;
      for (const t of trees) {
        const kid = t.kids[binOf(t.f, x[t.f]) <= t.b ? 0 : 1];
        z += kid.f < 0 ? kid.w[0] : kid.w[binOf(kid.f, x[kid.f]) <= kid.b ? 0 : 1];
      }
      return V.sigmoid(z);
    },
    rounds: trees.length,
  };
}

/**
 * The logistic baseline's fit: Newton with step-halving on the penalised log-likelihood (L2 1e-6 on the slopes), row by
 * row. The first run used V.fitLogit (undamped Newton), whose fit on these 18 continuous features diverged; see runNotes.
 */
function fitLogitDamped(X, y, iters = 40) {
  const k = X[0].length;
  const N = X.length;
  const ybar = Math.min(1 - 1e-9, Math.max(1e-9, y.reduce((a, b) => a + b, 0) / N));
  let beta = [Math.log(ybar / (1 - ybar)), ...new Array(k).fill(0)];
  const ll = (b) => {
    let s = 0;
    for (let i = 0; i < N; i++) {
      let z = b[0];
      for (let j = 0; j < k; j++) z += b[j + 1] * X[i][j];
      s -= V.logLoss(V.sigmoid(z), y[i]);
    }
    for (let j = 1; j <= k; j++) s -= 0.5 * L.l2 * b[j] * b[j];
    return s;
  };
  let cur = ll(beta);
  for (let it = 0; it < iters; it++) {
    const grad = new Array(k + 1).fill(0);
    const H = Array.from({ length: k + 1 }, () => new Array(k + 1).fill(0));
    for (let j = 1; j <= k; j++) {
      grad[j] -= L.l2 * beta[j];
      H[j][j] += L.l2;
    }
    for (let i = 0; i < N; i++) {
      const row = [1, ...X[i]];
      let z = 0;
      for (let j = 0; j <= k; j++) z += beta[j] * row[j];
      const p = V.sigmoid(z);
      const w = p * (1 - p);
      const r = y[i] - p;
      for (let a = 0; a <= k; a++) {
        grad[a] += r * row[a];
        for (let b = a; b <= k; b++) H[a][b] += w * row[a] * row[b];
      }
    }
    for (let a = 0; a <= k; a++) for (let b = 0; b < a; b++) H[a][b] = H[b][a];
    const step = solveSym(H, grad);
    if (!step) break;
    let t = 1;
    let next = null;
    let nextLL = -Infinity;
    for (let h = 0; h < 30; h++) {
      const cand = beta.map((v, j) => v + t * step[j]);
      const c = ll(cand);
      if (c >= cur - 1e-12) {
        next = cand;
        nextLL = c;
        break;
      }
      t /= 2;
    }
    if (!next) break;
    const moved = Math.max(...step.map((s2) => Math.abs(s2 * t)));
    beta = next;
    const gainLL = nextLL - cur;
    cur = nextLL;
    if (moved < 1e-9 || gainLL < 1e-9) break;
  }
  return beta;
}

function solveSym(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (!(Math.abs(M[piv][col]) > 1e-14)) return null;
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col] / M[col][col];
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

function zScaler(X, idx) {
  const F = X[0].length;
  const mu = new Array(F).fill(0);
  const sd = new Array(F).fill(1);
  for (let f = 0; f < F; f++) {
    let s = 0;
    let s2 = 0;
    let n = 0;
    for (const j of idx) {
      const x = X[j][f];
      if (!Number.isFinite(x)) continue;
      s += x;
      s2 += x * x;
      n++;
    }
    if (n) {
      mu[f] = s / n;
      sd[f] = Math.sqrt(Math.max(1e-12, s2 / n - mu[f] * mu[f]));
    }
  }
  return (x) => x.map((v, f) => (Number.isFinite(v) ? Math.max(-6, Math.min(6, (v - mu[f]) / sd[f])) : 0));
}

function precisionAt(byDay, p, y, n) {
  const per = [];
  for (const [, qs] of byDay) {
    if (qs.length < L.top * 5) continue;
    const ord = [...qs].sort((a, b) => p[b] - p[a]);
    per.push(ord.slice(0, n).filter((q) => y[q]).length / n);
  }
  return mean(per);
}

function treesVsBaseline(rows, k, J) {
  const X = rows.map((r) => r.feats);
  const preds = { base: new Float64Array(J.P.y.length), gbt: new Float64Array(J.P.y.length) };
  const info = {};
  for (const b of [L.judgeFrom, L.refitAt]) {
    const keep = boundaryKeep(k, b);
    const idx = [];
    rows.forEach((r, j) => keep(r) && idx.push(j));
    const sc = zScaler(X, idx);
    const Xs = idx.map((j) => sc(X[j]));
    const ys = idx.map((j) => (rows[j].y[k] ? 1 : 0));
    const beta = fitLogitDamped(Xs, ys);
    const trainLoss = mean(Xs.map((x, q) => V.logLoss(V.predictLogit(beta, x), ys[q])));
    const baseP = mean(ys);
    const baseLoss = mean(ys.map((y) => V.logLoss(baseP, y)));
    const gbt = fitGbt(X, rows.map((r) => (r.y[k] ? 1 : 0)), idx);
    info[b] = { n: idx.length, rounds: gbt.rounds, baselineBeta: beta.map(r4), baselineTrainLogLoss: r6(trainLoss), baseTrainLogLoss: r6(baseLoss) };
    J.P.j.forEach((j, q) => {
      const r = rows[j];
      if ((r.day < L.refitAt ? L.judgeFrom : L.refitAt) !== b) return;
      preds.base[q] = V.predictLogit(beta, sc(X[j]));
      preds.gbt[q] = gbt.predict(X[j]);
    });
    log(`  trees ${ALLT[k].id} boundary ${b}: ${idx.length} rows, ${gbt.rounds} rounds; baseline train log loss ${r6(trainLoss)} vs base ${r6(baseLoss)}`);
  }
  const gain = gainOf(monthlyGain(J.P, preds.gbt, preds.base));
  const baseVsV1 = gainOf(monthlyGain(J.P, preds.base, J.P.v1));
  const p10 = { v1: r4(precisionAt(J.byDay, J.P.v1, J.P.y, 10)), v3: r4(precisionAt(J.byDay, J.P.v3, J.P.y, 10)), baseline: r4(precisionAt(J.byDay, preds.base, J.P.y, 10)), trees: r4(precisionAt(J.byDay, preds.gbt, J.P.y, 10)) };
  const p20 = { v1: r4(precisionAt(J.byDay, J.P.v1, J.P.y, 20)), v3: r4(precisionAt(J.byDay, J.P.v3, J.P.y, 20)), baseline: r4(precisionAt(J.byDay, preds.base, J.P.y, 20)), trees: r4(precisionAt(J.byDay, preds.gbt, J.P.y, 20)) };
  const brierOf = (p) => r6(mean(Array.from(p, (x, q) => V.brier(x, J.P.y[q]))));
  const beat = gain.months >= L.minJudgeMonths && (gain.mean ?? 0) > 0 && (gain.t ?? 0) >= 1.65 && (gain.halves[0] ?? 0) > 0 && (gain.halves[1] ?? 0) > 0 && (p10.trees ?? 0) >= (p10.baseline ?? 0);
  return { target: ALLT[k].id, verdict: beat ? "BEAT THE BASELINE" : "DID NOT BEAT", gainOverBaseline: gain, baselineOverV1: baseVsV1, brier: { baseline: brierOf(preds.base), trees: brierOf(preds.gbt) }, precisionAt10: p10, precisionAt20: p20, features: FEATURES, fits: info };
}

// ------------------------------------------------------------------ horizons and regimes (descriptive)

function horizons(rows, k, J) {
  const out = [];
  for (const big of [true, false]) {
    const acc = { v1: { up1: [], down1: [], up90: [], down90: [] }, v3: { up1: [], down1: [], up90: [], down90: [] }, all: { up1: [], down1: [], up90: [], down90: [] } };
    for (const [, qs] of J.byDay) {
      if (qs.length < L.top * 5) continue;
      const byV3 = [...qs].sort((a, b) => J.P.v3[b] - J.P.v3[a]).slice(0, L.top);
      const byV1 = [...qs].sort((a, b) => rows[J.P.j[b]].v1 - rows[J.P.j[a]].v1).slice(0, L.top);
      for (const [name, sel] of [["v1", byV1], ["v3", byV3], ["all", qs]]) {
        const rs = sel.map((q) => rows[J.P.j[q]]).filter((r) => r.big === big);
        for (const key of ["up1", "down1", "up90", "down90"]) {
          const ys = rs.map((r) => r.hz[key]).filter((x) => x != null);
          for (const x of ys) acc[name][key].push(x ? 1 : 0);
        }
      }
    }
    const pack = (o) => Object.fromEntries(Object.entries(o).map(([key, ys]) => [key, { n: ys.length, rate: r4(mean(ys)) }]));
    out.push({ size: big ? "large" : "small", moves: big ? { h1: 0.05, h90: 0.2 } : { h1: 0.1, h90: 0.4 }, v1Top20: pack(acc.v1), v3Top20: pack(acc.v3), all: pack(acc.all) });
  }
  return out;
}

// ------------------------------------------------------------------ downside filter

function directionGap(rows, d, keep) {
  const byDate = new Map();
  for (const r of rows) {
    if (!r.v1Top || !keep(r) || r.D[d] == null) continue;
    byDate.set(r.day, [...(byDate.get(r.day) ?? []), r]);
  }
  const months = new Map();
  const tally = { fn: 0, fu: 0, fd: 0, un: 0, uu: 0, ud: 0 };
  for (const [day, list] of byDate) {
    const f = list.filter((r) => r.D[d]);
    const u = list.filter((r) => !r.D[d]);
    for (const r of f) {
      tally.fn++;
      tally.fu += r.y[0] ? 1 : 0;
      tally.fd += r.y[3] ? 1 : 0;
    }
    for (const r of u) {
      tally.un++;
      tally.uu += r.y[0] ? 1 : 0;
      tally.ud += r.y[3] ? 1 : 0;
    }
    if (!f.length || !u.length) continue;
    const sh = (xs, k) => xs.filter((r) => r.y[k]).length / xs.length;
    const g = sh(f, 0) - sh(f, 3) - (sh(u, 0) - sh(u, 3));
    const m = day.slice(0, 7);
    const cur = months.get(m) ?? { s: 0, w: 0 };
    cur.s += g * f.length;
    cur.w += f.length;
    months.set(m, cur);
  }
  const series = [...months.values()].map((x) => x.s / x.w);
  const ts = V.tStat(series);
  return {
    n: tally.fn, months: series.length, mean: r6(ts.mean), t: r3(ts.t),
    flaggedUp: tally.fn ? r4(tally.fu / tally.fn) : null, flaggedDown: tally.fn ? r4(tally.fd / tally.fn) : null,
    unflaggedUp: tally.un ? r4(tally.uu / tally.un) : null, unflaggedDown: tally.un ? r4(tally.ud / tally.un) : null,
  };
}

function downside(rows) {
  const both = (r) => r.y[0] != null && r.y[3] != null;
  const kS = (r) => both(r) && inSearch(r, 0) && inSearch(r, 3);
  const kC = (r) => both(r) && inCheck(r, 0) && inCheck(r, 3);
  const kJ = (r) => both(r) && inJudge(r, 0) && inJudge(r, 3);
  const candidates = X3.D_IDS.map((id, d) => {
    const s = directionGap(rows, d, kS);
    const c = directionGap(rows, d, kC);
    const j = directionGap(rows, d, kJ);
    let verdict;
    if (s.n < L.carryN || s.months < L.carryMonths) verdict = "TOO FEW";
    else if (!((s.mean ?? 0) > 0 && (s.t ?? 0) >= L.carryT)) verdict = "NOT CARRIED";
    else if (c.n < L.confirmN) verdict = "TOO FEW";
    else verdict = (c.mean ?? 0) > 0 && (c.t ?? 0) >= L.confirmT ? "CONFIRMED" : "NOT REPEATED";
    return { id, ...X3.D_WORDS[id], search: s, check: c, judge: j, verdict };
  });
  const filter = candidates.filter((c) => c.verdict === "CONFIRMED").map((c) => X3.D_IDS.indexOf(c.id));
  // JUDGE lists.
  const byDay = new Map();
  for (const r of rows) if (kJ(r)) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
  const per = [];
  const byRegime = new Map();
  for (const [day, list] of [...byDay.entries()].sort()) {
    if (list.length < 100) continue;
    const ord = [...list].sort((a, b) => b.v1 - a.v1 || (a.sym < b.sym ? -1 : 1));
    const A = ord.slice(0, L.top);
    const Bl = filter.length ? ord.filter((r) => filter.every((d) => r.D[d] === true)).slice(0, L.top) : [];
    const sh = (xs, k) => (xs.length ? xs.filter((r) => r.y[k]).length / xs.length : null);
    const row = { day, month: day.slice(0, 7), aUp: sh(A, 0), aDown: sh(A, 3), bUp: sh(Bl, 0), bDown: sh(Bl, 3), bn: Bl.length, regime: A[0]?.regime ?? "unknown" };
    row.d = row.bUp == null ? null : row.bUp - row.bDown - (row.aUp - row.aDown);
    per.push(row);
    const g = byRegime.get(row.regime) ?? [];
    g.push(row);
    byRegime.set(row.regime, g);
  }
  const months = new Set(per.map((p) => p.month)).size;
  const ds = per.map((p) => p.d).filter((x) => x != null);
  const ts = V.tStat(ds);
  const h = Math.floor(ds.length / 2);
  const halves = [r6(mean(ds.slice(0, h))), r6(mean(ds.slice(h)))];
  const lists = { dates: per.length, months, aUp: r4(mean(per.map((p) => p.aUp))), aDown: r4(mean(per.map((p) => p.aDown))), bUp: r4(mean(per.map((p) => p.bUp))), bDown: r4(mean(per.map((p) => p.bDown))), dMean: r6(ts.mean), dT: r3(ts.t), halves };
  let verdict;
  if (!filter.length) verdict = "NO FILTER";
  else if (months < L.minJudgeMonths) verdict = "TOO FEW TO TELL";
  else verdict = (ts.mean ?? 0) > 0 && (ts.t ?? 0) >= 1.65 && (halves[0] ?? 0) > 0 && (halves[1] ?? 0) > 0 && (lists.bDown ?? 1) < (lists.aDown ?? 0) ? "PASSED" : "DID NOT PASS";
  const regimes = [...byRegime.entries()].sort().map(([regime, g]) => ({ regime, dates: g.length, aUp: r4(mean(g.map((p) => p.aUp))), aDown: r4(mean(g.map((p) => p.aDown))), bUp: r4(mean(g.map((p) => p.bUp))), bDown: r4(mean(g.map((p) => p.bDown))) }));
  return { registerId: X3.DOWNSIDE_ID, verdict, filter: filter.map((d) => X3.D_IDS[d]), candidates, lists, regimes };
}

// ------------------------------------------------------------------ coins and futures

const A_SEARCH = ["2019-01-01", "2022-12-31"];
const A_CHECK = ["2023-01-01", "2024-06-30"];
const A_JUDGE = ["2024-07-01", CUTOFF];

function assetRows(market, breadth) {
  const dir = `${CACHE}breakout/`;
  const list = breakoutForwardList.markets;
  const sessions = market.spy.days;
  const regimeFor = (day) => {
    let lo = 0;
    let hi = sessions.length - 1;
    let best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (sessions[mid] <= day) {
        best = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return best < 0 ? null : regimeOn(market, breadth, sessions[best]);
  };
  const markets = [];
  for (const [id, yahoo, name, kind] of list) {
    if (kind === "equity") continue;
    const g = X3.assetGroup(id, kind);
    if (!g) continue;
    const f = `${dir}yahoo-${yahoo.replace(/=/g, "_")}.json`;
    if (!existsSync(f)) continue;
    const json = JSON.parse(readFileSync(f, "utf8"));
    const bars = parseYahooBars(json, kind, CUTOFF);
    if (!bars || bars.close.length < 300) continue;
    let v = null;
    if (kind === "crypto") {
      const eq = parseYahooBars(json, "equity", CUTOFF);
      if (eq) {
        const m = new Map(eq.days.map((d, k) => [d, eq.volume[k]]));
        v = Float64Array.from(bars.days, (d) => m.get(d) ?? NaN);
      }
    }
    const b = { c: Float64Array.from(bars.close), h: Float64Array.from(bars.high), l: Float64Array.from(bars.low), o: Float64Array.from(bars.open), v };
    markets.push({ id, name, kind, group: g, days: bars.days, b, prep: X3.prepare(b), idx: new Map(bars.days.map((d, i) => [d, i])) });
  }
  const allDays = [...new Set(markets.flatMap((m) => m.days))].filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 3 && d >= A_SEARCH[0] && d <= CUTOFF).sort();
  const rows = [];
  for (const day of allDays) {
    const regime = regimeFor(day);
    const byGroup = new Map();
    for (const m of markets) {
      const i = m.idx.get(day);
      if (i == null || i < 270) continue;
      const rd = X3.assetReading(m.prep, i, m.kind === "crypto");
      const c = m.b.c;
      const mv = (h) => X3.moveFor(m.group, h, c, i);
      const y = { up: X3.reachedBy(c, i, 10, mv(10)), down: X3.reachedBy(c, i, 10, -mv(10)), up1: X3.reachedBy(c, i, 1, mv(1)), down1: X3.reachedBy(c, i, 1, -mv(1)), up90: X3.reachedBy(c, i, 90, mv(90)), down90: X3.reachedBy(c, i, 90, -mv(90)) };
      const exit = i + 10 < m.days.length ? m.days[i + 10] : null;
      const list2 = byGroup.get(m.group) ?? [];
      list2.push({ id: m.id, group: m.group, day, month: day.slice(0, 7), regime, rd, y, exit });
      byGroup.set(m.group, list2);
    }
    for (const [, list2] of byGroup) {
      const flags = X3.assetFlags(list2.map((r) => r.rd));
      list2.forEach((r, k) => rows.push({ ...r, flags: X3.A_IDS.map((a) => flags[k][a]) }));
    }
  }
  return { rows, markets: markets.map((m) => ({ id: m.id, group: m.group, from: m.days[0], bars: m.days.length })) };
}

const aIn = (s, nextStart) => (r) => r.day >= s[0] && r.day <= s[1] && r.y.up != null && r.y.down != null && (nextStart == null || (r.exit != null && r.exit < nextStart));

function assetTest(rows, a, gk, side, keep) {
  const byDate = new Map();
  for (const r of rows) {
    if (!keep(r) || r.flags[a] == null) continue;
    if ((gk === "coins") !== (r.group === "coin")) continue;
    byDate.set(r.day, [...(byDate.get(r.day) ?? []), r]);
  }
  const months = new Map();
  const tally = { fn: 0, fu: 0, fd: 0, un: 0, uu: 0, ud: 0 };
  for (const [day, list] of byDate) {
    let s = 0;
    let w = 0;
    const groups = new Map();
    for (const r of list) groups.set(r.group, [...(groups.get(r.group) ?? []), r]);
    for (const [, g] of groups) {
      const f = g.filter((r) => r.flags[a]);
      const u = g.filter((r) => !r.flags[a]);
      for (const r of f) {
        tally.fn++;
        tally.fu += r.y.up ? 1 : 0;
        tally.fd += r.y.down ? 1 : 0;
      }
      for (const r of u) {
        tally.un++;
        tally.uu += r.y.up ? 1 : 0;
        tally.ud += r.y.down ? 1 : 0;
      }
      if (!f.length || !u.length) continue;
      const val = (xs) => xs.filter((r) => r.y.up).length / xs.length - (side === "DIRECTION" ? xs.filter((r) => r.y.down).length / xs.length : 0);
      s += f.length * (val(f) - val(u));
      w += f.length;
    }
    if (!w) continue;
    const m = day.slice(0, 7);
    const cur = months.get(m) ?? { s: 0, w: 0 };
    cur.s += s;
    cur.w += w;
    months.set(m, cur);
  }
  const series = [...months.values()].map((x) => x.s / x.w);
  const ts = V.tStat(series);
  return {
    n: tally.fn, months: series.length, mean: r6(ts.mean), t: r3(ts.t), p: r6(V.pTwo(ts.t)),
    flaggedUp: tally.fn ? r4(tally.fu / tally.fn) : null, flaggedDown: tally.fn ? r4(tally.fd / tally.fn) : null,
    unflaggedUp: tally.un ? r4(tally.uu / tally.un) : null, unflaggedDown: tally.un ? r4(tally.ud / tally.un) : null,
  };
}

function assets(market, breadth) {
  const { rows, markets } = assetRows(market, breadth);
  log(`asset rows ${rows.length} from ${markets.length} markets`);
  const kS = aIn(A_SEARCH, A_CHECK[0]);
  const kC = aIn(A_CHECK, A_JUDGE[0]);
  const kJ = aIn(A_JUDGE, null);
  const tests = [];
  for (const gk of ["coins", "futures"]) {
    for (let a = 0; a < X3.A_IDS.length; a++) {
      const id = X3.A_IDS[a];
      if (gk === "futures" && X3.A_WORDS[id].coinsOnly) continue;
      for (const side of ["UP", "DIRECTION"]) {
        const s = assetTest(rows, a, gk, side, kS);
        const c = assetTest(rows, a, gk, side, kC);
        const j = assetTest(rows, a, gk, side, kJ);
        let verdict;
        if (s.n < 60 || s.months < 6) verdict = "TOO FEW";
        else if (!((s.mean ?? 0) > 0 && (s.t ?? 0) >= 2.0)) verdict = "NOT CARRIED";
        else if (c.n < 30) verdict = "TOO FEW";
        else if (!((c.mean ?? 0) > 0 && (c.t ?? 0) >= 1.65)) verdict = "NOT REPEATED";
        else verdict = "CONFIRMED";
        tests.push({ id, group: gk, side, ...X3.A_WORDS[id], search: s, check: c, judge: j, verdict });
      }
    }
  }
  const conf = tests.filter((t) => t.verdict === "CONFIRMED");
  const bh = V.bh(conf.map((t) => t.judge.p));
  conf.forEach((t, q) => {
    t.bhP = r6(bh[q]);
    t.verdict = t.judge.n >= 30 && (t.judge.mean ?? 0) > 0 && (t.judge.t ?? 0) >= 1.65 && bh[q] != null && bh[q] < 0.1 ? "PASSED" : "NOT CONFIRMED ON JUDGE";
  });
  // Base rates per class and stretch; reported horizons and regimes on JUDGE.
  const classes = ["coin", "commodity", "index", "currency", "rates"];
  const rate = (list, f) => {
    const ys = list.map(f).filter((x) => x != null);
    return { n: ys.length, rate: r4(mean(ys.map((x) => (x ? 1 : 0)))) };
  };
  const base = classes.map((g) => ({
    group: g,
    stretches: [["search", kS], ["check", kC], ["judge", kJ]].map(([name, k]) => {
      const list = rows.filter((r) => r.group === g && k(r));
      return { stretch: name, up: rate(list, (r) => r.y.up), down: rate(list, (r) => r.y.down) };
    }),
    judgeHorizons: (() => {
      const list = rows.filter((r) => r.group === g && r.day >= A_JUDGE[0]);
      return { up1: rate(list, (r) => r.y.up1), down1: rate(list, (r) => r.y.down1), up90: rate(list, (r) => r.y.up90), down90: rate(list, (r) => r.y.down90) };
    })(),
    judgeByRegime: ["trending", "ranging", "stressed", "recovering", null].map((reg) => {
      const list = rows.filter((r) => r.group === g && kJ(r) && r.regime === reg);
      return { regime: reg ?? "unknown", up: rate(list, (r) => r.y.up), down: rate(list, (r) => r.y.down) };
    }),
  }));
  // Every ingredient's JUDGE flagged rates by regime (reported).
  const flaggedByRegime = tests.filter((t) => t.side === "UP").map((t) => {
    const a = X3.A_IDS.indexOf(t.id);
    return {
      id: t.id, group: t.group,
      regimes: ["trending", "ranging", "stressed", "recovering"].map((reg) => {
        const list = rows.filter((r) => kJ(r) && r.regime === reg && r.flags[a] === true && (t.group === "coins") === (r.group === "coin"));
        return { regime: reg, up: rate(list, (r) => r.y.up), down: rate(list, (r) => r.y.down) };
      }),
    };
  });
  const verdict = tests.some((t) => t.verdict === "PASSED") ? "passed in part" : "did not pass";
  return { registerId: X3.ASSETS_ID, verdict, stretches: { search: A_SEARCH, check: A_CHECK, judge: A_JUDGE }, markets, rows: rows.length, tests, base, flaggedByRegime };
}

// ------------------------------------------------------------------ PEAD

function pead(stocks, market) {
  const j = JSON.parse(readFileSync(`${CACHE}earnings-surprise.json`, "utf8"));
  const bySym = new Map(stocks.map((s) => [s.sym, s]));
  const spy = market.spy;
  const events = [];
  let unmatched = 0;
  for (const [sym, rec] of Object.entries(j.rows ?? {})) {
    const s = bySym.get(norm(sym));
    for (const e of rec?.rows ?? []) {
      const sp = Number(e.percentageSurprise);
      const cons = Number(e.consensusForecast);
      const m = String(e.dateReported ?? "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (!Number.isFinite(sp) || !Number.isFinite(cons) || cons === 0 || !m) continue;
      if (!s) {
        unmatched++;
        continue;
      }
      const rep = `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
      const entry = nextSession(rep);
      const i = s.idx.get(entry);
      const si = market.spyIdx.get(entry);
      if (i == null || si == null) continue;
      const xr = (h) => (i + h < s.c.length && si + h < spy.closes.length && s.days[i + h] <= CUTOFF ? s.c[i + h] / s.c[i] - 1 - (spy.closes[si + h] / spy.closes[si] - 1) : null);
      const xr20 = xr(20);
      if (xr20 == null) continue;
      events.push({ sym, entry, month: entry.slice(0, 7), sp, xr20, xr60: xr(60), up25: V.reached(s.cArr, i, 10, 0.25) });
    }
  }
  const byMonth = new Map();
  for (const e of events) byMonth.set(e.month, [...(byMonth.get(e.month) ?? []), e]);
  const spreads = [];
  const spreads60 = [];
  const fifths = Array.from({ length: 5 }, () => ({ n: 0, xr20: [], xr60: [], up25: [] }));
  for (const [month, list] of [...byMonth.entries()].sort()) {
    if (list.length < 25) continue;
    const ord = [...list].sort((a, b) => a.sp - b.sp);
    const fifthOf = (q) => Math.min(4, Math.floor((5 * q) / ord.length));
    const groups = Array.from({ length: 5 }, () => []);
    ord.forEach((e, q) => groups[fifthOf(q)].push(e));
    groups.forEach((g, f) => {
      fifths[f].n += g.length;
      for (const e of g) {
        fifths[f].xr20.push(e.xr20);
        if (e.xr60 != null) fifths[f].xr60.push(e.xr60);
        if (e.up25 != null) fifths[f].up25.push(e.up25 ? 1 : 0);
      }
    });
    spreads.push({ month, n: list.length, spread: mean(groups[4].map((e) => e.xr20)) - mean(groups[0].map((e) => e.xr20)) });
    const t60 = groups[4].map((e) => e.xr60).filter((x) => x != null);
    const b60 = groups[0].map((e) => e.xr60).filter((x) => x != null);
    if (t60.length >= 5 && b60.length >= 5) spreads60.push(mean(t60) - mean(b60));
  }
  const ts = V.tStat(spreads.map((s) => s.spread));
  const ts60 = V.tStat(spreads60);
  const verdict = spreads.length < 8 ? "TOO FEW TO TELL" : (ts.mean ?? 0) > 0 && (ts.t ?? 0) >= 2.0 ? "PASSED" : "DID NOT PASS";
  return {
    registerId: X3.PEAD_ID, verdict, events: events.length, unmatched, months: spreads.length,
    spread20: { mean: r6(ts.mean), t: r3(ts.t) }, spread60: { months: spreads60.length, mean: r6(ts60.mean), t: r3(ts60.t) },
    monthly: spreads.map((s) => ({ month: s.month, n: s.n, spread: r6(s.spread) })),
    fifths: fifths.map((f, k) => ({ fifth: k + 1, n: f.n, xr20: r6(mean(f.xr20)), xr60: r6(mean(f.xr60)), up25: r4(mean(f.up25)) })),
    revenue: "Not testable: no point-in-time revenue surprise history is cached (revenue quarters exist for 4 companies).",
  };
}

// ------------------------------------------------------------------ main

async function main() {
  const hV3 = guard(X3.V3_ID, "v3-hash.json");
  const hDown = guard(X3.DOWNSIDE_ID, "downside-hash.json");
  const hAssets = guard(X3.ASSETS_ID, "assets-hash.json");
  const hPead = guard(X3.PEAD_ID, "pead-hash.json");
  const market = loadMarket();
  const { listed, stocks } = loadStocks(market);
  log(`stocks ${stocks.length} of ${listed}`);
  const breadth = breadthByDay(stocks);
  const reports = finraReports();
  const { rows, dates } = buildRows(stocks, reports, market, breadth);
  log(`rows ${rows.length} on ${dates} dates`);
  const coverage = {
    listed, stocksRead: stocks.length, rows: rows.length, dates,
    distinct: new Set(rows.map((r) => r.sym)).size,
    from: rows[0]?.day ?? null, to: rows[rows.length - 1]?.day ?? null,
    flagged: Object.fromEntries(ING.map((id, g) => [id, rows.filter((r) => r.flags[g] === true).length])),
    known: Object.fromEntries(ING.map((id, g) => [id, rows.filter((r) => r.flags[g] != null).length])),
    regimes: Object.fromEntries(["trending", "ranging", "stressed", "recovering"].map((g) => [g, new Set(rows.filter((r) => r.regime === g).map((r) => r.day)).size])),
  };
  const ingredients = ING.map((id, g) => {
    const perTarget = V.TARGETS.map((tg, k) => {
      const s = matched(rows, g, k, inSearch);
      const c = matched(rows, g, k, inCheck);
      const j = matched(rows, g, k, inJudge);
      return { target: tg.id, search: s, check: c, judge: j, verdict: V.ingredientVerdict(s, c) };
    });
    const down = { search: matched(rows, g, 3, inSearch), check: matched(rows, g, 3, inCheck), judge: matched(rows, g, 3, inJudge) };
    const byRegime = ["trending", "ranging", "stressed", "recovering"].map((reg) => ({ regime: reg, up: matched(rows, g, 0, (r, k) => r.y[k] != null, reg), down: matched(rows, g, 3, (r, k) => r.y[k] != null, reg) }));
    return { id, ...X3.R_WORDS[id], perTarget, down, byRegime };
  });
  for (const ing of ingredients) log(ing.id, ing.perTarget.map((p) => `${p.target}:${p.verdict} s=${p.search.mean}/${p.search.t} c=${p.check.mean}/${p.check.t}`).join(" | "), `down s=${ing.down.search.mean}/${ing.down.search.t}`);
  const targets = [];
  const trees = [];
  const horizonTables = [];
  for (let k = 0; k < V.TARGETS.length; k++) {
    const tg = V.TARGETS[k];
    const uses = ingredients.filter((ing) => ing.perTarget[k].verdict === "CONFIRMED").map((ing) => ing.id);
    const placeboFlags = uses.length ? shuffledFlags(rows, uses, L.seed + k) : null;
    const J = judgeTarget(rows, k, uses, placeboFlags);
    const keepAll = (r) => r.y[k] != null;
    const fin3 = fitFor(rows, k, uses, keepAll);
    log(tg.id, "uses", uses.join(",") || "none", "gainV1", JSON.stringify(J.out.gainV1), "slope", J.out.calibration.slope);
    targets.push({ ...J.out, confirmed: uses, uses, model: { target: tg.id, uses, beta: fin3.beta.map(r6), fittedOn: `every row with a known label by ${CUTOFF} (${fin3.n.toLocaleString("en-US")})` }, trainBase: r6(fin3.base) });
    trees.push(treesVsBaseline(rows, k, J));
    log(tg.id, "trees", JSON.stringify(trees[k].gainOverBaseline), JSON.stringify(trees[k].precisionAt10));
    if (k === 0) horizonTables.push(...horizons(rows, k, J));
  }
  const bhPs = V.bh(targets.map((t) => (t.uses.length ? t.gainV1.p : null)));
  targets.forEach((t, k) => {
    t.bhP = r6(bhPs[k]);
    const pl = t.placebo;
    const placeboPasses = !!pl && (pl.mean ?? 0) > 0 && pl.p != null && pl.p < 0.05 && (pl.halves[0] ?? 0) > 0 && (pl.halves[1] ?? 0) > 0;
    t.verdict = V.targetVerdict({ confirmed: t.uses.length, months: t.months, gainV1: t.gainV1, gainBase: t.gainBase, bhP: t.bhP, halves: t.gainV1.halves, slope: t.calibration.slope, placeboPasses });
    t.placeboPasses = placeboPasses;
  });
  const verdict = V.fileVerdict(targets.map((t) => t.verdict));
  log("v3 verdict", verdict, targets.map((t) => t.verdict).join(","));
  const down = downside(rows);
  log("downside", down.verdict, JSON.stringify(down.lists), down.candidates.map((c) => `${c.id}:${c.verdict} s=${c.search.mean}/${c.search.t}`).join(" "));
  const ast = assets(market, breadth);
  log("assets", ast.verdict, ast.tests.map((t) => `${t.id}/${t.group}/${t.side}:${t.verdict}`).join(" "));
  const pd = pead(stocks, market);
  log("pead", pd.verdict, JSON.stringify(pd.spread20), pd.events, pd.months);
  const pct = (x) => (x == null ? "–" : `${(x * 100).toFixed(1)}%`);
  const headline = `explosive-v3 on ${rows.length.toLocaleString("en-US")} stock-dates (${coverage.from} to ${coverage.to}): ${targets.map((t) => `${t.target} ${t.verdict}${t.uses.length ? ` (adds ${t.uses.join(", ")})` : ""}`).join("; ")}. Verdict: ${verdict}. Downside filter: ${down.verdict}. Coins and futures: ${ast.verdict}. PEAD: ${pd.verdict}.`;
  const findings = [
    ...targets.map((t) => `${V.TARGETS.find((x) => x.id === t.target).words}: ${t.uses.length ? `v3 adds ${t.uses.map((id) => X3.R_WORDS[id].name).join(", ")}` : "no new ingredient carried and repeated, so v3 equals v1"}; on ${t.months} judged months the top 20 by v3 hit ${pct(t.top20.v3)} against ${pct(t.top20.v1)} for v1's top 20 and ${pct(t.top20.base)} for all; ${pct(t.top20.v3Down)} of v3's top 20 fell 25% within 10 sessions (all: ${pct(t.top20.baseDown)}). Verdict: ${t.verdict}.`),
    ...trees.map((t) => `Boosted trees for ${t.target}: ${t.verdict} (Brier gain over the logistic baseline ${t.gainOverBaseline.mean}, t ${t.gainOverBaseline.t}; top-10 precision trees ${pct(t.precisionAt10.trees)}, baseline ${pct(t.precisionAt10.baseline)}, v1 ${pct(t.precisionAt10.v1)}).`),
    `Downside filter: ${down.verdict}${down.filter.length ? ` (filter ${down.filter.join(" + ")})` : ""}; v1's top 20 rose 25% ${pct(down.lists.aUp)} and fell 25% ${pct(down.lists.aDown)} of the time within 10 sessions on the judged dates.`,
    `Coins and futures: ${ast.tests.filter((t) => t.verdict === "PASSED").map((t) => `${t.id} ${t.group} ${t.side}`).join(", ") || "no signal passed"}.`,
    `Post-earnings drift: ${pd.verdict} (top minus bottom fifth over 20 sessions ${pct(pd.spread20.mean)} a month, t ${pd.spread20.t}, ${pd.months} months, ${pd.events} reports). Revenue confirmation: not testable.`,
    "History only, today's listings only (failed and delisted stocks are missing).",
  ];
  const res = {
    registerId: X3.V3_ID,
    status: "scored",
    generatedAt: new Date().toISOString(),
    entrySha256: { v3: hV3, downside: hDown, assets: hAssets, pead: hPead },
    cutoff: CUTOFF,
    verdict,
    headline,
    findings,
    coverage,
    stretches: { search: L.search, check: L.check, judgeFrom: L.judgeFrom, refitAt: L.refitAt },
    ingredients,
    targets,
    trees,
    horizons: horizonTables,
    downside: down,
    assets: ast,
    pead: pd,
    runNotes: [
      "First run (2026-12-07 20:03 UTC): the logistic baseline for the boosted-tree comparison was fitted with explosive-v2's undamped Newton fit, which diverged on these 18 continuous features (its top-10 precision fell to 3-16%, below v1's), so the trees 'beat' a broken baseline. The fit was replaced by Newton with step-halving (same model, same features, same rows, same penalty) and everything rerun; every other figure is identical between the two runs. The trees' verdicts below are from the rerun.",
      "D5 (calm market) cannot be measured inside a date: every stock on a date shares the market regime, so no date has both flagged and unflagged stocks and D5 is TOO FEW by construction. The regime split of the lists is reported instead.",
    ],
    notTestable: [
      { what: "PEAD with revenue confirmation; revenue acceleration", why: "No point-in-time revenue surprise or quarterly revenue history is cached (4 companies); the live revenue read is not history." },
      { what: "Options call surge, open interest, implied volatility", why: "Collected forward only for about 60 names; no free options history. Shown as context, untested." },
      { what: "Market regime by a hidden-state model", why: "The registered rule (VIX, SPY trend and drawdown, breadth) was used; a 2-4 state model was not fitted." },
    ],
    caveats: [
      "Today's listings only: failed and delisted companies are missing, which flatters rises and hides some falls.",
      "Closes decide the labels: a move that touched the line intraday but closed short of it does not count.",
      "Regime needs 271 bars of the stock cache, so coins and futures before 2023 have no regime; regimes are reported only.",
      "Futures are Yahoo's continuous contracts: price jumps at a roll can look like moves.",
      "Coins trade every day: 10 bars are 10 calendar days.",
    ],
  };
  const header =
    "// Generated by scripts/backtest-explosive-v3.mjs. Do not edit by hand.\n" +
    "// The history tests registered as research/register.json entries 2026-12-07-explosive-v3-history, -explosive-downside-history,\n" +
    "// -explosive-assets-history and 2026-12-07-pead-history. Descriptive statistics of past moves. Not advice.\n" +
    'import type { V3Assets, V3Downside, V3Pead, V3Results } from "./explosive-v3-types.ts";\n\n';
  // The stock entry's own record, plus one export per other register entry (each names its own registerId).
  const { downside: dn, assets: as, pead: pe, ...main } = res;
  const body =
    `export const explosiveDownsideResults: V3Downside = ${JSON.stringify({ ...dn, generatedAt: res.generatedAt, entrySha256: hDown }, null, 1)};\n\n` +
    `export const explosiveAssetsResults: V3Assets = ${JSON.stringify({ ...as, generatedAt: res.generatedAt, entrySha256: hAssets, caveats: res.caveats.slice(2) }, null, 1)};\n\n` +
    `export const peadResults: V3Pead = ${JSON.stringify({ ...pe, generatedAt: res.generatedAt, entrySha256: hPead }, null, 1)};\n\n` +
    `export const explosiveV3Results: V3Results = { ...${JSON.stringify(main, null, 1)}, downside: explosiveDownsideResults, assets: explosiveAssetsResults, pead: peadResults };\n`;
  writeFileSync(OUT, header + body);
  log(headline);
  for (const f of findings) log(f);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
