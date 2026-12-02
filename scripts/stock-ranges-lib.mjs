// Shared code for the "stock-ranges" group of 2026-12-02 tests:
//   2026-12-02-stock-fund-range-repair (scripts/backtest-stock-fund-range.mjs) and
//   2026-12-02-stock-weekly-ranges (scripts/backtest-stock-ranges.mjs).
// Both use the EWMA-T recipe registered in the first entry: EWMA swing forecast (lambda 0.94, nothing fitted)
// times quantiles of standardised past 5-day moves, set separately for calm, middling and wild origins,
// from moves that finished before 1 January of the origin's year.
// Copied (not imported) from scripts/xasset-ranges-lib.mjs (zip reader, EWMA, HAR, Newey-West, circular block
// bootstrap, stat(), quantile7, mulberry32, normal, the TypeScript writer) and scripts/backtest-range-calibration.mjs
// (regimes(), christoffersen()), so later edits there cannot change these results.
// Plain Node, no dependencies, no network.
import { inflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../", import.meta.url));
export const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
export const LAST_DAY = "2026-11-29"; // rows dated after this are dropped
export const M = 22, H = 5;
export const LEVELS = [0.5, 0.8, 0.95];
export const PROBS = [0.025, 0.1, 0.25, 0.75, 0.9, 0.975];
export const QIDX = [[2, 3], [1, 4], [0, 5]]; // per level index: (lower, upper) positions in PROBS
export const TERCILES = ["calm", "middling", "wild"];
export const T_TAIL = 2.87;
export const GAUSS = [0.6744897501960817, 1.2815515655446004, 1.959963984540054];
export const STALE_LAG = 756;

// ---------------- hashes ----------------
export function sha256(file) {
  return createHash("sha256").update(readFileSync(CACHE + file)).digest("hex");
}
/** Verify each file against a manifest whose `files` maps name -> sha256 (string or {sha256}). Throws on any mismatch. */
export function verifyHashes(manifestFile, files) {
  const m = JSON.parse(readFileSync(CACHE + manifestFile, "utf8")).files;
  const out = {};
  for (const f of files) {
    const want = typeof m[f] === "string" ? m[f] : m[f]?.sha256;
    if (!want) throw new Error(`STOP: ${f} is not pinned in ${manifestFile}.`);
    const h = sha256(f);
    if (h !== want) throw new Error(`STOP: sha256 mismatch for ${f}: manifest ${want}, file ${h}.`);
    out[f] = h;
  }
  return out;
}

// ---------------- dates (integer day numbers, UTC) ----------------
export const DAYMS = 86400000;
export const dayOf = (d) => Math.round(Date.parse(d + "T00:00:00Z") / DAYMS);
export const dateOf = (n) => new Date(n * DAYMS).toISOString().slice(0, 10);
export const dow = (n) => (((n + 4) % 7) + 7) % 7; // 0 = Sunday
export const mondayOfDay = (n) => n - ((dow(n) + 6) % 7);
export const yearEndDay = (Y) => dayOf(`${Y}-12-31`);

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

/** Yahoo v8 chart file -> rows {date, close, adj} dated by timestamp + meta.gmtoffset; rows after LAST_DAY dropped. */
export function loadYahoo(file) {
  const res = JSON.parse(readFileSync(CACHE + file, "utf8")).chart.result[0];
  const off = res.meta.gmtoffset ?? 0;
  const q = res.indicators.quote[0];
  const adj = res.indicators.adjclose?.[0]?.adjclose ?? null;
  const rows = [];
  const dropped = { nullClose: 0, afterLastDay: 0, duplicateDate: 0 };
  for (let k = 0; k < res.timestamp.length; k++) {
    const date = new Date((res.timestamp[k] + off) * 1000).toISOString().slice(0, 10);
    if (date > LAST_DAY) { dropped.afterLastDay++; continue; }
    const close = q.close[k];
    if (close == null || !(close > 0)) { dropped.nullClose++; continue; }
    const a = adj ? adj[k] : null;
    if (rows.length && rows[rows.length - 1].date === date) { dropped.duplicateDate++; rows[rows.length - 1] = { date, close, adj: a }; continue; }
    rows.push({ date, close, adj: a });
  }
  const ev = res.events ?? {};
  const dividends = Object.values(ev.dividends ?? {}).map((d) => ({ date: new Date((d.date + off) * 1000).toISOString().slice(0, 10), amount: d.amount })).sort((a, b) => (a.date < b.date ? -1 : 1));
  const splits = Object.values(ev.splits ?? {}).map((s) => ({ date: new Date((s.date + off) * 1000).toISOString().slice(0, 10), num: s.numerator, den: s.denominator, ratio: s.splitRatio })).sort((a, b) => (a.date < b.date ? -1 : 1));
  return { symbol: res.meta.symbol, tz: res.meta.exchangeTimezoneName, longName: res.meta.longName ?? res.meta.shortName ?? null, currency: res.meta.currency ?? null, rows, dropped, dividends, splits };
}

/** French 49 industries, 'Average Value Weighted Returns' daily table, every row to the file's end. */
export function industryTable(file) {
  const lines = readZipText(file).split(/\r?\n/);
  const title = lines.findIndex((l) => /Average Value Weighted Returns/i.test(l));
  if (title < 0) throw new Error("Value-weighted table not found.");
  const headAt = lines.findIndex((l, i) => i > title && /^\s*,/.test(l));
  const names = lines[headAt].split(",").slice(1).map((c) => c.trim());
  const dates = [];
  const rows = [];
  for (let i = headAt + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!/^\d{8}$/.test(cells[0])) break;
    dates.push(`${cells[0].slice(0, 4)}-${cells[0].slice(4, 6)}-${cells[0].slice(6)}`);
    rows.push(cells.slice(1).map(Number));
  }
  return { names, dates, rows };
}

