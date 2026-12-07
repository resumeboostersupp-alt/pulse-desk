// The history test of explosive-v2, registered as research/register.json entry 2026-12-07-explosive-v2-history.
// Writes src/lib/explosive-v2-results.ts. Reads only caches (no host is contacted): the cheap-stock study's daily bars,
// the exploder study's SPY and sector-fund series, the FINRA reports and earnings calendar already cached, and the
// breakout study's coin series. Every definition is in the register entry and in src/lib/explosive-v2.ts (imported,
// never copied); v1 is src/lib/exploder-score.ts through src/lib/exploder-forward.ts scoreDay, unchanged.
//
//   PULSE_CACHE=/path/to/data/cache/ node --max-old-space-size=8192 --experimental-strip-types scripts/backtest-explosive-v2.mjs
//
// Choices the entry left to the script, fixed here before any outcome was computed:
// - A row's exit day for a target = the stock's own bar t+h (its date); a stretch takes the row only when that date is
//   before the next stretch's first day (JUDGE: before the cutoff, i.e. the label is known).
// - v1 fifths are cut over every eligible stock of the date (no outcome requirement), as the forward collector does.
// - N7's days-to-cover rank is over the date's eligible stocks with a usable FINRA reading; no reading = N7 null.
// - In the matched test a null flag leaves the row out of that ingredient's test; in the v2 fits a null flag is 0.
// - Months for t statistics are calendar months of t. The two JUDGE halves split the JUDGE months in order.
// - The register-hash file lives in EXPLOSIVE_V2_STATE (default: <cache>/explosive-v2/).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseBars, parseCloses, scoreDay, READ_IDS } from "../src/lib/exploder-forward.ts";
import { companyValues, SECTOR_FUND } from "./exploder-lib.mjs";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import { nextSession } from "../src/lib/nyse-calendar.ts";
import * as E from "../src/lib/explosive-rules.ts";
import * as Q from "../src/lib/squeeze.ts";
import * as V from "../src/lib/explosive-v2.ts";
import * as LC from "../src/lib/explosive-lifecycle.ts";

const LIFECYCLE = process.argv.includes("--lifecycle");

