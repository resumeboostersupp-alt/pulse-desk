// Shared loaders and statistics for the two co-movement scripts:
//   scripts/backtest-comovement-search.mjs  (register id 2026-12-02-xasset-comovement-discover-confirm)
//   scripts/backtest-comovement-record.mjs  (register id 2026-12-02-xasset-comovement-record)
//
// Everything here reads only cached files under data/cache/ and checks each
// file's sha256 against the value written in research/register.json before it
// is used. No network.
//
// Copied code (unchanged in substance):
//   hac(), sharpeTest()            from scripts/backtest-lowvar.mjs
//   zip reader, seeded (mulberry32) and circular block bootstrap
//                                  from scripts/backtest-matched-risk.mjs
import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../", import.meta.url));
export const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
export const CUTOFF = "2026-11-27"; // Yahoo and Coinbase cutoff (entry 1 "returns")

// ---------- register and hashes ----------
export function registerEntry(id) {
  const reg = JSON.parse(readFileSync(`${ROOT}research/register.json`, "utf8"));
  const e = reg.entries.find((x) => x.id === id);
  if (!e) throw new Error(`Register entry ${id} not found.`);
  return e;
}
export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
/** Reads a cached file and stops on any sha256 mismatch. */
export function readPinned(file, expected, seen) {
  const buf = readFileSync(`${CACHE}${file}`);
  const got = sha256(buf);
  if (got !== expected) throw new Error(`STOP: sha256 mismatch for ${file}: expected ${expected}, got ${got}.`);
  if (seen) seen[file] = got;
  return buf;
}
/** Cross-checks a file's hash against any manifest in data/cache that lists it. */
export function manifestCheck(file, got) {
  const out = [];
  for (const m of ["xasset-ranges-manifest.json", "xasset-idx-manifest.json", "history-us-manifest.json", "history-world-manifest.json", "history-pred-manifest.json"]) {
    let j;
    try { j = JSON.parse(readFileSync(`${CACHE}${m}`, "utf8")); } catch { continue; }
    const files = j.files || {};
    const rec = Array.isArray(files) ? files.find((f) => f.file === file || f.name === file) : files[file];
    if (!rec) continue;
    const h = typeof rec === "string" ? rec : rec.sha256;
    if (!h) continue;
    if (h !== got) throw new Error(`STOP: ${file} hash ${got} differs from ${m} (${h}).`);
    out.push(m);
  }
  return out;
}

// ---------- dates ----------
const nyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
export const nyDate = (unixSec) => nyFmt.format(new Date((unixSec + 12 * 3600) * 1000));
export const utcDate = (unixSec) => new Date(unixSec * 1000).toISOString().slice(0, 10);
export const dayNum = (d) => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000);
export const weekIndex = (d) => Math.floor((dayNum(d) + 3) / 7); // Monday-based ISO weeks
export const weekday = (d) => new Date(dayNum(d) * 86400000).getUTCDay();
export const monthKey = (d) => d.slice(0, 7);
export const quarterKey = (d) => `${d.slice(0, 4)}Q${Math.floor((+d.slice(5, 7) - 1) / 3) + 1}`;
export const quarterIndex = (q) => +q.slice(0, 4) * 4 + (+q.slice(5) - 1);
export const monthIndex = (m) => +m.slice(0, 4) * 12 + (+m.slice(5, 7) - 1);
export const monthFromIndex = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
export const quarterFromIndex = (i) => `${Math.floor(i / 4)}Q${(i % 4) + 1}`;

// ---------- loaders ----------
/**
 * A series: sorted dates and log levels; `bad` holds dropped dates whose
 * neighbouring returns must not be bridged (CL=F 2020-04-20).
 */
function finish(name, rows, extra = {}) {
  rows.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  return { name, dates: rows.map((r) => r.d), lv: Float64Array.from(rows.map((r) => r.v)), bad: [], ...extra };
}

/**
 * Yahoo chart JSON. Date = New York calendar date of (timestamp + 12 h).
 * Null or non-positive values are dropped first (counted by reason), then the
 * later of two bars sharing a date is kept (counted). Rows after `cutoff` are cut.
 * mode: "adj" (ln adjclose), "close" (ln close), or "bond" (VUSTX/VFITX rule).
 */