/**
 * Build one series from price rows. rows: [{date, price, close}] in date order (null/non-positive already dropped).
 * opts.remove: Map date -> reason: the return dated that session is removed and its target week is not scored.
 * opts.noScoreWeeks: Map mondayDay -> reason (weeks not scored, without removing a return).
 * opts.gapDays: a return whose previous kept row is more than this many calendar days earlier is removed.
 * opts.stale: a week with 3 or more rows whose close equals the previous kept close is not scored.
 */
export function buildSeries(id, rows, opts = {}) {
  const dates = [], day = [], ret = [], price = [], close = [];
  const badWeek = new Map(); // monday -> reason
  const removedLog = [];
  const staleCount = new Map();
  const mark = (d, reason) => { const w = mondayOfDay(dayOf(d)); if (!badWeek.has(w)) badWeek.set(w, reason); };
  for (let k = 1; k < rows.length; k++) {
    const d = rows[k].date;
    if (opts.stale && rows[k].close === rows[k - 1].close) {
      const w = mondayOfDay(dayOf(d));
      staleCount.set(w, (staleCount.get(w) ?? 0) + 1);
    }
    const gap = opts.gapDays != null ? dayOf(d) - dayOf(rows[k - 1].date) : 0;
    let reason = opts.remove?.get(d) ?? null;
    if (!reason && opts.gapDays != null && gap > opts.gapDays) reason = `gap of ${gap} days since ${rows[k - 1].date}`;
    if (reason) {
      removedLog.push({ date: d, reason, r: Math.log(rows[k].price / rows[k - 1].price) });
      mark(d, reason.startsWith("gap") ? "gap" : "removedSession");
      continue;
    }
    dates.push(d); day.push(dayOf(d)); ret.push(Math.log(rows[k].price / rows[k - 1].price)); price.push(rows[k].price); close.push(rows[k].close);
  }
  let staleWeeks = 0;
  for (const [w, c] of staleCount) if (c >= 3) { if (!badWeek.has(w)) badWeek.set(w, "stale"); staleWeeks++; }
  if (opts.noScoreWeeks) for (const [w, r] of opts.noScoreWeeks) if (!badWeek.has(w)) badWeek.set(w, r);
  const s = { id, dates, day: Int32Array.from(day), ret: Float64Array.from(ret), price, close, badWeek, removedLog, staleWeeks, firstDate: dates[0], lastDate: dates[dates.length - 1] };
  s.weeks = weekGroups(s);
  s.C = prefix(s.ret);
  s.S2 = prefixSq(s.ret);
  let m = 0;
  for (const r of s.ret) m += r;
  m /= s.ret.length;
  let v = 0;
  for (const r of s.ret) v += (r - m) ** 2;
  s.sdLong = Math.sqrt(v / (s.ret.length - 1));
  s.bigMoves = [];
  for (let k = 0; k < s.ret.length; k++) if (Math.abs(s.ret[k]) > 0.25) s.bigMoves.push([dates[k], round(s.ret[k], 4)]);
  return s;
}
export function weekGroups(s) {
  const out = [];
  for (let k = 0; k < s.day.length; k++) {
    const w = mondayOfDay(s.day[k]);
    const g = out[out.length - 1];
    if (g && g.key === w) g.end = k;
    else out.push({ key: w, start: k, end: k });
  }
  return out;
}
export function prefix(a) { const C = new Float64Array(a.length + 1); for (let k = 0; k < a.length; k++) C[k + 1] = C[k] + a[k]; return C; }
export function prefixSq(a) { const C = new Float64Array(a.length + 1); for (let k = 0; k < a.length; k++) C[k + 1] = C[k] + a[k] * a[k]; return C; }

// ---------------- forecasts and labels ----------------
/** EWMA exactly as forecastDaily(): v_M = mean r_0^2..r_M^2, then v_t = 0.94 v_(t-1) + 0.06 r_t^2. */
export function ewma(ret) {
  const N = ret.length;
  const v = new Float64Array(N).fill(NaN);
  if (N > M) {
    let s = 0;
    for (let k = 0; k <= M; k++) s += ret[k] * ret[k];
    v[M] = s / (M + 1);
    for (let t = M + 1; t < N; t++) v[t] = 0.94 * v[t - 1] + 0.06 * ret[t] * ret[t];
  }
  return v;
}
/**
 * Rank bins: for each t >= from with a finite value, the share of EARLIER finite values strictly below vals[t];
 * bin by cuts (e.g. [1/3, 2/3]); -1 with fewer than minCount earlier values. Same arithmetic as regimes() in
 * scripts/backtest-range-calibration.mjs (Fenwick tree over sorted positions), done on a typed sort for speed.
 */
