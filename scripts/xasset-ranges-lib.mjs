// Shared code for the "ranges" group of 2026-12-02 tests:
//   2026-12-02-swing-size-forecast, 2026-12-02-range-calibration, 2026-12-02-options-implied-swing.
// It loads the pinned files (refusing on any sha256 mismatch), dates every row the registered way,
// builds the HAR and EWMA swing forecasts ONCE and caches them as data/cache/xasset-forecasts-<class>.json,
// and holds the statistics the three scripts share (Newey-West, circular block bootstrap, QLIKE, quantiles).
// Copied and adapted from: backtest-matched-risk.mjs (zip reader, seeded generator, block bootstrap),
// backtest-lowvar.mjs (Bartlett-kernel Newey-West), src/lib/entry.ts (regimeOf terciles).
import { inflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../", import.meta.url));
export const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
export const MANIFEST = "xasset-ranges-manifest.json";
export const CUTOFF = "2026-12-02"; // rows dated on or after this are dropped
export const EXAM_END = "2022-12-31";
export const RECENT_FROM = "2023-01-01";
export const RECENT_END = "2026-11-29"; // last complete period must end before 2026-11-30
export const FORECAST_CACHE_VERSION = 1;

// ---------------- hashes ----------------
export function sha256(file) {
  return createHash("sha256").update(readFileSync(CACHE + file)).digest("hex");
}
/** Re-verify every named file against the ranges manifest. Throws (stops) on any mismatch. */
export function verifyHashes(files) {
  const m = JSON.parse(readFileSync(CACHE + MANIFEST, "utf8")).files;
  const out = {};
  for (const f of files) {
    if (!m[f]) throw new Error(`STOP: ${f} is not pinned in ${MANIFEST}.`);
    const h = sha256(f);
    if (h !== m[f].sha256) throw new Error(`STOP: sha256 mismatch for ${f}: manifest ${m[f].sha256}, file ${h}.`);
    out[f] = h;
  }
  return out;
}

// ---------------- classes ----------------
export const CLASSES = [
  { id: "us-stock-funds", label: "US stock funds", series: ["SPY", "IWM", "VNQ"], kind: "fund" },
  { id: "foreign-stock-funds", label: "Foreign stock funds", series: ["EFA", "EEM"], kind: "fund" },
  { id: "bond-funds", label: "Bond funds", series: ["TLT", "IEF"], kind: "fund" },
  { id: "commodity-funds", label: "Commodity funds", series: ["GLD", "DBC"], kind: "fund" },
  { id: "crypto", label: "Crypto", series: ["BTC-USD", "ETH-USD"], kind: "crypto" },
  { id: "currencies", label: "Currencies", series: ["EURUSD=X", "JPY=X", "GBPUSD=X"], kind: "fx" },
  { id: "us-long", label: "US long (French)", series: ["French US"], kind: "french" },
  { id: "foreign-long", label: "Foreign long (French)", series: ["Europe", "Japan", "Asia_Pacific_ex_Japan"], kind: "french" },
];
export const HORIZONS = ["week", "month"];
export const TOUCHED_BY = {
  "us-stock-funds": "Next-month daily swing read by 2026-12-01-below-line-swing; a normal s60 crossing chance scored by 2026-12-01-check-flip-chance; SPY and IWM 5-day low/high levels read for 2023-2026 by the unregistered entry-level work.",
  "foreign-stock-funds": "Next-month daily swing read by 2026-12-01-below-line-swing; a normal s60 crossing chance scored by 2026-12-01-check-flip-chance.",
  "bond-funds": "Next-month daily swing read by 2026-12-01-below-line-swing; a normal s60 crossing chance scored by 2026-12-01-check-flip-chance; TLT 5-day low/high levels read for 2023-2026 by the unregistered entry-level work.",
  "commodity-funds": "Next-month daily swing read by 2026-12-01-below-line-swing; a normal s60 crossing chance scored by 2026-12-01-check-flip-chance; GLD 5-day low/high levels read for 2023-2026 by the unregistered entry-level work.",
  crypto: "2023-2026 read by the unregistered 5-day entry-level work.",
  currencies: "2023-2026 read by the unregistered 5-day entry-level work.",
  "us-long": "Last-month-swing volatility share scored by 2026-12-01-derisking-matched-risk.",
  "foreign-long": "Their composite, Developed ex US, was read by the volatility-share work.",
};
export function fileFor(id) {
  if (id === "French US") return "history-us-french-F-F_Research_Data_Factors_daily.zip";
  if (["Europe", "Japan", "Asia_Pacific_ex_Japan"].includes(id)) return `history-world-french-${id}_3_Factors_Daily_CSV.zip`;
  if (id.endsWith("=X")) return `history-world-yahoo-${id.replace("=X", "_X")}.json`;
  return `xasset-yahoo-${id}.json`;
}
export const SERIES_FILES = CLASSES.flatMap((c) => c.series.map(fileFor));

// ---------------- dates ----------------
const fmtCache = new Map();
export function localDate(ms, tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
    fmtCache.set(tz, f);
  }
  return f.format(new Date(ms));
}
const DAY = 86400000;
export const toMs = (d) => Date.parse(d + "T00:00:00Z");
export const fromMs = (ms) => new Date(ms).toISOString().slice(0, 10);
export const weekday = (d) => new Date(toMs(d)).getUTCDay();
export const mondayOf = (d) => fromMs(toMs(d) - ((weekday(d) + 6) % 7) * DAY);
export const addDays = (d, k) => fromMs(toMs(d) + k * DAY);
export const daysBetween = (a, b) => Math.round((toMs(b) - toMs(a)) / DAY);
export function monthEnd(ym) {
  const [y, m] = ym.split("-").map(Number);
  return fromMs(Date.UTC(y, m, 0));
}
export const periodKey = (d, h) => (h === 0 ? mondayOf(d) : d.slice(0, 7));
export const calEnd = (key, h) => (h === 0 ? addDays(key, 6) : monthEnd(key));