export function loadYahoo(buf, name, { mode = "adj", cutoff = CUTOFF, badNonPositive = false } = {}) {
  const r = JSON.parse(buf.toString("utf8")).chart.result[0];
  const ts = r.timestamp;
  const q = r.indicators.quote[0];
  const adj = r.indicators.adjclose ? r.indicators.adjclose[0].adjclose : q.close;
  const drops = { null: 0, nullSunday: 0, nonPositive: 0, duplicateDate: 0, afterCutoff: 0 };
  const nonPositiveDates = [];
  const kept = new Map();
  for (let i = 0; i < ts.length; i++) {
    const d = nyDate(ts[i]);
    const c = q.close[i];
    const a = adj[i];
    const val = mode === "close" ? c : a;
    if (val == null || c == null || (mode === "bond" && a == null)) {
      drops.null++;
      if (weekday(d) === 0) drops.nullSunday++;
      continue;
    }
    if (!(val > 0) || !(c > 0)) {
      drops.nonPositive++;
      nonPositiveDates.push({ date: d, value: val });
      continue;
    }
    if (kept.has(d)) drops.duplicateDate++;
    kept.set(d, { d, close: c, adj: a, ts: ts[i] }); // later bar wins
  }
  let rows = [...kept.values()].sort((x, y) => x.ts - y.ts);
  const before = rows.length;
  rows = rows.filter((x) => x.d <= cutoff);
  drops.afterCutoff = before - rows.length;
  // dividends by NY date
  const divs = new Map();
  for (const ev of Object.values((r.events && r.events.dividends) || {})) divs.set(nyDate(ev.date), (divs.get(nyDate(ev.date)) || 0) + ev.amount);
  let out;
  const bondInfo = { distributions: 0, atLeast1pct: 0 };
  if (mode === "bond") {
    // NAV accrues income daily: close-to-close return, except the adjclose ratio on a distribution >= 1% of the previous close.
    const lv = [];
    let acc = 0;
    for (let i = 0; i < rows.length; i++) {
      if (i > 0) {
        const div = divs.get(rows[i].d);
        let ret = Math.log(rows[i].close / rows[i - 1].close);
        if (div != null) {
          bondInfo.distributions++;
          if (div >= 0.01 * rows[i - 1].close) {
            bondInfo.atLeast1pct++;
            ret = Math.log(rows[i].adj / rows[i - 1].adj);
          }
        }
        acc += ret;
      }
      lv.push(acc);
    }
    out = finish(name, rows.map((x, i) => ({ d: x.d, v: lv[i] })));
    out.adjLv = Float64Array.from(rows.map((x) => Math.log(x.adj))); // FALLS use adjclose levels
  } else {
    out = finish(name, rows.map((x) => ({ d: x.d, v: Math.log(mode === "close" ? x.close : x.adj) })));
  }
  out.drops = drops;
  out.nonPositiveDates = nonPositiveDates;
  if (badNonPositive) out.bad = nonPositiveDates.map((x) => x.date);
  out.bondInfo = mode === "bond" ? bondInfo : null;
  out.distributionDates = divs.size;
  out.symbol = r.meta.symbol;
  out.rawClose = mode !== "bond" ? null : null;
  out.closes = rows.map((x) => x.close);
  return out;
}

/** First file inside a zip, as text (copied from scripts/backtest-matched-risk.mjs). */
export function unzipText(zip) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error("not a zip file");
  const central = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(central + 10);
  const packed = zip.readUInt32LE(central + 20);
  const local = zip.readUInt32LE(central + 42);
  const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const body = zip.subarray(dataAt, dataAt + packed);
  return (method === 8 ? inflateRawSync(body) : body).toString("latin1");
}

/**
 * French daily CSV, first block only. `cols` are summed (percent), return = ln(1 + sum/100).
 * Returns { series, table } where table is the raw rows of the first block.
 */