const L = V.LINES;
const CUTOFF = "2026-12-01";
const PUBLISH_LAG = 8;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.PULSE_CACHE ?? at("../data/cache/");
const STATE = process.env.EXPLOSIVE_V2_STATE ?? `${CACHE}explosive-v2/`;
const OUT = at("../src/lib/explosive-v2-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
const norm = (s) => String(s).trim().toUpperCase().replace(/[./ ]/g, "-");
const ALLT = [...V.TARGETS, ...V.REPORTED];
const K = ALLT.length; // 0..2 targets, 3 DOWN25_10, 4 COLLAPSE60
const ING = V.ALL_NEW;

function guard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === V.HISTORY_ID);
  if (!e) throw new Error("the register entry is missing");
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(STATE, { recursive: true });
  const f = `${STATE}register-hash.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${V.HISTORY_ID} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id: V.HISTORY_ID, hash }));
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

function loadMarket() {
  const read = (sym) => {
    const f = `${CACHE}exploder/yahoo-${sym}.json`;
    return existsSync(f) ? cut(parseCloses(JSON.parse(readFileSync(f, "utf8"))), CUTOFF) : null;
  };
  const spy = read("SPY");
  const funds = {};
  for (const f of new Set(Object.values(SECTOR_FUND))) funds[f] = read(f);
  return { spy, funds };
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
    const c = b.closes;
    const v = b.volumes;
    const n = c.length;
    const dv20 = new Float64Array(n).fill(NaN);
    let s = 0;
    for (let i = 0; i < n; i++) {
      s += c[i] * v[i];
      if (i >= 20) s -= c[i - 20] * v[i - 20];
      if (i >= 19) dv20[i] = s / 20;
    }
    const fundSym = m ? SECTOR_FUND[m.sec] ?? null : null;
    const ex = E.explode1d(c);
    const sig20 = new Float64Array(n).fill(NaN);
    const rr = E.dailyReturns(c);
    for (let i = 20; i < n; i++) {
      const ms = E.meanSd(rr, i - 19, i, 20);
      sig20[i] = ms ? ms.sd : NaN;
    }
    out.push({
      big: (m?.cap ?? 0) >= 10_000, sig20, st6: LIFECYCLE ? LC.stages6(c, v, ex) : null,
      sym, ind: m?.ind || null, sec: m?.sec || null, days: b.days, c, v, dv20,
      widths: V.bbWidths(c), ex,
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

function loadCalendar(from) {
  const dir = `${CACHE}earnings-swing-nasdaq/`;
  const out = new Map();
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)) {
    const m = f.match(/^(\d{4}-\d{2}-\d{2})\.json$/);
    if (!m || m[1] < from) continue;
    try {
      const j = JSON.parse(readFileSync(dir + f, "utf8"));
      out.set(m[1], new Set((j.rows ?? []).map((r) => norm(r.symbol ?? "")).filter(Boolean)));
    } catch {
      /* a bad file counts as no file */
    }
  }
  return out;
}

// ------------------------------------------------------------------ rows

function buildRows(stocks, reports, cal) {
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
      const vals = companyValues(s.c, s.v, i, s.spy, s.fund);
      members.push({ symbol: s.sym, close: s.c[i], reading: READ_IDS.map((id) => (Number.isFinite(vals[id - 1]) ? vals[id - 1] : null)) });
      live.push({ s, i });
    }
    if (members.length < L.minPerDate) continue;
    dates++;
    const { ranked } = scoreDay(members, t);
    const v1 = new Map(ranked.map((r, k) => [r.symbol, { score: r.score, rank: k }]));
    const topN = Math.floor(ranked.length * 0.1);
    const peers = V.peerJumps(live.map(({ s, i }) => ({ ind: s.ind, rise3: V.maxRise3(s.c, i) })));
    const dtc = live.map(({ s }) => {
      const r = rep.rows[s.sym];
      const d = r ? r[3] : null;
      return d == null || !(d >= 0) || d >= 999.99 ? null : d;
    });
    const dtcRank = Q.percentileRanks(dtc);
    const next10 = [];
    let d = t;
    for (let k = 0; k < L.earningsAhead; k++) {
      d = nextSession(d);
      next10.push(d);
    }
    live.forEach(({ s, i }, k) => {
      const c = s.c;
      const vv = s.v;
      const sc = v1.get(s.sym);
      const earn = next10.some((dd) => cal.get(dd)?.has(s.sym) === true);
      const fr = rep.rows[s.sym];
      const n7 = dtcRank[k] == null ? null : Q.setupScore({ siFloatRank: null, dtcRank: dtcRank[k], siRising: fr && fr[1] != null ? fr[0] > fr[1] : false, above20: Q.above20At(c, i) === true, rvol2: Q.rvol2Within5(vv, i) === true, catalyst: earn, up5: Q.up5At(c, i) === true, borrowHot: null, util80: null, optionsHot: null }) >= L.squeezeMin;
      const flags = [V.coiledAt(s.widths, i), V.coilBreakAt(c, s.widths, i), V.quietBuyingAt(c, vv, i), V.quietHighAt(c, vv, i), peers[k], earn, n7];
      const st = V.stageAt(c, vv, i, s.ex[i] === true, sc.rank < topN);
      const y = ALLT.map((tg) => V.reached(c, i, tg.h, tg.move));
      const exit = ALLT.map((tg) => (i + tg.h < s.days.length ? s.days[i + tg.h] : null));
      let ex5 = null;
      if (i + 5 < s.days.length) {
        ex5 = false;
        for (let j = i + 1; j <= i + 5; j++) if (s.ex[j] === true) ex5 = true;
      }
      const extra = LIFECYCLE ? {
        st6: s.st6[i], big: s.big,
        hz: [3, 7, 14, 30].map((h) => [V.reached(c, i, h, s.big ? 0.1 : 0.2), V.reached(c, i, h, s.big ? -0.1 : -0.2)]),
        mae30: i + 30 < c.length ? Math.min(...c.slice(i + 1, i + 31)) / c[i] - 1 : null,
        cost: (() => { const tier = E.tierOf(s.dv20[i]); return tier ? E.roundTrip(tier, s.sig20[i], s.dv20[i]) : null; })(),
      } : {};
      rows.push({ ...extra, sym: s.sym, day: t, month: t.slice(0, 7), v1: sc.score, v1Rank: sc.rank, v1Top: sc.rank < topN, flags, stage: st.stage, ranBy: st.ranBy, y, exit, ex5, ret10: i + 10 < s.days.length ? c[i + 10] / c[i] - 1 : null, price: c[i] });
    });
  }
  return { rows, dates };
}

// ------------------------------------------------------------------ stretches

const inSearch = (r, k) => r.day >= L.search[0] && r.day <= L.search[1] && r.y[k] != null && r.exit[k] < L.check[0];
const inCheck = (r, k) => r.day >= L.check[0] && r.day <= L.check[1] && r.y[k] != null && r.exit[k] < L.judgeFrom;
const inJudge = (r, k) => r.day >= L.judgeFrom && r.y[k] != null;

// ------------------------------------------------------------------ the matched ingredient test

function matched(rows, g, k, keep) {
  const byDate = new Map();
  for (const r of rows) {
    if (!keep(r, k) || r.flags[g] == null) continue;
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

// ------------------------------------------------------------------ fits and judging

const featuresOf = (r, uses) => [r.v1, ...uses.map((id) => (r.flags[ING.indexOf(id)] === true ? 1 : 0))];

function fitFor(rows, k, uses, keep, flagsOverride = null) {
  const X = [];
  const y = [];
  for (let j = 0; j < rows.length; j++) {
    const r = rows[j];
    if (!keep(r)) continue;
    X.push(flagsOverride ? [r.v1, ...flagsOverride[j]] : featuresOf(r, uses));
    y.push(r.y[k] ? 1 : 0);
  }
  return { beta: V.fitLogit(X, y), n: y.length, base: y.length ? y.reduce((a, b) => a + b, 0) / y.length : null };
}

function boundaryKeep(k, boundary) {
  return (r) => r.y[k] != null && r.day < boundary && r.exit[k] < boundary;
}

function judgeTarget(rows, k, uses, usesFull, placeboFlags) {
  const judge = [];
  rows.forEach((r, j) => {
    if (inJudge(r, k)) judge.push(j);
  });
  const fits = {};
  for (const b of [L.judgeFrom, L.refitAt]) {
    const keep = boundaryKeep(k, b);
    fits[b] = {
      v2: fitFor(rows, k, uses, keep),
      full: fitFor(rows, k, usesFull, keep),
      v1: fitFor(rows, k, [], keep),
      placebo: placeboFlags ? fitFor(rows, k, uses, keep, placeboFlags) : null,
    };
  }
  const which = (r) => (r.day < L.refitAt ? fits[L.judgeFrom] : fits[L.refitAt]);
  const P = { v2: [], full: [], v1: [], base: [], placebo: [], y: [], month: [], day: [], j: [] };
  for (const j of judge) {
    const r = rows[j];
    const f = which(r);
    P.v2.push(V.predictLogit(f.v2.beta, featuresOf(r, uses)));
    P.full.push(V.predictLogit(f.full.beta, featuresOf(r, usesFull)));
    P.v1.push(V.predictLogit(f.v1.beta, [r.v1]));
    P.base.push(f.v2.base);
    P.placebo.push(f.placebo ? V.predictLogit(f.placebo.beta, [r.v1, ...placeboFlags[j]]) : NaN);
    P.y.push(r.y[k] ? 1 : 0);
    P.month.push(r.month);
    P.day.push(r.day);
    P.j.push(j);
  }
  const monthly = (a, b) => {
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
  };
  const gain = (series) => {
    const ts = V.tStat(series);
    const h = Math.floor(series.length / 2);
    const mean = (xs) => (xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : null);
    return { mean: r6(ts.mean), t: r3(ts.t), p: r6(V.pTwo(ts.t)), months: series.length, halves: [r6(mean(series.slice(0, h))), r6(mean(series.slice(h)))] };
  };
  const avg = (p, f) => {
    let s = 0;
    for (let q = 0; q < P.y.length; q++) s += f(p[q], P.y[q]);
    return P.y.length ? r6(s / P.y.length) : null;
  };
  const gV1 = gain(monthly(P.v2, P.v1));
  const gBase = gain(monthly(P.v2, P.base));
  const gFullV1 = gain(monthly(P.full, P.v1));
  const gPlacebo = placeboFlags ? gain(monthly(P.placebo, P.v1)) : null;
  const cal = V.calibration(P.v2, P.y);
  // Top 20 per date, by v2 and by v1 score.
  const byDay = new Map();
  P.day.forEach((d, q) => {
    const a = byDay.get(d) ?? [];
    a.push(q);
    byDay.set(d, a);
  });
  const top = { v2: [], v1: [], base: [], v2Down: [], v1Down: [], baseDown: [], diff: [] };
  for (const [, qs] of [...byDay.entries()].sort()) {
    if (qs.length < L.top * 5) continue;
    const rate = (sel, kk) => {
      const ys = sel.map((q) => rows[P.j[q]].y[kk]).filter((x) => x != null);
      return ys.length ? ys.filter(Boolean).length / ys.length : null;
    };
    const byV2 = [...qs].sort((a, b) => P.v2[b] - P.v2[a] || (rows[P.j[a]].sym < rows[P.j[b]].sym ? -1 : 1)).slice(0, L.top);
    const byV1 = [...qs].sort((a, b) => rows[P.j[b]].v1 - rows[P.j[a]].v1 || (rows[P.j[a]].sym < rows[P.j[b]].sym ? -1 : 1)).slice(0, L.top);
    const a = rate(byV2, k);
    const b = rate(byV1, k);
    top.v2.push(a);
    top.v1.push(b);
    top.base.push(rate(qs, k));
    top.v2Down.push(rate(byV2, 3));
    top.v1Down.push(rate(byV1, 3));
    top.baseDown.push(rate(qs, 3));
    if (a != null && b != null) top.diff.push(a - b);
  }
  const mean = (xs) => {
    const f = xs.filter((x) => x != null);
    return f.length ? r4(f.reduce((x, y) => x + y, 0) / f.length) : null;
  };
  const dts = V.tStat(top.diff);
  // Deciles of v2 chance within each date, pooled.
  const dec = Array.from({ length: 10 }, () => ({ n: 0, y: 0, down: 0, downN: 0, lift: 0 }));
  let baseAll = 0;
  for (const [, qs] of byDay) {
    const sorted = [...qs].sort((a, b) => P.v2[a] - P.v2[b]);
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
    target: ALLT[k].id,
    rows: P.y.length,
    dates: byDay.size,
    months: gV1.months,
    from: P.month[0] ?? null,
    to: P.month[P.month.length - 1] ?? null,
    baseRate: r6(baseRate),
    brier: { v2: avg(P.v2, V.brier), full: avg(P.full, V.brier), v1: avg(P.v1, V.brier), base: avg(P.base, V.brier) },
    logLoss: { v2: avg(P.v2, V.logLoss), full: avg(P.full, V.logLoss), v1: avg(P.v1, V.logLoss), base: avg(P.base, V.logLoss) },
    gainV1: gV1,
    gainBase: gBase,
    fullGainV1: gFullV1,
    placebo: gPlacebo,
    calibration: { slope: r3(cal.slope), intercept: r3(cal.intercept) },
    top20: { dates: top.v2.length, v2: mean(top.v2), v1: mean(top.v1), base: mean(top.base), diffT: r3(dts.t), v2Down: mean(top.v2Down), v1Down: mean(top.v1Down), baseDown: mean(top.baseDown) },
    deciles: dec.map((d, g) => ({ decile: g + 1, n: d.n, rate: d.n ? r4(d.y / d.n) : null, lift: d.n && baseRate ? r3(d.y / d.n / baseRate) : null, downRate: d.downN ? r4(d.down / d.downN) : null })),
    fits: Object.fromEntries(Object.entries(fits).map(([b, f]) => [b, { v2: f.v2.beta.map(r6), full: f.full.beta.map(r6), v1: f.v1.beta.map(r6), base: r6(f.v2.base), n: f.v2.n }])),
  };
}

function shuffledFlags(rows, uses, seed) {
  const rnd = V.mulberry32(seed);
  const out = rows.map((r) => uses.map((id) => (r.flags[ING.indexOf(id)] === true ? 1 : 0)));
  const byDay = new Map();
  rows.forEach((r, j) => {
    const a = byDay.get(r.day) ?? [];
    a.push(j);
    byDay.set(r.day, a);
  });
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

// ------------------------------------------------------------------ stages and coins

function stageTable(rows) {
  const out = [];
  for (const scope of ["all", "v1top"]) {
    for (const stage of ["fuel", "ignition", "ran", "quiet"]) {
      if (scope === "v1top" && stage === "quiet") continue;
      const list = rows.filter((r) => r.stage === stage && (scope === "all" || r.v1Top));
      const rate = (k) => {
        const ys = list.map((r) => r.y[k]).filter((x) => x != null);
        return ys.length ? r4(ys.filter(Boolean).length / ys.length) : null;
      };
      const ran = list.map((r) => r.ranBy).filter((x) => x != null).sort((a, b) => a - b);
      const r10 = list.map((r) => r.ret10).filter((x) => x != null).sort((a, b) => a - b);
      out.push({ scope, stage, n: list.length, rates: Object.fromEntries(ALLT.map((tg, k) => [tg.id, rate(k)])), medianRanBy: ran.length ? r4(ran[Math.floor(ran.length / 2)]) : null, medianRet10: r10.length ? r4(r10[Math.floor(r10.length / 2)]) : null });
    }
  }
  return out;
}

function coinTable() {
  const dir = `${CACHE}breakout/`;
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => /^yahoo-.*-USD\.json$/.test(f)) : [];
  const acc = { N1: [0, 0, 0, 0], N2: [0, 0, 0, 0] };
  const base = [0, 0, 0, 0];
  let coins = 0;
  let days = 0;
  for (const f of files) {
    const b = cut(parseCloses(JSON.parse(readFileSync(dir + f, "utf8"))), CUTOFF);
    const c = b.closes;
    if (c.length < 300) continue;
    coins++;
    const w = V.bbWidths(c);
    for (let i = 270; i + 20 < c.length; i++) {
      const y1 = V.reached(c, i, 10, 0.25);
      const y2 = V.reached(c, i, 20, 0.5);
      days++;
      base[0]++;
      base[1] += y1 ? 1 : 0;
      base[2]++;
      base[3] += y2 ? 1 : 0;
      const n1 = V.coiledAt(w, i);
      const n2 = V.coilBreakAt(c, w, i);
      for (const [id, on] of [["N1", n1], ["N2", n2]]) {
        if (on !== true) continue;
        acc[id][0]++;
        acc[id][1] += y1 ? 1 : 0;
        acc[id][2]++;
        acc[id][3] += y2 ? 1 : 0;
      }
    }
  }
  const row = (a) => ({ n: a[0], UP25_10: a[0] ? r4(a[1] / a[0]) : null, UP50_20: a[2] ? r4(a[3] / a[2]) : null });
  return { coins, coinDays: days, base: row(base), N1: row(acc.N1), N2: row(acc.N2) };
}

// ------------------------------------------------------------------ main

async function main() {
  const hash = guard();
  const market = loadMarket();
  const { listed, stocks } = loadStocks(market);
  log(`stocks ${stocks.length} of ${listed}`);
  const reports = finraReports();
  const cal = loadCalendar("2022-11-01");
  log(`FINRA reports ${reports.length}, calendar days ${cal.size}`);
  const { rows, dates } = buildRows(stocks, reports, cal);
  log(`rows ${rows.length} on ${dates} dates`);
  const coverage = {
    listed,
    stocksRead: stocks.length,
    rows: rows.length,
    dates,
    distinct: new Set(rows.map((r) => r.sym)).size,
    from: rows[0]?.day ?? null,
    to: rows[rows.length - 1]?.day ?? null,
    flagged: Object.fromEntries(ING.map((id, g) => [id, rows.filter((r) => r.flags[g] === true).length])),
    known: Object.fromEntries(ING.map((id, g) => [id, rows.filter((r) => r.flags[g] != null).length])),
  };
  // Ingredient table.
  const ingredients = ING.map((id, g) => {
    const perTarget = V.TARGETS.map((tg, k) => {
      const s = matched(rows, g, k, inSearch);
      const c = matched(rows, g, k, inCheck);
      const j = matched(rows, g, k, inJudge);
      return { target: tg.id, search: s, check: c, judge: j, verdict: V.ingredientVerdict(s, c) };
    });
    return { id, ...V.INGREDIENT_WORDS[id], barOnly: V.BAR_ONLY.includes(id), perTarget };
  });
  for (const ing of ingredients) log(ing.id, ing.perTarget.map((p) => `${p.target}:${p.verdict} s=${p.search.mean}/${p.search.t} c=${p.check.mean}/${p.check.t}`).join(" | "));
  // v2 per target.
  const targets = V.TARGETS.map((tg, k) => {
    const confirmed = ingredients.filter((ing) => ing.perTarget[k].verdict === "CONFIRMED").map((ing) => ing.id);
    const uses = confirmed.filter((id) => V.BAR_ONLY.includes(id));
    const usesFull = confirmed;
    const placeboFlags = uses.length ? shuffledFlags(rows, uses, L.seed + k) : null;
    const j = judgeTarget(rows, k, uses, usesFull, placeboFlags);
    // The frozen model for the forward record and the cards: fitted on every row whose label is known by the cutoff.
    const keepAll = (r) => r.y[k] != null;
    const fin = fitFor(rows, k, uses, keepAll);
    const finV1 = fitFor(rows, k, [], keepAll);
    log(tg.id, "uses", uses.join(",") || "none", "gainV1", JSON.stringify(j.gainV1), "slope", j.calibration.slope);
    return { ...j, confirmed, uses, usesFull, model: { target: tg.id, uses, beta: fin.beta.map(r6), fittedOn: `every row with a known label by ${CUTOFF} (${fin.n.toLocaleString("en-US")})` }, v1Model: { target: tg.id, uses: [], beta: finV1.beta.map(r6), fittedOn: `same rows` }, trainBase: r6(fin.base) };
  });
  const bhPs = V.bh(targets.map((t) => (t.uses.length ? t.gainV1.p : null)));
  targets.forEach((t, k) => {
    t.bhP = r6(bhPs[k]);
    const pl = t.placebo;
    const placeboPasses = !!pl && (pl.mean ?? 0) > 0 && pl.p != null && pl.p < 0.05 && (pl.halves[0] ?? 0) > 0 && (pl.halves[1] ?? 0) > 0;
    t.verdict = V.targetVerdict({ confirmed: t.uses.length, months: t.months, gainV1: t.gainV1, gainBase: t.gainBase, bhP: t.bhP, halves: t.gainV1.halves, slope: t.calibration.slope, placeboPasses });
    t.placeboPasses = placeboPasses;
  });
  const verdict = V.fileVerdict(targets.map((t) => t.verdict));
  const stages = stageTable(rows);
  const coins = coinTable();
  const pct = (x) => (x == null ? "–" : `${(x * 100).toFixed(1)}%`);
  const headline = `explosive-v2 on ${rows.length.toLocaleString("en-US")} stock-dates (${coverage.from} to ${coverage.to}): ${targets.map((t) => `${t.target} ${t.verdict}${t.uses.length ? ` (adds ${t.uses.join(", ")})` : ""}`).join("; ")}. Verdict: ${verdict}.`;
  const findings = [
    ...targets.map((t) => `${V.TARGETS.find((x) => x.id === t.target).words}: ${t.uses.length ? `v2 adds ${t.uses.map((id) => V.INGREDIENT_WORDS[id].name).join(", ")}` : "no new ingredient carried and repeated, so v2 equals v1"}; on ${t.months} judged months the top 20 by v2 hit ${pct(t.top20.v2)} against ${pct(t.top20.v1)} for v1's top 20 and ${pct(t.top20.base)} for all; ${pct(t.top20.v2Down)} of v2's top 20 fell 25% within 10 sessions (all: ${pct(t.top20.baseDown)}). Verdict: ${t.verdict}.`),
    "History only, today's listings only (failed and delisted stocks are missing). The forward record (2026-12-07-explosive-v2-forward) is the final word.",
  ];
  const res = {
    registerId: V.HISTORY_ID,
    status: "scored",
    generatedAt: new Date().toISOString(),
    entrySha256: hash,
    cutoff: CUTOFF,
    verdict,
    headline,
    findings,
    coverage,
    stretches: { search: L.search, check: L.check, judgeFrom: L.judgeFrom, refitAt: L.refitAt },
    ingredients,
    targets,
    stages,
    coins,
    notTestable: [
      { what: "Options call-volume surge", why: "No free point-in-time options history; the H3 forward record (2026-12-06-explosive-h3-otm-calls-forward) collects it." },
      { what: "Squeeze-v2 SETUP state, Reg SHO, borrow", why: "No free point-in-time history here; squeeze-v2 is the squeeze builder's own test. Squeeze-v1's setup score is N7." },
      { what: "Catalyst size score", why: "The size score did not exist in history; N6 (an earnings date within 10 sessions) stands in." },
      { what: "Float turnover", why: "No free point-in-time float; N4 uses volume against its own yearly usual instead." },
      { what: "Coin funding / open-interest compression", why: "Two coins, Kraken open interest from 2023-03 only; H8's 22 onsets were already anecdotal." },
      { what: "Coin exchange outflows", why: "No free keyless point-in-time source was found." },
    ],
    caveats: [
      "Today's listings only: companies that failed or were delisted in the five years are missing, which flatters every rise rate and hides some collapses.",
      "Closes only: intraday highs are not used, so a move that touched +25% intraday but closed lower is not counted.",
      "Industry labels are as of 2026-12-02 (a small look-ahead for N5).",
      "Earnings dates are the dates reports happened; a date moved at short notice is a small look-ahead for N6 and N7.",
      "About 18 judged months, two dates a month: a 'not better' here is weak evidence of no effect.",
    ],
  };
  const header =
    "// Generated by scripts/backtest-explosive-v2.mjs. Do not edit by hand.\n" +
    "// The history test registered as research/register.json entry 2026-12-07-explosive-v2-history.\n" +
    "// Descriptive statistics of past moves and frozen fits. Not advice; no list here is a list to buy or sell.\n" +
    'import type { V2Results } from "./explosive-v2-types.ts";\n\n';
  writeFileSync(OUT, `${header}export const explosiveV2Results: V2Results = ${JSON.stringify(res, null, 1)};\n`);
  log(headline);
  for (const f of findings) log(f);
}

// ------------------------------------------------------------------ lifecycle (register 2026-12-07-explosive-lifecycle-history)

function lifecycleGuard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === LC.LIFECYCLE_ID);
  if (!e) throw new Error("the lifecycle register entry is missing");
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(STATE, { recursive: true });
  const f = `${STATE}lifecycle-hash.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error("the lifecycle entry changed since the first run; refusing");
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), hash }));
  return hash;
}