// ---------------- loaders ----------------
export function readZipText(file) {
  const zip = readFileSync(CACHE + file);
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error(`${file} is not a zip file.`);
  const central = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(central + 10);
  const packed = zip.readUInt32LE(central + 20);
  const local = zip.readUInt32LE(central + 42);
  const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const body = zip.subarray(dataAt, dataAt + packed);
  return (method === 8 ? inflateRawSync(body) : body).toString("latin1");
}

function loadYahoo(id, kind) {
  const file = fileFor(id);
  const res = JSON.parse(readFileSync(CACHE + file, "utf8")).chart.result[0];
  const tz = res.meta.exchangeTimezoneName;
  const q = res.indicators.quote[0];
  const adj = res.indicators.adjclose?.[0]?.adjclose;
  const dropped = { nullClose: 0, onOrAfterCutoff: 0, duplicateDate: 0 };
  let weekendRows = 0, highEqLow = 0, identicalCloses = 0;
  const dates = [], prices = [], closes = [];
  for (let k = 0; k < res.timestamp.length; k++) {
    const date = localDate(res.timestamp[k] * 1000, tz);
    if (date >= CUTOFF) { dropped.onOrAfterCutoff++; continue; }
    const close = q.close[k];
    const price = kind === "fund" ? adj?.[k] : close;
    if (close == null || price == null || !(price > 0)) { dropped.nullClose++; continue; }
    const wd = weekday(date);
    if (wd === 0 || wd === 6) weekendRows++;
    if (q.high[k] != null && q.high[k] === q.low[k]) highEqLow++;
    if (dates.length && dates[dates.length - 1] === date) {
      dropped.duplicateDate++;
      prices[prices.length - 1] = price;
      closes[closes.length - 1] = close;
      continue;
    }
    if (closes.length && closes[closes.length - 1] === close) identicalCloses++;
    dates.push(date); prices.push(price); closes.push(close);
  }
  if (kind === "fx" && weekendRows > 0) throw new Error(`STOP: ${id} has ${weekendRows} rows on a Saturday or Sunday in ${tz} time.`);
  return { tz, dates, prices, closes, lastClose: closes[closes.length - 1], dropped, weekendRows, highEqLow, identicalCloses };
}

