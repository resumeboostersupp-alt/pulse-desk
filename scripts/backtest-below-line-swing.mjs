// After a fund closes a month below its ten-month line, does the next month
// swing more than after a month that closed above it?
//
//   node scripts/backtest-below-line-swing.mjs
//
// Register id: 2026-12-01-below-line-swing (research/register.json), written
// down on 2026-12-01 before any of this data was read. Test 41.
//
// The ten-month rule reads a series as "out" when its month-end close is below
// the average of its last ten month-end closes (that close included), exactly
// as compare-fund-trend.mjs line 55 does. This script asks what "out" has
// meant afterwards. For each series and each month: the state at the previous
// month end (below or above the line), and the log of that month's daily
// standard deviation (its "swing"). Within each calendar month the below
// series' average log swing minus the above series' is one number; months are
// the unit. The standard error uses a one-month Newey-West lag. Two samples,
// each split at its middle month:
//   funds       the nine funds plus the twelve R2 funds (Yahoo adjusted closes)
//   industries  Kenneth French's 49 US industries, value-weighted, daily
// PASS only if the below-state swing is higher by 2 SE in both halves of the
// funds AND both halves of the industries. Otherwise: "no clear swing difference".
//
// Before any real comparison, the script runs the same measure on memoryless
// placebo paths (each day's returns redrawn at random from the record, so no
// calm or stormy spells can persist) and prints the smallest effect each half
// could have detected. Also reported, as the entry requires: the next 1, 3 and
// 12-month return over T-bills below against above; the worst-5% month in each
// state; exits and distinct exit months per half.
//
// Downloads are cached under data/cache/below-line-swing-*. The French daily
// factors file already cached by backtest-matched-risk.mjs is read, not rewritten.
// Writes src/lib/below-line-swing-results.ts.
import { inflateRawSync } from "node:zlib";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => new URL(p, import.meta.url).href;
const { PORTFOLIO_ASSETS } = await import(at("../src/lib/portfolio.ts"));
const register = JSON.parse(readFileSync(fileURLToPath(new URL("../research/register.json", import.meta.url)), "utf8")).entries.find((e) => e.id === "2026-12-01-below-line-swing");
if (!register) throw new Error("The registered test is missing from research/register.json.");

const REGISTER_ID = register.id;
const REGISTERED = register.registered;
const BASE = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/";
const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
const PREFIX = "below-line-swing-";
const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const GAP_MS = 450; // at least 400 ms between requests
const NINE = PORTFOLIO_ASSETS.map(([s]) => s);
const TWELVE = "QQQ DIA MDY EWJ EWG EWU EWC EWA LQD HYG SLV USO".split(" "); // the R2 funds, as in backtest-pullback-repeat.mjs
const CASH = "BIL";
const LINE_MONTHS = 10;
const MIN_DAYS = 10; // fewest daily returns for a month's swing to count
const PATHS = 200; // memoryless placebo paths per sample
const HORIZONS = [1, 3, 12];
const LAGS = { swing: 1, 1: 1, 3: 2, 12: 11 };

mkdirSync(CACHE, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const refused = [];
let lastRequest = 0;
async function polite(url, options) {
  const wait = lastRequest + GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequest = Date.now();
  return fetch(url, options);
}

// ---------------------------------------------------------------- French files (zip reader as in backtest-matched-risk.mjs)
async function frenchLines(file, alsoRead = []) {
  for (const path of [`${CACHE}${PREFIX}${file}.csv`, ...alsoRead]) if (existsSync(path)) return readFileSync(path, "latin1").split(/\r?\n/);
  const res = await polite(`${BASE}${file}_CSV.zip`, { signal: AbortSignal.timeout(180000) });
  if (res.status === 429 || res.status === 403) {
    refused.push(`mba.tuck.dartmouth.edu answered ${res.status}`);
    throw new Error(`The data library refused the request (${res.status}). Stop; do not retry.`);
  }
  if (!res.ok) throw new Error(`The data library answered ${res.status} for ${file}.`);
  const zip = Buffer.from(await res.arrayBuffer());
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) {
    refused.push("mba.tuck.dartmouth.edu sent something that is not a zip (possible bot challenge)");
    throw new Error(`${file} is not a zip file. Stop; do not retry.`);
  }
  const central = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(central + 10);
  const packed = zip.readUInt32LE(central + 20);
  const local = zip.readUInt32LE(central + 42);
  const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const body = zip.subarray(dataAt, dataAt + packed);
  const text = (method === 8 ? inflateRawSync(body) : body).toString("latin1");
  writeFileSync(`${CACHE}${PREFIX}${file}.csv`, text, "latin1");
  return text.split(/\r?\n/);
}

