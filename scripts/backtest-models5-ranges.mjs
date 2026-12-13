// models5 stage A (2026-12-12): do conformal ranges hold as often as they say, overall and inside groups?
//
// Register ids (research/register.json; each must exist, unchanged, before its arm is scored):
//   2026-12-12-m5-conformal-stocks-history     US stocks, 5 and 20 sessions ahead
//   2026-12-12-m5-conformal-assets-history     funds, currencies, futures and coins, 5 and 20 bars ahead
//   2026-12-12-m5-conformal-price-12m-history  US stocks, 12 months ahead
//
// OFFLINE: reads data/cache only (set PULSE_CACHE to the folder that holds it); no network. Plain Node:
//   PULSE_CACHE=/path/to/data/cache nice -n 15 node --max-old-space-size=6144 --experimental-strip-types scripts/backtest-models5-ranges.mjs [stocks|assets|price12m|all]
//   M5_SMOKE=1 ... runs the same code on made-up random walks and writes nothing (a check of the mechanics only).
//
// One procedure for every arm (src/lib/conformal.ts holds the arithmetic):
//   sigma[t]   EWMA(0.94) daily swing through the decision close (12-month arm: sd of the last 36 monthly moves)
//   z          ln(close[t+h] / close[t]) / (sigma[t] sqrt h); a z enters a table only once its exit close is in the past
//   B0         the older ranges' recipe shape: plain quantiles of EVERY past z, one pooled table (baseline)
//   M1         conformal edges from the past z of a rolling window, one pooled table
//   M2         M1 with a table per group, pooled while a group is thin
//   M3         M2 with the miss rate adapted after each batch of known outcomes (80-in-100 only)
// The primary method per arm is named in its register entry; the others are reported.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { adaptStep, conformalBounds, ewmaVariance, intervalScore, plainBounds } from "../src/lib/conformal.ts";
import { neweyWestT } from "../src/lib/harness.ts";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = (process.env.PULSE_CACHE ?? here("../data/cache")).replace(/\/?$/, "/");
const SMOKE = process.env.M5_SMOKE === "1";
const OUT = here("../src/lib/models5-ranges-results.ts");
const WORK = `${CACHE}models5/`;
const which = process.argv[2] ?? "all";
const log = (...a) => console.log(...a);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const DAY = 86400000;
const dayNo = (d) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY);
const LEVELS = [0.5, 0.8, 0.95];

const IDS = {
  stocks: "2026-12-12-m5-conformal-stocks-history",
  assets: "2026-12-12-m5-conformal-assets-history",
  price12m: "2026-12-12-m5-conformal-price-12m-history",
};

// The fixed rule of each arm. Nothing here is tuned after a run: a change is a new register entry.
const RULE = {
  stocks: { horizons: [5, 20], step: 5, minBars: 120, windowDays: 730, warmDays: 365, minPooled: 5000, minGroup: 1000, gamma: 0.02, primary: "m2", cellMin: 2000, minPrice: 1, minDollarVol: 1e6 },
  assets: { horizons: [5, 20], step: 5, minBars: 560, windowDays: 1095, warmDays: 365, minPooled: 1000, minGroup: 300, gamma: 0.02, primary: "m2", cellMin: 500 },
  price12m: { horizons: [12], step: 1, minBars: 37, windowDays: 1830, warmDays: 365, minPooled: 5000, minGroup: 1000, gamma: 0.05, primary: "m3", cellMin: 2000, worstYearFloor: 0.6, scoreFrom: "2006-01" },
};
const BAND = { pooled: [0.78, 0.82], cell: [0.76, 0.84] };

// ------------------------------------------------------------------ register guard
function guard(id) {
  if (SMOKE) return;
  const entry = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((e) => e.id === id);
  if (!entry) throw new Error(`${id} is not in research/register.json: register the test before scoring it.`);
  const hash = createHash("sha256").update(JSON.stringify(entry)).digest("hex");
  mkdirSync(WORK, { recursive: true });
  const file = `${WORK}register-hash-${id}.json`;
  if (existsSync(file)) {
    const kept = JSON.parse(readFileSync(file, "utf8"));
    if (kept.hash !== hash) throw new Error(`${id}: the register entry changed after its first scoring run (${kept.at}). A changed test is a new entry.`);
  } else writeFileSync(file, JSON.stringify({ id, hash, at: new Date().toISOString() }));
}