function loadFrench(id) {
  const lines = readZipText(fileFor(id)).split(/\r?\n/);
  const head = lines.findIndex((l) => /Mkt-RF/.test(l));
  const cols = lines[head].split(",").map((c) => c.trim());
  const iM = cols.indexOf("Mkt-RF"), iR = cols.indexOf("RF");
  const dropped = { missing9999: 0, onOrAfterCutoff: 0 };
  const dates = [], simple = [];
  for (let i = head + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!/^\d{8}$/.test(cells[0])) { if (dates.length) break; else continue; }
    const m = Number(cells[iM]), r = Number(cells[iR]);
    const date = `${cells[0].slice(0, 4)}-${cells[0].slice(4, 6)}-${cells[0].slice(6)}`;
    if (date >= CUTOFF) { dropped.onOrAfterCutoff++; continue; }
    if (!Number.isFinite(m) || !Number.isFinite(r) || Math.abs(m + 99.99) < 1e-9 || Math.abs(r + 99.99) < 1e-9 || m <= -99 || r <= -99) { dropped.missing9999++; continue; }
    dates.push(date); simple.push((m + r) / 100);
  }
  return { tz: "French daily file (no clock)", dates, simple, dropped };
}

/** One series with its daily log returns. ret[k] is the return dated dates[k] (from the previous kept row). */
export function loadSeries(id, cls) {
  const kind = cls.kind;
  let dates, ret, info;
  if (kind === "french") {
    const f = loadFrench(id);
    dates = f.dates;
    ret = Float64Array.from(f.simple, (s) => Math.log(1 + s));
    info = { tz: f.tz, dropped: f.dropped, weekendRows: dates.filter((d) => weekday(d) === 6 || weekday(d) === 0).length, highEqLow: null, identicalCloses: null, lastClose: null };
  } else {
    const y = loadYahoo(id, kind);
    dates = y.dates.slice(1);
    ret = new Float64Array(y.prices.length - 1);
    for (let k = 1; k < y.prices.length; k++) ret[k - 1] = Math.log(y.prices[k] / y.prices[k - 1]);
    info = { tz: y.tz, dropped: y.dropped, weekendRows: y.weekendRows, highEqLow: y.highEqLow, identicalCloses: y.identicalCloses, lastClose: y.lastClose, lastValue: y.prices[y.prices.length - 1] };
    info.values = y.prices.slice(1); // value (with payouts for funds) after each return
    info.closes = y.closes.slice(1); // quoted price after each return
  }
  const crypto = kind === "crypto";
  const spikeAt = crypto || kind === "french" ? 0.5 : 0.25;
  const spikes = [];
  for (let k = 0; k < ret.length; k++) if (Math.abs(ret[k]) > spikeAt) spikes.push({ date: dates[k], r: round(ret[k], 5) });
  return { id, cls: cls.id, kind, crypto, file: fileFor(id), dates, ret, info, spikeAt, spikes, firstDate: dates[0], lastDate: dates[dates.length - 1] };
}

export function loadAll() {
  return CLASSES.map((c, ci) => ({ ...c, index: ci, list: c.series.map((id) => loadSeries(id, c)) }));
}

// ---------------- constants ----------------
export function consts(crypto, h) {
  return crypto ? { H: h ? 30 : 7, D: 1, W: 7, M: 30, minN: h ? 10 : 2 } : { H: h ? 21 : 5, D: 1, W: 5, M: 22, minN: h ? 10 : 2 };
}
export const examStartOf = (s) => `${Number(s.dates[749].slice(0, 4)) + 1}-01-01`;

/** Period structure (independent of the return values): groups of consecutive return indices. */
export function prepare(s) {
  const out = { examStart: examStartOf(s), h: [] };
  for (const h of [0, 1]) {
    const groups = [];
    for (let k = 0; k < s.dates.length; k++) {
      const key = periodKey(s.dates[k], h);
      const g = groups[groups.length - 1];
      if (g && g.key === key) g.end = k;
      else groups.push({ key, start: k, end: k });
    }
    const recentEnd = s.lastDate < RECENT_END ? s.lastDate : RECENT_END;
    const periods = [];
    for (let p = 1; p < groups.length; p++) {
      const g = groups[p];
      const firstDate = s.dates[g.start], lastDate = s.dates[g.end];
      let cat = null;
      if (firstDate >= out.examStart && lastDate <= EXAM_END) cat = "exam";
      else if (firstDate >= RECENT_FROM && calEnd(g.key, h) <= recentEnd) cat = "recent";
      if (!cat) continue;
      periods.push({ key: g.key, cat, t: groups[p - 1].end, prevStart: groups[p - 1].start, start: g.start, end: g.end, firstDate, lastDate });
    }
    // year-end index list for refits: L_Y = last index dated on or before 31 Dec of Y-1
    const y0 = Number(s.firstDate.slice(0, 4)), y1 = Number(s.lastDate.slice(0, 4));
    const yearEnds = [];
    let k = -1;
    for (let Y = y0 + 1; Y <= y1 + 1; Y++) {
      const lim = `${Y - 1}-12-31`;
      while (k + 1 < s.dates.length && s.dates[k + 1] <= lim) k++;
      yearEnds.push({ Y, L: k });
    }
    out.h.push({ periods, yearEnds });
  }
  return out;
}