/** French daily RF: Map YYYY-MM-DD -> fraction. */
function parseRf(lines) {
  const head = lines.findIndex((line) => /Mkt-RF/.test(line));
  const cols = lines[head].split(",").map((c) => c.trim());
  const iR = cols.indexOf("RF");
  const out = new Map();
  for (let i = head + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!/^\d{8}$/.test(cells[0])) break;
    const r = Number(cells[iR]);
    if (Number.isFinite(r) && r > -99) out.set(`${cells[0].slice(0, 4)}-${cells[0].slice(4, 6)}-${cells[0].slice(6)}`, r / 100);
  }
  return out;
}

/** The first (value-weighted) daily table of the 49 industries: { names, days, rets[k][t] } with NaN for -99.99. */
function parseIndustries(lines) {
  const title = lines.findIndex((line) => /Average Value Weighted Returns/i.test(line));
  if (title < 0) throw new Error("Value-weighted table not found in the 49-industry file.");
  let head = title + 1;
  while (!lines[head].trim().startsWith(",")) head++;
  const names = lines[head].split(",").slice(1).map((c) => c.trim());
  const days = [];
  const rets = names.map(() => []);
  let missing = 0;
  for (let i = head + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!/^\d{8}$/.test(cells[0])) break;
    days.push(`${cells[0].slice(0, 4)}-${cells[0].slice(4, 6)}-${cells[0].slice(6)}`);
    names.forEach((_, k) => {
      const v = Number(cells[k + 1]);
      const bad = !Number.isFinite(v) || v <= -99;
      if (bad) missing++;
      rets[k].push(bad ? NaN : v / 100);
    });
  }
  return { names, days, rets, missing };
}