export function frenchFirstBlock(text) {
  const lines = text.split(/\r?\n/);
  const head = lines.findIndex((l) => /^\s*,/.test(l) && l.split(",").length > 2);
  const cols = lines[head].split(",").map((c) => c.trim());
  const rows = [];
  let missing = 0;
  for (let i = head + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!/^\d{8}$/.test(cells[0])) break;
    const d = `${cells[0].slice(0, 4)}-${cells[0].slice(4, 6)}-${cells[0].slice(6, 8)}`;
    const vals = cells.slice(1).map(Number);
    rows.push({ d, vals });
  }
  return { cols: cols.slice(1), rows, missing };
}
export function frenchSeries(name, block, colNames) {
  const idx = colNames.map((c) => block.cols.indexOf(c));
  if (idx.some((i) => i < 0)) throw new Error(`${name}: missing column ${colNames}`);
  let acc = 0;
  const out = [];
  let missing = 0;
  for (const r of block.rows) {
    const v = idx.map((i) => r.vals[i]);
    if (v.some((x) => !Number.isFinite(x) || x <= -99)) { missing++; continue; }
    acc += Math.log(1 + v.reduce((a, b) => a + b, 0) / 100);
    out.push({ d: r.d, v: acc });
  }
  // The level before the first return is 0 at the day before; start the level series with the first day's level.
  const s = finish(name, out);
  s.drops = { missing };
  return s;
}

/** Coinbase candles [time, low, high, open, close, volume]; date = UTC date of the candle start. */
export function loadCoinbase(buf, name, cutoff = CUTOFF) {
  const j = JSON.parse(buf.toString("utf8"));
  const m = new Map();
  let dup = 0;
  let bad = 0;
  for (const c of j.candles) {
    const d = utcDate(c[0]);
    if (!(c[4] > 0)) { bad++; continue; }
    if (m.has(d)) dup++;
    m.set(d, { d, v: Math.log(c[4]) });
  }
  const rows = [...m.values()].filter((x) => x.d <= cutoff);
  const s = finish(name, rows);
  s.drops = { nonPositive: bad, duplicateDate: dup, afterCutoff: m.size - rows.length };
  return s;
}