export function rankBins(vals, from, minCount, cuts) {
  const N = vals.length;
  const idx = [];
  for (let t = from; t < N; t++) if (Number.isFinite(vals[t])) idx.push(t);
  const sorted = Float64Array.from(idx, (t) => vals[t]).sort();
  const lowerBound = (x) => { let lo = 0, hi = sorted.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < x) lo = mid + 1; else hi = mid; } return lo; };
  const bit = new Int32Array(sorted.length + 2);
  const add = (i) => { for (; i < bit.length; i += i & -i) bit[i]++; };
  const sum = (i) => { let r = 0; for (; i > 0; i -= i & -i) r += bit[i]; return r; };
  const out = new Int8Array(N).fill(-1);
  let count = 0;
  for (const t of idx) {
    const lo = lowerBound(vals[t]);
    if (count >= minCount) {
      const below = sum(lo) / count;
      let b = 0;
      while (b < cuts.length && below >= cuts[b]) b++;
      out[t] = b;
    }
    add(lo + 1);
    count++;
  }
  return out;
}
/** Trailing 22-day mean of r^2 (the label input). */
export function trailing(ret) {
  const S = prefixSq(ret);
  const tm = new Float64Array(ret.length).fill(NaN);
  for (let t = M - 1; t < ret.length; t++) tm[t] = (S[t + 1] - S[t - M + 1]) / M;
  return tm;
}
/** regimes(): calm < 1/3, middling < 2/3, else wild; unlabelled (-1) with fewer than 250 earlier values. */
export function regimes(ret) {
  return rankBins(trailing(ret), M - 1, 250, [1 / 3, 2 / 3]);
}
/** The label thresholds in force after the last row: calm if trailing22 <= calmMax, middling if <= middlingMax, else wild. */
export function labelThresholds(ret) {
  const tm = trailing(ret);
  const vals = Float64Array.from(Array.from(tm).filter(Number.isFinite)).sort();
  const n = vals.length;
  return { values: n, calmMax: vals[Math.ceil(n / 3) - 1], middlingMax: vals[Math.ceil((2 * n) / 3) - 1], trailing22Now: tm[tm.length - 1] };
}
/** HAR (in volatility) refitted every 1 January on an expanding window: copied from forecastDaily() (weekly: H 5, W 5, M 22). */
function solve(A, b) {
  const n = b.length;
  const Mx = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(Mx[r][c]) > Math.abs(Mx[p][c])) p = r;
    [Mx[c], Mx[p]] = [Mx[p], Mx[c]];
    if (Math.abs(Mx[c][c]) < 1e-300) return null;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = Mx[r][c] / Mx[c][c];
      for (let k = c; k <= n; k++) Mx[r][k] -= f * Mx[c][k];
    }
  }
  return Mx.map((row, i) => row[n] / row[i]);
}
export function har(ret, dates) {
  const W = 5, N = ret.length;
  const S = prefixSq(ret);
  const ms = (a, b) => (S[b + 1] - S[a]) / (b - a + 1);
  const x = (i) => [1, Math.abs(ret[i]), Math.sqrt(ms(i - W + 1, i)), Math.sqrt(ms(i - M + 1, i))];
  const y0 = Number(dates[0].slice(0, 4)), y1 = Number(dates[N - 1].slice(0, 4));
  const yearEnds = [];
  let k = -1;
  for (let Y = y0 + 1; Y <= y1 + 1; Y++) { const lim = `${Y - 1}-12-31`; while (k + 1 < N && dates[k + 1] <= lim) k++; yearEnds.push({ Y, L: k }); }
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
    params.set(Y, { b, s2: Math.max(0, (yy - 2 * bXy + bXXb) / (nTrain - 4)) });
  }
  const out = new Float64Array(N).fill(NaN);
  for (let i = M; i < N; i++) {
    const p = params.get(Number(dates[i].slice(0, 4)));
    if (!p) continue;
    const xi = x(i);
    let yhat = p.b[0] + p.b[1] * xi[1] + p.b[2] * xi[2] + p.b[3] * xi[3];
    const fl = 0.25 * xi[3];
    if (yhat < fl) yhat = fl;
    out[i] = yhat * yhat + p.s2;
  }
  return out;
}
/** Expanding mean of r^2 through t: the constant-width yardstick. */
export function expandingVar(ret) {
  const out = new Float64Array(ret.length);
  let s = 0;
  for (let t = 0; t < ret.length; t++) { s += ret[t] * ret[t]; out[t] = s / (t + 1); }
  return out;
}
export const staleOf = (a, lag = STALE_LAG) => { const o = a instanceof Int8Array ? new Int8Array(a.length).fill(-1) : new Float64Array(a.length).fill(NaN); for (let i = lag; i < a.length; i++) o[i] = a[i - lag]; return o; };

// ---------------- z pools and quantile tables ----------------
/**
 * z_i = (r_(i+1)+...+r_(i+5)) / sqrt(5 v_i) for i >= M, label g_i >= 0 (or any label when g is null), i+5 valid.
 * Returned bucketed by the calendar year of the date of r_(i+5): Map year -> [Float64Array per label].
 */