// ---------------- forecasts ----------------
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-300) return null;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

export function prefixSq(ret) {
  const S = new Float64Array(ret.length + 1);
  for (let k = 0; k < ret.length; k++) S[k + 1] = S[k] + ret[k] * ret[k];
  return S;
}
export function prefixSum(ret) {
  const C = new Float64Array(ret.length + 1);
  for (let k = 0; k < ret.length; k++) C[k + 1] = C[k] + ret[k];
  return C;
}

/**
 * HAR (in volatility) refitted every 1 January on an expanding window, and EWMA 0.94.
 * Returns daily ISSUED per-session variance for every index (NaN where none), the refits and floor flags.
 */
export function forecastDaily(ret, dates, crypto, h, yearEnds) {
  const { H, W, M } = consts(crypto, h);
  const N = ret.length;
  const S = prefixSq(ret);
  const ms = (a, b) => (S[b + 1] - S[a]) / (b - a + 1);
  const x = (i) => [1, Math.abs(ret[i]), Math.sqrt(ms(i - W + 1, i)), Math.sqrt(ms(i - M + 1, i))];
  // accumulators
  const XtX = Array.from({ length: 4 }, () => new Float64Array(4));
  const Xty = new Float64Array(4);
  let yy = 0, nTrain = 0, nextI = M;
  const params = new Map();
  const refits = [];
  for (const { Y, L } of yearEnds) {
    if (L + 1 < 750) continue;
    for (let i = nextI; i + H <= L; i++) {
      const xi = x(i);
      const y = Math.sqrt(ms(i + 1, i + H));
      for (let a = 0; a < 4; a++) { Xty[a] += xi[a] * y; for (let b = 0; b < 4; b++) XtX[a][b] += xi[a] * xi[b]; }
      yy += y * y; nTrain++;
      nextI = i + 1;
    }
    const b = solve(XtX.map((r) => [...r]), [...Xty]);
    if (!b) continue;
    let bXy = 0, bXXb = 0;
    for (let a = 0; a < 4; a++) { bXy += b[a] * Xty[a]; for (let c = 0; c < 4; c++) bXXb += b[a] * XtX[a][c] * b[c]; }
    const s2 = Math.max(0, (yy - 2 * bXy + bXXb) / (nTrain - 4));
    params.set(Y, { b, s2 });
    refits.push({ year: Y, fittedThrough: dates[L], nTrain, b: b.map((v) => round(v, 6)), s2: round(s2, 10) });
  }
  const har = new Float64Array(N).fill(NaN);
  const floored = new Uint8Array(N);
  for (let i = M; i < N; i++) {
    const p = params.get(Number(dates[i].slice(0, 4)));
    if (!p) continue;
    const xi = x(i);
    let yhat = p.b[0] + p.b[1] * xi[1] + p.b[2] * xi[2] + p.b[3] * xi[3];
    const fl = 0.25 * xi[3];
    if (yhat < fl) { yhat = fl; floored[i] = 1; }
    har[i] = yhat * yhat + p.s2;
  }
  const ewma = new Float64Array(N).fill(NaN);
  if (N > M) {
    ewma[M] = S[M + 1] / (M + 1);
    for (let t = M + 1; t < N; t++) ewma[t] = 0.94 * ewma[t - 1] + 0.06 * ret[t] * ret[t];
  }
  return { har, ewma, floored, refits };
}

/** Yardstick per-session variances at index t. */
export function yardsticks(ret, S, t, prevStart) {
  const y1 = (S[t + 1] - S[prevStart]) / (t - prevStart + 1);
  const y2 = S[t + 1] / (t + 1);
  let y3 = NaN;
  if (t >= 59) {
    let m = 0;
    for (let k = t - 59; k <= t; k++) m += Math.expm1(ret[k]);
    m /= 60;
    let v = 0;
    for (let k = t - 59; k <= t; k++) v += (Math.expm1(ret[k]) - m) ** 2;
    y3 = v / 59;
  }
  return { y1, y2, y3 };
}

