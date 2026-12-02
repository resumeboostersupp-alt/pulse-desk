// Shared code for the "levels" group of 2026-12-02 tests:
//   2026-12-02-levels-fill-odds   (do price levels' stated fill odds hold)
//   2026-12-02-levels-wait-or-now (does resting an order beat buying or selling now)
// Both tests use the same files, rows, exclusions, swing forecasts, yearly curves, levels and halves, so all of
// that lives here and is built the same way by both scripts.
// Copied (not imported) from working code, as the build brief asks:
//   scripts/xasset-ranges-lib.mjs: localDate, mulberry32, nwSE, bootSE, quantile7, forecastDaily (HAR + EWMA),
//     prepare's year-end list, writeTs / readTsData, round / sig / roundTree;
//   scripts/backtest-range-calibration.mjs: the Fenwick-tree calm / middling / wild ranks;
//   src/lib/entry.ts: volBy("range") and the grid lookups (used only for the labelled REFERENCE figures).
// Files are loaded from the explicit list below ONLY. Nothing here globs levels-yahoo-*.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../", import.meta.url));
export const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
export const FILL_ID = "2026-12-02-levels-fill-odds";
export const WAIT_ID = "2026-12-02-levels-wait-or-now";
export const CUTOFF = "2026-12-02";
export const PROBS = [0.1, 0.25, 0.5, 0.75, 0.9];
export const DECIDING = [1, 2, 3]; // indexes of 0.25, 0.50, 0.75 in PROBS
export const SIDES = ["buy", "sell"];
export const TERCILES = ["calm", "middling", "wild"];
export const DAY = 86400000;

// ---------------- classes and series ----------------
export const STOCKS = "AIG AXP BA C CAT DD DIS GE HD HON HPQ IBM INTC JNJ JPM KO MCD MMM MO MRK MSFT PFE PG RTX T VZ WMT XOM".split(" ");
export const CLASSES = [
  { id: "single-stocks", label: "Single stocks", kind: "stock", model: "ewma", cache: null, series: STOCKS,
    swingLabel: "swing forecast not separately tested for single stocks or the index", swingModel: "EWMA 0.94 on daily total-return closes (nothing fitted)" },
  { id: "us-stock-funds", label: "US stock funds", kind: "fund", model: "ewma", cache: "us-stock-funds", series: ["SPY", "IWM", "VNQ"],
    swingLabel: null, swingModel: "EWMA 0.94 (passed 2026-12-02-swing-size-forecast for US stock funds)" },
  { id: "foreign-stock-funds", label: "Foreign stock funds", kind: "fund", model: "ewma", cache: "foreign-stock-funds", series: ["EFA", "EEM"],
    swingLabel: "size forecast too few to tell", swingModel: "EWMA 0.94" },
  { id: "bond-funds", label: "Bond funds", kind: "fund", model: "har", cache: "bond-funds", series: ["TLT", "IEF"],
    swingLabel: null, swingModel: "HAR, week horizon, refitted each 1 January on an expanding window" },
  { id: "commodity-funds", label: "Commodity funds", kind: "fund", model: "har", cache: "commodity-funds", series: ["GLD", "DBC"],
    swingLabel: null, swingModel: "HAR, week horizon, refitted each 1 January on an expanding window" },
  { id: "currencies", label: "Currencies", kind: "fx", model: "har", cache: "currencies", series: ["EURUSD=X", "JPY=X", "GBPUSD=X"],
    swingLabel: "size forecast too few to tell; weekly ranges calibrated", swingModel: "HAR, week horizon, refitted each 1 January on an expanding window" },
  { id: "us-index-long", label: "US index, long (^GSPC)", kind: "index", model: "ewma", cache: null, series: ["^GSPC"],
    swingLabel: "swing forecast not separately tested for single stocks or the index", swingModel: "EWMA 0.94 on daily closes (nothing fitted)" },
];
export const LONG_RUN_SWING = [0.018, 0.012, 0.014, 0.008, 0.013, 0.006, 0.011];
export const SHOCK_RHO = [0.4, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7];
const END_2016 = new Set(["AXP", "BA", "CAT", "DIS", "HD", "HON", "JNJ", "JPM", "KO", "MCD", "MRK", "MSFT", "PG", "WMT", "XOM", "SPY", "IWM", "TLT", "GLD", "EURUSD=X", "JPY=X", "GBPUSD=X", "^GSPC"]);
export const endDateOf = (sym) => (END_2016.has(sym) ? "2016-11-25" : "2026-10-30");
export const LATER_STOCKS = ["AIG", "C", "DD", "GE", "HPQ", "IBM", "INTC", "MMM", "MO", "PFE", "T", "RTX", "VZ"];
export function fileOf(sym, cls) {
  if (cls.kind === "stock") return `levels-yahoo-${sym}.json`;
  if (cls.kind === "fund") return `xasset-yahoo-${sym}.json`;
  if (cls.kind === "fx") return `history-world-yahoo-${sym.replace("=X", "_X")}.json`;
  return "history-us-yahoo-GSPC.json";
}
export const ALL_FILES = CLASSES.flatMap((c) => c.series.map((s) => fileOf(s, c)));

