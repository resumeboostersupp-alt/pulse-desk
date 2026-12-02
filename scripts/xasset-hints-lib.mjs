// Shared code for the two "hints" tests registered on 2026-12-02:
//   2026-12-02-xasset-swing-within  (scripts/backtest-swing-within.mjs)
//   2026-12-02-xasset-flip-recal    (scripts/backtest-flip-recal.mjs)
//
// Reads only files already cached under data/cache/. No network.
// Everything here is copied from working scripts (seeded() and the zip reader from
// backtest-below-line-swing.mjs / backtest-flip-chance.mjs, normCdf and clusterStat
// from backtest-flip-chance.mjs), plus the fixed data rules written in the register
// entry and in data/cache/xasset-idx-manifest.json.
import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
export const ROOT = fileURLToPath(new URL("../", import.meta.url));
export const LAST_DAY = "2026-11-30";

/** The 23 deciding indexes, in the register's fixed order. */
export const DECIDING = ["N225", "FTSE", "GDAXI", "HSI", "FCHI", "AORD", "BVSP", "KS11", "GSPTSE", "TWII", "SSMI", "AEX", "BSESN", "MXX", "JKSE", "STI", "NZ50", "IBEX", "FTSEMIB.MI", "BFX", "ATX", "KLSE", "000001.SS"];
export const DEVELOPED = ["N225", "FTSE", "GDAXI", "HSI", "FCHI", "AORD", "GSPTSE", "SSMI", "AEX", "STI", "NZ50", "IBEX", "FTSEMIB.MI", "BFX", "ATX"];
export const EMERGING = ["BVSP", "KS11", "TWII", "BSESN", "MXX", "JKSE", "KLSE", "000001.SS"];
/** Indexes whose own-country ETF (EWJ, EWU, EWG, EWC, EWA) was read for these questions from 1996-04. */
export const ETF_SEEN = ["N225", "FTSE", "GDAXI", "GSPTSE", "AORD"];
export const ETF_FROM = "1996-04";
export const SPLIT = "2009-07";
export const FX_COUNTRIES = ["Australia", "Brazil", "Canada", "Denmark", "Euro", "India", "Japan", "Malaysia", "Mexico", "New Zealand", "Norway", "Singapore", "South Africa", "South Korea", "Sweden", "Switzerland", "Taiwan", "Thailand", "United Kingdom"];
export const FX_AS_QUOTED = ["Australia", "Euro", "New Zealand", "United Kingdom"]; // already US dollars per unit; the rest are inverted

// ---------------------------------------------------------------- small maths
export const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
export const sdOf = (list) => {
  const m = mean(list);
  return Math.sqrt(list.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, list.length - 1));
};
export const median = (list) => {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  return s.length % 2 ? s[s.length >> 1] : (s[(s.length >> 1) - 1] + s[s.length >> 1]) / 2;
};
/** mulberry32, exactly as seeded() in scripts/backtest-below-line-swing.mjs. */
export function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Normal CDF via erf (Abramowitz and Stegun 7.1.26), copied exactly from backtest-flip-chance.mjs. */
export function normCdf(z) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}
/** Sum-by-calendar-month statistics: ratio mean and its cluster standard error (copied exactly from backtest-flip-chance.mjs). */
export function clusterStat(byMonth) {
  const months = [...byMonth.values()];
  const S = months.reduce((a, m) => a + m.s, 0);
  const N = months.reduce((a, m) => a + m.n, 0);
  const M = months.length;
  const m = N ? S / N : 0;
  const v = M > 1 ? (M / (M - 1)) * months.reduce((a, x) => a + (x.s - m * x.n) ** 2, 0) : 0;
  const se = N ? Math.sqrt(v) / N : 0;
  return { mean: m, se, t: se > 0 ? m / se : 0, count: N, months: M, smallestDetectable: 2 * se };
}
/** Newey-West mean of a monthly list (as nw() in backtest-below-line-swing.mjs). */
export function nw(list, lags) {
  const n = list.length;
  if (n < 3) return { mean: n ? mean(list) : null, se: null, t: null, count: n };
  const m = mean(list);
  const e = list.map((x) => x - m);
  let v = e.reduce((a, b) => a + b * b, 0) / n;
  for (let l = 1; l <= lags; l++) {
    let g = 0;
    for (let t = l; t < n; t++) g += e[t] * e[t - l];
    v += 2 * (1 - l / (lags + 1)) * (g / n);
  }
  const se = Math.sqrt(Math.max(0, v) / n);
  return { mean: m, se, t: se > 0 ? m / se : null, count: n };
}
/** Bartlett long-run variance of a dense monthly series c (sum, not mean): V(L) = sum c^2 + 2 sum_l (1 - l/(L+1)) sum c_m c_(m-l). */
export function hacV(c, L) {
  let v = 0;
  for (let m = 0; m < c.length; m++) v += c[m] * c[m];
  for (let l = 1; l <= L; l++) {
    let g = 0;
    for (let m = l; m < c.length; m++) g += c[m] * c[m - l];
    v += 2 * (1 - l / (L + 1)) * g;
  }
  return v;
}