/**
 * Period records for one series, one horizon. Each record: target n rows, RV, R, and F = n x v for HAR, EWMA, Y1, Y2, Y3.
 * `fc` = { har, ewma, floored } daily arrays. Skips are counted by reason.
 */
export function records(s, prep, h, ret, fc, opts = {}) {
  const { minN } = consts(s.crypto, h);
  const S = prefixSq(ret);
  const recs = [];
  const skipped = { exam: { tooFewRows: 0, zeroRV: 0, noForecast: 0 }, recent: { tooFewRows: 0, zeroRV: 0, noForecast: 0 } };
  const spikeThr = s.spikeAt;
  for (const p of prep.h[h].periods) {
    const n = p.end - p.start + 1;
    if (n < minN) { skipped[p.cat].tooFewRows++; continue; }
    const RV = S[p.end + 1] - S[p.start];
    if (!(RV > 0)) { skipped[p.cat].zeroRV++; continue; }
    const t = p.t;
    const vh = fc.har[t], ve = fc.ewma[t];
    const yd = yardsticks(ret, S, t, p.prevStart);
    if (!(vh > 0) || !(ve > 0) || !(yd.y1 > 0) || !(yd.y2 > 0) || !(yd.y3 > 0)) { skipped[p.cat].noForecast++; continue; }
    let R = 0, spike = false;
    for (let k = p.start; k <= p.end; k++) { R += ret[k]; if (!opts.noSpikes && Math.abs(ret[k]) > spikeThr) spike = true; }
    recs.push({ key: p.key, cat: p.cat, t, n, RV, R, originDate: s.dates[t], firstDate: p.firstDate, lastDate: p.lastDate, spike, floored: fc.floored[t] === 1,
      F: { har: n * vh, ewma: n * ve, y1: n * yd.y1, y2: n * yd.y2, y3: n * yd.y3 } });
  }
  return { recs, skipped };
}

// ---------------- forecast cache ----------------
const enc = (arr) => Array.from(arr, (v) => (Number.isFinite(v) ? v : null));
const dec = (arr) => Float64Array.from(arr, (v) => (v == null ? NaN : v));

/** Build (or load) the shared forecasts for every class. Cached under data/cache/xasset-forecasts-<class>.json. */
export function getForecasts(classes, hashes, log = console.log) {
  for (const c of classes) {
    const file = `xasset-forecasts-${c.id}.json`;
    const want = Object.fromEntries(c.list.map((s) => [s.file, hashes[s.file]]));
    let cached = null;
    if (existsSync(CACHE + file)) {
      try {
        const j = JSON.parse(readFileSync(CACHE + file, "utf8"));
        if (j.version === FORECAST_CACHE_VERSION && JSON.stringify(j.inputHashes) === JSON.stringify(want)) cached = j;
      } catch { cached = null; }
    }
    if (!cached) {
      const series = c.list.map((s) => {
        const prep = prepare(s);
        return {
          id: s.id,
          horizons: [0, 1].map((h) => {
            const f = forecastDaily(s.ret, s.dates, s.crypto, h, prep.h[h].yearEnds);
            return { horizon: HORIZONS[h], har: enc(f.har), ewma: enc(f.ewma), floored: Array.from(f.floored), refits: f.refits };
          }),
        };
      });
      cached = { version: FORECAST_CACHE_VERSION, registerIds: ["2026-12-02-swing-size-forecast", "2026-12-02-range-calibration", "2026-12-02-options-implied-swing"], builtAt: new Date().toISOString(), inputHashes: want, note: "Daily ISSUED per-session variance: HAR with the parameters in force on that date (fitted through 31 Dec of the year before), EWMA 0.94. null = no forecast.", series };
      writeFileSync(CACHE + file, JSON.stringify(cached));
      log(`  built and cached ${file} (${(statSync(CACHE + file).size / 1e6).toFixed(1)} MB)`);
    } else log(`  loaded cached ${file}`);
    for (const s of c.list) {
      const cs = cached.series.find((x) => x.id === s.id);
      s.prep = prepare(s);
      s.fc = cs.horizons.map((hz) => ({ har: dec(hz.har), ewma: dec(hz.ewma), floored: Uint8Array.from(hz.floored), refits: hz.refits }));
    }
  }
}