// ---------------- hashes (pinned in the register entry itself) ----------------
export function sha256(file) {
  return createHash("sha256").update(readFileSync(CACHE + file)).digest("hex");
}
export function readEntry(id) {
  const reg = JSON.parse(readFileSync(ROOT + "research/register.json", "utf8"));
  const e = reg.entries.find((x) => x.id === id);
  if (!e) throw new Error(`STOP: register entry ${id} not found.`);
  return e;
}
/** The pins, parsed from the levels-fill-odds entry's data text. Every file must match exactly one hash. */
export function pinsFromEntry() {
  const data = readEntry(FILL_ID).data;
  const pins = {};
  const one = (re, file) => {
    const all = [...data.matchAll(re)];
    if (all.length !== 1) throw new Error(`STOP: expected one sha256 pin for ${file} in the register entry, found ${all.length}.`);
    pins[file] = all[0][1];
  };
  const stockPart = data.slice(data.indexOf("sha256: AIG"), data.indexOf("FUNDS:"));
  const fundPart = data.slice(data.indexOf("FUNDS:"), data.indexOf("CURRENCIES:"));
  for (const c of CLASSES) for (const s of c.series) {
    const f = fileOf(s, c);
    if (c.kind === "stock") {
      const all = [...stockPart.matchAll(new RegExp(`(?:^|[\\s;:])${s} ([0-9a-f]{64})`, "g"))];
      if (all.length !== 1) throw new Error(`STOP: expected one pin for ${s}, found ${all.length}.`);
      pins[f] = all[0][1];
    } else if (c.kind === "fund") {
      const all = [...fundPart.matchAll(new RegExp(`(?:^|[\\s;:])${s} ([0-9a-f]{64})`, "g"))];
      if (all.length !== 1) throw new Error(`STOP: expected one pin for ${s}, found ${all.length}.`);
      pins[f] = all[0][1];
    } else if (c.kind === "fx") one(new RegExp(`${f.replace(/\./g, "\\.")} ([0-9a-f]{64})`, "g"), f);
    else one(/history-us-yahoo-GSPC\.json \(\^GSPC\) ([0-9a-f]{64})/g, f);
  }
  return pins;
}
/** Re-verify every file against its pin before any row is read. Throws (stops) on a mismatch. */
export function verifyAll(log = console.log) {
  const pins = pinsFromEntry();
  const out = [];
  for (const f of ALL_FILES) {
    if (!existsSync(CACHE + f)) throw new Error(`STOP: ${f} is missing from data/cache.`);
    const h = sha256(f);
    if (h !== pins[f]) throw new Error(`STOP: sha256 mismatch for ${f}: register ${pins[f]}, file ${h}.`);
    out.push({ file: f, sha256: h });
  }
  // cross-checks against the other manifests (reported, not deciding)
  const cross = {};
  for (const man of ["levels-manifest.json", "xasset-ranges-manifest.json", "levels-fill-manifest.json"]) {
    if (!existsSync(CACHE + man)) { cross[man] = "absent"; continue; }
    const m = JSON.parse(readFileSync(CACHE + man, "utf8")).files || {};
    let agree = 0, differ = 0;
    for (const f of ALL_FILES) {
      const v = m[f];
      if (!v) continue;
      const h = typeof v === "string" ? v : v.sha256;
      if (h === pins[f]) agree++; else differ++;
    }
    if (differ) throw new Error(`STOP: ${man} pins ${differ} of these files with a different sha256.`);
    cross[man] = `${agree} of the ${ALL_FILES.length} files also pinned there, all equal`;
  }
  log(`  verified ${out.length} sha256 pins from the register entry (${Object.entries(cross).map(([k, v]) => `${k}: ${v}`).join("; ")})`);
  return { hashes: out, cross };
}
/** The class forecast caches, re-verified by their inputHashes. Never rebuilt or written here. */
export function loadForecastCache(cls, pins) {
  const file = `xasset-forecasts-${cls.cache}.json`;
  const j = JSON.parse(readFileSync(CACHE + file, "utf8"));
  for (const s of cls.series) {
    const f = fileOf(s, cls);
    if (j.inputHashes[f] !== pins[f]) throw new Error(`STOP: ${file} was built from a different ${f} (${j.inputHashes[f]}).`);
  }
  return { file, j };
}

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
export const dayNum = (d) => Math.round(Date.parse(d + "T00:00:00Z") / DAY);
export const fromDay = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const weekOf = (day) => Math.floor((day + 3) / 7); // Monday-based ISO week number since 1969-12-29
export const mondayOfWeek = (w) => fromDay(w * 7 - 3);
export const yearOfDay = (day) => new Date(day * DAY).getUTCFullYear();
const weekdayOf = (d) => new Date(Date.parse(d + "T00:00:00Z")).getUTCDay();

// ---------------- statistics (copied) ----------------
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
  for (let k = 0; k < n; k++) m += x[k];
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
/** Deciding SE for both tests: the largest of Newey-West lag 6, Newey-West lag 52 and a 52-week circular block bootstrap. */
export function stat3(x, seed, draws = 2000) {
  const n = x.length;
  let mean = 0;
  for (let k = 0; k < n; k++) mean += x[k];
  mean = n ? mean / n : NaN;
  const nw6 = nwSE(x, 6), nw52 = nwSE(x, 52), boot = bootSE(x, 52, draws, seed);
  const se = Math.max(nw6, nw52, boot);
  let lo = Infinity, hi = -Infinity;
  for (let k = 0; k < n; k++) { if (x[k] < lo) lo = x[k]; if (x[k] > hi) hi = x[k]; }
  const flat = n > 0 && hi - lo < 1e-12;
  return { mean, nw6, nw52, boot, se: flat ? 0 : se, t: !flat && se > 0 ? mean / se : null, weeks: n };
}
export function quantile7(sorted, p) {
  const n = sorted.length;
  const hh = (n - 1) * p;
  const lo = Math.floor(hh);
  return lo + 1 < n ? sorted[lo] + (hh - lo) * (sorted[lo + 1] - sorted[lo]) : sorted[lo];
}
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
export function roundTree(x, d = 5) {
  if (typeof x === "number") return Number.isInteger(x) ? x : sig(x, d); // counts and years stay exact
  if (Array.isArray(x)) return x.map((v) => roundTree(v, d));
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, roundTree(v, d)]));
  return x;
}

// ---------------- HAR and EWMA (copied from xasset-ranges-lib.mjs forecastDaily, week horizon) ----------------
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
function prefixSq(ret) {
  const S = new Float64Array(ret.length + 1);
  for (let k = 0; k < ret.length; k++) S[k + 1] = S[k] + ret[k] * ret[k];
  return S;
}
/** Year-end index list for refits on a return array dated `rdates` (dayNums): L_Y = last index on or before 31 Dec Y-1. */
export function yearEndsOf(rdays) {
  const y0 = yearOfDay(rdays[0]), y1 = yearOfDay(rdays[rdays.length - 1]);
  const out = [];
  let k = -1;
  for (let Y = y0 + 1; Y <= y1 + 1; Y++) {
    const lim = dayNum(`${Y - 1}-12-31`);
    while (k + 1 < rdays.length && rdays[k + 1] <= lim) k++;
    out.push({ Y, L: k });
  }
  return out;
}
/** Issued per-session variance on a return array: HAR (week horizon, H=5, W=5, M=22) and EWMA 0.94. */
export function forecastDaily(ret, rdays, yearEnds, wantHar = true) {
  const H = 5, W = 5, M = 22;
  const N = ret.length;
  const S = prefixSq(ret);
  const ewma = new Float64Array(N).fill(NaN);
  if (N > M) {
    ewma[M] = S[M + 1] / (M + 1);
    for (let t = M + 1; t < N; t++) ewma[t] = 0.94 * ewma[t - 1] + 0.06 * ret[t] * ret[t];
  }
  if (!wantHar) return { ewma, har: null };
  const ms = (a, b) => (S[b + 1] - S[a]) / (b - a + 1);
  const x = (i) => [1, Math.abs(ret[i]), Math.sqrt(ms(i - W + 1, i)), Math.sqrt(ms(i - M + 1, i))];
  const XtX = Array.from({ length: 4 }, () => new Float64Array(4));
  const Xty = new Float64Array(4);
  let yy = 0, nTrain = 0, nextI = M;
  const params = new Map();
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
  }
  const har = new Float64Array(N).fill(NaN);
  for (let i = M; i < N; i++) {
    const p = params.get(yearOfDay(rdays[i]));
    if (!p) continue;
    const xi = x(i);
    let yhat = p.b[0] + p.b[1] * xi[1] + p.b[2] * xi[2] + p.b[3] * xi[3];
    const fl = 0.25 * xi[3];
    if (yhat < fl) yhat = fl;
    har[i] = yhat * yhat + p.s2;
  }
  return { ewma, har };
}

/** Calm (0) / middling (1) / wild (2) per row: trailing mean r^2 over the last 22 returns, ranked against all earlier
 *  trailing values of the same series (at least 250, else -1). Copied from backtest-range-calibration.mjs regimes(). */