// ------------------------------------------------------------------ loaders
/** Yahoo daily chart JSON -> { dates, close, dollar } on the exchange's own calendar day. `field`: "close" (split-adjusted price) or "adj" (value including payouts). */
function yahooDaily(path, field) {
  let j;
  try { j = JSON.parse(readFileSync(path, "utf8")); } catch { return null; }
  const res = j?.chart?.result?.[0];
  const ts = res?.timestamp, q = res?.indicators?.quote?.[0];
  if (!Array.isArray(ts) || !q?.close) return null;
  const adj = res?.indicators?.adjclose?.[0]?.adjclose;
  const off = Number(res?.meta?.gmtoffset ?? 0);
  const dates = [], close = [], dollar = [];
  let last = "";
  for (let i = 0; i < ts.length; i++) {
    const c = field === "adj" && adj ? adj[i] : q.close[i];
    if (!(c > 0) || !Number.isFinite(c)) continue;
    const d = new Date((ts[i] + off) * 1000).toISOString().slice(0, 10);
    if (d <= last) continue;
    last = d;
    dates.push(d);
    close.push(c);
    dollar.push(q.close[i] > 0 && q.volume?.[i] > 0 ? q.close[i] * q.volume[i] : 0);
  }
  return dates.length ? { dates, close, dollar } : null;
}

function earningsCalendar() {
  const dir = `${CACHE}earnings-swing-nasdaq/`;
  const by = new Map();
  for (const f of readdirSync(dir)) {
    if (!/^\d{4}-\d{2}-\d{2}\.json$/.test(f)) continue;
    let j;
    try { j = JSON.parse(readFileSync(dir + f, "utf8")); } catch { continue; }
    const d = dayNo(j.date ?? f.slice(0, 10));
    for (const row of j.rows ?? []) {
      const s = String(row.symbol ?? "").toUpperCase();
      if (!s) continue;
      if (!by.has(s)) by.set(s, []);
      by.get(s).push(d);
    }
  }
  for (const v of by.values()) v.sort((a, b) => a - b);
  return by;
}
/** Whether a sorted day list holds a day in (from, to]. */
function anyIn(days, from, to) {
  if (!days) return false;
  let lo = 0, hi = days.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (days[m] <= from) lo = m + 1; else hi = m; }
  return lo < days.length && days[lo] <= to;
}

/** The market fund's state by date: 1 when SPY closed at or above its own 200-session average (the ten-month rule's shape), else 0. */
function marketState() {
  const s = yahooDaily(`${CACHE}xasset-yahoo-SPY.json`, "adj");
  const state = new Map();
  let sum = 0;
  for (let i = 0; i < s.close.length; i++) {
    sum += s.close[i];
    if (i >= 200) sum -= s.close[i - 200];
    if (i >= 199) state.set(s.dates[i], s.close[i] >= sum / 200 ? 1 : 0);
  }
  return { dates: s.dates, state };
}

// ------------------------------------------------------------------ the scorer
/**
 * rows: { d: decision day number, x: exit day number, z, k (sigma sqrt h, so y = z k), g (group label), cells: {dim: label}, year }
 * Returns the report of one arm at one horizon.
 */