export const monthNum = (day) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
export const monthStr = (n) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
export const dayNum = (day) => Math.round(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / 86400000);
export const SPLIT_M = monthNum(`${SPLIT}-01`);
export const ETF_M = monthNum(`${ETF_FROM}-01`);

/** Weekdays after `day` up to and including monthEndCheck(day) (the last weekday of the month). */
export function weekdaysLeft(day, monthEndCheck) {
  const end = dayNum(monthEndCheck(day));
  let n = 0;
  for (let d = dayNum(day) + 1; d <= end; d++) {
    // 1970-01-01 was a Thursday (4). Wrapped to 0..6 so days before 1970 (negative d, the US industries
    // from 1926) are not miscounted: a plain (d + 4) % 7 is negative there and counted Saturdays as weekdays.
    const w = (((d + 4) % 7) + 7) % 7;
    if (w !== 0 && w !== 6) n++;
  }
  return n;
}

// ---------------------------------------------------------------- hashes
export const sha256Of = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
export const sha256Text = (text) => createHash("sha256").update(text).digest("hex");
let manifestHashes = null;
/** sha256 for a cached file from any data/cache/*manifest*.json that lists it, or null. */
export function manifestHash(basename) {
  if (!manifestHashes) {
    manifestHashes = new Map();
    for (const f of readdirSync(CACHE).filter((x) => /manifest.*\.json$/.test(x))) {
      const walk = (o) => {
        if (!o || typeof o !== "object") return;
        if (Array.isArray(o)) return o.forEach(walk);
        const p = o.path ?? o.file;
        if (typeof p === "string" && typeof o.sha256 === "string") {
          const b = p.split("/").at(-1);
          if (!manifestHashes.has(b)) manifestHashes.set(b, { sha256: o.sha256, manifest: f });
        }
        Object.values(o).forEach(walk);
      };
      walk(JSON.parse(readFileSync(`${CACHE}${f}`, "utf8")));
    }
  }
  return manifestHashes.get(basename) ?? null;
}
/** Verify a cached file against its manifest hash (stop on mismatch); returns { file, sha256, manifest, checked }. */
export function checkedHash(basename, required = true) {
  const actual = sha256Of(`${CACHE}${basename}`);
  const m = manifestHash(basename);
  if (!m) {
    if (required) throw new Error(`No manifest hash for ${basename}. Stop.`);
    return { file: basename, sha256: actual, manifest: null, checked: false };
  }
  if (m.sha256 !== actual) throw new Error(`sha256 MISMATCH for ${basename}: manifest ${m.sha256}, file ${actual}. Stop.`);
  return { file: basename, sha256: actual, manifest: m.manifest, checked: true };
}

// ---------------------------------------------------------------- zip reader (as in backtest-flip-chance.mjs)
export function zipText(path) {
  const zip = readFileSync(path);
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error(`${path} is not a zip file.`);
  const central = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(central + 10);
  const packed = zip.readUInt32LE(central + 20);
  const local = zip.readUInt32LE(central + 42);
  const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const body = zip.subarray(dataAt, dataAt + packed);
  return (method === 8 ? inflateRawSync(body) : body).toString("latin1");
}

// ---------------------------------------------------------------- the record rules
/**
 * rows: [{ date, close }] valid (close > 0), ascending, unique dates.
 * Reset break: a calendar month between the series' first and last month with fewer than 10 valid closes (none included),
 * or holding a session whose previous valid close is more than 15 calendar days earlier; the whole month is cut and the
 * record restarts with the first valid close of the next month. extraBreaks: months forced to be breaks (WTI 2020-04).
 * Stale month: 3 or more closes equal to the previous valid close (scored nowhere; the record is not cut).
 */