async function lifecycleMain() {
  const hash = lifecycleGuard();
  const { explosiveV2Results: VR } = await import("../src/lib/explosive-v2-results.ts");
  const market = loadMarket();
  const { stocks } = loadStocks(market);
  const { rows } = buildRows(stocks, finraReports(), loadCalendar("2022-11-01"));
  log(`lifecycle rows ${rows.length}`);
  const rate = (list, f) => {
    const ys = list.map(f).filter((x) => x != null);
    return ys.length ? r4(ys.filter(Boolean).length / ys.length) : null;
  };
  const stageRows = [];
  for (const big of [true, false]) for (const st of [1, 2, 3, 4, 5, 6]) {
    const list = rows.filter((r) => r.big === big && r.st6 === st);
    const mae = list.map((r) => r.mae30).filter((x) => x != null).sort((a, b) => a - b);
    stageRows.push({
      size: big ? "large" : "small", stage: st, n: list.length,
      horizons: [3, 7, 14, 30].map((h, k) => ({ h, up: rate(list, (r) => r.hz[k][0]), down: rate(list, (r) => r.hz[k][1]) })),
      medianMae30: mae.length ? r4(mae[Math.floor(mae.length / 2)]) : null,
      targets: Object.fromEntries(ALLT.map((tg, k) => [tg.id, rate(list, (r) => r.y[k])])),
    });
  }
  // Lead time over every session of every stock.
  let starts = 0;
  let led = 0;
  const leads = [];
  let sessions = 0;
  let s23 = 0;
  let s23hit = 0;
  for (const s of stocks) {
    const lt = LC.leadTimes(s.c, s.st6);
    const startSet = new Set(lt.map((x) => x.start));
    for (const x of lt) {
      if (x.start < 280) continue;
      starts++;
      if (x.lead > 0) {
        led++;
        leads.push(x.lead);
      }
    }
    for (let i = 270; i + 10 < s.c.length; i++) {
      sessions++;
      if (s.st6[i] !== 2 && s.st6[i] !== 3) continue;
      s23++;
      for (let j = i + 1; j <= i + 10; j++) if (startSet.has(j)) {
        s23hit++;
        break;
      }
    }
  }
  leads.sort((a, b) => a - b);
  let anyStart = 0;
  for (const s of stocks) {
    const ss = new Set(LC.leadTimes(s.c, s.st6).map((x) => x.start));
    for (let i = 270; i + 10 < s.c.length; i++) for (let j = i + 1; j <= i + 10; j++) if (ss.has(j)) {
      anyStart++;
      break;
    }
  }
  const lead = { starts, ledShare: r4(led / starts), medianLead: leads.length ? leads[Math.floor(leads.length / 2)] : null, p75Lead: leads.length ? leads[Math.floor(leads.length * 0.75)] : null, stage23Share: r4(s23 / sessions), stage23FollowedShare: r4(s23hit / s23), anyFollowedShare: r4(anyStart / sessions) };
  log("lead", JSON.stringify(lead));
  // Metrics on the v2 history's JUDGE rows, from its own stored fits.
  const metrics = VR.targets.map((t) => {
    const k = ALLT.findIndex((x) => x.id === t.target);
    const fit = (r) => t.fits[r.day < L.refitAt ? L.judgeFrom : L.refitAt];
    const J = rows.filter((r) => inJudge(r, k));
    const p2 = J.map((r) => V.predictLogit(fit(r).v2, featuresOf(r, t.uses)));
    const p1 = J.map((r) => V.predictLogit(fit(r).v1, [r.v1]));
    const ys = J.map((r) => (r.y[k] ? 1 : 0));
    const byDay = new Map();
    J.forEach((r, q) => byDay.set(r.day, [...(byDay.get(r.day) ?? []), q]));
    const arm = (p) => {
      const at10 = [];
      const at20 = [];
      let rec = 0;
      let pos = 0;
      let fp = 0;
      let neg = 0;
      const monthNet = new Map();
      for (const [day, qs] of byDay) {
        const ord = [...qs].sort((a, b) => p[b] - p[a]);
        const hits = (n) => ord.slice(0, n).filter((q) => ys[q]).length;
        at10.push(hits(10) / 10);
        at20.push(hits(20) / 20);
        const P = qs.filter((q) => ys[q]).length;
        rec += hits(20);
        pos += P;
        fp += 20 - hits(20);
        neg += qs.length - P;
        const rets = qs.map((q) => J[q].ret10).filter((x) => x != null);
        const mean = rets.length ? rets.reduce((a, b) => a + b, 0) / rets.length : null;
        const top = ord.slice(0, 10).map((q) => J[q]).filter((r) => r.ret10 != null && r.cost != null && mean != null);
        if (top.length) {
          const net = top.reduce((a, r) => a + r.ret10 - mean - r.cost, 0) / top.length;
          const m = day.slice(0, 7);
          monthNet.set(m, [...(monthNet.get(m) ?? []), net]);
        }
      }
      const months = [...monthNet.keys()].sort().map((m) => monthNet.get(m).reduce((a, b) => a + b, 0) / monthNet.get(m).length);
      let cum = 0;
      let peak = 0;
      let dd = 0;
      for (const x of months) {
        cum += x;
        peak = Math.max(peak, cum);
        dd = Math.min(dd, cum - peak);
      }
      const avg = (xs) => (xs.length ? r4(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
      const bins = Array.from({ length: 10 }, () => ({ n: 0, p: 0, y: 0 }));
      const ord = p.map((_, q) => q).sort((a, b) => p[a] - p[b]);
      ord.forEach((q, pos2) => {
        const b = bins[Math.min(9, Math.floor((10 * pos2) / ord.length))];
        b.n++;
        b.p += p[q];
        b.y += ys[q];
      });
      return { precisionAt10: avg(at10), precisionAt20: avg(at20), recallAt20: pos ? r4(rec / pos) : null, fprAt20: neg ? r6(fp / neg) : null, prAuc: r4(LC.averagePrecision(p, ys)), calibration: bins.map((b) => ({ n: b.n, meanP: r4(b.p / b.n), rate: r4(b.y / b.n) })), top10NetMean: avg(months), top10WorstDrawdown: r4(dd), months: months.length };
    };
    return { target: t.target, rows: J.length, dates: byDay.size, base: r4(ys.reduce((a, b) => a + b, 0) / ys.length), v1: arm(p1), v2: arm(p2) };
  });
  for (const m of metrics) log(m.target, "v1", JSON.stringify({ p10: m.v1.precisionAt10, p20: m.v1.precisionAt20, ap: m.v1.prAuc, net: m.v1.top10NetMean, dd: m.v1.top10WorstDrawdown }), "v2", JSON.stringify({ p10: m.v2.precisionAt10, p20: m.v2.precisionAt20, ap: m.v2.prAuc, net: m.v2.top10NetMean, dd: m.v2.top10WorstDrawdown }));
  const res = { registerId: LC.LIFECYCLE_ID, status: "descriptive record", generatedAt: new Date().toISOString(), entrySha256: hash, rows: rows.length, stages: stageRows, lead, metrics, caveats: ["Today's listings only (failed and delisted stocks missing).", "Closes only.", "Size class from market value as of 2026-12-02 (a look-ahead).", "Descriptive: no stage or metric here enters any score."] };
  writeFileSync(at("../src/lib/explosive-lifecycle-results.ts"), "// Generated by scripts/backtest-explosive-v2.mjs --lifecycle. Do not edit by hand.\n// Register 2026-12-07-explosive-lifecycle-history: a descriptive record. Not advice.\n" + 'import type { LifecycleResults } from "./explosive-lifecycle-types.ts";\n\n' + `export const explosiveLifecycleResults: LifecycleResults = ${JSON.stringify(res, null, 1)};\n`);
  for (const r of stageRows) log(r.size, r.stage, r.n, JSON.stringify(r.horizons.map((x) => [x.up, x.down])));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await (LIFECYCLE ? lifecycleMain() : main());