function score(rows, rule, label) {
  rows.sort((a, b) => a.d - b.d);
  const byExit = [...rows].sort((a, b) => a.x - b.x);
  const dates = [...new Set(rows.map((r) => r.d))];
  const alphaOf = { 0.5: 0.5, 0.8: 0.2, 0.95: 0.05 };
  // Pools in exit order: expanding (B0), rolling pooled (M1), rolling per group (M2, M3).
  const all = [];
  const roll = { q: [], head: 0 };
  const groups = new Map();
  const groupOf = (g) => { if (!groups.has(g)) groups.set(g, { q: [], head: 0, alpha: 0.2, pend: [] }); return groups.get(g); };
  let alphaPooled = 0.2;
  let rel = 0, firstRel = null;
  const M = ["b0", "m1", "m2", "m3"];
  const acc = {};
  const cell = (m, L, key) => ((acc[`${m}|${L}|${key}`] ??= { n: 0, held: 0, below: 0, above: 0 }));
  const perDate = [];
  const yearAcc = new Map();
  let i = 0;
  const sortedOf = (pool) => { const a = new Float64Array(pool.q.length - pool.head); for (let j = pool.head; j < pool.q.length; j++) a[j - pool.head] = pool.q[j].z; return a.sort(); };
  for (const D of dates) {
    // 1. outcomes known by the close of D join the tables; the adaptive rule sees the misses of its own issued ranges.
    const batch = new Map();
    let pb = 0, pm = 0;
    while (rel < byExit.length && byExit[rel].x <= D) {
      const r = byExit[rel++];
      firstRel ??= r.x;
      all.push(r.z);
      roll.q.push(r);
      const G = groupOf(r.g);
      G.q.push(r);
      if (r.miss3 != null) {
        const b = batch.get(r.g) ?? { n: 0, miss: 0 };
        b.n++; b.miss += r.miss3;
        batch.set(r.g, b);
        pb++; pm += r.miss3;
      }
    }
    for (const [g, b] of batch) { const G = groupOf(g); G.alpha = adaptStep(G.alpha, b.miss / b.n, 0.2, rule.gamma); }
    if (pb) alphaPooled = adaptStep(alphaPooled, pm / pb, 0.2, rule.gamma);
    // 2. the rolling window lets old outcomes go.
    const cut = D - rule.windowDays;
    while (roll.head < roll.q.length && roll.q[roll.head].x < cut) roll.head++;
    for (const G of groups.values()) while (G.head < G.q.length && G.q[G.head].x < cut) G.head++;
    // 3. rows decided on D.
    const mine = [];
    while (i < rows.length && rows[i].d === D) mine.push(rows[i++]);
    const warm = firstRel != null && D - firstRel >= rule.warmDays && roll.q.length - roll.head >= rule.minPooled;
    if (!warm || !mine.length || (label.scoreFromDay != null && D < label.scoreFromDay)) continue;
    // 4. tables as of D.
    const sAll = Float64Array.from(all).sort();
    const sRoll = sortedOf(roll);
    const T = { b0: {}, m1: {}, g: new Map(), g3: new Map() };
    for (const L of LEVELS) { T.b0[L] = plainBounds(sAll, alphaOf[L]); T.m1[L] = conformalBounds(sRoll, alphaOf[L]); }
    const m3Pooled = conformalBounds(sRoll, alphaPooled);
    const need = new Set(mine.map((r) => r.g));
    for (const g of need) {
      const G = groupOf(g);
      const n = G.q.length - G.head;
      if (n < rule.minGroup) { T.g.set(g, null); T.g3.set(g, null); continue; }
      const s = sortedOf(G);
      const e = {};
      for (const L of LEVELS) e[L] = conformalBounds(s, alphaOf[L]);
      T.g.set(g, e);
      T.g3.set(g, conformalBounds(s, G.alpha));
    }
    // 5. score. (The outcome z is read here only to grade the range that was fixed above.)
    const pd = { d: D, n: 0, held: { b0: 0, m1: 0, m2: 0, m3: 0 }, wink: { b0: 0, m1: 0, m2: 0, m3: 0 }, width: { b0: 0, m1: 0, m2: 0, m3: 0 } };
    for (const r of mine) {
      const y = r.z * r.k;
      const ranges = {};
      for (const L of LEVELS) {
        const own = T.g.get(r.g)?.[L] ?? null;
        ranges[L] = { b0: T.b0[L], m1: T.m1[L], m2: own ?? T.m1[L], m3: L === 0.8 ? T.g3.get(r.g) ?? m3Pooled : null };
      }
      if (!ranges[0.8].b0 || !ranges[0.8].m1 || !ranges[0.8].m2 || !ranges[0.8].m3) continue;
      pd.n++;
      r.miss3 = r.z < ranges[0.8].m3.lo || r.z > ranges[0.8].m3.hi ? 1 : 0;
      for (const m of M) {
        for (const L of LEVELS) {
          const b = ranges[L][m];
          if (!b) continue;
          const below = r.z < b.lo, above = r.z > b.hi;
          for (const key of ["all", ...Object.entries(r.cells).map(([dim, v]) => `${dim}:${v}`)]) {
            const c = cell(m, L, key);
            c.n++; c.held += !below && !above ? 1 : 0; c.below += below ? 1 : 0; c.above += above ? 1 : 0;
          }
          if (L === 0.8) {
            pd.held[m] += !below && !above ? 1 : 0;
            pd.wink[m] += intervalScore(b.lo * r.k, b.hi * r.k, y, 0.2);
            pd.width[m] += (b.hi - b.lo) * r.k;
            if (m === rule.primary) {
              const ya = yearAcc.get(r.year) ?? { n: 0, held: 0 };
              ya.n++; ya.held += !below && !above ? 1 : 0;
              yearAcc.set(r.year, ya);
            }
          }
        }
      }
    }
    if (pd.n) perDate.push(pd);
  }
  // The table a live range reads: every outcome known by the last cached close, the window ending there.
  while (rel < byExit.length) { const r = byExit[rel++]; roll.q.push(r); groupOf(r.g).q.push(r); }
  const lastDay = byExit.length ? byExit[byExit.length - 1].x : 0;
  while (roll.head < roll.q.length && roll.q[roll.head].x < lastDay - rule.windowDays) roll.head++;
  for (const G of groups.values()) while (G.head < G.q.length && G.q[G.head].x < lastDay - rule.windowDays) G.head++;
  const edgesOf = (s) => LEVELS.map((L) => { const b = conformalBounds(s, alphaOf[L]); return { level: L, lo: r4(b?.lo), hi: r4(b?.hi) }; });
  const frozen = { through: lastDay, horizon: label.h, minGroup: rule.minGroup, pooled: { n: roll.q.length - roll.head, edges: edgesOf(sortedOf(roll)) }, groups: Object.fromEntries([...groups].filter(([, G]) => G.q.length - G.head >= rule.minGroup).map(([g, G]) => [g, { n: G.q.length - G.head, edges: edgesOf(sortedOf(G)) }])) };
  if (perDate.length < 50) return { ...label, scored: perDate.reduce((q, x) => q + x.n, 0), verdict: "too few to tell", why: `Only ${perDate.length} decision dates could be scored (the entry needs 50).`, frozen: null };
  // ---- summaries
  const P = rule.primary;
  const half = Math.floor(perDate.length / 2);
  const share = (list, m) => { const n = list.reduce((s, p) => s + p.n, 0); return n ? list.reduce((s, p) => s + p.held[m], 0) / n : null; };
  const lag = Math.max(1, Math.ceil(label.h / label.stepBars) - 1 + 1);
  const methods = {};
  for (const m of M) {
    const n = perDate.reduce((s, p) => s + p.n, 0);
    const nw = neweyWestT(perDate.map((p) => p.held[m] / p.n - 0.8), lag);
    methods[m] = {
      held: Object.fromEntries(LEVELS.map((L) => { const c = acc[`${m}|${L}|all`]; return [L, c ? r4(c.held / c.n) : null]; })),
      below80: r4(acc[`${m}|0.8|all`].below / acc[`${m}|0.8|all`].n),
      above80: r4(acc[`${m}|0.8|all`].above / acc[`${m}|0.8|all`].n),
      halves80: [r4(share(perDate.slice(0, half), m)), r4(share(perDate.slice(half), m))],
      dateSe80: r4(nw.se),
      width80: r4(perDate.reduce((s, p) => s + p.width[m], 0) / n),
      interval80: r4(perDate.reduce((s, p) => s + p.wink[m], 0) / n),
    };
  }
  const diff = neweyWestT(perDate.map((p) => (p.wink[P] - p.wink.b0) / p.n), lag);
  const cells = Object.keys(acc).filter((k) => k.startsWith(`${P}|0.8|`) && !k.endsWith("|all")).map((k) => {
    const [dim, v] = k.split("|")[2].split(":");
    const c = acc[k], b = acc[`b0|0.8|${dim}:${v}`];
    return { dim, label: v, n: c.n, held: r4(c.held / c.n), below: r4(c.below / c.n), above: r4(c.above / c.n), baselineHeld: b ? r4(b.held / b.n) : null };
  }).sort((a, b) => a.dim.localeCompare(b.dim) || a.label.localeCompare(b.label));
  const years = [...yearAcc].map(([year, v]) => ({ year, n: v.n, held: r4(v.held / v.n) })).sort((a, b) => a.year - b.year);
  const missShare = perDate.map((p) => 1 - p.held[P] / p.n);
  const mm = missShare.reduce((s, x) => s + x, 0) / missShare.length;
  let num = 0, den = 0;
  for (let j = 0; j < missShare.length; j++) { den += (missShare[j] - mm) ** 2; if (j) num += (missShare[j] - mm) * (missShare[j - 1] - mm); }
  // ---- the registered bar
  const inBand = (x, [lo, hi]) => x != null && x >= lo && x <= hi;
  const p = methods[P];
  const judged = cells.filter((c) => c.n >= rule.cellMin);
  const cellFails = judged.filter((c) => !inBand(c.held, BAND.cell));
  const parts = {
    pooled: inBand(p.held[0.8], BAND.pooled),
    halves: p.halves80.every((x) => inBand(x, BAND.pooled)),
    cells: cellFails.length === 0,
    interval: p.interval80 <= 1.01 * methods.b0.interval80,
  };
  const yearsJudged = years.filter((y) => y.n >= rule.cellMin);
  const worst = yearsJudged.length ? yearsJudged.reduce((a, b) => (a.held < b.held ? a : b)) : null;
  if (rule.worstYearFloor != null) parts.worstYear = worst != null && worst.held >= rule.worstYearFloor;
  const allOk = Object.values(parts).every(Boolean);
  const partOk = parts.pooled && parts.interval && cellFails.length <= 2;
  return {
    ...label,
    scored: perDate.reduce((s, x) => s + x.n, 0),
    dates: perDate.length,
    from: perDate[0].d, to: perDate.at(-1).d,
    primary: P,
    methods,
    intervalVsBaseline: { mean: r4(diff.mean), t: r4(diff.t), lag },
    cells, cellsJudged: judged.length, cellFails: cellFails.map((c) => `${c.dim}:${c.label}`),
    years, worstYear: worst,
    missAutocorr: r4(den ? num / den : null),
    parts,
    verdict: allOk ? "passed" : partOk ? "passed in part" : "did not pass",
    frozen,
  };
}