export function regimesOf(ret /* row-based, ret[0] unused */) {
  const N = ret.length, M = 22;
  const S = new Float64Array(N + 1);
  for (let k = 1; k < N; k++) S[k + 1] = S[k] + ret[k] * ret[k];
  const tm = new Float64Array(N).fill(NaN);
  for (let t = M; t < N; t++) tm[t] = (S[t + 1] - S[t - M + 1]) / M;
  const idx = [];
  for (let t = M; t < N; t++) idx.push(t);
  const sorted = [...idx].sort((a, b) => tm[a] - tm[b]);
  const rank = new Int32Array(N);
  sorted.forEach((t, k) => (rank[t] = k + 1));
  const bit = new Int32Array(idx.length + 2);
  const add = (i) => { for (; i < bit.length; i += i & -i) bit[i]++; };
  const sum = (i) => { let r = 0; for (; i > 0; i -= i & -i) r += bit[i]; return r; };
  const out = new Int8Array(N).fill(-1);
  let count = 0;
  for (const t of idx) {
    if (count >= 250) {
      let lo = 0, hi = sorted.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (tm[sorted[mid]] < tm[t]) lo = mid + 1; else hi = mid; }
      const below = sum(lo) / count;
      out[t] = below < 1 / 3 ? 0 : below < 2 / 3 ? 1 : 2;
    }
    add(rank[t]);
    count++;
  }
  return out;
}

// ---------------- loading the real series ----------------
function loadSeries(sym, cls, ci, cacheJ) {
  const file = fileOf(sym, cls);
  const res = JSON.parse(readFileSync(CACHE + file, "utf8")).chart.result[0];
  const tz = res.meta.exchangeTimezoneName;
  const wantTz = cls.kind === "fx" ? "Europe/London" : "America/New_York";
  if (tz !== wantTz) throw new Error(`STOP: ${sym} is dated in ${tz}, expected ${wantTz}.`);
  const end = endDateOf(sym);
  const q = res.indicators.quote[0];
  const adjA = res.indicators.adjclose?.[0]?.adjclose;
  const drop = { onOrAfterCutoff: 0, afterEndDate: 0, nullClose: 0, duplicateDate: 0 };
  const R = [];
  for (let k = 0; k < res.timestamp.length; k++) {
    const date = localDate(res.timestamp[k] * 1000, tz);
    if (date >= CUTOFF) { drop.onOrAfterCutoff++; continue; }
    if (date > end) { drop.afterEndDate++; continue; } // never read past the series' end date
    const close = q.close[k];
    if (close == null) { drop.nullClose++; continue; }
    const row = { date, open: q.open[k], high: q.high[k], low: q.low[k], close, adj: cls.kind === "stock" || cls.kind === "fund" ? adjA?.[k] : close };
    if (row.adj == null) throw new Error(`STOP: ${sym} ${date} has a close but no adjusted close.`);
    if (R.length && R[R.length - 1].date === date) { drop.duplicateDate++; R[R.length - 1] = row; continue; }
    R.push(row);
  }
  const n = R.length;
  let weekendRows = 0;
  for (const r of R) { const wd = weekdayOf(r.date); if (wd === 0 || wd === 6) weekendRows++; }
  if (cls.kind === "fx" && weekendRows) throw new Error(`STOP: ${sym} has ${weekendRows} rows on a Saturday or Sunday in ${tz} time.`);
  const s = {
    id: sym, cls: cls.id, ci, kind: cls.kind, file, tz, end, n, drop, weekendRows,
    dates: R.map((r) => r.date), day: Int32Array.from(R, (r) => dayNum(r.date)),
    rawOpen: Float64Array.from(R, (r) => (r.open == null ? NaN : r.open)),
    rawHigh: Float64Array.from(R, (r) => (r.high == null ? NaN : r.high)),
    rawLow: Float64Array.from(R, (r) => (r.low == null ? NaN : r.low)),
    close: Float64Array.from(R, (r) => r.close), adj: Float64Array.from(R, (r) => r.adj),
  };
  s.k = new Float64Array(n);
  for (let i = 0; i < n; i++) s.k[i] = cls.kind === "fx" ? 1 : s.adj[i] / s.close[i];
  // bad prints (1), then the low/high fix (2). FX and ^GSPC opens are not used (unreliable / stale), so the fix there uses the close only.
  s.bad = new Uint8Array(n); s.low = new Float64Array(n); s.high = new Float64Array(n); s.inv = new Uint8Array(n);
  let badRows = 0, invRows = 0;
  const useOpen = cls.kind === "stock" || cls.kind === "fund";
  for (let i = 0; i < n; i++) {
    const lo = s.rawLow[i], hi = s.rawHigh[i], c = s.close[i], o = s.rawOpen[i];
    if (!(lo > 0) || !(hi > 0) || lo < 0.5 * c || hi > 2 * c) { s.bad[i] = 1; badRows++; }
    let L = Number.isFinite(lo) ? Math.min(lo, c) : c, H = Number.isFinite(hi) ? Math.max(hi, c) : c;
    if (useOpen && Number.isFinite(o)) { L = Math.min(L, o); H = Math.max(H, o); }
    s.low[i] = L; s.high[i] = H;
    if (cls.kind === "fx" && (!Number.isFinite(o) || !Number.isFinite(lo) || !Number.isFinite(hi) || hi === lo)) { s.inv[i] = 1; invRows++; }
    if (cls.kind === "index" && hi === lo) { s.inv[i] = 1; invRows++; }
  }
  s.badRows = badRows; s.invRows = invRows;
  // events
  s.divAmt = new Float64Array(n); s.event = new Uint8Array(n);
  s.events = { splits: [], bigDividends: [], dividends: 0, dividendsOffRowDate: 0 };
  const rowOnOrAfter = (d) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (s.dates[m] < d) lo = m + 1; else hi = m; } return lo < n ? lo : -1; };
  for (const sp of Object.values(res.events?.splits || {})) {
    const d = localDate(sp.date * 1000, tz);
    if (d > end || d >= CUTOFF) continue;
    const i = rowOnOrAfter(d);
    if (i < 0) continue;
    s.event[i] = 1; s.events.splits.push(`${s.dates[i]} ${sp.splitRatio ?? `${sp.numerator}:${sp.denominator}`}`);
  }
  for (const dv of Object.values(res.events?.dividends || {})) {
    const d = localDate(dv.date * 1000, tz);
    if (d > end || d >= CUTOFF) continue;
    const i = rowOnOrAfter(d);
    if (i < 0) continue;
    if (s.dates[i] !== d) s.events.dividendsOffRowDate++;
    s.divAmt[i] += dv.amount; s.events.dividends++;
    if (i > 0 && dv.amount > 0.1 * s.close[i - 1]) { s.event[i] = 1; s.events.bigDividends.push(`${s.dates[i]} ${round(dv.amount, 4)} (${round((100 * dv.amount) / s.close[i - 1], 1)}% of the previous close)`); }
  }
  // returns (row-based; ret[0] = NaN)
  s.ret = new Float64Array(n); s.ret[0] = NaN;
  for (let i = 1; i < n; i++) s.ret[i] = Math.log(s.adj[i] / s.adj[i - 1]);
  // swing: issued per-session variance v[i] at the close of row i
  s.v = new Float64Array(n).fill(NaN);
  if (cls.cache) {
    const cs = cacheJ.series.find((x) => x.id === sym);
    if (!cs) throw new Error(`STOP: ${sym} missing from the forecast cache.`);
    const hz = cs.horizons[0];
    if (hz.horizon !== "week") throw new Error("STOP: forecast cache horizon order changed.");
    const arr = hz[cls.model];
    if (arr.length < n - 1) throw new Error(`STOP: forecast cache for ${sym} is shorter than the kept rows.`);
    for (let i = 1; i < n; i++) s.v[i] = arr[i - 1] == null ? NaN : arr[i - 1];
  } else {
    const rret = s.ret.subarray(1), rdays = s.day.subarray(1);
    const f = forecastDaily(rret, rdays, null, false);
    for (let i = 1; i < n; i++) s.v[i] = f.ewma[i - 1];
  }
  s.regime = regimesOf(s.ret);
  // pool start and exam start
  if (cls.kind === "stock") {
    const ps = sym === "DD" ? "2017-09-01" : "2004-04-09";
    s.poolStartDate = ps;
    s.poolStartIdx = s.dates.findIndex((d) => d >= ps);
    s.examStartDate = ps;
  } else {
    s.poolStartIdx = s.v.findIndex((x) => x > 0);
    s.poolStartDate = s.dates[s.poolStartIdx];
    s.examStartDate = cls.kind === "index" ? "1983-01-03" : `${Number(s.dates[750].slice(0, 4)) + 1}-01-01`;
  }
  s.examStartDay = dayNum(s.examStartDate);
  return s;
}