// ---------------------------------------------------------------- Yahoo (as in compare-fund-trend.mjs)
async function yahoo(symbol) {
  const cached = `${CACHE}${PREFIX}yahoo-${symbol}.json`;
  if (existsSync(cached)) return JSON.parse(readFileSync(cached, "utf8"));
  const res = await polite(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&period1=0&period2=${Math.floor(Date.now() / 1000)}`, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
  if (res.status === 429 || res.status === 403) {
    refused.push(`query1.finance.yahoo.com answered ${res.status} for ${symbol}`);
    throw new Error(`Yahoo refused the request (${res.status}). Stop; do not retry.`);
  }
  if (!res.ok) throw new Error(`Yahoo ${res.status} for ${symbol}`);
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    refused.push(`query1.finance.yahoo.com sent a non-JSON page for ${symbol} (possible bot challenge)`);
    throw new Error("Yahoo answered with something other than data. Stop; do not retry.");
  }
  const r = json.chart.result[0];
  const adj = r.indicators.adjclose?.[0]?.adjclose ?? [];
  const closes = [];
  r.timestamp.forEach((stamp, i) => {
    if (adj[i] != null && Number.isFinite(adj[i]) && adj[i] > 0) closes.push([new Date(stamp * 1000).toISOString().slice(0, 10), adj[i]]);
  });
  writeFileSync(cached, JSON.stringify(closes));
  return closes;
}

// ---------------------------------------------------------------- small statistics
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const sdOf = (list) => {
  const m = mean(list);
  return Math.sqrt(list.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, list.length - 1));
};
/** Mean, Newey-West standard error with `lags` lags, t, count, and 2 SE. */
function nw(list, lags) {
  const n = list.length;
  if (n < 3) return { mean: n ? mean(list) : null, se: null, t: null, count: n, smallestDetectable: null, lags };
  const m = mean(list);
  const e = list.map((x) => x - m);
  let v = e.reduce((a, b) => a + b * b, 0) / n;
  for (let l = 1; l <= lags; l++) {
    let g = 0;
    for (let t = l; t < n; t++) g += e[t] * e[t - l];
    v += 2 * (1 - l / (lags + 1)) * (g / n);
  }
  const se = Math.sqrt(Math.max(0, v) / n);
  return { mean: m, se, t: se > 0 ? m / se : null, count: n, smallestDetectable: 2 * se, lags };
}
const worst5 = (list) => {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  return mean(s.slice(0, Math.max(1, Math.ceil(0.05 * s.length))));
};
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- the measure
/**
 * A sample: calendar days, month index per day, months, and per series a daily
 * return array (NaN where the series has no return that day). Month m counts as
 * complete only if a later month exists in the calendar (the running month is left out).
 */
function makeSample(id, label, names, days, rets, billsByMonth, lastComplete) {
  const monthOf = new Int32Array(days.length);
  const months = [];
  days.forEach((d, t) => {
    const key = d.slice(0, 7);
    if (months.at(-1) !== key) months.push(key);
    monthOf[t] = months.length - 1;
  });
  // Review fix: when the record's last month is already over (French files end at a full month; Yahoo's
  // last month is over once today is in a later month), a placeholder month with no days is added so that
  // the last real month counts as a month end and its swing is scored. The placeholder holds no data.
  if (lastComplete) months.push("after-record");
  return { id, label, names, days, rets, monthOf, months, bills: months.map((m) => (m === "after-record" ? NaN : billsByMonth(m))) };
}

/** Per series: month-end levels, month swings (log sd) and states, from daily returns. */
function seriesTables(sample, ret) {
  const M = sample.months.length;
  const endLevel = new Float64Array(M).fill(NaN);
  const logSwing = new Float64Array(M).fill(NaN);
  const n = new Int32Array(M);
  const s1 = new Float64Array(M);
  const s2 = new Float64Array(M);
  let level = NaN;
  for (let t = 0; t < ret.length; t++) {
    const r = ret[t];
    if (Number.isNaN(r)) continue;
    if (Number.isNaN(level)) level = 1;
    level *= 1 + r;
    const m = sample.monthOf[t];
    endLevel[m] = level;
    n[m]++;
    s1[m] += r;
    s2[m] += r * r;
  }
  for (let m = 0; m < M - 1; m++) {
    if (n[m] >= MIN_DAYS) {
      const v = (s2[m] - (s1[m] * s1[m]) / n[m]) / (n[m] - 1);
      if (v > 0) logSwing[m] = 0.5 * Math.log(v);
    }
  }
  endLevel[M - 1] = NaN; // the last month has no later day: not a month end
  // State at each month end: 1 = below the line, 0 = above, -1 = not yet ten month ends.
  const state = new Int8Array(M).fill(-1);
  const closes = [];
  for (let m = 0; m < M - 1; m++) {
    if (Number.isNaN(endLevel[m])) {
      closes.length = 0;
      continue;
    }
    closes.push(endLevel[m]);
    if (closes.length >= LINE_MONTHS) {
      const line = mean(closes.slice(-LINE_MONTHS));
      state[m] = endLevel[m] > line ? 0 : 1; // compare-fund-trend.mjs line 55: up = close > average
    }
  }
  return { endLevel, logSwing, state };
}

/**
 * Months (by index) a score can exist in: at least two series have a state at m-1 and a swing in m
 * (a below-minus-above gap needs two series). Uses data availability only, never the states or swings themselves.
 * Review fix: this used to accept one series, which put 1993-12..1996-02 (SPY alone, no gap possible) into the
 * fund sample's middle-month count and cut the halves 128 / 189 scored months.
 */
function scorableMonths(sample, tables) {
  const out = [];
  for (let m = 1; m < sample.months.length - 1; m++) if (tables.filter((tb) => tb.state[m - 1] >= 0 && !Number.isNaN(tb.logSwing[m])).length >= 2) out.push(m);
  return out;
}

/** Excess over bills of holding from month end m-1 to month end m-1+h. */
function excess(sample, tb, m, h) {
  const a = tb.endLevel[m - 1];
  const b = tb.endLevel[m - 1 + h];
  if (m - 1 + h >= sample.months.length || Number.isNaN(a) || Number.isNaN(b)) return NaN;
  let bill = 1;
  for (let i = m; i < m + h; i++) {
    const x = sample.bills[i];
    if (x == null || Number.isNaN(x)) return NaN;
    bill *= 1 + x;
  }
  return b / a - bill;
}

/** Calendar-month gaps (below minus above) for swing and each horizon, cut into halves at `split`. */
function score(sample, tables, split, full) {
  const M = sample.months.length;
  const halves = [
    { id: "first", ms: [] },
    { id: "second", ms: [] },
  ];
  const rows = { first: [], second: [] }; // per-observation rows for the extra reports
  const gaps = { first: { swing: [], 1: [], 3: [], 12: [] }, second: { swing: [], 1: [], 3: [], 12: [] } };
  for (let m = 1; m < M - 1; m++) {
    const half = m < split ? "first" : "second";
    const acc = { swing: [0, 0, 0, 0], 1: [0, 0, 0, 0], 3: [0, 0, 0, 0], 12: [0, 0, 0, 0] };
    let any = false;
    tables.forEach((tb, k) => {
      const st = tb.state[m - 1];
      if (st < 0 || Number.isNaN(tb.logSwing[m])) return;
      any = true;
      acc.swing[2 * st] += tb.logSwing[m];
      acc.swing[2 * st + 1]++;
      const row = full ? { k, m, below: st === 1, exit: st === 1 && tb.state[m - 2] === 0, logSwing: tb.logSwing[m] } : null;
      for (const h of HORIZONS) {
        const x = excess(sample, tb, m, h);
        if (row) row[`h${h}`] = x;
        if (Number.isNaN(x)) continue;
        acc[h][2 * st] += x;
        acc[h][2 * st + 1]++;
      }
      if (row) rows[half].push(row);
    });
    if (!any) continue;
    for (const key of ["swing", ...HORIZONS]) {
      const a = acc[key];
      if (a[1] > 0 && a[3] > 0) gaps[half][key].push({ m, gap: a[2] / a[3] - a[0] / a[1] });
    }
  }
  return { gaps, rows, halves };
}

function halfStats(gaps) {
  const out = { swing: nw(gaps.swing.map((g) => g.gap), LAGS.swing) };
  for (const h of HORIZONS) out[`h${h}`] = nw(gaps[h].map((g) => g.gap), LAGS[h]);
  return out;
}

// ---------------------------------------------------------------- placebo paths
/** Memoryless path: each day's cross-section redrawn from a random day of the record (a series missing on that day takes one of its own random days). */
function validDays(sample) {
  return sample.rets.map((r) => {
    const list = [];
    r.forEach((x, t) => {
      if (!Number.isNaN(x)) list.push(t);
    });
    return list;
  });
}
function placeboRets(sample, valid, random) {
  const D = sample.days.length;
  const pick = new Int32Array(D);
  for (let t = 0; t < D; t++) pick[t] = Math.floor(random() * D);
  return sample.rets.map((r, k) => {
    const out = new Float64Array(D);
    const own = valid[k];
    for (let t = 0; t < D; t++) {
      if (Number.isNaN(r[t])) {
        out[t] = NaN;
        continue;
      }
      const x = r[pick[t]];
      out[t] = Number.isNaN(x) ? r[own[Math.floor(random() * own.length)]] : x;
    }
    return out;
  });
}

function placebo(sample, split, seed) {
  const random = seeded(seed);
  const keys = ["swing", "h1", "h3", "h12"];
  const draws = { first: Object.fromEntries(keys.map((k) => [k, []])), second: Object.fromEntries(keys.map((k) => [k, []])) };
  let falsePass = 0;
  let falseAgainst = 0;
  const valid = validDays(sample);
  for (let p = 0; p < PATHS; p++) {
    const tables = placeboRets(sample, valid, random).map((r) => seriesTables(sample, r));
    const { gaps } = score(sample, tables, split, false);
    const st = { first: halfStats(gaps.first), second: halfStats(gaps.second) };
    for (const half of ["first", "second"]) for (const k of keys) draws[half][k].push(st[half][k]);
    if (st.first.swing.t >= 2 && st.second.swing.t >= 2) falsePass++;
    if (st.first.swing.t <= -2 && st.second.swing.t <= -2) falseAgainst++;
  }
  const summarise = (list) => {
    const means = list.map((s) => s.mean).filter((x) => x != null);
    const sd = sdOf(means);
    return { paths: means.length, meanOfPaths: mean(means), sdOfPaths: sd, smallestDetectable: 2 * sd, shareTOver2: list.filter((s) => s.t != null && Math.abs(s.t) >= 2).length / Math.max(1, list.length) };
  };
  return {
    paths: PATHS,
    first: Object.fromEntries(keys.map((k) => [k, summarise(draws.first[k])])),
    second: Object.fromEntries(keys.map((k) => [k, summarise(draws.second[k])])),
    passShare: falsePass / PATHS,
    againstShare: falseAgainst / PATHS,
  };
}

// ---------------------------------------------------------------- the full report for one sample
function report(sample, tables, split) {
  const { gaps, rows } = score(sample, tables, split, true);
  const M = sample.months;
  const halves = ["first", "second"].map((half) => {
    const st = halfStats(gaps[half]);
    const r = rows[half];
    const below = r.filter((x) => x.below);
    const above = r.filter((x) => !x.below);
    const exits = r.filter((x) => x.exit);
    const byMonth = new Map();
    for (const x of exits) byMonth.set(M[x.m - 1], (byMonth.get(M[x.m - 1]) ?? 0) + 1);
    const top = [...byMonth.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 5).map(([month, count]) => ({ month, exits: count }));
    // 12-month figure on non-overlapping exits only: per series, an exit is kept only if it is 12+ months after its last kept exit.
    const lastKept = new Map();
    const keptGaps = new Map();
    let kept = 0;
    for (const x of [...exits].sort((a, b) => a.m - b.m)) {
      if (Number.isNaN(x.h12)) continue;
      if (lastKept.has(x.k) && x.m - lastKept.get(x.k) < 12) continue;
      const peers = r.filter((y) => y.m === x.m && !y.below && !Number.isNaN(y.h12)).map((y) => y.h12);
      if (!peers.length) continue;
      lastKept.set(x.k, x.m);
      kept++;
      if (!keptGaps.has(x.m)) keptGaps.set(x.m, []);
      keptGaps.get(x.m).push(x.h12 - mean(peers));
    }
    const nonOverlap = nw([...keptGaps.entries()].sort((a, b) => a[0] - b[0]).map(([, g]) => mean(g)), 0);
    const monthsUsed = gaps[half].swing.map((g) => g.m);
    const seriesUsed = new Set(r.map((x) => x.k));
    const fin = (list) => list.filter((x) => !Number.isNaN(x));
    return {
      id: half,
      from: M[monthsUsed[0]] ?? null,
      to: M[monthsUsed.at(-1)] ?? null,
      months: monthsUsed.length,
      seriesCount: seriesUsed.size,
      seriesMonths: { below: below.length, above: above.length },
      swing: { ...st.swing, ratio: st.swing.mean == null ? null : Math.exp(st.swing.mean) },
      returns: { h1: st.h1, h3: st.h3, h12: st.h12, h12NonOverlapping: { ...nonOverlap, exitsKept: kept } },
      meanExcess: {
        below: { h1: mean(fin(below.map((x) => x.h1))), h3: mean(fin(below.map((x) => x.h3))), h12: mean(fin(below.map((x) => x.h12))) },
        above: { h1: mean(fin(above.map((x) => x.h1))), h3: mean(fin(above.map((x) => x.h3))), h12: mean(fin(above.map((x) => x.h12))) },
      },
      worst5: { below: worst5(fin(below.map((x) => x.h1))), above: worst5(fin(above.map((x) => x.h1))) },
      exits: exits.length,
      exitMonths: byMonth.size,
      topExitMonths: top,
    };
  });
  return halves;
}

// ================================================================ run
const factorLines = await frenchLines("F-F_Research_Data_Factors_daily", [`${CACHE}matched-risk-F-F_Research_Data_Factors_daily.csv`]);
const rfDaily = parseRf(factorLines);
const rfMonth = new Map();
for (const [d, r] of rfDaily) rfMonth.set(d.slice(0, 7), (rfMonth.get(d.slice(0, 7)) ?? 1) * (1 + r));
for (const [k, v] of rfMonth) rfMonth.set(k, v - 1);
const frenchNote = factorLines[0].trim();

const indLines = await frenchLines("49_Industry_Portfolios_daily");
const ind = parseIndustries(indLines);
const indNote = indLines[0].trim();
// An industry is used only from its first month with no missing (-99.99) day.
const indMonthOf = ind.days.map((d) => d.slice(0, 7));
let laterMissing = 0;
const indRets = ind.rets.map((r) => {
  const bad = new Set();
  r.forEach((x, t) => {
    if (Number.isNaN(x)) bad.add(indMonthOf[t]);
  });
  const firstClean = [...new Set(indMonthOf)].find((m) => !bad.has(m));
  const out = new Float64Array(r.length);
  r.forEach((x, t) => {
    out[t] = indMonthOf[t] < firstClean ? NaN : x;
    if (indMonthOf[t] >= firstClean && Number.isNaN(x)) laterMissing++;
  });
  return out;
});
const industryStarts = ind.names.map((name, k) => ({ name, from: ind.days[indRets[k].findIndex((x) => !Number.isNaN(x))] ?? null }));

const fundSymbols = [...NINE, ...TWELVE, CASH];
const fundCloses = [];
for (const s of fundSymbols) fundCloses.push(await yahoo(s));
const today = new Date().toISOString().slice(0, 10);
const fundDays = [...new Set(fundCloses.flatMap((c) => c.map(([d]) => d)))].filter((d) => d < today).sort();
const dayIndex = new Map(fundDays.map((d, i) => [d, i]));
/** Daily returns aligned to the union calendar; a fund's first day has no return. */
function fundRets(closes) {
  const out = new Float64Array(fundDays.length).fill(NaN);
  let prev = null;
  for (const [d, c] of closes) {
    if (!dayIndex.has(d)) continue;
    if (prev != null) out[dayIndex.get(d)] = c / prev - 1;
    prev = c;
  }
  return out;
}
// BIL month-end closes give the bills; before BIL's first month end, French RF fills in.
const bil = fundCloses.at(-1).filter(([d]) => d < today);
const bilEnd = new Map();
for (const [d, c] of bil) bilEnd.set(d.slice(0, 7), c);
const bilMonths = [...bilEnd.keys()].sort();
const lastMonth = fundDays.at(-1).slice(0, 7);
const fundsLastComplete = lastMonth < today.slice(0, 7); // the running month is today's month; earlier months are over
const fundBills = (m) => {
  const i = bilMonths.indexOf(m);
  if (i > 0 && (m !== lastMonth || fundsLastComplete)) return bilEnd.get(m) / bilEnd.get(bilMonths[i - 1]) - 1;
  return rfMonth.get(m) ?? NaN;
};
// Each fund runs on its own history. The month a fund starts gives a partial month's close, counted as a month end as in compare-fund-trend.mjs.
const funds = makeSample("funds", "The nine funds plus the twelve R2 funds", [...NINE, ...TWELVE], fundDays, fundCloses.slice(0, -1).map(fundRets), fundBills, fundsLastComplete);
const fundStarts = funds.names.map((s, k) => ({ symbol: s, from: fundCloses[k][0]?.[0] ?? null }));
const industries = makeSample("industries", "French 49 US industries, value-weighted", ind.names, ind.days, indRets, (m) => rfMonth.get(m) ?? NaN, true);

console.log(`Register ${REGISTER_ID} (registered ${REGISTERED}).`);
console.log(`Funds: ${funds.names.length} series, union calendar ${fundDays[0]} to ${fundDays.at(-1)}; cash ${CASH} from ${bil[0]?.[0]}, French RF before that.`);
console.log(`Industries: ${industries.names.length} series, ${ind.days[0]} to ${ind.days.at(-1)}; ${ind.missing} missing (-99.99) industry-days; ${laterMissing} after an industry's first clean month.`);

const samples = [funds, industries].map((sample) => {
  const tables = sample.rets.map((r) => seriesTables(sample, r));
  const scorable = scorableMonths(sample, tables);
  const split = scorable[Math.floor(scorable.length / 2)];
  return { sample, tables, scorable, split };
});

// ---- Step 1: smallest detectable effects from memoryless placebo paths, before the real comparison.
const bpLog = (x) => (x == null ? "n/a" : `${(100 * x).toFixed(1)}% log`);
const pc = (x, d = 2) => (x == null || Number.isNaN(x) ? "n/a" : `${x >= 0 ? "+" : ""}${(100 * x).toFixed(d)}%`);
console.log(`\nSTEP 1. Memoryless placebo paths (${PATHS} per sample): the smallest effect each half could detect (2 x the spread of the placebo results).`);
const placebos = {};
samples.forEach(({ sample, split }, i) => {
  const t0 = Date.now();
  const pl = placebo(sample, split, 4100 + i);
  placebos[sample.id] = pl;
  console.log(`  ${sample.label}: halves split at ${sample.months[split]} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  for (const half of ["first", "second"]) {
    const h = pl[half];
    console.log(`    ${half.padEnd(6)} swing gap ${bpLog(h.swing.smallestDetectable)} (about ${Math.exp(h.swing.smallestDetectable).toFixed(3)} times), placebo paths' own average gap ${bpLog(h.swing.meanOfPaths)}; return gap 1m ${pc(h.h1.smallestDetectable)}, 3m ${pc(h.h3.smallestDetectable)}, 12m ${pc(h.h12.smallestDetectable)}; placebo swing |t|>=2 in ${(100 * h.swing.shareTOver2).toFixed(1)}% of paths`);
  }
  console.log(`    placebo paths that would PASS (swing t>=2 both halves): ${(100 * pl.passShare).toFixed(1)}%`);
});

// ---- Step 2: the real comparison.
console.log("\nSTEP 2. The real comparison.");
const results = samples.map(({ sample, tables, scorable, split }) => {
  const halves = report(sample, tables, split);
  const pl = placebos[sample.id];
  halves.forEach((h) => {
    h.placebo = { swingMeanOfPaths: pl[h.id].swing.meanOfPaths, swingSmallestDetectable: pl[h.id].swing.smallestDetectable, h1SmallestDetectable: pl[h.id].h1.smallestDetectable, h3SmallestDetectable: pl[h.id].h3.smallestDetectable, h12SmallestDetectable: pl[h.id].h12.smallestDetectable, swingShareTOver2: pl[h.id].swing.shareTOver2 };
  });
  const pass = halves.every((h) => h.swing.t != null && h.swing.t >= 2);
  return {
    id: sample.id,
    label: sample.label,
    series: sample.names,
    from: sample.months[scorable[0]],
    to: sample.months[scorable.at(-1)],
    split: sample.months[split],
    halves,
    placeboPassShare: pl.passShare,
    placeboAgainstShare: pl.againstShare,
    pass,
  };
});

// Reference only (not deciding): the nine and the twelve funds on their own, whole record.
function subset(names) {
  const keep = names.map((s) => funds.names.indexOf(s));
  const sample = { ...funds, names, rets: keep.map((k) => funds.rets[k]) };
  const tables = sample.rets.map((r) => seriesTables(sample, r));
  const { gaps } = score(sample, tables, Infinity, false);
  const st = halfStats(gaps.first);
  return { swing: { ...st.swing, ratio: st.swing.mean == null ? null : Math.exp(st.swing.mean) }, h1: st.h1 };
}
const references = [
  { id: "nine", label: "The nine funds alone, whole record", ...subset(NINE) },
  { id: "twelve", label: "The twelve R2 funds alone, whole record", ...subset(TWELVE) },
];

const pass = results.every((r) => r.pass);
const verdict = pass ? "PASS" : "no clear swing difference";
const fundsRes = results.find((r) => r.id === "funds");
const indRes = results.find((r) => r.id === "industries");

const out = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: REGISTERED,
  sources: { french: BASE, frenchNote, industriesNote: indNote, yahoo: "query1.finance.yahoo.com v8 chart, adjusted daily closes" },
  measure: "For each series and month: state at the previous month end (below or above the average of the last 10 month-end closes, that close included); score = log of the month's daily standard deviation. Within each calendar month, below-series average minus above-series average. Newey-West SE with a 1-month lag.",
  passRule: register.passRule,
  placeboWarning: "On memoryless paths the measure is not centred on zero: series that swing more by nature drift less per unit of swing, so they sit below their line more often, and the below group swings more even with no memory at all. The placebo average gap is that built-in tilt. It is reported; the registered pass rule does not subtract it.",
  placeboMethod: `${PATHS} memoryless paths per sample: every day's returns redrawn at random (with replacement) from the sample's own days, the whole cross-section together, so no calm or stormy spell can persist. Smallest detectable = 2 x the spread of the placebo half-averages.`,
  samples: results,
  references,
  industryStarts,
  fundStarts,
  pass,
  verdict,
  killed: !pass,
  killText: pass ? null : "The out-state card shows no swing sentence, only 'after past outs, the average return that followed was not clearly different'.",
  mustAlsoReport: {
    returns: "Next 1, 3 and 12-month return over T-bills, below minus above, per half in samples[].halves[].returns (Newey-West lags 1, 2 and 11; the 12-month figure also on non-overlapping exits only), with smallest detectable gaps from 2 SE and from the placebo paths.",
    worst5: "Average of the worst 5% of next-month returns over T-bills in each state, per half, in samples[].halves[].worst5.",
    exitMonths: Object.fromEntries(results.map((r) => [r.id, Object.fromEntries(r.halves.map((h) => [h.id, { exits: h.exits, distinctMonths: h.exitMonths }]))])),
    notIndependent: "The 49 industries are largely the same US stock market whose monthly series has already been read in this repo for direction, for after-exit returns and for matched risk. They repeat that market rather than give new, independent evidence.",
    fundExitsClustered: `There are about 85 fund exits per half by the register's estimate; counted here: ${fundsRes.halves.map((h) => `${h.exits} in the ${h.id} half across ${h.exitMonths} calendar months`).join(", ")}. They cluster in a few crises (busiest months: ${fundsRes.halves.map((h) => h.topExitMonths.map((x) => `${x.month} ${x.exits}`).join(", ")).join("; ")}), so they are far fewer independent events than the count suggests.`,
  },
};

const target = fileURLToPath(new URL("../src/lib/below-line-swing-results.ts", import.meta.url));
const header = `// Generated by \`node scripts/backtest-below-line-swing.mjs\`. Do not edit by hand.
/** One average gap (below minus above) with its Newey-West standard error; smallestDetectable = 2 SE. Null when too few months. */
export type BelowLineStat = { mean: number | null; se: number | null; t: number | null; count: number; smallestDetectable: number | null; lags: number };
export type BelowLineHalf = {
  id: "first" | "second"; from: string | null; to: string | null; months: number; seriesCount: number;
  seriesMonths: { below: number; above: number };
  swing: BelowLineStat & { ratio: number | null };
  returns: { h1: BelowLineStat; h3: BelowLineStat; h12: BelowLineStat; h12NonOverlapping: BelowLineStat & { exitsKept: number } };
  meanExcess: { below: { h1: number; h3: number; h12: number }; above: { h1: number; h3: number; h12: number } };
  worst5: { below: number | null; above: number | null };
  exits: number; exitMonths: number; topExitMonths: { month: string; exits: number }[];
  placebo: { swingMeanOfPaths: number; swingSmallestDetectable: number; h1SmallestDetectable: number; h3SmallestDetectable: number; h12SmallestDetectable: number; swingShareTOver2: number };
};
export type BelowLineSample = { id: "funds" | "industries"; label: string; series: string[]; from: string; to: string; split: string; halves: BelowLineHalf[]; placeboPassShare: number; placeboAgainstShare: number; pass: boolean };
export type BelowLineReference = { id: string; label: string; swing: BelowLineStat & { ratio: number | null }; h1: BelowLineStat };
export type BelowLineSwing = {
  generatedAt: string; registerId: string; registered: string;
  sources: { french: string; frenchNote: string; industriesNote: string; yahoo: string };
  measure: string; passRule: string; placeboWarning: string; placeboMethod: string;
  samples: BelowLineSample[]; references: BelowLineReference[];
  industryStarts: { name: string; from: string | null }[]; fundStarts: { symbol: string; from: string | null }[];
  pass: boolean; verdict: string; killed: boolean; killText: string | null;
  mustAlsoReport: { returns: string; worst5: string; exitMonths: Record<string, Record<string, { exits: number; distinctMonths: number }>>; notIndependent: string; fundExitsClustered: string };
};

export const belowLineSwing: BelowLineSwing = `;
writeFileSync(target, `${header}${JSON.stringify(out, null, 1)};\n`);

// ---------------------------------------------------------------- print
const tx = (s) => (s.t == null ? "n/a" : s.t.toFixed(2));
for (const r of results) {
  console.log(`\n${r.label}: ${r.from} to ${r.to}, halves split at ${r.split}.`);
  for (const h of r.halves) {
    console.log(`  ${h.id} half ${h.from}..${h.to}: ${h.months} months, ${h.seriesCount} series, ${h.seriesMonths.below} below / ${h.seriesMonths.above} above series-months.`);
    console.log(`    SWING after below vs above: log gap ${bpLog(h.swing.mean)} (about ${h.swing.ratio?.toFixed(2)} times), SE ${bpLog(h.swing.se)}, t ${tx(h.swing)}, 2 SE ${bpLog(h.swing.smallestDetectable)}, placebo smallest ${bpLog(h.placebo.swingSmallestDetectable)}, placebo average ${bpLog(h.placebo.swingMeanOfPaths)}`);
    for (const k of ["h1", "h3", "h12"]) {
      const s = h.returns[k];
      console.log(`    return over T-bills next ${k.slice(1)}m, below minus above: ${pc(s.mean)} SE ${pc(s.se)} t ${tx(s)} (NW ${s.lags} lags) 2 SE ${pc(s.smallestDetectable)} placebo smallest ${pc(h.placebo[`${k}SmallestDetectable`])}   [below avg ${pc(h.meanExcess.below[k])}, above avg ${pc(h.meanExcess.above[k])}]`);
    }
    const no = h.returns.h12NonOverlapping;
    console.log(`    12m, non-overlapping exits only (${no.exitsKept} exits, ${no.count} months): ${pc(no.mean)} SE ${pc(no.se)} t ${tx(no)}`);
    console.log(`    worst-5% month over T-bills: below ${pc(h.worst5.below)}, above ${pc(h.worst5.above)}`);
    console.log(`    exits ${h.exits} in ${h.exitMonths} distinct calendar months; busiest ${h.topExitMonths.map((x) => `${x.month} (${x.exits})`).join(", ")}`);
  }
  console.log(`  ${r.label}: ${r.pass ? "clears 2 SE in both halves" : "does not clear 2 SE in both halves"}.`);
}
console.log("\nReference only (not deciding), whole record:");
for (const ref of references) console.log(`  ${ref.label}: swing log gap ${bpLog(ref.swing.mean)} (about ${ref.swing.ratio?.toFixed(2)} times) t ${tx(ref.swing)}, ${ref.swing.count} months; 1m return gap ${pc(ref.h1.mean)} t ${tx(ref.h1)}`);
console.log(`\n${out.placeboWarning}`);
console.log(out.mustAlsoReport.notIndependent);
console.log(out.mustAlsoReport.fundExitsClustered);
console.log(`\nVERDICT: ${verdict}${out.killed ? `. ${out.killText}` : ""}`);
if (refused.length) console.log(`Refused hosts: ${refused.join("; ")}`);
console.log(`Wrote ${target}`);