export function zBuckets(s, v, g, nLabels) {
  const N = s.ret.length;
  const C = s.C;
  const tmp = new Map();
  for (let i = M; i + H < N; i++) {
    const lab = g ? g[i] : 0;
    if (lab < 0 || !(v[i] > 0)) continue;
    const z = (C[i + H + 1] - C[i + 1]) / Math.sqrt(H * v[i]);
    if (!Number.isFinite(z)) continue;
    const Y = Number(s.dates[i + H].slice(0, 4));
    let b = tmp.get(Y);
    if (!b) { b = Array.from({ length: nLabels }, () => []); tmp.set(Y, b); }
    b[lab].push(z);
  }
  const out = new Map();
  for (const [Y, b] of tmp) out.set(Y, b.map((a) => Float64Array.from(a)));
  return out;
}
export function quantile7(sorted, p) {
  const n = sorted.length;
  const hh = (n - 1) * p;
  const lo = Math.floor(hh);
  return lo + 1 < n ? sorted[lo] + (hh - lo) * (sorted[lo + 1] - sorted[lo]) : sorted[lo];
}
function merge(a, b) {
  const out = new Float64Array(a.length + b.length);
  let i = 0, j = 0, k = 0;
  while (i < a.length && j < b.length) out[k++] = a[i] <= b[j] ? a[i++] : b[j++];
  while (i < a.length) out[k++] = a[i++];
  while (j < b.length) out[k++] = b[j++];
  return out;
}
/**
 * Quantile tables, Map Y -> [{count, q|null} per label], pooling z with end date on or before 31 Dec Y-1.
 * members(Y) -> array of series indices to pool for year Y, or null to pool every series cumulatively.
 */
export function quantTables(buckets, years, nLabels, minZ, members = null) {
  const out = new Map();
  const ys = [...new Set(years)].sort((a, b) => a - b);
  if (!members) {
    const allYears = new Set();
    for (const b of buckets) for (const Y of b.keys()) allYears.add(Y);
    const sortedYears = [...allYears].sort((a, b) => a - b);
    const cum = Array.from({ length: nLabels }, () => new Float64Array(0));
    let yi = 0;
    for (const Y of ys) {
      while (yi < sortedYears.length && sortedYears[yi] <= Y - 1) {
        const yr = sortedYears[yi++];
        for (let l = 0; l < nLabels; l++) {
          let len = 0;
          for (const b of buckets) len += b.get(yr)?.[l]?.length ?? 0;
          if (!len) continue;
          const add = new Float64Array(len);
          let o = 0;
          for (const b of buckets) { const a = b.get(yr)?.[l]; if (a) { add.set(a, o); o += a.length; } }
          add.sort();
          cum[l] = merge(cum[l], add);
        }
      }
      out.set(Y, cum.map((a) => ({ count: a.length, q: a.length >= minZ ? PROBS.map((p) => quantile7(a, p)) : null })));
    }
    return out;
  }
  for (const Y of ys) {
    const idx = members(Y);
    const per = [];
    for (let l = 0; l < nLabels; l++) {
      let len = 0;
      for (const j of idx) for (const [yr, b] of buckets[j]) if (yr <= Y - 1) len += b[l].length;
      const a = new Float64Array(len);
      let o = 0;
      for (const j of idx) for (const [yr, b] of buckets[j]) if (yr <= Y - 1) { a.set(b[l], o); o += b[l].length; }
      a.sort();
      per.push({ count: a.length, q: a.length >= minZ ? PROBS.map((p) => quantile7(a, p)) : null });
    }
    out.set(Y, per);
  }
  return out;
}

// ---------------- weekly records ----------------
/**
 * Structural skeleton of target weeks for an arm (independent of return values).
 * catOf(j, s, g) -> category string or null (outside every block); extra(j, s, g, t) -> null or a skip reason.
 */
export function skeleton(series, catOf, extra = null) {
  const sk = [];
  const skipped = {};
  const bump = (cat, why) => { skipped[cat] ??= {}; skipped[cat][why] = (skipped[cat][why] ?? 0) + 1; };
  series.forEach((s, j) => {
    for (let p = 1; p < s.weeks.length; p++) {
      const g = s.weeks[p];
      const cat = catOf(j, s, g);
      if (!cat) continue;
      const t = s.weeks[p - 1].end;
      const n = g.end - g.start + 1;
      if (n < 2) { bump(cat, "fewerThan2Rows"); continue; }
      const bad = s.badWeek.get(g.key);
      if (bad) { bump(cat, bad); continue; }
      const why = extra ? extra(j, s, g, t) : null;
      if (why) { bump(cat, why); continue; }
      sk.push({ j, cat, key: g.key, t, start: g.start, end: g.end, n, Y: Number(s.dates[t].slice(0, 4)) });
    }
  });
  return { sk, skipped };
}
/**
 * Records for one model. V[j], Gq[j] (label used for the quantile choice; null = one pooled table), Gt[j] (label reported).
 * tables: Map Y -> per label {count, q}. gauss: Gaussian quantiles instead.
 */
export function records(series, sk, V, Gq, Gt, tables, opts = {}) {
  const recs = [];
  const skipped = {};
  const bump = (cat, why) => { skipped[cat] ??= {}; skipped[cat][why] = (skipped[cat][why] ?? 0) + 1; };
  for (const w of sk) {
    if (opts.cats && !opts.cats.includes(w.cat)) continue;
    const s = series[w.j];
    const lab = Gq ? Gq[w.j][w.t] : 0;
    if (lab < 0) { bump(w.cat, "originUnlabelled"); continue; }
    const v = V[w.j][w.t];
    if (!(v > 0)) { bump(w.cat, "noForecast"); continue; }
    let q;
    if (opts.gauss) q = [-GAUSS[2], -GAUSS[1], -GAUSS[0], GAUSS[0], GAUSS[1], GAUSS[2]];
    else {
      q = tables.get(w.Y)?.[lab]?.q;
      if (!q) { bump(w.cat, "tooFewZ"); continue; }
    }
    const R = s.C[w.end + 1] - s.C[w.start];
    recs.push({ j: w.j, cat: w.cat, key: w.key, t: w.t, n: w.n, R, sd: Math.sqrt(w.n * v), q, gq: lab, gt: Gt ? Gt[w.j][w.t] : lab, v });
  }
  return { recs, skipped };
}