export function loadReal(log = console.log, onlyCi = null) {
  const ver = verifyAll(log);
  const pins = Object.fromEntries(ver.hashes.map((h) => [h.file, h.sha256]));
  const caches = [];
  const classes = CLASSES.map((c, ci) => {
    if (onlyCi !== null && ci !== onlyCi) return { ...c, index: ci, list: [], dropped: [], skipped: true };
    let cacheJ = null;
    if (c.cache) { const fc = loadForecastCache(c, pins); cacheJ = fc.j; caches.push({ file: fc.file, inputHashesMatch: true }); }
    const list = c.series.map((sym) => loadSeries(sym, c, ci, cacheJ));
    return { ...c, index: ci, list, dropped: [] };
  });
  return { classes, hashes: ver.hashes, cross: ver.cross, caches };
}

// ---------------- frames: one record per daily origin ----------------
/**
 * Records for every origin t with t >= pool start and five later kept rows (t+1..t+L).
 * Window flags: ev (split or >10% dividend on rows t..t+L), bad (bad print on t+1..t+L), inv (FX null/flat rows, index flat rows).
 * attachReach() later adds the window's log reach: lb = ln(min_j(low_j + D(j)) / close_t), lbN (no dividend lowering), hs = ln(max_j high_j / close_t).
 * mode: "five" (t+1..t+5) or "calweek" (origin = last row of its ISO week, window = the rows of the next ISO week).
 */
export function buildFrame(list, mode = "five", synthetic = false) {
  const recs = { si: [], t: [], L: [], day: [], week: [], endDay: [], ev: [], bad: [], inv: [], elig: [] };
  for (let si = 0; si < list.length; si++) {
    const s = list[si];
    const n = s.n;
    for (let t = Math.max(1, s.poolStartIdx); t < n - 1; t++) {
      let L;
      if (mode === "five") { if (t + 5 > n - 1) break; L = 5; }
      else {
        const w = weekOf(s.day[t]);
        if (weekOf(s.day[t + 1]) !== w + 1) continue; // t must be the last row of its ISO week and the next row in the next ISO week
        L = 0;
        while (t + L + 1 < n && weekOf(s.day[t + L + 1]) === w + 1) L++;
        if (t + L + 1 >= n) continue; // the next week might continue past the data
      }
      let ev = 0, bad = 0, inv = 0;
      if (!synthetic) {
        for (let j = 0; j <= L; j++) {
          if (s.event[t + j]) ev = 1;
          if (j > 0 && s.bad[t + j]) bad = 1;
          if (j > 0 && s.inv[t + j]) inv = 1;
        }
      }
      recs.si.push(si); recs.t.push(t); recs.L.push(L); recs.day.push(s.day[t]); recs.week.push(weekOf(s.day[t]));
      recs.endDay.push(s.day[t + L]); recs.ev.push(ev); recs.bad.push(bad); recs.inv.push(inv); recs.elig.push(s.day[t] >= s.examStartDay ? 1 : 0);
    }
  }
  const N = recs.si.length;
  const F = {
    list, mode, N,
    si: Int32Array.from(recs.si), t: Int32Array.from(recs.t), L: Int8Array.from(recs.L), day: Int32Array.from(recs.day), week: Int32Array.from(recs.week),
    endDay: Int32Array.from(recs.endDay), ev: Uint8Array.from(recs.ev), bad: Uint8Array.from(recs.bad), inv: Uint8Array.from(recs.inv), elig: Uint8Array.from(recs.elig),
  };
  F.year = new Int16Array(N);
  for (let r = 0; r < N; r++) F.year[r] = yearOfDay(F.day[r]);
  const ord = Array.from({ length: N }, (_, r) => r).sort((a, b) => F.endDay[a] - F.endDay[b] || a - b);
  F.order = Int32Array.from(ord);
  let w0 = Infinity, w1 = -Infinity;
  for (let r = 0; r < N; r++) { if (F.week[r] < w0) w0 = F.week[r]; if (F.week[r] > w1) w1 = F.week[r]; }
  F.week0 = w0; F.nW = w1 - w0 + 1;
  let y0 = Infinity, y1 = -Infinity;
  for (let r = 0; r < N; r++) { if (F.year[r] < y0) y0 = F.year[r]; if (F.year[r] > y1) y1 = F.year[r]; }
  F.y0 = y0; F.y1 = y1;
  F.windowOk = new Uint8Array(N);
  F.allOk = new Uint8Array(N);
  for (let r = 0; r < N; r++) { F.windowOk[r] = !F.ev[r] && !F.bad[r] && !F.inv[r] ? 1 : 0; F.allOk[r] = !F.bad[r] && !F.inv[r] ? 1 : 0; }
  return F;
}
/** Reads the window lows and highs (the exam step): lb, lbN, hs per record. Kept out of buildFrame so the shape step reads none. */
export function attachReach(F) {
  const { N } = F;
  F.lb = new Float64Array(N); F.lbN = new Float64Array(N); F.hs = new Float64Array(N);
  for (let r = 0; r < N; r++) {
    const s = F.list[F.si[r]], t = F.t[r], L = F.L[r];
    let D = 0, mLD = Infinity, mL = Infinity, mH = -Infinity;
    for (let j = 1; j <= L; j++) {
      D += s.divAmt[t + j];
      const lo = s.low[t + j], hi = s.high[t + j];
      if (lo + D < mLD) mLD = lo + D;
      if (lo < mL) mL = lo;
      if (hi > mH) mH = hi;
    }
    const c = s.close[t];
    F.lb[r] = Math.log(mLD / c); F.lbN[r] = Math.log(mL / c); F.hs[r] = Math.log(mH / c);
  }
}
/** Per-record swing s = sqrt(5 v) from a per-series row array getter. NaN where no forecast. */
export function swingOf(F, vOf /* (series, t) => variance */) {
  const s = new Float64Array(F.N);
  for (let r = 0; r < F.N; r++) {
    const v = vOf(F.list[F.si[r]], F.t[r]);
    s[r] = v > 0 ? Math.sqrt(5 * v) : NaN;
  }
  return s;
}
export const vBase = (s, t) => s.v[t];
export const vStale = (s, t) => (t - 756 >= 0 ? s.v[t - 756] : NaN);
export const vPrevWeek = (s, t) => (t - 5 >= 0 ? s.v[t - 5] : NaN);
/** Fixed-swing (P2): mean r^2 of all returns through t. Cached per series. */
export function vExpanding(s, t) {
  if (!s._vexp) {
    const a = new Float64Array(s.n).fill(NaN);
    let sum = 0;
    for (let i = 1; i < s.n; i++) { sum += s.ret[i] * s.ret[i]; a[i] = sum / i; }
    s._vexp = a;
  }
  return s._vexp[t];
}