// ---------------- statistics ----------------
export function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function nwSE(x, L) {
  const n = x.length;
  if (n < 2) return NaN;
  let m = 0;
  for (const v of x) m += v;
  m /= n;
  let v = 0;
  for (let k = 0; k < n; k++) v += (x[k] - m) ** 2;
  v /= n;
  for (let l = 1; l <= L && l < n; l++) {
    let g = 0;
    for (let k = l; k < n; k++) g += (x[k] - m) * (x[k - l] - m);
    v += 2 * (1 - l / (L + 1)) * (g / n);
  }
  return Math.sqrt(Math.max(v, 0) / n);
}
/** Circular block bootstrap SE of the mean (blocks of B consecutive periods, wrapping), `draws` resamples, fixed seed. */
export function bootSE(x, B, draws, seed) {
  const n = x.length;
  if (n < 2) return NaN;
  const P = new Float64Array(2 * n + 1);
  for (let k = 0; k < 2 * n; k++) P[k + 1] = P[k] + x[k % n];
  const rnd = mulberry32(seed);
  let s1 = 0, s2 = 0;
  for (let d = 0; d < draws; d++) {
    let tot = 0, got = 0;
    while (got < n) {
      const st = Math.floor(rnd() * n);
      const len = Math.min(B, n - got);
      tot += P[st + len] - P[st];
      got += len;
    }
    const m = tot / n;
    s1 += m; s2 += m * m;
  }
  const mean = s1 / draws;
  return Math.sqrt(Math.max(0, (s2 - draws * mean * mean) / (draws - 1)));
}
export const LAG = [6, 4];
export const BLOCK = [26, 12];
export const EXTRA_LAGS = [[3, 12, 26], [2, 8, 12]];
/** mean, both SEs, the deciding (larger) SE and t. */
export function stat(x, h, seed, draws = 2000) {
  const n = x.length;
  let mean = 0;
  for (const v of x) mean += v;
  mean = n ? mean / n : NaN;
  const nw = nwSE(x, LAG[h]);
  const boot = bootSE(x, BLOCK[h], draws, seed);
  const se = Math.max(nw, boot);
  // Reviewer fix: a series with no variation (e.g. a tail with zero misses in a half) has SE = 0 up to rounding;
  // its t is undefined (reported as null), not a huge number. Only power-gate-failed range cells are affected.
  let lo = Infinity, hi = -Infinity;
  for (const v of x) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const flat = n > 0 && hi - lo < 1e-12;
  return { mean, seNeweyWest: nw, seBootstrap: boot, se: flat ? 0 : se, t: !flat && se > 0 ? mean / se : null, count: n };
}
export const qlike = (RV, F) => RV / F - Math.log(RV / F) - 1;
export function quantile7(sorted, p) {
  const n = sorted.length;
  const hh = (n - 1) * p;
  const lo = Math.floor(hh);
  return lo + 1 < n ? sorted[lo] + (hh - lo) * (sorted[lo + 1] - sorted[lo]) : sorted[lo];
}

/** Calendar pooling: Map key -> mean over series present of fn(rec) (null values skipped). Sorted by key. */
export function pool(recLists, fn) {
  const m = new Map();
  for (const recs of recLists) for (const r of recs) {
    const v = fn(r);
    if (v == null || !Number.isFinite(v)) continue;
    const e = m.get(r.key);
    if (e) { e.s += v; e.c++; } else m.set(r.key, { s: v, c: 1 });
  }
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([key, e]) => ({ key, v: e.s / e.c, c: e.c }));
}
/** Halves: first floor(N/2) calendar periods, then the rest. Returns the split key (first key of half two). */
export function splitKeys(keys) {
  const sorted = [...new Set(keys)].sort();
  const cut = Math.floor(sorted.length / 2);
  return { first: sorted.slice(0, cut), second: sorted.slice(cut), splitKey: sorted[cut] ?? null };
}

// ---------------- simulations ----------------
export function normal(rnd) {
  let u = 0;
  while (u === 0) u = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}
