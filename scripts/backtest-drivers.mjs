// The drivers ensemble history test, registered 2026-12-06 in research/register.json as
// 2026-12-07-drivers-ensemble-history. Writes src/lib/drivers-results.ts. Reads only caches (no host): the cheap-stock
// study's daily bars, SPY and the SPDR sector funds, the FINRA reports, the OCC volume files of the options-lean study
// and the Nasdaq earnings calendar pages. Feature definitions live in src/lib/drivers.ts (imported, never copied).
//
//   node --max-old-space-size=12288 --experimental-strip-types scripts/backtest-drivers.mjs
//
// Choices the entry left to the script, fixed before any outcome was computed:
// - Symbols are matched across files after upper-casing and turning '.', '/' and ' ' into '-'.
// - Missing feature values are stored as NaN and enter every fit and prediction as z = 0 (the registered "training
//   mean"); the mean and sd that standardise a feature are taken over the training rows that have it.
// - Independence: the Spearman rho of a pair on a date uses the stocks that have both values; dtcRank/siRising are
//   left out for stocks with no FINRA row and callShareRank for stocks with no options record (their registered fill
//   of 0.5 would only add ties). Date-level features are constant within a date, so their rho is null and each stays
//   its own cluster.
// - The registered SPY file (below-line-swing-yahoo-SPY.json) is a list of [day, adjusted close] pairs, not a Yahoo
//   chart, so it is read as closes; only SPY closes enter (ret20, the 200-session mean, the session calendar).
// - The SHA-256 of the entry is written to data/cache/drivers/register-hash.json at the first scoring run; a later run
//   with a different entry refuses to score.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { parseYahooBars } from "../src/lib/breakout-rules.ts";
import { nextSession } from "../src/lib/nyse-calendar.ts";
import * as Q from "../src/lib/squeeze.ts";
import * as D from "../src/lib/drivers.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import { solve } from "./indicator-direction-lib.mjs";