/**
 * Shape step for one class, from counts only (no low, high or fill is used): the currency drop rule (more than 10% of a
 * currency's exam windows excluded), the frame, the base swing, and the first year with a curve (at least 1,000 values).
 */
export function prepareClass(c) {
  let F = buildFrame(c.list);
  let sBase = swingOf(F, vBase);
  c.fxShares = [];
  if (c.kind === "fx") {
    const keep = [];
    c.list.forEach((s, si) => {
      let cand = 0, excl = 0;
      for (let r = 0; r < F.N; r++) if (F.si[r] === si && F.elig[r] && sBase[r] > 0) { cand++; if (!F.windowOk[r]) excl++; }
      const share = cand ? excl / cand : 0;
      c.fxShares.push({ series: s.id, examWindows: cand, excluded: excl, share });
      if (share > 0.1) c.dropped.push({ series: s.id, reason: `${(100 * share).toFixed(1)}% of its exam windows excluded (over 10%)` });
      else keep.push(s);
    });
    if (keep.length !== c.list.length) { c.list = keep; F = buildFrame(c.list); sBase = swingOf(F, vBase); }
  }
  const counts = buildCurves(F, null, null, sBase, F.windowOk, true);
  const first = counts.find((x) => x.count >= 1000);
  c.firstScoredYear = first ? first.Y : null;
  c.curveCounts = counts;
  const regRec = new Int8Array(F.N);
  for (let r = 0; r < F.N; r++) regRec[r] = F.list[F.si[r]].regime[F.t[r]];
  return { F, sBase, regRec };
}

// ---------------- the yearly curve ----------------
function mergeSorted(a, b) {
  const out = new Float64Array(a.length + b.length);
  let i = 0, j = 0, k = 0;
  while (i < a.length && j < b.length) out[k++] = a[i] <= b[j] ? a[i++] : b[j++];
  while (i < a.length) out[k++] = a[i++];
  while (j < b.length) out[k++] = b[j++];
  return out;
}
/**
 * Each 1 January Y: pool m of every series in the class from windows whose last row is on or before 31 Dec Y-1.
 * ok[r] says which records may enter (event / bad windows and origins without a swing are left out).
 * Returns curves[Y - F.y0] = { Y, count, x: [x_p], y: [y_p] } with x_p = Q_p(m_buy), y_p = Q_(1-p)(m_sell), or x = null under 1,000 values.
 */
export function buildCurves(F, lb, hs, s, ok, countsOnly = false) {
  const curves = [];
  let sb = new Float64Array(0), ss = new Float64Array(0);
  let k = 0, count = 0;
  for (let Y = F.y0; Y <= Math.max(F.y1, 2026); Y++) {
    const lim = dayNum(`${Y - 1}-12-31`);
    const nb = [], ns = [];
    while (k < F.N && F.endDay[F.order[k]] <= lim) {
      const r = F.order[k++];
      if (!ok[r] || !(s[r] > 0)) continue;
      count++;
      if (!countsOnly) { nb.push(lb[r] / s[r]); ns.push(hs[r] / s[r]); }
    }
    if (!countsOnly && nb.length) {
      sb = mergeSorted(sb, Float64Array.from(nb).sort());
      ss = mergeSorted(ss, Float64Array.from(ns).sort());
    }
    if (count < 1000 || countsOnly) { curves.push({ Y, count, x: null, y: null }); continue; }
    curves.push({ Y, count, x: PROBS.map((p) => quantile7(sb, p)), y: PROBS.map((p) => quantile7(ss, 1 - p)) });
  }
  return curves;
}

// ---------------- scoring ----------------
/**
 * The deciding pipeline for one class and one swing variant.
 * Returns the scored mask, the split week, per-record level thresholds (in log-price units relative to close_t),
 * and the deciding statistics for (ii)-(iv). `full` adds p = 0.10 and 0.90.
 */