// ---------------- statistics (copied from xasset-ranges-lib.mjs) ----------------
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
/** Deciding SE = the larger of Newey-West lag 6 and a circular block bootstrap (26-week blocks, 2,000 draws). */
export function stat(x, seed, draws = 2000) {
  const n = x.length;
  let mean = 0;
  for (const v of x) mean += v;
  mean = n ? mean / n : NaN;
  const nw = nwSE(x, 6);
  const boot = bootSE(x, 26, draws, seed);
  const se = Math.max(nw, boot);
  let lo = Infinity, hi = -Infinity;
  for (const v of x) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const flat = n > 0 && hi - lo < 1e-12;
  return { mean, seNeweyWest: nw, seBootstrap: boot, se: flat ? 0 : se, t: !flat && se > 0 ? mean / se : null, count: n };
}
export function christoffersen(seq) {
  let n00 = 0, n01 = 0, n10 = 0, n11 = 0;
  for (let k = 1; k < seq.length; k++) { const a = seq[k - 1], b = seq[k]; if (!a && !b) n00++; else if (!a && b) n01++; else if (a && !b) n10++; else n11++; }
  const ll = (n, p) => (n > 0 && p > 0 ? n * Math.log(p) : 0);
  const p01 = n01 / Math.max(1, n00 + n01), p11 = n11 / Math.max(1, n10 + n11), p = (n01 + n11) / Math.max(1, n00 + n01 + n10 + n11);
  const l0 = ll(n00 + n10, 1 - p) + ll(n01 + n11, p);
  const l1 = ll(n00, 1 - p01) + ll(n01, p01) + ll(n10, 1 - p11) + ll(n11, p11);
  const lr = Math.max(0, -2 * (l0 - l1));
  return { lr: sig(lr, 4), p: sig(chi1p(lr), 4), transitions: [n00, n01, n10, n11] };
}
function erfc(x) {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}
const chi1p = (lr) => (lr > 0 ? erfc(Math.sqrt(lr / 2)) : 1);

// ---------------- evaluation of one set of records against the registered rule ----------------
/** Per-calendar-week mean of val(r) over records passing keep(r); weeks in order; only weeks with at least one. */
function weekly(recs, wIndex, W, keep, val) {
  const s = new Float64Array(W), c = new Int32Array(W);
  for (let k = 0; k < recs.length; k++) { if (!keep(k)) continue; const w = wIndex[k]; s[w] += val(k); c[w]++; }
  const out = [];
  for (let w = 0; w < W; w++) if (c[w]) out.push(s[w] / c[w]);
  return out;
}
const sr = (st, target) => [sig(target + st.mean, 5), sig(st.mean, 5), sig(st.seNeweyWest, 4), sig(st.seBootstrap, 4), sig(st.se, 4), round(st.t, 3), st.count];
const meanOnly = (x) => { let m = 0; for (const v of x) m += v; return { mean: x.length ? m / x.length : NaN, seNeweyWest: NaN, seBootstrap: NaN, se: NaN, t: null, count: x.length }; };

/**
 * Score records. cfg: { seedBase, factor (bounds multiplier), stocks (adds check v), light (power runs: only the SEs the rule needs),
 * series (for names), detail (full reporting) }.
 */