export function buildRecord(id, rows, extraBreaks = []) {
  if (!rows.length) return { id, segments: [], breakMonths: [], staleMonths: new Set(), rows: 0 };
  for (let i = 1; i < rows.length; i++) if (rows[i].date <= rows[i - 1].date) throw new Error(`${id}: dates not strictly ascending at ${rows[i].date}. Stop.`);
  const m0 = monthNum(rows[0].date);
  const m1 = monthNum(rows.at(-1).date);
  const count = new Map();
  for (const r of rows) count.set(monthNum(r.date), (count.get(monthNum(r.date)) ?? 0) + 1);
  const brk = new Set(extraBreaks.map((s) => monthNum(`${s}-01`)));
  for (let m = m0; m <= m1; m++) if ((count.get(m) ?? 0) < 10) brk.add(m);
  const stale = new Map();
  for (let i = 1; i < rows.length; i++) {
    if (dayNum(rows[i].date) - dayNum(rows[i - 1].date) > 15) brk.add(monthNum(rows[i].date));
    if (rows[i].close === rows[i - 1].close) stale.set(monthNum(rows[i].date), (stale.get(monthNum(rows[i].date)) ?? 0) + 1);
  }
  const staleMonths = new Set([...stale.entries()].filter(([, n]) => n >= 3).map(([m]) => m));
  const segments = [];
  let cur = null;
  let lastM = null;
  for (const r of rows) {
    const m = monthNum(r.date);
    if (brk.has(m)) {
      cur = null;
      continue;
    }
    if (!cur || (lastM !== m && lastM !== m - 1)) {
      cur = { dates: [], closes: [] };
      segments.push(cur);
    }
    cur.dates.push(r.date);
    cur.closes.push(r.close);
    lastM = m;
  }
  return { id, segments, breakMonths: [...brk].sort((a, b) => a - b), staleMonths, rows: rows.length, first: rows[0].date, last: rows.at(-1).date };
}

/** Yahoo chart JSON -> rows by the fixed rules (quote close, local date = timestamp + gmtoffset, cut after LAST_DAY). */
export function yahooRows(json, { symbol, muhurat = false, from = null, keepLastOnDuplicate = false } = {}) {
  const r = json.chart.result[0];
  const off = r.meta.gmtoffset ?? 0;
  const close = r.indicators.quote[0].close;
  const out = [];
  let dropped = { muhurat: [], before: 0, after: 0, invalid: 0 };
  r.timestamp.forEach((ts, i) => {
    const c = close[i];
    const local = new Date((ts + off) * 1000);
    const date = local.toISOString().slice(0, 10);
    if (date > LAST_DAY) {
      dropped.after++;
      return;
    }
    if (c == null || !Number.isFinite(c) || !(c > 0)) {
      dropped.invalid++;
      return;
    }
    if (from && date < from) {
      dropped.before++;
      return;
    }
    if (muhurat) {
      const dow = local.getUTCDay();
      if (dow === 0 || dow === 6 || local.getUTCHours() >= 17) {
        dropped.muhurat.push(date);
        return;
      }
    }
    out.push({ date, close: c });
  });
  dropped.duplicates = [];
  for (let i = out.length - 1; i > 0; i--) {
    if (out[i].date !== out[i - 1].date) continue;
    if (!keepLastOnDuplicate) throw new Error(`${symbol}: two valid rows share ${out[i].date}. Stop.`);
    dropped.duplicates.push(out[i].date);
    out.splice(i - 1, 1);
  }
  return { rows: out, dropped };
}

/** One deciding index: hash check, rules, record. */
export function loadIndex(symbol) {
  const file = `xasset-yahoo-idx-${symbol}.json`;
  const hash = checkedHash(file);
  const json = JSON.parse(readFileSync(`${CACHE}${file}`, "utf8"));
  const { rows, dropped } = yahooRows(json, { symbol, muhurat: symbol === "BSESN", from: symbol === "BVSP" ? "1994-07-01" : null });
  const rec = buildRecord(symbol, rows);
  rec.hash = hash;
  rec.dropped = dropped;
  const man = JSON.parse(readFileSync(`${CACHE}xasset-idx-manifest.json`, "utf8")).files.find((f) => f.path.endsWith(file));
  rec.manifestShape = man?.scorableShape ?? null;
  return rec;
}