export function scoreClass(F, lb, hs, s, regimeOfRec, ci, opts = {}) {
  const { okMask = F.windowOk, full = false, seedBase = 70000, splitWeekIn = null } = opts;
  const N = F.N;
  const ok = new Uint8Array(N);
  for (let r = 0; r < N; r++) ok[r] = okMask[r] && s[r] > 0 ? 1 : 0;
  const curves = buildCurves(F, lb, hs, s, ok);
  const scored = new Uint8Array(N);
  const thrB = new Float64Array(N * 5), thrS = new Float64Array(N * 5);
  let clippedB = 0, clippedS = 0, noCurve = 0, nScored = 0;
  const weekHas = new Uint8Array(F.nW);
  for (let r = 0; r < N; r++) {
    if (!ok[r] || !F.elig[r]) continue;
    const cv = curves[F.year[r] - F.y0];
    if (!cv || !cv.x) { noCurve++; continue; }
    scored[r] = 1; nScored++;
    weekHas[F.week[r] - F.week0] = 1;
    for (let pi = 0; pi < 5; pi++) {
      const x = cv.x[pi], y = cv.y[pi];
      if (x >= 0) clippedB++;
      if (y <= 0) clippedS++;
      thrB[pi * N + r] = Math.min(x, 0) * s[r];
      thrS[pi * N + r] = Math.max(y, 0) * s[r];
    }
  }
  const weeks = [];
  for (let w = 0; w < F.nW; w++) if (weekHas[w]) weeks.push(w + F.week0);
  const splitWeek = splitWeekIn ?? (weeks.length ? weeks[Math.floor(weeks.length / 2)] : null);
  const out = { curves, scored, thrB, thrS, nScored, noCurve, clippedB, clippedS, weeks, nWeeks: weeks.length, splitWeek, cells: [], pass: null };
  out.powerGate = 2.45 * Math.sqrt(0.25 / Math.max(1, weeks.length)) <= 0.045;
  if (opts.light) return out;
  const pis = full ? [0, 1, 2, 3, 4] : DECIDING;
  // one pass per (side, p): weekly sums overall and per tercile
  const sum = new Float64Array(F.nW), cnt = new Float64Array(F.nW);
  const tsum = [new Float64Array(F.nW), new Float64Array(F.nW), new Float64Array(F.nW)], tcnt = [new Float64Array(F.nW), new Float64Array(F.nW), new Float64Array(F.nW)];
  const fills = new Float64Array(F.nW);
  for (let side = 0; side < 2; side++) for (const pi of pis) {
    const p = PROBS[pi];
    sum.fill(0); cnt.fill(0); fills.fill(0);
    for (let k = 0; k < 3; k++) { tsum[k].fill(0); tcnt[k].fill(0); }
    let nFill = 0, nObs = 0;
    for (let r = 0; r < N; r++) {
      if (!scored[r]) continue;
      const f = side === 0 ? (lb[r] < thrB[pi * N + r] ? 1 : 0) : (hs[r] > thrS[pi * N + r] ? 1 : 0);
      const w = F.week[r] - F.week0;
      sum[w] += f - p; cnt[w]++;
      nFill += f; nObs++;
      const g = regimeOfRec[r];
      if (g >= 0) { tsum[g][w] += f - p; tcnt[g][w]++; }
    }
    const e = [], e1 = [], e2 = [], wk = [];
    let n1 = 0, n2 = 0, f1 = 0, f2 = 0;
    for (let w = 0; w < F.nW; w++) {
      if (!cnt[w]) continue;
      const v = sum[w] / cnt[w];
      e.push(v); wk.push(w + F.week0);
      if (w + F.week0 < splitWeek) { e1.push(v); n1 += cnt[w]; f1 += sum[w] + p * cnt[w]; } else { e2.push(v); n2 += cnt[w]; f2 += sum[w] + p * cnt[w]; }
    }
    const oddsIndex = pi === 1 ? 0 : pi === 2 ? 1 : pi === 3 ? 2 : pi === 0 ? 3 : 4;
    const seed = 20261203 + seedBase + 100 * ci + 10 * side + oddsIndex;
    const terc = [0, 1, 2].map((g) => {
      const x = [], xw = [];
      let n = 0;
      for (let w = 0; w < F.nW; w++) if (tcnt[g][w]) { x.push(tsum[g][w] / tcnt[g][w]); xw.push(w + F.week0); n += tcnt[g][w]; }
      return { st: stat3(x, seed), origins: n, x, xw };
    });
    out.cells.push({
      side, pi, p,
      pooled: { st: stat3(e, seed), origins: nObs, fills: nFill },
      halves: [{ st: stat3(e1, seed), origins: n1, fills: Math.round(f1) }, { st: stat3(e2, seed), origins: n2, fills: Math.round(f2) }],
      terciles: terc, e, wk,
    });
  }
  // checks (ii)-(iv) on the deciding cells
  const dec = out.cells.filter((c) => DECIDING.includes(c.pi));
  const tOk = (st, lim) => st.weeks >= 2 && (st.t === null ? Math.abs(st.mean) < 1e-12 : Math.abs(st.t) <= lim);
  const halvesOk = dec.every((c) => c.halves.every((h) => tOk(h.st, 2.87)));
  const equivOk = dec.every((c) => Math.abs(c.pooled.st.mean) + 2.45 * c.pooled.st.se <= 0.07);
  const tercOk = dec.every((c) => c.terciles.every((t) => t.st.weeks >= 2 && Math.abs(t.st.mean) <= (c.pi === 2 ? 0.08 : 0.1) && tOk(t.st, 2.87)));
  out.checks = { halvesOk, equivOk, tercOk };
  out.pass = halvesOk && equivOk && tercOk;
  return out;
}
/** Check (iv) alone, on pooled tercile weekly series (used for the stale-swing placebo, per class or pooled over classes). */
export function tercilePass(cellsByKey /* [{pi, terciles:[{x}]}] per side */, seedOf) {
  let ok = true;
  const rows = [];
  for (const c of cellsByKey) {
    c.terciles.forEach((t, g) => {
      const st = stat3(t.x, seedOf(c));
      const good = st.weeks >= 2 && Math.abs(st.mean) <= (c.pi === 2 ? 0.08 : 0.1) && (st.t === null ? Math.abs(st.mean) < 1e-12 : Math.abs(st.t) <= 2.87);
      if (!good) ok = false;
      rows.push({ side: SIDES[c.side], p: c.p, tercile: TERCILES[g], deviation: st.mean, se: st.se, t: st.t, weeks: st.weeks, holds: good });
    });
  }
  return { ok, rows };
}
/** Pool weekly tercile series across classes: each week's value is the mean over classes present (each class counts once). */
export function poolAcrossClasses(perClassCells, side, pi) {
  return [0, 1, 2].map((g) => {
    const m = new Map();
    for (const cells of perClassCells) {
      const c = cells.find((x) => x.side === side && x.pi === pi);
      if (!c) continue;
      const t = c.terciles[g];
      t.xw.forEach((w, k) => { const e = m.get(w); if (e) { e.s += t.x[k]; e.c++; } else m.set(w, { s: t.x[k], c: 1 }); });
    }
    const keys = [...m.keys()].sort((a, b) => a - b);
    return { x: keys.map((k) => m.get(k).s / m.get(k).c), xw: keys };
  });
}

/** A weekly-pooled cell over any subset of scored records (real-data reporting). */
export function cellOf(F, sel /* r => bool */, val /* r => number|null */, seed) {
  const sum = new Float64Array(F.nW), cnt = new Float64Array(F.nW);
  let n = 0, tot = 0;
  for (let r = 0; r < F.N; r++) {
    if (!sel(r)) continue;
    const v = val(r);
    if (v == null || !Number.isFinite(v)) continue;
    const w = F.week[r] - F.week0;
    sum[w] += v; cnt[w]++; n++; tot += v;
  }
  const x = [];
  for (let w = 0; w < F.nW; w++) if (cnt[w]) x.push(sum[w] / cnt[w]);
  const st = stat3(x, seed);
  return { ...st, origins: n, simpleMean: n ? tot / n : null };
}