/** Cboe CSV DATE,OPEN,HIGH,LOW,CLOSE with MM/DD/YYYY; level = ln(CLOSE). */
export function loadCboe(buf, name, cutoff = CUTOFF) {
  const lines = buf.toString("utf8").split(/\r?\n/).slice(1).filter(Boolean);
  const rows = [];
  let bad = 0;
  for (const l of lines) {
    const c = l.split(",");
    const [mm, dd, yy] = c[0].split("/");
    const d = `${yy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
    const v = Number(c[4]);
    if (!(v > 0)) { bad++; continue; }
    if (d <= cutoff) rows.push({ d, v: Math.log(v) });
  }
  const s = finish(name, rows);
  s.drops = { nonPositive: bad };
  return s;
}

/** Appends `tail` (log level) after `head`'s last date, continuing the level. */
export function appendSeries(name, head, tail, fromDate) {
  const rows = head.dates.map((d, i) => ({ d, v: head.lv[i] }));
  const last = rows[rows.length - 1];
  const j0 = tail.dates.findIndex((d) => d >= fromDate);
  let prevTail = tail.lv[j0 - 1];
  let acc = last.v;
  for (let j = j0; j < tail.dates.length; j++) {
    acc += tail.lv[j] - prevTail;
    prevTail = tail.lv[j];
    rows.push({ d: tail.dates[j], v: acc });
  }
  const s = finish(name, rows);
  s.appended = { from: tail.dates[j0], rows: tail.dates.length - j0 };
  return s;
}

// ---------- alignment ----------
/** Common dates of two series and their log levels. */
export function common(a, b) {
  const out = { dates: [], la: [], lb: [] };
  let i = 0;
  let j = 0;
  while (i < a.dates.length && j < b.dates.length) {
    if (a.dates[i] === b.dates[j]) {
      out.dates.push(a.dates[i]);
      out.la.push(a.lv[i]);
      out.lb.push(b.lv[j]);
      i++;
      j++;
    } else if (a.dates[i] < b.dates[j]) i++;
    else j++;
  }
  out.bad = [...a.bad, ...b.bad].sort();
  return out;
}
const spansBad = (bad, from, to) => bad.some((d) => d > from && d <= to);
/** Daily returns between consecutive common dates (dated by the later date). */
export function dailyPair(c) {
  const d = [];
  const x = [];
  const y = [];
  let droppedBad = 0;
  for (let k = 1; k < c.dates.length; k++) {
    if (c.bad.length && spansBad(c.bad, c.dates[k - 1], c.dates[k])) { droppedBad++; continue; }
    d.push(c.dates[k]);
    x.push(c.la[k] - c.la[k - 1]);
    y.push(c.lb[k] - c.lb[k - 1]);
  }
  return { dates: d, x, y, droppedBad };
}
/** Weekly: the last common date in each ISO week; returns between consecutive weekly dates. */
export function weeklyPair(c) {
  const wd = [];
  const wa = [];
  const wb = [];
  for (let k = 0; k < c.dates.length; k++) {
    const w = weekIndex(c.dates[k]);
    if (wd.length && weekIndex(wd[wd.length - 1]) === w) {
      wd[wd.length - 1] = c.dates[k];
      wa[wa.length - 1] = c.la[k];
      wb[wb.length - 1] = c.lb[k];
    } else {
      wd.push(c.dates[k]);
      wa.push(c.la[k]);
      wb.push(c.lb[k]);
    }
  }
  const dates = [];
  const x = [];
  const y = [];
  let droppedBad = 0;
  for (let k = 1; k < wd.length; k++) {
    if (c.bad.length && spansBad(c.bad, wd[k - 1], wd[k])) { droppedBad++; continue; }
    dates.push(wd[k]);
    x.push(wa[k] - wa[k - 1]);
    y.push(wb[k] - wb[k - 1]);
  }
  const skipped = wd.length ? weekIndex(wd[wd.length - 1]) - weekIndex(wd[0]) + 1 - wd.length : 0;
  return { dates, x, y, skipped, droppedBad, weekDates: wd };
}
/** Single-series daily log returns between its own consecutive dates. */
export function ownReturns(s) {
  const dates = [];
  const r = [];
  for (let k = 1; k < s.dates.length; k++) {
    if (s.bad.length && spansBad(s.bad, s.dates[k - 1], s.dates[k])) continue;
    dates.push(s.dates[k]);
    r.push(s.lv[k] - s.lv[k - 1]);
  }
  return { dates, r };
}

// ---------- stress state ----------
/** Type-7 quantile of a sorted array. */
export function q7(sorted, p) {
  const n = sorted.length;
  if (!n) return NaN;
  const h = (n - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.min(n - 1, lo + 1);
  return sorted[lo] + (h - lo) * (sorted[hi] - sorted[lo]);
}
export function quantile(list, p) {
  return q7([...list].sort((a, b) => a - b), p);
}
/**
 * S_t = sqrt(252 x mean of squared daily log returns over the 21 sessions ending t);
 * stressed if S_t > type-7 80th percentile of all earlier S (at least 1,260 earlier values).
 * Returns { dates, state } with state 1, 0 or null (unclassified).
 */
export function stressState(gspc) {
  const { dates, r } = ownReturns(gspc);
  const S = new Array(dates.length).fill(null);
  let ss = 0;
  for (let k = 0; k < r.length; k++) {
    ss += r[k] * r[k];
    if (k >= 21) ss -= r[k - 21] * r[k - 21];
    if (k >= 20) S[k] = Math.sqrt((252 * ss) / 21);
  }
  const sorted = [];
  const state = new Array(dates.length).fill(null);
  for (let k = 0; k < dates.length; k++) {
    if (S[k] == null) continue;
    if (sorted.length >= 1260) state[k] = S[k] > q7(sorted, 0.8) ? 1 : 0;
    // insert S[k]
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] < S[k]) lo = mid + 1;
      else hi = mid;
    }
    sorted.splice(lo, 0, S[k]);
  }
  return { dates, state, S };
}
/** State at the close of the last stress-series day strictly before `d` (applies to a return dated d). */
export function stateBefore(stress) {
  const { dates, state } = stress;
  return (d) => {
    let lo = 0;
    let hi = dates.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (dates[mid] < d) lo = mid + 1;
      else hi = mid;
    }
    return lo > 0 ? state[lo - 1] : null;
  };
}
/** State at the close of the last stress-series day on or before `d`. */
export function stateOnOrBefore(stress) {
  const { dates, state } = stress;
  return (d) => {
    let lo = 0;
    let hi = dates.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (dates[mid] <= d) lo = mid + 1;
      else hi = mid;
    }
    return lo > 0 ? state[lo - 1] : null;
  };
}
/** A week takes the state of the last trading day of the previous ISO week. */
export function weekStateFn(stress) {
  const byWeek = new Map();
  for (let k = 0; k < stress.dates.length; k++) byWeek.set(weekIndex(stress.dates[k]), stress.state[k]);
  const weeks = [...byWeek.keys()].sort((a, b) => a - b);
  return (d) => {
    const w = weekIndex(d);
    // the latest stress week strictly before w
    let lo = 0;
    let hi = weeks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (weeks[mid] < w) lo = mid + 1;
      else hi = mid;
    }
    if (lo === 0) return null;
    const pw = weeks[lo - 1];
    return pw === w - 1 ? byWeek.get(pw) : byWeek.get(pw); // previous week with trading
  };
}

// ---------- statistics ----------
export const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
export const sd = (list) => {
  const m = mean(list);
  return Math.sqrt(list.reduce((a, b) => a + (b - m) ** 2, 0) / (list.length - 1));
};
export function pearson(x, y) {
  const n = x.length;
  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sx += x[i]; sy += y[i]; sxx += x[i] * x[i]; syy += y[i] * y[i]; sxy += x[i] * y[i]; }
  return corrFromSums(n, sx, sy, sxx, syy, sxy);
}
export function corrFromSums(n, sx, sy, sxx, syy, sxy) {
  const cxy = sxy - (sx * sy) / n;
  const cxx = sxx - (sx * sx) / n;
  const cyy = syy - (sy * sy) / n;
  return cxy / Math.sqrt(cxx * cyy);
}
export const atanh = (r) => 0.5 * Math.log((1 + r) / (1 - r));

/** Long-run covariance of the columns of `y` (already centred), Bartlett weights up to `L`, divided by T. (copied from scripts/backtest-lowvar.mjs) */
export function hac(y, L) {
  const T = y.length;
  const k = y[0].length;
  const S = Array.from({ length: k }, () => new Array(k).fill(0));
  for (let lag = 0; lag <= L; lag++) {
    const w = lag === 0 ? 1 : 1 - lag / (L + 1);
    for (let t = lag; t < T; t++) {
      for (let a = 0; a < k; a++) {
        for (let b = 0; b < k; b++) {
          const v = y[t][a] * y[t - lag][b];
          S[a][b] += w * v / T;
          if (lag > 0) S[b][a] += w * v / T;
        }
      }
    }
  }
  return S;
}

/** Sharpe ratio of a minus Sharpe ratio of b, Ledoit-Wolf (2008) delta method with a Bartlett-kernel HAC. (copied from scripts/backtest-lowvar.mjs) */
export function sharpeTest(a, b, L) {
  const T = a.length;
  const m1 = mean(a);
  const m2 = mean(b);
  const g1 = mean(a.map((x) => x * x));
  const g2 = mean(b.map((x) => x * x));
  const v1 = g1 - m1 * m1;
  const v2 = g2 - m2 * m2;
  const sr1 = m1 / Math.sqrt(v1);
  const sr2 = m2 / Math.sqrt(v2);
  const grad = [g1 / v1 ** 1.5, -g2 / v2 ** 1.5, -m1 / (2 * v1 ** 1.5), m2 / (2 * v2 ** 1.5)];
  const Psi = hac(a.map((x, t) => [x - m1, b[t] - m2, x * x - g1, b[t] * b[t] - g2]), L);
  let v = 0;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) v += grad[i] * Psi[i][j] * grad[j];
  const se = Math.sqrt(v / T);
  const diff = sr1 - sr2;
  return { sharpe: sr1, marketSharpe: sr2, diff, se, t: diff / se, needed: 2 * se };
}

/** Mean of d with a Newey-West (Bartlett) SE at lag L, times the Harvey-Leybourne-Newbold factor (h = 1). */
export function dmTest(d, L) {
  const n = d.length;
  const m = mean(d);
  const S = hac(d.map((v) => [v - m]), L)[0][0];
  const se = Math.sqrt(S / n);
  const hln = Math.sqrt((n + 1 - 2 + 0) / n);
  const t = (m / se) * hln;
  return { mean: m, se, t, n, df: n - 1, hln, sdOfD: n > 1 ? sd(d) : null };
}

function invert(A) {
  const n = A.length;
  const M = A.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const v = M[c][c];
    if (Math.abs(v) < 1e-300) throw new Error("singular matrix");
    for (let j = 0; j < 2 * n; j++) M[c][j] /= v;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c];
      if (f) for (let j = 0; j < 2 * n; j++) M[r][j] -= f * M[c][j];
    }
  }
  return M.map((row) => row.slice(n));
}
/** OLS of y on [1, ...X columns] with a Newey-West (Bartlett, lag L) sandwich covariance. */
export function olsHac(y, cols, L) {
  const T = y.length;
  const X = y.map((_, t) => [1, ...cols.map((c) => c[t])]);
  const k = X[0].length;
  const XtX = Array.from({ length: k }, () => new Array(k).fill(0));
  const Xty = new Array(k).fill(0);
  for (let t = 0; t < T; t++) for (let a = 0; a < k; a++) {
    Xty[a] += X[t][a] * y[t];
    for (let b = 0; b < k; b++) XtX[a][b] += X[t][a] * X[t][b];
  }
  const inv = invert(XtX);
  const beta = inv.map((row) => row.reduce((s, v, j) => s + v * Xty[j], 0));
  const e = y.map((v, t) => v - X[t].reduce((s, x, j) => s + x * beta[j], 0));
  const S = hac(X.map((row, t) => row.map((x) => x * e[t])), L); // divided by T
  // V = (X'X)^-1 (T S) (X'X)^-1
  const mid = S.map((row) => row.map((v) => v * T));
  const tmp = inv.map((row) => mid[0].map((_, j) => row.reduce((s, v, l) => s + v * mid[l][j], 0)));
  const V = tmp.map((row) => inv[0].map((_, j) => row.reduce((s, v, l) => s + v * inv[l][j], 0)));
  const se = V.map((row, i) => Math.sqrt(row[i]));
  return { beta, se, t: beta.map((b, i) => b / se[i]), resid: e, n: T, k, df: T - k };
}

// Student t CDF via the regularised incomplete beta function.
function betacf(a, b, x) {
  const MAXIT = 300;
  const EPS = 3e-14;
  const FPMIN = 1e-300;
  let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}
function lgamma(z) {
  const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let x = z, y = z, tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (const c of g) ser += c / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}
function ibeta(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
}
/** P(T > t) for Student t with df degrees of freedom. */
export function tUpper(t, df) {
  const x = df / (df + t * t);
  const tail = 0.5 * ibeta(x, df / 2, 0.5);
  return t >= 0 ? tail : 1 - tail;
}
/** Inverse standard normal (Acklam). */
export function normInv(p) {
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
export function normCdf(z) {
  // Abramowitz-Stegun 7.1.26 via erf
  const t = 1 / (1 + 0.3275911 * Math.abs(z / Math.SQRT2));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** mulberry32 (copied from scripts/backtest-matched-risk.mjs `seeded`). */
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
/** Circular block bootstrap index draws (as in scripts/backtest-matched-risk.mjs `bootstrap`). */
export function blockIndices(n, block, random) {
  const pick = [];
  while (pick.length < n) {
    const start = Math.floor(random() * n);
    for (let k = 0; k < block && pick.length < n; k++) pick.push((start + k) % n);
  }
  return pick;
}

/**
 * Fast circular block bootstrap of a Pearson correlation (and optionally a
 * calm-versus-stressed Fisher-z difference) using prefix sums over the
 * circularly extended series. Same draws as blockIndices().
 */
export function prefixSums(x, y, n, block, w = null) {
  const m = n + block;
  const P = Array.from({ length: 6 }, () => new Float64Array(m + 1));
  for (let i = 0; i < m; i++) {
    const k = i % n;
    const on = w ? w[k] : 1;
    const a = x[k], b = y[k];
    P[0][i + 1] = P[0][i] + on;
    P[1][i + 1] = P[1][i] + on * a;
    P[2][i + 1] = P[2][i] + on * b;
    P[3][i + 1] = P[3][i] + on * a * a;
    P[4][i + 1] = P[4][i] + on * b * b;
    P[5][i + 1] = P[5][i] + on * a * b;
  }
  return P;
}
export function bootCorr(x, y, block, draws, seed) {
  const n = x.length;
  const P = prefixSums(x, y, n, block);
  const random = mulberry32(seed);
  const out = new Float64Array(draws);
  for (let b = 0; b < draws; b++) {
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, s5 = 0;
    let got = 0;
    while (got < n) {
      const start = Math.floor(random() * n);
      const len = Math.min(block, n - got);
      const e = start + len;
      s1 += P[1][e] - P[1][start]; s2 += P[2][e] - P[2][start]; s3 += P[3][e] - P[3][start];
      s4 += P[4][e] - P[4][start]; s5 += P[5][e] - P[5][start];
      got += len;
    }
    s0 = n;
    out[b] = corrFromSums(s0, s1, s2, s3, s4, s5);
  }
  return summarise(out);
}
/** Bootstrap of the stressed-minus-calm Fisher z difference, resampling (x, y, state) together. */
export function bootStressDiff(x, y, st, block, draws, seed) {
  const n = x.length;
  const ws = st.map((s) => (s === 1 ? 1 : 0));
  const wc = st.map((s) => (s === 0 ? 1 : 0));
  const Ps = prefixSums(x, y, n, block, ws);
  const Pc = prefixSums(x, y, n, block, wc);
  const random = mulberry32(seed);
  const out = new Float64Array(draws);
  let k = 0;
  for (let b = 0; b < draws; b++) {
    const s = [0, 0, 0, 0, 0, 0];
    const c = [0, 0, 0, 0, 0, 0];
    let got = 0;
    while (got < n) {
      const start = Math.floor(random() * n);
      const len = Math.min(block, n - got);
      const e = start + len;
      for (let j = 0; j < 6; j++) { s[j] += Ps[j][e] - Ps[j][start]; c[j] += Pc[j][e] - Pc[j][start]; }
      got += len;
    }
    if (s[0] < 4 || c[0] < 4) continue;
    out[k++] = atanh(corrFromSums(...s)) - atanh(corrFromSums(...c));
  }
  return summarise(out.subarray(0, k));
}
export function summarise(arr) {
  const v = Array.from(arr).filter(Number.isFinite).sort((a, b) => a - b);
  const m = mean(v);
  const se = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
  return { se, lo: q7(v, 0.025), hi: q7(v, 0.975), draws: v.length };
}

export const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
export const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
export const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e2) / 1e2);

/** Infer a TS type from a JSON value. Numbers that are null anywhere become "number | null". */
export function tsType(values, indent = "") {
  // values: array of samples of the same shape
  const nonNull = values.filter((v) => v !== null && v !== undefined);
  const hasNull = nonNull.length < values.length;
  if (!nonNull.length) return "null";
  const first = nonNull[0];
  let t;
  if (Array.isArray(first)) {
    const items = nonNull.flat();
    t = `${items.length ? wrapUnion(tsType(items, indent)) : "never"}[]`;
  } else if (typeof first === "object") {
    const keys = [];
    for (const v of nonNull) for (const k of Object.keys(v)) if (!keys.includes(k)) keys.push(k);
    const parts = keys.map((k) => {
      const vals = nonNull.map((v) => (k in v ? v[k] : undefined));
      const missing = vals.some((v) => v === undefined);
      const inner = tsType(vals.map((v) => (v === undefined ? null : v)), indent + "  ");
      const key = /^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k);
      return `${indent}  ${key}${missing ? "?" : ""}: ${inner};`;
    });
    t = `{\n${parts.join("\n")}\n${indent}}`;
  } else if (typeof first === "string") {
    const kinds = new Set(nonNull.map((v) => typeof v));
    t = kinds.size > 1 ? [...kinds].join(" | ") : "string";
  } else {
    const kinds = new Set(nonNull.map((v) => typeof v));
    t = [...kinds].join(" | ");
  }
  return hasNull ? `${wrapUnion(t)} | null` : t;
}
const wrapUnion = (t) => (t.includes("|") && !t.startsWith("{") ? `(${t})` : t);

// ---------- the 14 asset classes (entry 1 "assets") ----------
export const ASSETS = ["USL", "USS", "DEV", "EM", "LTSY", "ITSY", "RE", "GOLD", "COM", "OIL", "USD", "BTC", "TECH", "VIX"];
export const SYNC_NAMES = new Set(["SPY", "IWM", "EFA", "EEM", "TLT", "IEF", "VNQ", "GLD", "DBC", "USO", "UUP", "QQQ", "French US market", "French US small (Lo 30)", "^IXIC", "VGSIX"]);

/** Loads and hash-checks every file pinned in entry 1's provenance (plus extras), returns the series. */
export function loadAll(extra = {}) {
  const rec = registerEntry("2026-12-02-xasset-comovement-record");
  const prov = rec.provenance;
  const hashes = {};
  const manifests = {};
  const pin = (file, key = file) => {
    const h = prov[key] || extra[file];
    if (!h) throw new Error(`No pinned hash for ${file}`);
    const buf = readPinned(file, h, hashes);
    manifests[file] = manifestCheck(file, hashes[file]);
    return buf;
  };
  const y = (t, opts) => loadYahoo(pin(`xasset-yahoo-${t}.json`), t, opts);
  const F = {
    USL: y("SPY"), USS: y("IWM"), DEV: y("EFA"), EM: y("EEM"), LTSY: y("TLT"), ITSY: y("IEF"), RE: y("VNQ"),
    GOLD: y("GLD"), COM: y("DBC"), OIL: y("USO"), USD: y("UUP"), TECH: y("QQQ"),
  };
  const ffUS = frenchFirstBlock(unzipText(pin("history-us-french-F-F_Research_Data_Factors_daily.zip")));
  const ffME = frenchFirstBlock(unzipText(pin("history-us-french-Portfolios_Formed_on_ME_daily.zip")));
  const ffDEV = frenchFirstBlock(unzipText(pin("xasset-french-Developed_ex_US_3_Factors_Daily_CSV.zip")));
  const frenchUS = frenchSeries("French US market", ffUS, ["Mkt-RF", "RF"]);
  const L = {
    USL: appendSeries("French US market + SPY from 2026-10-01", frenchUS, F.USL, "2026-10-01"),
    USS: frenchSeries("French US small (Lo 30)", ffME, ["Lo 30"]),
    DEV: frenchSeries("French Developed ex US", ffDEV, ["Mkt-RF", "RF"]),
    EM: y("VEIEX"),
    LTSY: y("VUSTX", { mode: "bond" }),
    ITSY: y("VFITX", { mode: "bond" }),
    RE: y("VGSIX"),
    GOLD: y("GC_F"),
    COM: y("SPGSCI"),
    OIL: y("CL_F", { badNonPositive: true }),
    USD: y("DX-Y_NYB"),
    TECH: y("IXIC"),
  };
  L.GOLD.name = "GC=F"; L.COM.name = "^SPGSCI"; L.OIL.name = "CL=F"; L.USD.name = "DX-Y.NYB"; L.TECH.name = "^IXIC";
  const btc = loadCoinbase(pin("history-world-coinbase-BTC-USD-daily.json"), "Coinbase BTC-USD");
  F.BTC = btc; L.BTC = btc;
  const vix = loadCboe(pin("xasset-cboe-VIX.csv"), "Cboe VIX");
  F.VIX = vix; L.VIX = vix;
  // Yahoo ^VIX is a cross-check only; its hash is verified but it is not used for any figure.
  pin("xasset-yahoo-VIX.json", "xasset-yahoo-VIX.json (cross-check only)");
  const gspc = loadYahoo(pin("history-us-yahoo-GSPC-from1927.json"), "^GSPC from 1927", { mode: "close" });
  for (const k of Object.keys(F)) F[k].sync = ["SPY", "IWM", "EFA", "EEM", "TLT", "IEF", "VNQ", "GLD", "DBC", "USO", "UUP", "QQQ"].includes(F[k].name);
  for (const k of ["USL", "USS", "RE", "TECH"]) L[k].sync = true;
  for (const k of ["DEV", "EM", "LTSY", "ITSY", "GOLD", "COM", "OIL", "USD", "BTC", "VIX"]) L[k].sync = false;
  return { F, L, frenchUS, gspc, hashes, manifests, pin, ffUS };
}
export const isSync = (s) => s.sync === true;