const ID = D.HISTORY_ID;
const CUTOFF = "2026-12-01";
const PUBLISH_LAG = 8;
const MIN_TRAIN_MONTHS = 12;
const STEP = 5;
const MAX_H = 30;
const FIRST_SAMPLE = "2022-03-01";
const LAMBDA = 1;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const DDIR = `${CACHE}drivers/`;
const FINRA_DIR = `${CACHE}explosive/finra/`;
const CAL_DIR = `${CACHE}earnings-swing-nasdaq/`;
const OCC_DIR = `${CACHE}occ-lean/`;
const OUT = at("../src/lib/drivers-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
const norm = (s) => String(s).trim().toUpperCase().replace(/[./ ]/g, "-");
const F = D.FEATURE_IDS;
const W = F.length;
const FI = D.FEATURE_INDEX;
const DATE_LEVEL = new Set(D.FEATURES.filter((f) => f.dateLevel).map((f) => f.id));

function guard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === ID);
  if (!e) throw new Error("the register entry is missing");
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(DDIR, { recursive: true });
  const f = `${DDIR}register-hash.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${ID} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id: ID, hash }));
  return hash;
}

// ------------------------------------------------------------------ loading

function readBars(file) {
  try {
    return parseYahooBars(JSON.parse(readFileSync(file, "utf8")), "equity", CUTOFF);
  } catch {
    return null;
  }
}

function loadStocks() {
  const files = readdirSync(CACHE).filter((f) => f.startsWith("cheap-stocks-yahoo-") && f.endsWith(".json"));
  const out = [];
  for (const f of files) {
    const b = readBars(CACHE + f);
    if (!b || b.close.length < 80 || !b.volume) continue;
    const sym = norm(f.slice("cheap-stocks-yahoo-".length, -5));
    const n = b.close.length;
    const dv20 = new Float64Array(n).fill(Number.NaN);
    let s = 0;
    for (let i = 0; i < n; i++) {
      s += b.close[i] * b.volume[i];
      if (i >= 20) s -= b.close[i - 20] * b.volume[i - 20];
      if (i >= 19) dv20[i] = s / 20;
    }
    out.push({ sym, b, dv20, idx: new Map(b.days.map((d, i) => [d, i])) });
  }
  return { listed: files.length, stocks: out };
}

function fundSeries(file) {
  const b = readBars(file);
  if (!b) return null;
  return { b, idx: new Map(b.days.map((d, i) => [d, i])) };
}

/** The registered SPY file holds [day, adjusted close] pairs, not a chart: read as closes (only closes are used). */
function spySeries(file) {
  const pairs = JSON.parse(readFileSync(file, "utf8")).filter((p) => p[0] <= CUTOFF && Number.isFinite(p[1]));
  const b = { days: pairs.map((p) => p[0]), close: pairs.map((p) => p[1]) };
  return { b, idx: new Map(b.days.map((d, i) => [d, i])) };
}

function loadCalendar(from) {
  const out = new Map();
  if (!existsSync(CAL_DIR)) return out;
  for (const f of readdirSync(CAL_DIR)) {
    const m = f.match(/^(\d{4}-\d{2}-\d{2})\.json$/);
    if (!m || m[1] < from) continue;
    try {
      const j = JSON.parse(readFileSync(CAL_DIR + f, "utf8"));
      out.set(m[1], new Set((j.rows ?? []).map((r) => norm(r.symbol ?? "")).filter(Boolean)));
    } catch {
      /* a bad file counts as no file */
    }
  }
  return out;
}

function loadOcc(days) {
  const out = new Map();
  if (!existsSync(OCC_DIR)) return out;
  const want = new Set(days);
  for (const f of readdirSync(OCC_DIR)) {
    const m = f.match(/^(\d{4}-\d{2}-\d{2})\.json\.gz$/);
    if (!m || !want.has(m[1])) continue;
    try {
      const j = JSON.parse(gunzipSync(readFileSync(OCC_DIR + f)).toString("utf8"));
      const rows = new Map();
      for (const [k, v] of Object.entries(j.rows ?? {})) rows.set(norm(k), v);
      out.set(m[1], rows);
    } catch {
      /* a bad file counts as no file */
    }
  }
  return out;
}

const eligible = (s, i) => i >= 61 && s.b.close[i] >= 1 && s.dv20[i] >= 1e6;

// ------------------------------------------------------------------ observations

function buildObs({ stocks, spy, funds, reports, cal, occ, sampleDays }) {
  const sectorOf = new Map(cheapUniverse.markets.map((m) => [norm(m.s), m.sec]));
  const rows = [];
  const X = [];
  const settle = reports.map((r) => r.date);
  const usable = reports.map((r) => {
    let d = r.date;
    for (let k = 0; k < PUBLISH_LAG; k++) d = nextSession(d);
    return d;
  });
  const dateCols = [];
  for (const t of sampleDays) {
    const si = spy.idx.get(t);
    const spyRet20 = si == null ? null : D.retN(spy.b.close, si, 20);
    let spyAbove200 = null;
    if (si != null && si >= 199) {
      let s = 0;
      for (let k = si - 199; k <= si; k++) s += spy.b.close[k];
      spyAbove200 = spy.b.close[si] > s / 200 ? 1 : 0;
    }
    let rep = null;
    for (let k = reports.length - 1; k >= 0; k--) if (usable[k] <= t) {
      rep = reports[k];
      break;
    }
    const next10 = [];
    let d = t;
    for (let k = 0; k < 10; k++) {
      d = nextSession(d);
      next10.push(d);
    }
    const last5 = [t];
    {
      const i = spy.idx.get(t);
      if (i != null) for (let k = 1; k <= 4 && i - k >= 0; k++) last5.push(spy.b.days[i - k]);
    }
    const occDay = occ.get(t) ?? null;
    const elig = [];
    for (const s of stocks) {
      const i = s.idx.get(t);
      if (i == null || !eligible(s, i) || i + MAX_H >= s.b.close.length) continue;
      elig.push({ s, i });
    }
    if (elig.length < 100) continue;
    const dtcs = elig.map(({ s }) => {
      const row = rep?.rows[s.sym];
      const dtc = row ? row[3] : null;
      return dtc == null || !(dtc >= 0) || dtc >= 999.99 ? null : dtc;
    });
    const dtcRanks = D.ranksOf(dtcs);
    const shares = elig.map(({ s }) => {
      const o = occDay?.get(s.sym);
      if (!o) return null;
      const tot = (o[0] ?? 0) + (o[1] ?? 0);
      return tot >= 100 ? o[0] / tot : null;
    });
    const shareRanks = D.ranksOf(shares);
    const start = rows.length;
    elig.forEach(({ s, i }, k) => {
      const bf = D.barFeatures({ close: s.b.close, high: s.b.high, volume: s.b.volume }, i);
      const row = rep?.rows[s.sym];
      const sif = D.siFeatures(dtcRanks[k], dtcRanks[k] == null ? null : row[1] != null && row[0] > row[1]);
      const of = D.optionsFeatures(shareRanks[k]);
      const sec = sectorOf.get(s.sym);
      const fund = sec ? funds.get(D.SECTOR_FUND[sec]) : null;
      const fi = fund?.idx.get(t);
      const fundRet20 = fund && fi != null ? D.retN(fund.b.close, fi, 20) : null;
      const f = {
        ...bf,
        spyRet20,
        spyAbove200,
        ...sif,
        ...of,
        earnings10: next10.some((dd) => cal.get(dd)?.has(s.sym) === true) ? 1 : 0,
        justReported: last5.some((dd) => cal.get(dd)?.has(s.sym) === true) ? 1 : 0,
        sectorRel20: fundRet20 != null && spyRet20 != null ? fundRet20 - spyRet20 : null,
        stockVsSector20: fundRet20 != null && bf.ret20 != null ? bf.ret20 - fundRet20 : null,
      };
      const vec = new Float64Array(W);
      for (let j = 0; j < W; j++) {
        const v = f[F[j]];
        vec[j] = v == null || !Number.isFinite(v) ? Number.NaN : v;
      }
      X.push(vec);
      const c = s.b.close;
      rows.push({
        sym: s.sym,
        day: t,
        month: t.slice(0, 7),
        y: D.HORIZONS.map((h) => (c[i + h] > c[i] ? 1 : 0)),
        ret: D.HORIZONS.map((h) => c[i + h] / c[i] - 1),
        exit: D.HORIZONS.map((h) => s.b.days[i + h]),
        siKnown: dtcRanks[k] != null,
        optKnown: shareRanks[k] != null,
      });
    });
    dateCols.push({ day: t, start, end: rows.length });
  }
  const flat = new Float64Array(rows.length * W);
  X.forEach((v, r) => flat.set(v, r * W));
  return { rows, X: flat, dates: dateCols, settle };
}

// ------------------------------------------------------------------ the fit (missing = z 0)

function fitNaN({ X, cols, y, mask, lambda = LAMBDA, start = null }) {
  const d = cols.length;
  const k = d + 1;
  const n0 = mask.length;
  const mean = new Float64Array(d);
  const cnt = new Float64Array(d);
  const sd = new Float64Array(d);
  let n = 0;
  for (let i = 0; i < n0; i++) {
    if (!mask[i]) continue;
    n++;
    for (let j = 0; j < d; j++) {
      const v = X[i * W + cols[j]];
      if (Number.isFinite(v)) {
        mean[j] += v;
        cnt[j]++;
      }
    }
  }
  if (n === 0) return null;
  for (let j = 0; j < d; j++) mean[j] = cnt[j] ? mean[j] / cnt[j] : 0;
  for (let i = 0; i < n0; i++) {
    if (!mask[i]) continue;
    for (let j = 0; j < d; j++) {
      const v = X[i * W + cols[j]];
      if (Number.isFinite(v)) sd[j] += (v - mean[j]) ** 2;
    }
  }
  for (let j = 0; j < d; j++) {
    sd[j] = cnt[j] ? Math.sqrt(sd[j] / cnt[j]) : 1;
    if (!(sd[j] > 1e-12)) sd[j] = 1;
  }
  const beta = start && start.length === k ? Float64Array.from(start) : new Float64Array(k);
  const z = new Float64Array(k);
  z[0] = 1;
  for (let step = 0; step < 50; step++) {
    const g = new Float64Array(k);
    const H = new Float64Array(k * k);
    for (let i = 0; i < n0; i++) {
      if (!mask[i]) continue;
      let eta = beta[0];
      for (let j = 0; j < d; j++) {
        const v = X[i * W + cols[j]];
        z[j + 1] = Number.isFinite(v) ? (v - mean[j]) / sd[j] : 0;
        eta += beta[j + 1] * z[j + 1];
      }
      const p = Q.sigmoid(eta);
      const r = p - y[i];
      const w = p * (1 - p);
      for (let a = 0; a < k; a++) {
        g[a] += r * z[a];
        const wa = w * z[a];
        for (let b = a; b < k; b++) H[a * k + b] += wa * z[b];
      }
    }
    for (let a = 1; a < k; a++) {
      g[a] += lambda * beta[a];
      H[a * k + a] += lambda;
    }
    for (let a = 0; a < k; a++) for (let b = 0; b < a; b++) H[a * k + b] = H[b * k + a];
    const delta = solve(H, g, k);
    if (!delta) break;
    let big = 0;
    for (let a = 0; a < k; a++) {
      beta[a] -= delta[a];
      big = Math.max(big, Math.abs(delta[a]));
    }
    if (big < 1e-8) break;
  }
  return { beta, mean, sd, cols, n };
}

function etaOf(m, X, i) {
  let eta = m.beta[0];
  for (let j = 0; j < m.cols.length; j++) {
    const v = X[i * W + m.cols[j]];
    if (Number.isFinite(v)) eta += (m.beta[j + 1] * (v - m.mean[j])) / m.sd[j];
  }
  return eta;
}

const frozen = (m, month) => (m ? { beta: [...m.beta].map(r6), mean: [...m.mean].map(r6), sd: [...m.sd].map(r6), month, n: m.n } : null);

// ------------------------------------------------------------------ walk-forward

function walk({ rows, X, k, h, months, firstPredIdx, cols, withQuantiles }) {
  const n = rows.length;
  const y = new Float64Array(n);
  for (let j = 0; j < n; j++) y[j] = rows[j].y[k];
  const pred = new Float64Array(n).fill(Number.NaN);
  const base = new Float64Array(n).fill(Number.NaN);
  const q = withQuantiles ? { lo: new Float64Array(n).fill(Number.NaN), mid: new Float64Array(n).fill(Number.NaN), hi: new Float64Array(n).fill(Number.NaN) } : null;
  let last = null;
  let lastBase = null;
  let start = null;
  const sqh = Math.sqrt(h);
  const vi = FI.vol20;
  for (let mi = firstPredIdx; mi < months.length; mi++) {
    const M = months[mi];
    const first = `${M}-01`;
    const mask = new Uint8Array(n);
    let ny = 0;
    let nn = 0;
    for (let j = 0; j < n; j++) if (rows[j].month < M && rows[j].exit[k] < first) {
      mask[j] = 1;
      nn++;
      ny += y[j];
    }
    const fit = fitNaN({ X, cols, y, mask, start });
    if (!fit) continue;
    start = fit.beta;
    last = { fit, month: M };
    const br = nn ? ny / nn : 0.5;
    lastBase = br;
    let qs = null;
    if (q) {
      const tr = [];
      for (let j = 0; j < n; j++) if (mask[j]) {
        const v = X[j * W + vi];
        if (Number.isFinite(v) && v > 0) tr.push({ e: etaOf(fit, X, j), z: rows[j].ret[k] / (v * sqh) });
      }
      const es = tr.map((x) => x.e).sort((a, b) => a - b);
      const c1 = D.quantileSorted(es, 1 / 3);
      const c2 = D.quantileSorted(es, 2 / 3);
      const third = (e) => (e <= c1 ? 0 : e <= c2 ? 1 : 2);
      const zs = [[], [], []];
      for (const x of tr) zs[third(x.e)].push(x.z);
      qs = { third, z: zs.map((a) => {
        a.sort((u, v) => u - v);
        return [D.quantileSorted(a, 0.1), D.quantileSorted(a, 0.5), D.quantileSorted(a, 0.9)];
      }) };
    }
    for (let j = 0; j < n; j++) {
      if (rows[j].month !== M) continue;
      const e = etaOf(fit, X, j);
      pred[j] = Q.sigmoid(e);
      base[j] = br;
      if (q && qs) {
        const v = X[j * W + vi];
        if (Number.isFinite(v) && v > 0) {
          const zz = qs.z[qs.third(e)];
          q.lo[j] = zz[0] * v * sqh;
          q.mid[j] = zz[1] * v * sqh;
          q.hi[j] = zz[2] * v * sqh;
        }
      }
    }
  }
  return { pred, base, q, last, lastBase };
}

function monthlyGains(rows, k, pArm, pRef) {
  const m = new Map();
  for (let j = 0; j < rows.length; j++) {
    if (!Number.isFinite(pArm[j]) || !Number.isFinite(pRef[j])) continue;
    const y = rows[j].y[k];
    const g = Q.brier(pRef[j], y) - Q.brier(pArm[j], y);
    const c = m.get(rows[j].month) ?? { s: 0, n: 0 };
    c.s += g;
    c.n++;
    m.set(rows[j].month, c);
  }
  return [...m.keys()].sort().map((month) => ({ month, v: m.get(month).s / m.get(month).n }));
}

function halves(series) {
  const h = Math.floor(series.length / 2);
  const part = (xs) => ({ from: xs[0]?.month ?? null, to: xs[xs.length - 1]?.month ?? null, months: xs.length, mean: Q.meanOf(xs.map((x) => x.v)) });
  return { early: part(series.slice(0, h)), late: part(series.slice(h)) };
}

function meanScore(rows, k, p, f) {
  let s = 0;
  let n = 0;
  for (let j = 0; j < rows.length; j++) if (Number.isFinite(p[j])) {
    s += f(p[j], rows[j].y[k]);
    n++;
  }
  return n ? s / n : null;
}

function coverage(rows, k, q, keep) {
  let n = 0;
  let inside = 0;
  let lo = 0;
  let hi = 0;
  let med = 0;
  for (let j = 0; j < rows.length; j++) {
    if (!Number.isFinite(q.lo[j]) || !keep(rows[j])) continue;
    const r = rows[j].ret[k];
    n++;
    if (r < q.lo[j]) lo++;
    else if (r > q.hi[j]) hi++;
    else inside++;
    if (r < q.mid[j]) med++;
  }
  return { n, inside: n ? r4(inside / n) : null, below10: n ? r4(lo / n) : null, above90: n ? r4(hi / n) : null, belowMedian: n ? r4(med / n) : null };
}

function shuffleWithinDate(X, dates, seed) {
  const rnd = Q.mulberry32(seed);
  const out = new Float64Array(X.length);
  for (const d of dates) {
    const ids = [];
    for (let r = d.start; r < d.end; r++) ids.push(r);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    ids.forEach((src, q) => out.set(X.subarray(src * W, src * W + W), (d.start + q) * W));
  }
  return out;
}

// ------------------------------------------------------------------ independence

function independence(X, rows, dates) {
  const sums = Array.from({ length: W }, () => new Float64Array(W));
  const cnts = Array.from({ length: W }, () => new Float64Array(W));
  for (const d of dates) {
    const cols = [];
    for (let a = 0; a < W; a++) {
      const id = F[a];
      const vals = [];
      for (let r = d.start; r < d.end; r++) {
        let v = X[r * W + a];
        if ((id === "dtcRank" || id === "siRising") && !rows[r].siKnown) v = Number.NaN;
        if (id === "callShareRank" && !rows[r].optKnown) v = Number.NaN;
        vals.push(Number.isFinite(v) ? v : null);
      }
      cols.push(vals);
    }
    for (let a = 0; a < W; a++) {
      if (DATE_LEVEL.has(F[a])) continue;
      for (let b = a + 1; b < W; b++) {
        if (DATE_LEVEL.has(F[b])) continue;
        const rho = D.spearman(cols[a], cols[b]);
        if (rho == null) continue;
        sums[a][b] += rho;
        cnts[a][b]++;
      }
    }
  }
  const rho = Array.from({ length: W }, (_, a) => Array.from({ length: W }, (_, b) => {
    if (a === b) return 1;
    const [i, j] = a < b ? [a, b] : [b, a];
    return cnts[i][j] ? r3(sums[i][j] / cnts[i][j]) : null;
  }));
  const clusters = D.clustersOf(F, (u, v) => rho[FI[u]][FI[v]]);
  return { rho, clusters };
}

// ------------------------------------------------------------------ main

async function main() {
  const hash = guard();
  const reports = readdirSync(FINRA_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(FINRA_DIR + f, "utf8")));
  for (const r of reports) r.rows = Object.fromEntries(Object.entries(r.rows).map(([k, v]) => [norm(k), v]));
  log(`FINRA reports: ${reports.length}`);
  const { listed, stocks } = loadStocks();
  log(`stocks: ${stocks.length} of ${listed}`);
  const spy = spySeries(`${CACHE}below-line-swing-yahoo-SPY.json`);
  const funds = new Map();
  for (const etf of new Set(Object.values(D.SECTOR_FUND))) {
    const f = fundSeries(`${CACHE}entry-oc-yahoo-${etf}.json`);
    if (f) funds.set(etf, f);
  }
  log(`sector funds: ${[...funds.keys()].join(" ")}`);
  const spyDays = spy.b.days.filter((d) => d >= FIRST_SAMPLE && d <= CUTOFF);
  const sampleDays = spyDays.filter((_, i) => i % STEP === 0);
  const cal = loadCalendar("2022-01-01");
  const occ = loadOcc(sampleDays);
  log(`sample days: ${sampleDays.length}; calendar days: ${cal.size}; options days: ${occ.size}`);
  const { rows, X, dates } = buildObs({ stocks, spy, funds, reports, cal, occ, sampleDays });
  log(`stock-dates: ${rows.length} on ${dates.length} dates`);
  const months = [...new Set(rows.map((o) => o.month))].sort();
  const k30 = D.HORIZONS.indexOf(30);
  let firstPredIdx = months.length;
  for (let mi = 0; mi < months.length; mi++) {
    const earlier = new Set(rows.filter((o) => o.month < months[mi] && o.exit[k30] < `${months[mi]}-01`).map((o) => o.month));
    if (earlier.size >= MIN_TRAIN_MONTHS) {
      firstPredIdx = mi;
      break;
    }
  }
  log(`predicting ${months[firstPredIdx]} to ${months[months.length - 1]} (${months.length - firstPredIdx} months)`);
  const ind = independence(X, rows, dates);
  log(`clusters: ${ind.clusters.map((c) => c.join("+")).join(" | ")}`);
  // A dry run (inputs and independence only, no outcome read) for checking the loaders.
  if (process.env.DRIVERS_DRY) {
    const missing = F.map((id, j) => {
      let m = 0;
      for (let r = 0; r < rows.length; r++) if (!Number.isFinite(X[r * W + j])) m++;
      return `${id} ${(m / rows.length * 100).toFixed(1)}%`;
    });
    log(`missing: ${missing.join(", ")}`);
    return;
  }
  const allCols = F.map((_, j) => j);
  const momCols = [FI.ret20];
  const Xp = shuffleWithinDate(X, dates, D.SEED);
  const results = [];
  for (let k = 0; k < D.HORIZONS.length; k++) {
    const h = D.HORIZONS[k];
    const model = walk({ rows, X, k, h, months, firstPredIdx, cols: allCols, withQuantiles: true });
    const mom = walk({ rows, X, k, h, months, firstPredIdx, cols: momCols, withQuantiles: false });
    const plc = walk({ rows, X: Xp, k, h, months, firstPredIdx, cols: allCols, withQuantiles: false });
    const gB = monthlyGains(rows, k, model.pred, model.base);
    const gM = monthlyGains(rows, k, model.pred, mom.pred);
    const gP = monthlyGains(rows, k, plc.pred, model.base);
    const tB = Q.tStat(gB.map((x) => x.v));
    const tM = Q.tStat(gM.map((x) => x.v));
    const tP = Q.tStat(gP.map((x) => x.v));
    const hB = halves(gB);
    const hM = halves(gM);
    const hP = halves(gP);
    const pB = Q.pTwo(tB.t);
    const pM = Q.pTwo(tM.t);
    const ps = [];
    const ys = [];
    for (let j = 0; j < rows.length; j++) if (Number.isFinite(model.pred[j])) {
      ps.push(model.pred[j]);
      ys.push(rows[j].y[k]);
    }
    const calib = ps.length ? Q.calibration(ps, ys) : { slope: null, intercept: null };
    const pPl = Q.pTwo(tP.t);
    const placeboPasses = tP.mean != null && tP.mean > 0 && pPl != null && pPl < 0.05 && (hP.early.mean ?? 0) > 0 && (hP.late.mean ?? 0) > 0;
    const llModel = meanScore(rows, k, model.pred, Q.logLoss);
    const llBase = meanScore(rows, k, model.base, Q.logLoss);
    const llMom = meanScore(rows, k, mom.pred, Q.logLoss);
    const split = hB.late.from;
    const covAll = coverage(rows, k, model.q, () => true);
    const covEarly = coverage(rows, k, model.q, (o) => split != null && o.month < split);
    const covLate = coverage(rows, k, model.q, (o) => split != null && o.month >= split);
    // Reliability in fifths of the predicted chance (descriptive).
    const sortedP = [...ps].sort((a, b) => a - b);
    const cuts = [0.2, 0.4, 0.6, 0.8].map((x) => D.quantileSorted(sortedP, x));
    const rel = Array.from({ length: 5 }, () => ({ sp: 0, sy: 0, n: 0 }));
    ps.forEach((p, i) => {
      let b = 0;
      while (b < 4 && p > cuts[b]) b++;
      rel[b].sp += p;
      rel[b].sy += ys[i];
      rel[b].n++;
    });
    // Pooled z quantiles of the last month's training rows (for display when the range passes).
    const zAll = [];
    const lastM = model.last?.month;
    if (lastM) for (let j = 0; j < rows.length; j++) if (rows[j].month < lastM && rows[j].exit[k] < `${lastM}-01`) {
      const v = X[j * W + FI.vol20];
      if (Number.isFinite(v) && v > 0) zAll.push(rows[j].ret[k] / (v * Math.sqrt(h)));
    }
    zAll.sort((a, b) => a - b);
    results.push({
      h,
      predictions: ps.length,
      months: gB.length,
      baseRate: r6(ys.length ? ys.reduce((a, y) => a + y, 0) / ys.length : null),
      brier: { model: r6(meanScore(rows, k, model.pred, Q.brier)), base: r6(meanScore(rows, k, model.base, Q.brier)), momentum: r6(meanScore(rows, k, mom.pred, Q.brier)) },
      logLoss: { model: r6(llModel), base: r6(llBase), momentum: r6(llMom) },
      gainBase: { mean: tB.mean, t: r3(tB.t), p: r6(pB) },
      gainMom: { mean: tM.mean, t: r3(tM.t), p: r6(pM) },
      primaryP: pB == null || pM == null ? null : r6(Math.max(pB, pM)),
      bhP: null,
      early: { from: hB.early.from, to: hB.early.to, months: hB.early.months, gainBase: r6(hB.early.mean), gainMom: r6(hM.early.mean) },
      late: { from: hB.late.from, to: hB.late.to, months: hB.late.months, gainBase: r6(hB.late.mean), gainMom: r6(hM.late.mean) },
      calibration: { slope: r3(calib.slope), intercept: r3(calib.intercept) },
      placebo: { gainBase: r6(tP.mean), t: r3(tP.t), early: r6(hP.early.mean), late: r6(hP.late.mean), passes: placeboPasses },
      quantiles: {
        all: covAll,
        early: covEarly,
        late: covLate,
        verdict: D.quantileVerdict(covAll, covEarly, covLate, gB.length),
        z: { q10: r4(D.quantileSorted(zAll, 0.1)), q50: r4(D.quantileSorted(zAll, 0.5)), q90: r4(D.quantileSorted(zAll, 0.9)) },
      },
      reliability: rel.map((b) => ({ p: b.n ? r4(b.sp / b.n) : null, rate: b.n ? r4(b.sy / b.n) : null, n: b.n })),
      verdict: "no edge",
      why: "",
      fit: model.last ? frozen(model.last.fit, model.last.month) : null,
      momentumFit: mom.last ? frozen(mom.last.fit, mom.last.month) : null,
      frozenBase: r6(model.lastBase),
      _llBetter: llModel != null && llBase != null && llMom != null && llModel < llBase && llModel < llMom,
    });
    log(`h=${h}: gain vs base ${tB.mean?.toExponential(3)} (t ${tB.t?.toFixed(2)}), vs momentum ${tM.mean?.toExponential(3)} (t ${tM.t?.toFixed(2)}), slope ${calib.slope?.toFixed(3)}, placebo t ${tP.t?.toFixed(2)}, 80% coverage ${covAll.inside}`);
  }
  const adj = Q.bh(results.map((p) => p.primaryP));
  results.forEach((p, i) => {
    p.bhP = r6(adj[i]);
    p.verdict = D.horizonVerdict({ gainBase: p.gainBase.mean, gainMom: p.gainMom.mean, logLossBetter: p._llBetter, pBh: p.bhP, earlyBase: p.early.gainBase, earlyMom: p.early.gainMom, lateBase: p.late.gainBase, lateMom: p.late.gainMom, slope: p.calibration.slope, months: p.months, placeboPass: p.placebo.passes });
    const fails = [];
    if (!(p.gainBase.mean > 0)) fails.push(`no Brier gain over the base rate (${p.gainBase.mean?.toExponential(2) ?? "–"})`);
    if (!(p.gainMom.mean > 0)) fails.push(`no Brier gain over 20-session momentum (${p.gainMom.mean?.toExponential(2) ?? "–"})`);
    if (!p._llBetter) fails.push("log loss not below both baselines");
    if (!(p.bhP != null && p.bhP < 0.05)) fails.push(`BH-adjusted p ${p.bhP ?? "–"}`);
    if (!((p.early.gainBase ?? 0) > 0 && (p.early.gainMom ?? 0) > 0 && (p.late.gainBase ?? 0) > 0 && (p.late.gainMom ?? 0) > 0)) fails.push("not positive in both halves against both baselines");
    if (!(p.calibration.slope != null && p.calibration.slope >= D.SLOPE_RANGE[0] && p.calibration.slope <= D.SLOPE_RANGE[1])) fails.push(`calibration slope ${p.calibration.slope ?? "–"} outside ${D.SLOPE_RANGE[0]}–${D.SLOPE_RANGE[1]}`);
    p.why = p.verdict === "passed" ? "Every part of the rule met." : p.verdict === "void" ? "The placebo (stock rows shuffled within each date) passed against the base rate." : p.verdict === "too few to tell" ? `Only ${p.months} predicted months (24 needed).` : fails.join("; ");
    p.gainBase.mean = r6(p.gainBase.mean);
    p.gainMom.mean = r6(p.gainMom.mean);
    delete p._llBetter;
  });
  const verdict = D.fileVerdict(results.map((p) => p.verdict));
  const passed = results.filter((p) => p.verdict === "passed").map((p) => `${p.h}`);
  const headline = `Drivers ensemble, walk-forward on ${rows.length.toLocaleString("en-US")} stock-dates (${months[firstPredIdx]} to ${months[months.length - 1]} predicted): ${passed.length} of 4 horizons passed${passed.length ? ` (${passed.join(", ")} sessions)` : ""}. Verdict: ${verdict}.`;
  const out = {
    registerId: ID,
    status: "scored",
    generatedAt: new Date().toISOString(),
    entrySha256: hash,
    verdict,
    headline,
    coverage: {
      sampleDates: dates.length,
      stockDates: rows.length,
      distinct: new Set(rows.map((o) => o.sym)).size,
      from: rows[0]?.day ?? null,
      to: rows[rows.length - 1]?.day ?? null,
      predictedFrom: months[firstPredIdx] ?? null,
      predictedTo: months[months.length - 1] ?? null,
      optionsFrom: [...occ.keys()].sort()[0] ?? null,
    },
    horizons: results,
    rho: ind.rho,
    clusters: ind.clusters,
    missing: [...D.MISSING_ENGINES],
    caveats: [
      "Today's listings only (companies that failed or were bought in the five years are missing), which flatters long figures.",
      "Closes only: an intraday move that closed back does not count.",
      "Earnings dates are as Nasdaq's calendar shows them on the day; a date moved at short notice is a small look-ahead.",
      "FINRA's publication time is not in the data; an 8-session lag after settlement is used.",
      "Options call share exists only from 2024-12-04; earlier rows carry 'no options record'.",
      "One market cycle (2022 to 2026).",
    ],
  };
  const header =
    "// Generated by scripts/backtest-drivers.mjs. Do not edit by hand.\n" +
    "// Register entry 2026-12-07-drivers-ensemble-history: the drivers ensemble's walk-forward calibration test.\n" +
    "// Descriptive statistics of past moves. A chance is shown as a forecast only for a horizon that passed. Not advice.\n" +
    'import type { DriversHistory } from "./drivers.ts";\n\n';
  writeFileSync(OUT, `${header}export const driversHistory: DriversHistory = ${JSON.stringify(out, null, 1)};\n`);
  log(headline);
  for (const p of results) log(p.h, p.verdict, p.why, JSON.stringify(p.quantiles.all), p.quantiles.verdict);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();

// Reused by scripts/backtest-picks-models.mjs (2026-12-07-outlook-5d-harness): the very same rows and walk.
export { CUTOFF, FIRST_SAMPLE, MIN_TRAIN_MONTHS, STEP, CACHE, FINRA_DIR, norm, loadStocks, spySeries, fundSeries, loadCalendar, loadOcc, buildObs, walk };