// ---------------- fill paths and the wait decision (real data) ----------------
/** Buy at level B (quoted price at the origin): first session j with low_j < B - D(j). Returns {j, price, atOpen} or null. */
export function buyPath(s, t, L, B, opts = {}) {
  const { finra = true, through = 0, useOpen = s.kind === "stock" || s.kind === "fund", staleGuard = true } = opts;
  let D = 0;
  for (let j = 1; j <= L; j++) {
    if (finra) D += s.divAmt[t + j];
    const lvl = B - D;
    if (s.low[t + j] < lvl * (1 - through)) {
      const o = s.rawOpen[t + j];
      const openOk = useOpen && Number.isFinite(o) && !(staleGuard && o === s.close[t + j - 1]);
      if (openOk && o < lvl) return { j, price: o, level: lvl, atOpen: true };
      return { j, price: lvl, level: lvl, atOpen: false };
    }
  }
  return null;
}
export function sellPath(s, t, L, S, opts = {}) {
  const { through = 0, useOpen = s.kind === "stock" || s.kind === "fund", staleGuard = true } = opts;
  for (let j = 1; j <= L; j++) {
    if (s.high[t + j] > S * (1 + through)) {
      const o = s.rawOpen[t + j];
      const openOk = useOpen && Number.isFinite(o) && !(staleGuard && o === s.close[t + j - 1]);
      if (openOk && o > S) return { j, price: o, level: S, atOpen: true };
      return { j, price: S, level: S, atOpen: false };
    }
  }
  return null;
}
/** Why a NOW decision is dropped (stocks and funds): null open, open outside the raw day range, or open equal to close_t. */
export function nowDropReason(s, t) {
  if (s.kind === "fx") return null;
  const o = s.rawOpen[t + 1];
  if (!Number.isFinite(o)) return "nullOpen";
  if (o < s.rawLow[t + 1] || o > s.rawHigh[t + 1]) return "openOutsideRange";
  if (o === s.close[t]) return "staleOpen";
  return null;
}
/** G at cost 0 for one decision, plus whether the order filled. Costs are added by the caller: see gAtCost. */
export function waitG(s, t, L, side, level, opts = {}) {
  const fx = s.kind === "fx";
  const nowP = fx ? s.close[t] : s.rawOpen[t + 1] * s.k[t + 1];
  if (side === 0) {
    const path = buyPath(s, t, L, level, opts);
    const waitP = path ? path.price * s.k[t + path.j] : s.close[t + L] * s.k[t + L];
    return { g0: Math.log(nowP / waitP), filled: !!path, j: path ? path.j : L, atOpen: path?.atOpen ?? false, extra: path?.atOpen ? Math.log(path.level / path.price) : null };
  }
  const path = sellPath(s, t, L, level, opts);
  const waitP = path ? path.price * s.k[t + path.j] : s.close[t + L] * s.k[t + L];
  return { g0: Math.log(waitP / nowP), filled: !!path, j: path ? path.j : L, atOpen: path?.atOpen ?? false, extra: path?.atOpen ? Math.log(path.price / path.level) : null };
}
/** G after one-way cost c: a filled limit order pays nothing; NOW and the fallback both pay c, so they cancel when unfilled. */
export const gAtCost = (g0, filled, side, c) => (filled ? (side === 0 ? g0 + Math.log(1 + c) : g0 - Math.log(1 - c)) : g0);

// ---------------- REFERENCE: the unregistered entry.ts 'range' levels ----------------
export function entryRangeVol(s, end) {
  if (end < 60) return null;
  let total = 0, weight = 0;
  for (let i = end - 59; i <= end; i++) {
    const h = s.high[i], l = s.low[i];
    if (!h || !l || h <= 0 || l <= 0) { total = NaN; break; }
    const span = Math.log(h / l);
    const w = 0.94 ** (end - i);
    total += (w * span * span) / (4 * Math.LN2);
    weight += w;
  }
  if (total > 0) return Math.sqrt(total / weight);
  let v = 0, wt = 0;
  for (let i = end - 59; i <= end; i++) { const r = Math.log(s.close[i] / s.close[i - 1]); const w = 0.94 ** (end - i); v += w * r * r; wt += w; }
  return v > 0 ? Math.sqrt(v / wt) : null;
}
export function readEntryResults() {
  const path = ROOT + "src/lib/entry-results.ts";
  if (!existsSync(path)) return null;
  const text = readFileSync(path, "utf8");
  const i = text.lastIndexOf(" = {");
  return JSON.parse(text.slice(i + 3).trim().replace(/;\s*$/, ""));
}

// ---------------- synthetic histories (P3 of fill-odds, P1 of wait) ----------------
/**
 * Template per class: the real series' dates, pool starts, exam starts and count. Built once.
 */
export function synthTemplate(cls) {
  const list = cls.list.map((s) => ({ id: s.id, kind: s.kind, n: s.n, day: s.day, dates: s.dates, poolStartIdx: s.poolStartIdx, examStartDay: s.examStartDay, examStartDate: s.examStartDate,
    scaleFromDay: Math.max(s.examStartDay, cls.firstScoredYear ? dayNum(`${cls.firstScoredYear}-01-01`) : s.examStartDay) }));
  // union calendar
  const allDays = [...new Set(list.flatMap((s) => Array.from(s.day)))].sort((a, b) => a - b);
  const ptr = list.map(() => 0);
  const cal = [];
  for (const d of allDays) {
    const ent = [];
    let bridge = false;
    list.forEach((s, si) => {
      if (ptr[si] < s.n && s.day[ptr[si]] === d) { ent.push(si, ptr[si]); if (ptr[si] >= s.poolStartIdx) bridge = true; ptr[si]++; }
    });
    cal.push({ ent: Int32Array.from(ent), bridge });
  }
  for (const s of list) { s.rdays = s.day.subarray(1); s.yearEnds = yearEndsOf(s.rdays); }
  return { list, cal, model: cls.model, ci: cls.index };
}
function normalGen(rnd) {
  let spare = NaN;
  return () => {
    if (spare === spare) { const v = spare; spare = NaN; return v; }
    let u = 0;
    while (u === 0) u = rnd();
    const r = Math.sqrt(-2 * Math.log(u)), a = 2 * Math.PI * rnd();
    spare = r * Math.sin(a);
    return r * Math.cos(a);
  };
}
/**
 * One synthetic history for a class: log price driftless (unless `drift` is set, exam rows only), GARCH(1,1) with
 * alpha 0.05, beta 0.90 and the class's fixed long-run daily swing, unit-variance t(5) shocks (one common chi-square per
 * day, so the shocks are multivariate t with pairwise correlation rho), 20% of each day's variance in the overnight gap,
 * and the session as 78 Gaussian steps whose lows and highs are drawn exactly from the Brownian-bridge law.
 * Output per series: unscaled components per row (gap, intraday close, intraday min, intraday max) from the pool start,
 * and daily returns from row 1.
 */