const dstr = (n) => new Date(n * DAY).toISOString().slice(0, 10);
function finish(report) {
  if (report.from != null) { report.from = dstr(report.from); report.to = dstr(report.to); }
  if (report.frozen) report.frozen.through = dstr(report.frozen.through);
  return report;
}

/** Cross-sectional thirds of `key` among rows sharing a decision date; writes cells[dim] = low | mid | high. */
function thirds(rows, key, dim, names = ["low", "mid", "high"]) {
  const by = new Map();
  for (const r of rows) { if (!by.has(r.d)) by.set(r.d, []); by.get(r.d).push(r); }
  for (const list of by.values()) {
    const s = list.map((r) => r[key]).sort((a, b) => a - b);
    const a = s[Math.floor(s.length / 3)], b = s[Math.floor((2 * s.length) / 3)];
    for (const r of list) r.cells[dim] = r[key] < a ? names[0] : r[key] < b ? names[1] : names[2];
  }
}

// ------------------------------------------------------------------ made-up data for the smoke run
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function fakeSeries(n, seed, start = "2019-01-01") {
  const R = rng(seed);
  const norm = () => Math.sqrt(-2 * Math.log(R() + 1e-12)) * Math.cos(2 * Math.PI * R());
  const dates = [], close = [], dollar = [];
  let c = 20 + 80 * R(), v = 0.0004, d = dayNo(start);
  for (let i = 0; i < n; i++) {
    while ([0, 6].includes(new Date(d * DAY).getUTCDay())) d++;
    v = 0.00002 + 0.9 * v + 0.08 * v * norm() ** 2;
    c *= Math.exp(Math.sqrt(v) * norm() * (R() < 0.02 ? 3 : 1));
    dates.push(dstr(d)); close.push(c); dollar.push(5e6 * (0.2 + R()));
    d++;
  }
  return { dates, close, dollar };
}