export function evaluate(recs, cfg) {
  const { seedBase, factor = 1, stocks = false, light = false } = cfg;
  const n = recs.length;
  const lo = LEVELS.map(() => new Uint8Array(n)), up = LEVELS.map(() => new Uint8Array(n));
  const width80 = new Float64Array(n), is80 = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const r = recs[k];
    for (let l = 0; l < 3; l++) {
      const a = r.q[QIDX[l][0]] * r.sd * factor, b = r.q[QIDX[l][1]] * r.sd * factor;
      lo[l][k] = r.R < a ? 1 : 0;
      up[l][k] = r.R > b ? 1 : 0;
      if (l === 1) { width80[k] = b - a; is80[k] = b - a + 10 * Math.max(0, a - r.R) + 10 * Math.max(0, r.R - b); }
    }
  }
  const keys = [...new Set(recs.map((r) => r.key))].sort((a, b) => a - b);
  const W = keys.length;
  const kIdx = new Map(keys.map((k, i) => [k, i]));
  const wIndex = Int32Array.from(recs, (r) => kIdx.get(r.key));
  const cut = Math.floor(W / 2);
  const inHalf = [(k) => wIndex[k] < cut, (k) => wIndex[k] >= cut];
  const all = () => true;
  const miss = (l, k) => lo[l][k] | up[l][k];
  const S = (x, seed, need) => (light && !need ? meanOnly(x) : stat(x, seed));
  const levelBlock = (keep, needCov, needTails) => LEVELS.map((p, l) => {
    const a = (1 - p) / 2;
    const cov = S(weekly(recs, wIndex, W, keep, (k) => (miss(l, k) ? 0 : 1) - p), seedBase + l, needCov(l));
    const lw = S(weekly(recs, wIndex, W, keep, (k) => lo[l][k] - a), seedBase + 10 + l, needTails);
    const uw = S(weekly(recs, wIndex, W, keep, (k) => up[l][k] - a), seedBase + 20 + l, needTails);
    let cnt = 0, oL = 0, oU = 0;
    for (let k = 0; k < n; k++) if (keep(k)) { cnt++; oL += lo[l][k]; oU += up[l][k]; }
    return { level: p, seriesWeeks: cnt, cov, lw, uw, oL, oU, exp: cnt * a };
  });
  const halves = [0, 1].map((h) => levelBlock(inHalf[h], (l) => l === 1, true));
  const pooled = levelBlock(all, (l) => l === 1, false);
  const terc = TERCILES.map((name, c) => S(weekly(recs, wIndex, W, (k) => recs[k].gt === c, (k) => (miss(1, k) ? 0 : 1) - 0.8), seedBase + 50 + c, true));
  const wild = [0, 1].map((side) => S(weekly(recs, wIndex, W, (k) => recs[k].gt === 2, (k) => (side ? up : lo)[2][k] - 0.025), seedBase + 60 + side, true));
  // post-miss: same series, previous ISO target week scored and an 80% miss
  const prevMiss = new Uint8Array(n);
  const byJ = new Map();
  for (let k = 0; k < n; k++) byJ.set(recs[k].j * 1e7 + recs[k].key, k);
  for (let k = 0; k < n; k++) { const p = byJ.get(recs[k].j * 1e7 + recs[k].key - 7); if (p != null && miss(1, p)) prevMiss[k] = 1; }
  const pmX = weekly(recs, wIndex, W, (k) => prevMiss[k] === 1, (k) => (miss(1, k) ? 0 : 1) - 0.8);
  const pm = stat(pmX, seedBase + 70);
  let pmSeriesWeeks = 0;
  for (let k = 0; k < n; k++) pmSeriesWeeks += prevMiss[k];
  // per series
  let nS = 0;
  for (const r of recs) if (r.j + 1 > nS) nS = r.j + 1;
  const perCount = new Int32Array(nS), perHeld = new Int32Array(nS);
  for (let k = 0; k < n; k++) { perCount[recs[k].j]++; if (!miss(1, k)) perHeld[recs[k].j]++; }
  let stocksOutside = 0, stocksJudged = 0;
  const stockOut = [];
  for (let j = 0; j < nS; j++) if (perCount[j] >= 100) { stocksJudged++; const c = perHeld[j] / perCount[j]; if (c < 0.7 || c > 0.9) { stocksOutside++; stockOut.push(j); } }
  // checks
  const tOk = (st) => Math.abs(st.t ?? 0) <= T_TAIL;
  const se80 = pooled[1].cov.se;
  const gate = 2 * se80 <= 0.04;
  const tailTests = halves.every((hb) => hb.every((lb) => tOk(lb.lw) && tOk(lb.uw)));
  const c80 = 0.8 + pooled[1].cov.mean;
  const ci80 = [c80 - 1.645 * se80, c80 + 1.645 * se80];
  const ciOk = ci80[0] >= 0.76 && ci80[1] <= 0.84;
  const pointsOk = Math.abs(pooled[0].cov.mean) <= 0.05 && Math.abs(pooled[2].cov.mean) <= 0.025;
  const tailTol = [0.04, 0.03, 0.02];
  const tailRatesOk = pooled.every((lb, l) => Math.abs(lb.lw.mean) <= tailTol[l] && Math.abs(lb.uw.mean) <= tailTol[l]);
  const tercOk = terc.every((st) => Math.abs(st.mean) <= 0.06 && tOk(st)) && wild.every(tOk);
  const pmTooFew = pmX.length < 150;
  const pmOk = !pmTooFew && Math.abs(pm.mean) <= 0.08 && tOk(pm);
  const perStockOk = !stocks || stocksOutside <= 3;
  const rest = tailTests && ciOk && pointsOk && tailRatesOk && tercOk && pmOk && perStockOk; // (ii)-(vi)
  const calibrated = gate && rest;
  const verdict = !gate ? "too few to tell" : pmTooFew ? "too few to tell" : calibrated ? "calibrated" : "not calibrated";
  const checks = { i_powerGate: gate, ii_tailTests: tailTests, iii_ci80Inside: ciOk, iii_points50and95: pointsOk, iii_tailRates: tailRatesOk, iv_terciles: tercOk, vi_postMiss: pmOk, vi_postMissTooFew: pmTooFew };
  if (stocks) checks.v_perStock = perStockOk;
  const out = { verdict, calibrated, passesIItoVI: rest, checks, twoSe80: 2 * se80, ci80, weeks: W, seriesWeeks: n, postMissWeeks: pmX.length, stocksOutside, stocksJudged };
  if (light) {
    out.halfTwoSe80 = halves.map((hb) => 2 * hb[1].cov.se);
    if (cfg.perStockSe) {
      const xs = Array.from({ length: nS }, () => []);
      for (let k = 0; k < n; k++) xs[recs[k].j].push((miss(1, k) ? 0 : 1) - 0.8);
      out.perStockSe80 = xs.filter((x) => x.length >= 100).map((x) => stat(x, seedBase + 1).se);
    }
    return out;
  }
  // ---------- full report ----------
  const lvl = (lb) => ({ level: lb.level, seriesWeeks: lb.seriesWeeks, coverage: sr(lb.cov, lb.level), lowerMiss: [...sr(lb.lw, (1 - lb.level) / 2), lb.oL, sig(lb.exp, 5)], upperMiss: [...sr(lb.uw, (1 - lb.level) / 2), lb.oU, sig(lb.exp, 5)] });
  const dateK = (w) => dateOf(w);
  out.checks.ci80 = [sig(ci80[0], 4), sig(ci80[1], 4)];
  out.twoSe80 = sig(out.twoSe80, 4);
  out.ci80 = out.checks.ci80;
  out.halves = [0, 1].map((h) => ({ half: h + 1, from: W ? dateK(keys[h ? cut : 0]) : null, to: W ? dateK(keys[h ? W - 1 : cut - 1]) : null, weeks: h ? W - cut : cut, levels: halves[h].map(lvl) }));
  out.pooled = pooled.map(lvl);
  out.terciles = TERCILES.map((name, c) => { let cnt = 0, held = 0; for (let k = 0; k < n; k++) if (recs[k].gt === c) { cnt++; if (!miss(1, k)) held++; } return { tercile: name, seriesWeeks: cnt, held80: held, coverage80: sr(terc[c], 0.8), holds: Math.abs(terc[c].mean) <= 0.06 && tOk(terc[c]) }; });
  out.wildTails95 = [0, 1].map((side) => { let cnt = 0, m = 0; for (let k = 0; k < n; k++) if (recs[k].gt === 2) { cnt++; m += (side ? up : lo)[2][k]; } return { tail: side ? "upper" : "lower", seriesWeeks: cnt, observed: m, expected: sig(cnt * 0.025, 5), missRate: sr(wild[side], 0.025), holds: tOk(wild[side]) }; });
  out.postMiss = { calendarWeeks: pmX.length, seriesWeeks: pmSeriesWeeks, coverage80: sr(pm, 0.8), holds: pmOk, tooFew: pmTooFew };
  out.splitWeek = W ? dateK(keys[cut]) : null;
  out.meanWidth80 = sig(weekly(recs, wIndex, W, all, (k) => width80[k]).reduce((a, b) => a + b, 0) / Math.max(1, W), 5);
  out.intervalScore80 = sig(weekly(recs, wIndex, W, all, (k) => is80[k]).reduce((a, b) => a + b, 0) / Math.max(1, W), 5);
  // per series
  const names = cfg.series ? cfg.series.map((s) => s.id) : [];
  const perSeries = [];
  for (let j = 0; j < nS; j++) {
    const ks = [];
    for (let k = 0; k < n; k++) if (recs[k].j === j) ks.push(k);
    if (!ks.length) continue;
    const covs = LEVELS.map((p, l) => sig(ks.filter((k) => !miss(l, k)).length / ks.length, 4));
    const x80 = ks.map((k) => (miss(1, k) ? 0 : 1) - 0.8);
    const st = stat(x80, seedBase + 1);
    const hs = [0, 1].map((h) => { const kk = ks.filter(inHalf[h]); return [kk.length, kk.length ? sig(kk.filter((k) => !miss(1, k)).length / kk.length, 4) : null]; });
    perSeries.push({ series: names[j] ?? String(j), weeks: ks.length, coverage: covs, cov80SeNeweyWest: sig(st.seNeweyWest, 3), cov80SeBootstrap: sig(st.seBootstrap, 3), lowerMisses: LEVELS.map((p, l) => ks.reduce((a, k) => a + lo[l][k], 0)), upperMisses: LEVELS.map((p, l) => ks.reduce((a, k) => a + up[l][k], 0)), expectedEachTail: LEVELS.map((p) => sig((ks.length * (1 - p)) / 2, 4)), halves: hs, christoffersen80: christoffersen(ks.map((k) => miss(1, k))) });
  }
  out.perSeries = perSeries;
  if (stocks) out.perStockOutside = stockOut.map((j) => names[j] ?? String(j));
  out._hits = { lo, up, keys, wIndex };
  return out;
}
/** Plain share held / below / above for a subset (reported cuts: crises, v quintiles, seasons). */
export function simpleShares(recs, ev, keep) {
  let n = 0;
  const held = [0, 0, 0], below = [0, 0, 0], above = [0, 0, 0];
  for (let k = 0; k < recs.length; k++) {
    if (!keep(recs[k], k)) continue;
    n++;
    for (let l = 0; l < 3; l++) { const a = ev._hits.lo[l][k], b = ev._hits.up[l][k]; below[l] += a; above[l] += b; if (!a && !b) held[l]++; }
  }
  return { seriesWeeks: n, held: held.map((h) => (n ? sig(h / n, 4) : null)), below80: n ? sig(below[1] / n, 4) : null, above80: n ? sig(above[1] / n, 4) : null };
}
/** Calendar-pooled 80% coverage stat for a subset. */
export function subsetStat80(recs, ev, keep, seed) {
  const { lo, up, keys } = ev._hits;
  const kIdx = new Map(keys.map((k, i) => [k, i]));
  const x = weekly(recs, Int32Array.from(recs, (r) => kIdx.get(r.key)), keys.length, (k) => keep(recs[k], k), (k) => (lo[1][k] | up[1][k] ? 0 : 1) - 0.8);
  return sr(stat(x, seed), 0.8);
}
/** Short summary of an evaluation for comparators and placebos. */
export function summary(ev) {
  return {
    verdict: ev.verdict, passesIItoVI: ev.passesIItoVI, checks: ev.checks, weeks: ev.weeks, seriesWeeks: ev.seriesWeeks,
    pooled: ev.pooled.map((l) => [l.level, l.coverage[0], l.coverage[4], l.lowerMiss[0], l.upperMiss[0]]),
    halves80: ev.halves.map((h) => [h.half, h.levels[1].coverage[0], h.levels[1].coverage[4]]),
    terciles80: ev.terciles.map((t) => [t.tercile, t.coverage80[0], t.coverage80[5]]),
    wild95Tails: ev.wildTails95.map((t) => [t.tail, t.missRate[0], t.missRate[5]]),
    postMiss80: [ev.postMiss.calendarWeeks, ev.postMiss.coverage80[0], ev.postMiss.coverage80[5]],
    meanWidth80: ev.meanWidth80, intervalScore80: ev.intervalScore80,
    ...(ev.perStockOutside ? { perStockOutside: ev.perStockOutside, stocksJudged: ev.stocksJudged } : {}),
  };
}