/** FX arm (PARTLY SEEN): Fed H.10 via the datahub mirror, 19 currencies as US dollars per unit of foreign currency. */
export function loadFx() {
  const file = "history-world-github-exchange-rates-daily.csv";
  const hash = checkedHash(file);
  const by = new Map(FX_COUNTRIES.map((c) => [c, []]));
  let blank = 0;
  for (const line of readFileSync(`${CACHE}${file}`, "utf8").split(/\r?\n/).slice(1)) {
    const [date, country, v] = line.split(",");
    if (!by.has(country)) continue;
    const x = Number(v);
    if (v == null || v === "" || !Number.isFinite(x) || !(x > 0)) {
      blank++;
      continue;
    }
    if (date > LAST_DAY) continue;
    by.get(country).push({ date, close: FX_AS_QUOTED.includes(country) ? x : 1 / x });
  }
  const records = FX_COUNTRIES.map((c) => {
    const rows = by.get(c).sort((a, b) => (a.date < b.date ? -1 : 1));
    return buildRecord(`FX ${c}`, rows);
  });
  return { records, hash, blank };
}

/** OIL arm (PARTLY SEEN): EIA WTI and Brent daily spot; WTI 2020-04 is a reset break (2020-04-20 settled below zero). */
export function loadOil() {
  const out = [];
  const hashes = [];
  for (const [name, file, extra] of [["WTI", "history-world-github-oil-prices-wti-daily.csv", ["2020-04"]], ["Brent", "history-world-github-oil-prices-brent-daily.csv", []]]) {
    hashes.push(checkedHash(file));
    const rows = [];
    for (const line of readFileSync(`${CACHE}${file}`, "utf8").split(/\r?\n/).slice(1)) {
      const [date, v] = line.split(",");
      const x = Number(v);
      if (!date || !Number.isFinite(x) || !(x > 0) || date > LAST_DAY) continue;
      rows.push({ date, close: x });
    }
    out.push(buildRecord(`OIL ${name}`, rows, extra));
  }
  return { records: out, hashes };
}

/** GOLD arm (PARTLY SEEN): COMEX front month GC=F close, not roll-adjusted. */
export function loadGold() {
  const file = "history-world-yahoo-GC_F.json";
  const hash = checkedHash(file);
  const { rows, dropped } = yahooRows(JSON.parse(readFileSync(`${CACHE}${file}`, "utf8")), { symbol: "GC=F", keepLastOnDuplicate: true });
  return { records: [buildRecord("GOLD GC=F", rows)], hash, duplicateDates: dropped.duplicates };
}

/**
 * Month table of a record: per month (keyed by month number) the month-end close E, the state at that month end
 * (0 above / 1 below the ten-month line, ten consecutive month ends in one segment), the swing x (0.5 ln sample
 * variance of the month's returns, >= 10 returns, not stale, > 0), and the number of returns.
 * rets (optional): replacement returns per segment (same shape as the segment's closes; index 0 unused).
 */
export function monthTable(rec, rets = null) {
  const state = new Map();
  const x = new Map();
  rec.segments.forEach((seg, si) => {
    const r = rets ? rets[si] : null;
    let level = 1;
    const ends = []; // [month, level]
    let curM = null;
    let n = 0;
    let s1 = 0;
    let s2 = 0;
    const closeMonth = () => {
      if (curM == null) return;
      if (n >= 10 && !rec.staleMonths.has(curM)) {
        const v = (s2 - (s1 * s1) / n) / (n - 1);
        if (v > 0) x.set(curM, 0.5 * Math.log(v));
      }
    };
    for (let t = 0; t < seg.dates.length; t++) {
      const m = monthNum(seg.dates[t]);
      if (m !== curM) {
        closeMonth();
        curM = m;
        n = 0;
        s1 = 0;
        s2 = 0;
      }
      if (t > 0) {
        const ret = r ? r[t] : seg.closes[t] / seg.closes[t - 1] - 1;
        level *= 1 + ret;
        n++;
        s1 += ret;
        s2 += ret * ret;
      }
      if (t + 1 === seg.dates.length || monthNum(seg.dates[t + 1]) !== m) ends.push([m, r ? level : seg.closes[t]]);
    }
    closeMonth();
    for (let k = 9; k < ends.length; k++) {
      let s = 0;
      for (let q = k - 9; q <= k; q++) s += ends[q][1];
      state.set(ends[k][0], ends[k][1] > s / 10 ? 0 : 1);
    }
  });
  return { state, x };
}

/** Observations (i, m): state at m-1 and swing at m, m within [lo, hi] month numbers. */
export function observations(tables, lo, hi) {
  const obs = [];
  tables.forEach((tb, i) => {
    for (const [m, x] of tb.x) {
      if (m < lo || m > hi) continue;
      const st = tb.state.get(m - 1);
      if (st === undefined) continue;
      obs.push({ i, m, below: st, x });
    }
  });
  return obs;
}