// ------------------------------------------------------------------ arm: daily series (stocks, assets)
function dailyRows(series, rule, h, opts) {
  const master = opts.master; // decision dates: every `step`-th session of the market fund's calendar
  const decide = new Set(master.filter((_, j) => j % rule.step === 0));
  const rows = [];
  for (const s of series) {
    const n = s.close.length;
    if (n < rule.minBars + h + 1) continue;
    const ret = new Float64Array(n);
    for (let t = 1; t < n; t++) ret[t] = Math.log(s.close[t] / s.close[t - 1]);
    const v = ewmaVariance(ret.subarray(1));
    // 60-session realised swing, for the groups and the report cells.
    const sq = new Float64Array(n + 1);
    for (let t = 1; t < n; t++) sq[t + 1] = sq[t] + ret[t] * ret[t];
    const rv60 = (t) => Math.sqrt((sq[t + 1] - sq[t - 59]) / 60);
    for (let t = rule.minBars; t + h < n; t++) {
      if (!decide.has(s.dates[t])) continue;
      const sig = Math.sqrt(v[t - 1]);
      if (!(sig > 0)) continue;
      if (opts.eligible && !opts.eligible(s, t)) continue;
      const k = sig * Math.sqrt(h);
      const z = Math.log(s.close[t + h] / s.close[t]) / k;
      if (!Number.isFinite(z)) continue;
      const d = dayNo(s.dates[t]), x = dayNo(s.dates[t + h]);
      const row = { d, x, z, k, g: "", cells: {}, year: Number(s.dates[t].slice(0, 4)), rv: rv60(t), s, t };
      opts.decorate(row, s, t, h, rv60);
      rows.push(row);
    }
  }
  return rows;
}

function stocksArm() {
  guard(IDS.stocks);
  const rule = RULE.stocks;
  let series, cal, mkt;
  if (SMOKE) {
    series = Array.from({ length: 150 }, (_, j) => ({ id: `S${j}`, ...fakeSeries(1250, 100 + j) }));
    mkt = { dates: series[0].dates, state: new Map(series[0].dates.map((d, j) => [d, j % 400 < 250 ? 1 : 0])) };
    cal = new Map(series.map((s, j) => [s.id, s.dates.filter((_, q) => q % 63 === j % 63).map(dayNo)]));
  } else {
    const files = readdirSync(CACHE).filter((f) => /^cheap-stocks-yahoo-.+\.json$/.test(f));
    series = [];
    for (const f of files) {
      const s = yahooDaily(CACHE + f, "close");
      if (s) series.push({ id: f.slice("cheap-stocks-yahoo-".length, -5), ...s });
    }
    log(`stocks: ${series.length} of ${files.length} files read.`);
    cal = earningsCalendar();
    mkt = marketState();
  }
  const out = [];
  for (const h of rule.horizons.filter((x) => !process.env.M5_H || String(x) === process.env.M5_H)) {
    const rows = dailyRows(series, rule, h, {
      master: mkt.dates,
      eligible: (s, t) => {
        if (s.close[t] < rule.minPrice) return false;
        const dv = s.dollar.slice(t - 19, t + 1).sort((a, b) => a - b);
        s._dv = dv[10];
        return dv[10] >= rule.minDollarVol;
      },
      decorate: (row, s, t) => {
        row.dv = s._dv;
        row.earn = anyIn(cal.get(s.id), row.d, row.x) ? 1 : 0;
        row.cells.earnings = row.earn ? "report inside" : "no report";
        const st = mkt.state.get(s.dates[t]);
        if (st != null) row.cells.market = st ? "above its average" : "below its average";
      },
    });
    thirds(rows, "rv", "swing", ["calm", "middling", "wild"]);
    thirds(rows, "dv", "size", ["small", "mid", "large"]);
    for (const r of rows) { r.g = `${r.earn ? "report" : "plain"}|${r.cells.swing}`; delete r.s; }
    log(`stocks h=${h}: ${rows.length.toLocaleString("en-US")} decisions.`);
    out.push(finish(score(rows, rule, { h, stepBars: rule.step })));
  }
  return out;
}