/** GARCH(1,1) with unit-variance t(5) shocks, omega set for a 1% daily SD. */
export function garchPath(N, alpha, beta, rnd) {
  const target = 1e-4;
  const omega = target * (1 - alpha - beta);
  const out = new Float64Array(N);
  let hv = target;
  const scale = Math.sqrt(3 / 5);
  for (let k = 0; k < N; k++) {
    const z = normal(rnd);
    let chi = 0;
    for (let j = 0; j < 5; j++) { const g = normal(rnd); chi += g * g; }
    const e = (z / Math.sqrt(chi / 5)) * scale;
    const r = Math.sqrt(hv) * e;
    out[k] = r;
    hv = omega + alpha * r * r + beta * hv;
  }
  return out;
}

// ---------------- misc ----------------
export function round(v, d = 4) {
  if (v == null || !Number.isFinite(v)) return null;
  if (v === 0) return 0;
  const p = Math.pow(10, d);
  return Math.round(v * p) / p;
}
export function sig(v, d = 5) {
  if (v == null || !Number.isFinite(v)) return null;
  return Number(v.toPrecision(d));
}
/** Round every number in a tree to `d` significant digits. */
export function roundTree(x, d = 5) {
  if (typeof x === "number") return sig(x, d);
  if (Array.isArray(x)) return x.map((v) => roundTree(v, d));
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, roundTree(v, d)]));
  return x;
}
export function erfc(x) {
  // Numerical Recipes erfc, fractional error < 1.2e-7
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}
export const chi1p = (lr) => (lr > 0 ? erfc(Math.sqrt(lr / 2)) : 1);

// ---------------- TypeScript writer ----------------
function inferT(v) {
  if (v === null) return { k: "null" };
  if (Array.isArray(v)) return { k: "arr", el: v.reduce((a, b) => mergeT(a, inferT(b)), null) };
  if (typeof v === "object") return { k: "obj", f: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, { t: inferT(x), opt: false }])) };
  return { k: typeof v };
}
function mergeT(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a.k === "union" || b.k === "union" || a.k !== b.k) {
    const parts = [...(a.k === "union" ? a.p : [a]), ...(b.k === "union" ? b.p : [b])];
    const out = [];
    for (const p of parts) {
      const i = out.findIndex((q) => q.k === p.k);
      if (i >= 0) out[i] = mergeT(out[i], p); else out.push(p);
    }
    return out.length === 1 ? out[0] : { k: "union", p: out };
  }
  if (a.k === "arr") return { k: "arr", el: mergeT(a.el, b.el) };
  if (a.k === "obj") {
    const f = {};
    for (const key of new Set([...Object.keys(a.f), ...Object.keys(b.f)])) {
      const x = a.f[key], y = b.f[key];
      if (x && y) f[key] = { t: mergeT(x.t, y.t), opt: x.opt || y.opt };
      else f[key] = { t: (x || y).t, opt: true };
    }
    return { k: "obj", f };
  }
  return a;
}
function emitT(t, ind = "") {
  if (!t) return "never";
  switch (t.k) {
    case "null": return "number | null";
    case "number": case "string": case "boolean": return t.k;
    case "arr": {
      const e = emitT(t.el, ind);
      return /[|{]/.test(e) && !e.startsWith("{") ? `(${e})[]` : `${e}[]`;
    }
    case "union": {
      const names = t.p.map((p) => (p.k === "null" ? "null" : emitT(p, ind)));
      return [...new Set(names)].join(" | ");
    }
    case "obj": {
      const inner = ind + "  ";
      const lines = Object.entries(t.f).map(([k, x]) => `${inner}${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}${x.opt ? "?" : ""}: ${emitT(x.t, inner)};`);
      return `{\n${lines.join("\n")}\n${ind}}`;
    }
  }
  return "unknown";
}
export function writeTs(path, scriptName, typeName, constName, data, doc) {
  const type = emitT(inferT(data));
  const body = `// Generated by \`node scripts/${scriptName}\`. Do not edit by hand.\n${doc ? `/** ${doc} */\n` : ""}export type ${typeName} = ${type};\n\nexport const ${constName}: ${typeName} = ${JSON.stringify(data)};\n`;
  writeFileSync(path, body);
  return Buffer.byteLength(body);
}
/** Read the data object back out of a generated results file. */
export function readTsData(path) {
  if (!existsSync(path)) return null;
  const text = readFileSync(path, "utf8");
  const i = text.lastIndexOf(" = {");
  return JSON.parse(text.slice(i + 3).trim().replace(/;\s*$/, ""));
}