export function synthHistory(T, seed, { drift = 0 } = {}) {
  const ci = T.ci;
  const sig = LONG_RUN_SWING[ci], rho = SHOCK_RHO[ci];
  const alpha = 0.05, beta = 0.9, omega = sig * sig * (1 - alpha - beta);
  const rnd = mulberry32(seed);
  const nrm = normalGen(rnd);
  const sr = Math.sqrt(rho), sq = Math.sqrt(1 - rho);
  const STEPS = 78;
  const out = T.list.map((s) => ({ g: new Float64Array(s.n), c: new Float64Array(s.n), mn: new Float64Array(s.n), mx: new Float64Array(s.n), ret: new Float64Array(s.n), h: sig * sig }));
  out.forEach((o) => (o.ret[0] = NaN));
  const gs = new Float64Array(STEPS);
  const sqGap = Math.sqrt(0.2), sqStep = Math.sqrt(0.8 / STEPS);
  for (const day of T.cal) {
    let chi = 0;
    for (let k = 0; k < 5; k++) { const z = nrm(); chi += z * z; }
    const V = 3 / chi;
    let g0 = 0, Gday;
    if (day.bridge) {
      g0 = nrm();
      let sumg = 0;
      for (let k = 0; k < STEPS; k++) { gs[k] = nrm(); sumg += gs[k]; }
      Gday = sqGap * g0 + sqStep * sumg;
    } else Gday = nrm();
    const ent = day.ent;
    for (let e = 0; e < ent.length; e += 2) {
      const si = ent[e], row = ent[e + 1];
      const tm = T.list[si], o = out[si];
      if (row === 0) { o.h = omega + alpha * 0 + beta * o.h; continue; } // first row: no return
      const s2 = o.h * V;
      const inExam = drift !== 0 && tm.day[row] >= tm.scaleFromDay;
      let shock;
      if (row >= tm.poolStartIdx && day.bridge) {
        const gapSh = Math.sqrt(0.2 * s2) * (sr * g0 + sq * nrm());
        const gap = gapSh + (inExam ? 0.2 * drift : 0);
        const stepVar = (0.8 * s2) / STEPS, sd = Math.sqrt(stepVar), dStep = inExam ? (0.8 * drift) / STEPS : 0;
        let x = 0, mn = 0, mx = 0, xs = 0;
        for (let k = 0; k < STEPS; k++) {
          const incSh = sd * (sr * gs[k] + sq * nrm());
          const nx = x + incSh + dStep;
          xs += incSh;
          const dd = nx - x, d2 = dd * dd;
          const bmin = (x + nx - Math.sqrt(d2 - 2 * stepVar * Math.log(1 - rnd()))) / 2;
          const bmax = (x + nx + Math.sqrt(d2 - 2 * stepVar * Math.log(1 - rnd()))) / 2;
          if (bmin < mn) mn = bmin;
          if (bmax > mx) mx = bmax;
          x = nx;
        }
        o.g[row] = gap; o.c[row] = x; o.mn[row] = mn; o.mx[row] = mx;
        o.ret[row] = gap + x;
        shock = gapSh + xs;
      } else {
        shock = Math.sqrt(s2) * (sr * Gday + sq * nrm());
        o.ret[row] = shock + (inExam ? drift : 0);
        o.g[row] = NaN;
      }
      o.h = omega + alpha * shock * shock + beta * o.h;
    }
  }
  return out;
}
/** Swing (class model) and calm / middling / wild ranks from a synthetic history's returns. Independent of lambda. */
export function synthSwing(T, H) {
  const v = H.map((o, si) => {
    const tm = T.list[si];
    const rret = o.ret.subarray(1);
    const f = forecastDaily(rret, tm.rdays, tm.yearEnds, T.model === "har");
    const src = T.model === "har" ? f.har : f.ewma;
    const vv = new Float64Array(tm.n).fill(NaN);
    for (let i = 1; i < tm.n; i++) vv[i] = src[i - 1];
    return vv;
  });
  const reg = H.map((o) => regimesOf(o.ret));
  return { v, reg };
}
/** Per-record reach (log, relative to close_t) with exam rows' price moves scaled by lambda; the swing model does not see the scaling. */
export function synthReach(T, F, H, SW, lambda = 1) {
  const N = F.N;
  const lb = new Float64Array(N), hs = new Float64Array(N), s = new Float64Array(N), rg = new Int8Array(N);
  for (let r = 0; r < N; r++) {
    const si = F.si[r], t = F.t[r], o = H[si], tm = T.list[si];
    let cum = 0, mn = Infinity, mx = -Infinity;
    for (let j = 1; j <= 5; j++) {
      const row = t + j;
      const sc = lambda !== 1 && tm.day[row] >= tm.scaleFromDay ? lambda : 1;
      const op = cum + sc * o.g[row];
      const lo = op + sc * o.mn[row], hi = op + sc * o.mx[row];
      if (lo < mn) mn = lo;
      if (hi > mx) mx = hi;
      cum = op + sc * o.c[row];
    }
    lb[r] = mn; hs[r] = mx;
    const vv = SW.v[si][t];
    s[r] = vv > 0 ? Math.sqrt(5 * vv) : NaN;
    rg[r] = SW.reg[si][t];
  }
  return { lb, hs, s, rg };
}
/** Share of scored records whose level filled (one side, one p): the quantity the P3 pilots tune. */
export function fillShare(F, sc, lb, hs, side, pi) {
  let f = 0, n = 0;
  for (let r = 0; r < F.N; r++) {
    if (!sc.scored[r]) continue;
    n++;
    if (side === 0 ? lb[r] < sc.thrB[pi * F.N + r] : hs[r] > sc.thrS[pi * F.N + r]) f++;
  }
  return n ? f / n : NaN;
}
/** Synthetic wait G (cost 0, k = 1) for every scored record, side and deciding p. Log space. */
export function synthWaitCells(T, F, H, sc, ci, seedBase = 80000) {
  const N = F.N;
  const fx = T.list[0].kind === "fx";
  const res = [];
  for (let side = 0; side < 2; side++) for (const pi of DECIDING) {
    const sum = new Float64Array(F.nW), cnt = new Float64Array(F.nW);
    for (let r = 0; r < N; r++) {
      if (!sc.scored[r]) continue;
      const si = F.si[r], t = F.t[r], o = H[si];
      const lvl = side === 0 ? sc.thrB[pi * N + r] : sc.thrS[pi * N + r];
      const now = fx ? 0 : o.g[t + 1];
      let cum = 0, fill = null;
      for (let j = 1; j <= 5; j++) {
        const row = t + j;
        const op = cum + o.g[row];
        if (side === 0) { if (op + o.mn[row] < lvl) { fill = fx ? lvl : Math.min(op, lvl); break; } }
        else if (op + o.mx[row] > lvl) { fill = fx ? lvl : Math.max(op, lvl); break; }
        cum = op + o.c[row];
      }
      const waitP = fill ?? cum;
      const G = side === 0 ? now - waitP : waitP - now;
      const w = F.week[r] - F.week0;
      sum[w] += G; cnt[w]++;
    }
    const e1 = [], e2 = [], e = [];
    for (let w = 0; w < F.nW; w++) if (cnt[w]) { const v = sum[w] / cnt[w]; e.push(v); (w + F.week0 < sc.splitWeek ? e1 : e2).push(v); }
    const seed = 20261203 + seedBase + 100 * ci + 10 * side + (pi - 1);
    res.push({ side, pi, pooled: stat3(e, seed), halves: [stat3(e1, seed), stat3(e2, seed)] });
  }
  return res;
}
/** Wait verdict per the registered rule. */
export function waitVerdict(pooled, halves) {
  const t1 = halves[0].t, t2 = halves[1].t, tp = pooled.t;
  if (pooled.mean < 0 && t1 !== null && t2 !== null && tp !== null && halves[0].mean < 0 && halves[1].mean < 0 && t1 <= -2 && t2 <= -2 && tp <= -2.64) return "waiting cost";
  if (pooled.mean > 0 && t1 !== null && t2 !== null && tp !== null && halves[0].mean > 0 && halves[1].mean > 0 && t1 >= 2 && t2 >= 2 && tp >= 2.64) return "waiting saved";
  return "no clear difference";
}

// ---------------- TypeScript writer (copied) ----------------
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
export function readTsData(path) {
  if (!existsSync(path)) return null;
  const text = readFileSync(path, "utf8");
  const i = text.lastIndexOf(" = {");
  return JSON.parse(text.slice(i + 3).trim().replace(/;\s*$/, ""));
}
/** Guard: refuse to glob. The levels-yahoo-* family holds files reserved for other tests. */
export function refuseGlob(pattern) {
  throw new Error(`STOP: loading by pattern (${pattern}) is refused; files load from the explicit list only.`);
}
void readdirSync;