const ASSET_CLASSES = [
  { cls: "stock funds", field: "adj", files: ["xasset-yahoo-SPY", "xasset-yahoo-QQQ", "xasset-yahoo-IWM", "xasset-yahoo-EFA", "xasset-yahoo-EEM", "xasset-yahoo-VNQ"] },
  { cls: "bond funds", field: "adj", files: ["xasset-yahoo-TLT", "xasset-yahoo-IEF"] },
  { cls: "commodity funds", field: "adj", files: ["xasset-yahoo-GLD", "xasset-yahoo-USO", "xasset-yahoo-DBC"] },
  { cls: "currencies", field: "close", files: ["xasset-yahoo-UUP", ...["6A", "6B", "6C", "6E", "6J", "6M", "6N", "6S"].map((x) => `breakout/yahoo-${x}_F`)] },
  { cls: "futures", field: "close", match: (f) => /^yahoo-[A-Z0-9]+_F\.json$/.test(f) && !/^yahoo-(6[A-Z]|BTC|ETH)_F/.test(f) },
  { cls: "coins", field: "close", match: (f) => /^yahoo-.+-USD\.json$/.test(f) },
];

function assetsArm() {
  guard(IDS.assets);
  const rule = RULE.assets;
  let series = [], mkt;
  if (SMOKE) {
    series = Array.from({ length: 40 }, (_, j) => ({ id: `A${j}`, cls: ASSET_CLASSES[j % 6].cls, ...fakeSeries(2600, 900 + j, "2015-01-01") }));
    mkt = { dates: series[0].dates, state: new Map(series[0].dates.map((d, j) => [d, j % 400 < 250 ? 1 : 0])) };
  } else {
    const br = readdirSync(`${CACHE}breakout/`);
    for (const c of ASSET_CLASSES) {
      const files = c.files ? c.files.map((f) => `${f}.json`) : br.filter(c.match).map((f) => `breakout/${f}`);
      for (const f of files) {
        const s = yahooDaily(CACHE + f, c.field);
        if (s) series.push({ id: f.replace(/^.*yahoo-/, "").replace(".json", ""), cls: c.cls, ...s });
        else log(`  not read: ${f}`);
      }
    }
    log(`assets: ${series.length} series (${ASSET_CLASSES.map((c) => `${c.cls} ${series.filter((s) => s.cls === c.cls).length}`).join(", ")}).`);
    mkt = marketState();
  }
  const out = [];
  for (const h of rule.horizons) {
    const rows = dailyRows(series, rule, h, {
      master: mkt.dates,
      decorate: (row, s, t, _h, rv60) => {
        // Own-history third: where today's 60-session swing ranks among the 500 sessions before it.
        let below = 0;
        for (let j = t - 500; j < t; j++) if (rv60(j) < row.rv) below++;
        const third = below < 500 / 3 ? "calm" : below < 1000 / 3 ? "middling" : "wild";
        row.cells.swing = third;
        row.cells.class = s.cls;
        const st = mkt.state.get(s.dates[t]);
        if (st != null) row.cells.market = st ? "above its average" : "below its average";
        row.g = `${s.cls}|${third}`;
      },
    });
    for (const r of rows) delete r.s;
    log(`assets h=${h}: ${rows.length.toLocaleString("en-US")} decisions.`);
    out.push(finish(score(rows, rule, { h, stepBars: rule.step })));
  }
  return out;
}