// ---------------- synthetic processes for the power runs ----------------
export function normal(rnd) {
  let u = 0;
  while (u === 0) u = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}
const T5SCALE = Math.sqrt(3 / 5);
export function t5(rnd) {
  const z = normal(rnd);
  let chi = 0;
  for (let j = 0; j < 5; j++) { const g = normal(rnd); chi += g * g; }
  return (z / Math.sqrt(chi / 5)) * T5SCALE;
}
function dayGrid(series) {
  let lo = Infinity, hi = -Infinity;
  for (const s of series) { if (s.day[0] < lo) lo = s.day[0]; if (s.day[s.day.length - 1] > hi) hi = s.day[s.day.length - 1]; }
  const used = new Uint8Array(hi - lo + 1);
  for (const s of series) for (const d of s.day) used[d - lo] = 1;
  return { lo, used };
}
/** DECIDING DGP (EWMA-T exactly right): clipped 0.94/0.06 recursion, common factor m and own u, both unit-variance t(5). */
export function simEwma(series, rho, seed) {
  const rnd = mulberry32(seed);
  const { lo, used } = dayGrid(series);
  const m = new Float64Array(used.length);
  for (let d = 0; d < used.length; d++) if (used[d]) m[d] = t5(rnd);
  const a = Math.sqrt(rho), b = Math.sqrt(1 - rho);
  let steps = 0, clipped = 0;
  const out = series.map((s) => {
    const s2 = s.sdLong * s.sdLong, vmin = s2 / 4, vmax = 4 * s2;
    const r = new Float64Array(s.ret.length);
    let v = s2;
    for (let k = 0; k < r.length; k++) {
      r[k] = Math.sqrt(v) * (a * m[s.day[k] - lo] + b * t5(rnd));
      let vn = 0.94 * v + 0.06 * r[k] * r[k];
      steps++;
      if (vn < vmin) { vn = vmin; clipped++; } else if (vn > vmax) { vn = vmax; clipped++; }
      v = vn;
    }
    return r;
  });
  return { rets: out, clipShare: clipped / steps };
}
/** REPORTED DGP (model wrong): GARCH(1,1) t(5) market factor (0.08/0.90) and own part (0.05/0.93), unit long-run variance. */
export function simGarch(series, rho, seed) {
  const rnd = mulberry32(seed);
  const { lo, used } = dayGrid(series);
  const m = new Float64Array(used.length);
  let hv = 1;
  for (let d = 0; d < used.length; d++) if (used[d]) { const e = Math.sqrt(hv) * t5(rnd); m[d] = e; hv = (1 - 0.08 - 0.9) + 0.08 * e * e + 0.9 * hv; }
  const a = Math.sqrt(rho), b = Math.sqrt(1 - rho);
  const rets = series.map((s) => {
    const r = new Float64Array(s.ret.length);
    let h = 1;
    for (let k = 0; k < r.length; k++) {
      const e = Math.sqrt(h) * t5(rnd);
      h = (1 - 0.05 - 0.93) + 0.05 * e * e + 0.93 * h;
      r[k] = s.sdLong * (a * m[s.day[k] - lo] + b * e);
    }
    return r;
  });
  return { rets, clipShare: null };
}
/** Swap in simulated returns, keeping every date, removal and week structure. */
export function withReturns(series, rets) {
  return series.map((s, j) => ({ ...s, ret: rets[j], C: prefix(rets[j]) }));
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
export const median = (a) => { const s = [...a].filter(Number.isFinite).sort((x, y) => x - y); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export function stripPrivate(x) {
  if (Array.isArray(x)) return x.map(stripPrivate);
  if (x && typeof x === "object" && !ArrayBuffer.isView(x)) return Object.fromEntries(Object.entries(x).filter(([k]) => !k.startsWith("_")).map(([k, v]) => [k, stripPrivate(v)]));
  return x;
}

// ---------------- TypeScript writer (copied from xasset-ranges-lib.mjs) ----------------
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