/**
 * The registered within-series gap. obs: [{i, m, below, x}]. Range [m0, m1] of calendar months for the SE.
 * Index i enters only with >= 12 below and >= 12 above observations. Returns Dbar, SE = sqrt(max(V12, V24)), t.
 */
export function withinGap(obs, m0, m1, names = null) {
  const per = new Map();
  for (const o of obs) {
    let p = per.get(o.i);
    if (!p) per.set(o.i, (p = { B: [], A: [] }));
    (o.below ? p.B : p.A).push(o);
  }
  const entering = [];
  const perIndex = [];
  for (const [i, p] of [...per.entries()].sort((a, b) => a[0] - b[0])) {
    const mB = mean(p.B.map((o) => o.x));
    const mA = mean(p.A.map((o) => o.x));
    const enters = p.B.length >= 12 && p.A.length >= 12;
    perIndex.push({ index: names ? names[i] : String(i), D: enters ? mB - mA : null, below: p.B.length, above: p.A.length, enters });
    if (enters) entering.push({ p, mB, mA });
  }
  const K = entering.length;
  if (!K) return { K: 0, Dbar: null, se: null, t: null, se12: null, se24: null, t12: null, t24: null, months: m1 - m0 + 1, perIndex };
  const Dbar = mean(entering.map((e) => e.mB - e.mA));
  const c = new Float64Array(m1 - m0 + 1);
  for (const { p, mB, mA } of entering) {
    for (const o of p.B) c[o.m - m0] += (o.x - mB) / p.B.length / K;
    for (const o of p.A) c[o.m - m0] -= (o.x - mA) / p.A.length / K;
  }
  const se12 = Math.sqrt(Math.max(0, hacV(c, 12)));
  const se24 = Math.sqrt(Math.max(0, hacV(c, 24)));
  const se = Math.max(se12, se24);
  return { K, Dbar, se, t: se > 0 ? Dbar / se : null, se12, se24, t12: se12 > 0 ? Dbar / se12 : null, t24: se24 > 0 ? Dbar / se24 : null, months: m1 - m0 + 1, perIndex };
}

/** Plain-text number helpers. */
export const f = (x, d = 3) => (x == null || Number.isNaN(x) ? "n/a" : x.toFixed(d));
export const pc = (x, d = 1) => (x == null || Number.isNaN(x) ? "n/a" : `${(100 * x).toFixed(d)}%`);

// ---------------------------------------------------------------- results-file type text
/**
 * A TypeScript type text that matches a JSON value exactly. Object shapes in an array are merged; a key that is
 * null in one element and a number in another becomes "number | null"; keys named in `nullable` are always
 * "number | null" when they hold a number or null.
 */
export function tsType(value, nullable = new Set(), indent = "") {
  const kind = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
  const merge = (list, key) => {
    const kinds = new Set(list.map(kind));
    const parts = [];
    const nonNull = list.filter((v) => v !== null);
    if (kinds.has("object")) parts.push(objType(nonNull.filter((v) => kind(v) === "object")));
    if (kinds.has("array")) parts.push(arrType(nonNull.filter((v) => kind(v) === "array").flat()));
    for (const k of ["number", "string", "boolean"]) if (kinds.has(k)) parts.push(k);
    if (key && nullable.has(key) && (kinds.has("number") || kinds.has("null")) && !parts.includes("number")) parts.push("number");
    if (kinds.has("null") || (key && nullable.has(key) && parts.length === 1 && parts[0] === "number")) parts.push("null");
    return parts.length ? [...new Set(parts)].join(" | ") : "null";
  };
  const arrType = (items) => {
    if (!items.length) return "never[]";
    const t = merge(items, null);
    return t.includes(" ") && !t.startsWith("{") ? `(${t})[]` : `${t}[]`;
  };
  const objType = (objs) => {
    const keys = [];
    for (const o of objs) for (const k of Object.keys(o)) if (!keys.includes(k)) keys.push(k);
    const lines = keys.map((k) => {
      const vals = objs.map((o) => (k in o ? o[k] : undefined));
      const present = vals.filter((v) => v !== undefined);
      const opt = present.length < objs.length ? "?" : "";
      const name = /^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k);
      return `${name}${opt}: ${merge(present, k)}`;
    });
    return `{ ${lines.join("; ")} }`;
  };
  return merge([value], null);
}