function price12mArm() {
  guard(IDS.price12m);
  const rule = RULE.price12m;
  let data;
  if (SMOKE) {
    data = {};
    for (let j = 0; j < 300; j++) {
      const s = fakeSeries(420 * 21, 5000 + j, "1990-01-01");
      const m = new Map();
      s.dates.forEach((d, q) => m.set(d.slice(0, 7), s.close[q]));
      data[`S${j}`] = [...m];
    }
  } else data = JSON.parse(readFileSync(`${CACHE}monthly-full.json`, "utf8"));
  const ymNo = (ym) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
  const endDay = (no) => Math.round(Date.UTC(Math.floor(no / 12), (no % 12) + 1, 0) / DAY);
  const rows = [];
  const trail10 = new Map(); // month -> list of trailing 10-month moves, for the market state
  for (const [sym, list] of Object.entries(data)) {
    const n = list.length;
    const no = list.map(([ym]) => ymNo(ym));
    const c = list.map(([, x]) => x);
    for (let t = 36; t < n; t++) {
      // 36 monthly moves with no gap, as the shown range requires.
      if (no[t] - no[t - 36] !== 36 || !(c[t] > 0)) continue;
      let ok = true, s1 = 0, s2 = 0;
      for (let j = t - 35; j <= t; j++) { if (!(c[j] > 0) || !(c[j - 1] > 0)) { ok = false; break; } const r = Math.log(c[j] / c[j - 1]); s1 += r; s2 += r * r; }
      if (!ok) continue;
      const sd = Math.sqrt(Math.max(0, (s2 - (s1 * s1) / 36) / 35));
      if (!(sd > 0)) continue;
      const m10 = Math.log(c[t] / c[t - 10]);
      if (!trail10.has(no[t])) trail10.set(no[t], []);
      trail10.get(no[t]).push(m10);
      if (t + 12 >= n || no[t + 12] - no[t] !== 12 || !(c[t + 12] > 0)) continue;
      const k = sd * Math.sqrt(12);
      rows.push({ d: endDay(no[t]), x: endDay(no[t + 12]), z: Math.log(c[t + 12] / c[t]) / k, k, g: "", cells: {}, year: Math.floor(no[t] / 12), sd, no: no[t], sym });
    }
  }
  const state = new Map([...trail10].map(([no, xs]) => { const s = [...xs].sort((a, b) => a - b); return [no, s[Math.floor(s.length / 2)] >= 0 ? 1 : 0]; }));
  thirds(rows, "sd", "swing", ["calm", "middling", "wild"]);
  for (const r of rows) {
    r.cells.market = state.get(r.no) ? "typical stock up over 10 months" : "typical stock down over 10 months";
    r.g = `${r.cells.swing}|${state.get(r.no) ? "up" : "down"}`;
  }
  // Tables learn from every decision; only decisions from scoreFrom on are graded (the older test's window).
  const from = endDay(ymNo(rule.scoreFrom)) - 31;
  log(`price12m: ${rows.length.toLocaleString("en-US")} stock-months from ${Object.keys(data).length} stocks.`);
  const rep = score(rows, { ...rule, warmDays: Math.max(rule.warmDays, 0) }, { h: 12, stepBars: 1, scoreFromDay: from });
  return [finish(rep)];
}

// ------------------------------------------------------------------ run and write
const WORDS = {
  stocks: "US stocks on today's listings only (companies that failed or were bought are missing), 2021-12 to 2026-12.",
  assets: "Funds, currency futures, other futures (front month, roll days not removed) and coins that still trade.",
  price12m: "US stocks on today's listings only, monthly closes including payouts; overlapping 12-month windows.",
};
function headline(arm, reps) {
  return reps.map((r) => {
    if (!r.methods) return `${r.h} ahead: ${r.verdict} (${r.why ?? ""})`;
    const p = r.methods[r.primary], b = r.methods.b0;
    return `${arm === "price12m" ? "12 months" : `${r.h} sessions`} ahead: the 80-in-100 range held ${(p.held[0.8] * 100).toFixed(1)} in 100 of ${r.scored.toLocaleString("en-US")} (halves ${(p.halves80[0] * 100).toFixed(1)} and ${(p.halves80[1] * 100).toFixed(1)}); the plain table held ${(b.held[0.8] * 100).toFixed(1)}. ${r.cellFails.length ? `Outside the 76 to 84 band: ${r.cellFails.join(", ")}.` : `All ${r.cellsJudged} groups inside the 76 to 84 band.`}${r.worstYear ? ` Worst year ${r.worstYear.year}: ${(r.worstYear.held * 100).toFixed(1)}.` : ""} ${r.verdict}.`;
  }).join(" ");
}
function overall(reps) {
  const v = reps.map((r) => r.verdict);
  if (v.every((x) => x === "too few to tell")) return "too few to tell";
  if (v.every((x) => x === "passed")) return "passed";
  if (v.some((x) => x === "passed" || x === "passed in part")) return "passed in part";
  return "did not pass";
}

const arms = { stocks: stocksArm, assets: assetsArm, price12m: price12mArm };
// "init" writes the results file with every arm "not yet run" (before any outcome exists).
const todo = which === "all" ? Object.keys(arms) : which === "init" ? [] : [which];
let kept = {};
if (!SMOKE && existsSync(`${WORK}ranges-results.json`)) kept = JSON.parse(readFileSync(`${WORK}ranges-results.json`, "utf8"));
for (const arm of todo) {
  const t0 = Date.now();
  let reps = arms[arm]();
  // M5_H=<horizon> scores one horizon in a run (a long run split in two on a loaded machine); the other horizon's
  // stored report is kept, and the entry's verdict is formed only when every horizon is in.
  if (process.env.M5_H && !SMOKE) {
    const old = (kept[arm]?.horizons ?? []).filter((r) => !reps.some((n) => n.h === r.h));
    reps = [...old, ...reps].sort((a, b) => a.h - b.h);
    if (reps.length < RULE[arm].horizons.length) { kept[arm] = { partial: true, horizons: reps }; mkdirSync(WORK, { recursive: true }); writeFileSync(`${WORK}ranges-results.json`, JSON.stringify(kept)); log(`${arm}: horizon ${process.env.M5_H} stored; waiting for the other.`); process.exit(0); }
  }
  const res = { registerId: IDS[arm], status: "scored", generatedAt: new Date().toISOString(), verdict: overall(reps), headline: headline(arm, reps), why: WORDS[arm], rule: RULE[arm], band: BAND, horizons: reps };
  log(`\n${arm}: ${res.verdict}\n  ${res.headline}`);
  for (const r of reps) if (r.methods) {
    log(`  h=${r.h} parts ${JSON.stringify(r.parts)} interval score vs plain table ${r.intervalVsBaseline.mean} (t ${r.intervalVsBaseline.t})`);
    for (const m of Object.keys(r.methods)) log(`    ${m}: held ${JSON.stringify(r.methods[m].held)} halves ${r.methods[m].halves80} width ${r.methods[m].width80} score ${r.methods[m].interval80}`);
    for (const c of r.cells) log(`    ${c.dim} / ${c.label}: n ${c.n} held ${c.held} (plain table ${c.baselineHeld})`);
  }
  log(`  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  kept[arm] = res;
}
if (SMOKE) { log("\nSmoke run: nothing written."); process.exit(0); }
mkdirSync(WORK, { recursive: true });
if (todo.length) writeFileSync(`${WORK}ranges-results.json`, JSON.stringify(kept));
const notRun = (id) => ({ registerId: id, status: "not yet run", generatedAt: null, verdict: "not yet run", headline: "Written down; not scored yet.", why: null, rule: null, band: BAND, horizons: [] });
const body = `// Written by scripts/backtest-models5-ranges.mjs. Do not edit by hand: re-run the script.
// models5 stage A: conformal ranges scored on history (register ids in each export).
export type M5RangeMethod = { held: Record<string, number | null>; below80: number | null; above80: number | null; halves80: Array<number | null>; dateSe80: number | null; width80: number | null; interval80: number | null };
export type M5RangeCell = { dim: string; label: string; n: number; held: number | null; below: number | null; above: number | null; baselineHeld: number | null };
export type M5Frozen = { through: string; horizon: number; minGroup: number; pooled: { n: number; edges: Array<{ level: number; lo: number | null; hi: number | null }> }; groups: Record<string, { n: number; edges: Array<{ level: number; lo: number | null; hi: number | null }> }> };
export type M5RangeHorizon = { h: number; stepBars: number; scoreFromDay?: number; scored: number; dates?: number; from?: string; to?: string; primary?: string; methods?: Record<string, M5RangeMethod>; intervalVsBaseline?: { mean: number | null; t: number | null; lag: number }; cells?: M5RangeCell[]; cellsJudged?: number; cellFails?: string[]; years?: Array<{ year: number; n: number; held: number | null }>; worstYear?: { year: number; n: number; held: number | null } | null; missAutocorr?: number | null; parts?: Record<string, boolean>; verdict: string; why?: string; frozen?: M5Frozen | null };
export type M5RangeResult = { registerId: string; status: "scored" | "not yet run"; generatedAt: string | null; verdict: string; headline: string; why: string | null; rule: Record<string, unknown> | null; band: { pooled: number[]; cell: number[] }; horizons: M5RangeHorizon[] };

export const m5Stocks: M5RangeResult = ${JSON.stringify(kept.stocks && !kept.stocks.partial ? kept.stocks : notRun(IDS.stocks))};
export const m5Assets: M5RangeResult = ${JSON.stringify(kept.assets ?? notRun(IDS.assets))};
export const m5Price12m: M5RangeResult = ${JSON.stringify(kept.price12m ?? notRun(IDS.price12m))};
`;
writeFileSync(OUT, body);
log(`\nWrote src/lib/models5-ranges-results.ts`);
