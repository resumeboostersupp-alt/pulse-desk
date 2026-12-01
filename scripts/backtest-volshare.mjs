// Does the volatility-scaled stock share really make big falls shallower,
// and does it help on top of the ten-month rule?
//
//   node scripts/backtest-volshare.mjs
//
// Register id: 2026-12-01-volshare-episodes (research/register.json),
// written down before any of this data was read. Tests 43 (arm A) and 44 (arm B).
//
// The share rule is copied unchanged from backtest-matched-risk.mjs: a month's
// swing is the square root of the sum of its squared daily returns over
// T-bills; the target is the median of every swing so far; next month's stock
// share is the smaller of 1 and target / swing; each change in share costs
// 0.1% of the amount moved. The rest sits in T-bills.
//
// Arm A: the share rule against buy-and-hold scaled down (rest in T-bills) to
// the rule's own swing in that half.
// Arm B: the ten-month rule, but while it is in, holding the volatility share
// instead of 100%. Yardstick: the plain ten-month rule scaled to arm B's swing.
//
// Unit: every fall of 20% or more from a high in the yardstick's path, on each
// of 30 US industries (Kenneth French, value-weighted), per half (1927-1975,
// 1976-2025). For each fall we compare how deep the rule went over the same
// months. Deciding figure: the average depth gain over all falls. Errors:
// clustered by the calendar year each fall started, plus a block bootstrap of
// whole months at 36 and 48 months. Placebo: the volatility share pattern moved
// 25 years along the record; it must not pass. Fewer than 40 distinct
// fall-start years in a half: "too few to tell".
//
// Developed ex US (French, from 1990-07) is run the same way as a separate
// out-of-sample arm: reported, not deciding.
//
// Data: Kenneth French's data library, no key. Downloads cached under
// data/cache/volshare-*.csv; the US T-bill series is read from the
// data/cache/matched-risk-*.csv files that backtest-matched-risk.mjs cached
// (downloaded under volshare- names if those are missing).
// Writes src/lib/volshare-results.ts.
import { inflateRawSync } from "node:zlib";
import { writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REGISTER_ID = "2026-12-01-volshare-episodes";
const register = JSON.parse(readFileSync(fileURLToPath(new URL("../research/register.json", import.meta.url)), "utf8"));
const entries = Array.isArray(register) ? register : register.entries;
const entry = entries.find((e) => e.id === REGISTER_ID);
if (!entry) throw new Error("The registered test is missing from research/register.json.");
const REGISTERED = entry.registered;

const BASE = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/";
const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
const COST = 0.001; // 0.1% x |change in share|
const BLOCKS = [36, 48]; // months per resampled block
const DRAWS = 1000; // bootstrap resamples per block size
const SHIFT = 300; // placebo: 25 years
const FALL = 0.2; // a fall of 20% or more from a high
const MIN_YEARS = 40; // distinct fall-start years needed per half
const HALVES = [
  { id: "first", label: "1927-1975", from: "1927-01", to: "1975-12" },
  { id: "second", label: "1976-2025", from: "1976-01", to: "2025-12" },
];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------- download (same zip handling as backtest-matched-risk.mjs) ----------
let lastRequest = 0;
async function fetchLines(file, prefix = "volshare") {
  const cached = `${CACHE}${prefix}-${file}.csv`;
  if (existsSync(cached)) return readFileSync(cached, "latin1").split(/\r?\n/);
  const own = `${CACHE}volshare-${file}.csv`;
  if (existsSync(own)) return readFileSync(own, "latin1").split(/\r?\n/);
  const wait = 600 - (Date.now() - lastRequest);
  if (wait > 0) await sleep(wait);
  lastRequest = Date.now();
  const res = await fetch(`${BASE}${file}_CSV.zip`, { signal: AbortSignal.timeout(120000) });
  if (res.status === 429 || res.status === 403) throw new Error(`The data library refused the request (${res.status}). Stop; do not retry.`);
  if (!res.ok) throw new Error(`The data library answered ${res.status} for ${file}.`);
  const zip = Buffer.from(await res.arrayBuffer());
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error(`${file} is not a zip file (possibly a bot challenge). Stop; do not retry.`);
  const central = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(central + 10);
  const packed = zip.readUInt32LE(central + 20);
  const local = zip.readUInt32LE(central + 42);
  const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const body = zip.subarray(dataAt, dataAt + packed);
  const text = (method === 8 ? inflateRawSync(body) : body).toString("latin1");
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(own, text, "latin1");
  return text.split(/\r?\n/);
}

/** Rows of { date, excess: Mkt-RF, rf: RF } as fractions, from the first table whose dates have `digits` digits. */
function parseFactors(lines, digits) {
  const head = lines.findIndex((line) => /Mkt-RF/.test(line));
  if (head < 0) throw new Error("No Mkt-RF column found.");
  const cols = lines[head].split(",").map((c) => c.trim());
  const iM = cols.indexOf("Mkt-RF");
  const iR = cols.indexOf("RF");
  if (iM < 0 || iR < 0) throw new Error(`Unexpected columns: ${cols.join("|")}`);
  const rows = [];
  const pattern = new RegExp(`^\\d{${digits}}$`);
  for (let i = head + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!pattern.test(cells[0])) break;
    const m = Number(cells[iM]);
    const r = Number(cells[iR]);
    if (!Number.isFinite(m) || !Number.isFinite(r) || m <= -99 || r <= -99) continue;
    rows.push({ date: cells[0], excess: m / 100, rf: r / 100 });
  }
  return rows;
}

/** The first table of an industry file (value-weighted returns): names and rows of { date, values (fractions or null) }. */
function parseIndustries(lines, digits) {
  const pattern = new RegExp(`^\\d{${digits}}$`);
  const head = lines.findIndex((line, i) => /^\s*,/.test(line) && pattern.test((lines[i + 1] ?? "").split(",")[0].trim()));
  if (head < 0) throw new Error("Industry table heading not found.");
  if (!/value weight/i.test(lines.slice(Math.max(0, head - 3), head).join(" "))) throw new Error("The first industry table is not the value-weighted one.");
  const names = lines[head].split(",").slice(1).map((c) => c.trim());
  const rows = [];
  for (let i = head + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!pattern.test(cells[0])) break;
    rows.push({
      date: cells[0],
      values: names.map((_, k) => {
        const v = Number(cells[k + 1]);
        return Number.isFinite(v) && v > -99 ? v / 100 : null;
      }),
    });
  }
  return { names, rows };
}

const usMonthlyF = parseFactors(await fetchLines("F-F_Research_Data_Factors", "matched-risk"), 6);
const usDailyF = parseFactors(await fetchLines("F-F_Research_Data_Factors_daily", "matched-risk"), 8);
const indMonthlyLines = await fetchLines("30_Industry_Portfolios");
const indDailyLines = await fetchLines("30_Industry_Portfolios_daily");
const devMonthlyLines = await fetchLines("Developed_ex_US_3_Factors");
const devDailyLines = await fetchLines("Developed_ex_US_3_Factors_Daily");
const notes = {
  industries: indMonthlyLines.find((l) => l.trim())?.trim() ?? "",
  developed: devMonthlyLines.find((l) => l.trim())?.trim() ?? "",
};
const indMonthly = parseIndustries(indMonthlyLines, 6);
const indDaily = parseIndustries(indDailyLines, 8);
const devMonthly = parseFactors(devMonthlyLines, 6);
const devDaily = parseFactors(devDailyLines, 8);
if (indMonthly.names.length !== 30 || indDaily.names.join() !== indMonthly.names.join()) throw new Error("Unexpected industry columns.");

const label = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}`;
const avg = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const median = (list) => {
  const s = [...list].sort((a, b) => a - b);
  const k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
};
const sd = (list) => {
  const m = avg(list);
  return Math.sqrt(list.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, list.length - 1));
};

// ---------- build each series: months, returns, swings, shares ----------
const usRf = new Map(usMonthlyF.map((r) => [label(r.date), r.rf]));
const usRfDaily = new Map(usDailyF.map((r) => [r.date, r.rf]));

/** One series from monthly { month, stock, rf } and a month -> daily excess list. */
function buildSeries(name, months, dailyByMonth) {
  const n = months.length;
  const stock = months.map((m) => m.stock);
  const rf = months.map((m) => m.rf);
  const labels = months.map((m) => m.month);
  // Ten-month rule, exactly as scored (compare-fund-trend.mjs line 55): in for
  // month i+1 if the close at month end i is above the average of the last ten
  // month-end closes, current close included.
  const level = [];
  let lv = 1;
  for (const r of stock) level.push((lv *= 1 + r));
  const trend = new Array(n).fill(null);
  for (let i = 9; i + 1 < n; i++) trend[i + 1] = level[i] > avg(level.slice(i - 9, i + 1)) ? 1 : 0;
  // Volatility share, unchanged from backtest-matched-risk.mjs.
  const swing = labels.map((m) => {
    const days = dailyByMonth.get(m);
    return days && days.length >= 10 ? Math.sqrt(days.reduce((a, b) => a + b * b, 0)) : null;
  });
  const vol = new Array(n).fill(null);
  const seen = [];
  for (let i = 0; i + 1 < n; i++) {
    if (swing[i] == null) continue;
    seen.push(swing[i]);
    vol[i + 1] = Math.min(1, median(seen) / swing[i]);
  }
  const firstScored = labels.findIndex((_, i) => i > 0 && trend[i] != null && vol[i] != null && trend[i - 1] != null && vol[i - 1] != null);
  // Placebo: the volatility share pattern moved 25 years along the scored record (wrapping round).
  const scored = labels.map((_, i) => i).filter((i) => i >= firstScored);
  const volPlacebo = new Array(n).fill(null);
  scored.forEach((i, k) => {
    volPlacebo[i] = vol[scored[(k + SHIFT) % scored.length]];
  });
  volPlacebo[firstScored - 1] = volPlacebo[firstScored];
  const combine = (t, v) => t.map((x, i) => (x == null || v[i] == null ? null : x * v[i]));
  return { name, labels, stock, rf, firstScored, shares: { trend, vol, volPlacebo, armB: combine(trend, vol), armBPlacebo: combine(trend, volPlacebo) } };
}

function industrySeries() {
  const dailyByMonth = indMonthly.names.map(() => new Map());
  for (const row of indDaily.rows) {
    const rfd = usRfDaily.get(row.date);
    if (rfd == null) continue;
    const key = label(row.date);
    row.values.forEach((v, k) => {
      if (v == null) return;
      const map = dailyByMonth[k];
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(v - rfd);
    });
  }
  return indMonthly.names.map((name, k) => {
    let months = indMonthly.rows.filter((r) => usRf.has(label(r.date))).map((r) => ({ month: label(r.date), stock: r.values[k], rf: usRf.get(label(r.date)) }));
    // An industry is used only after its last missing month.
    const lastMissing = months.findLastIndex((m) => m.stock == null);
    months = months.slice(lastMissing + 1);
    return buildSeries(name, months, dailyByMonth[k]);
  });
}
const industries = industrySeries();
const developed = (() => {
  const dailyByMonth = new Map();
  for (const d of devDaily) {
    const key = label(d.date);
    if (!dailyByMonth.has(key)) dailyByMonth.set(key, []);
    dailyByMonth.get(key).push(d.excess);
  }
  return buildSeries("Developed ex US", devMonthly.map((r) => ({ month: label(r.date), stock: r.excess + r.rf, rf: r.rf })), dailyByMonth);
})();

/** Monthly returns of a share pattern after the switching cost, on the given months. */
function ruleReturns(series, shares, idx) {
  return idx.map((i) => {
    const w = shares[i];
    const prev = shares[i - 1] ?? w;
    return w * series.stock[i] + (1 - w) * series.rf[i] - COST * Math.abs(w - prev);
  });
}

// ---------- scores (same formulas as backtest-matched-risk.mjs) ----------
function ulcer(returns) {
  let wealth = 1;
  let peak = 1;
  let sq = 0;
  for (const r of returns) {
    wealth *= 1 + r;
    peak = Math.max(peak, wealth);
    sq += (100 * (wealth / peak - 1)) ** 2;
  }
  return Math.sqrt(sq / returns.length);
}
const worst5 = (list) => {
  const s = Float64Array.from(list).sort();
  let total = 0;
  const k = Math.max(1, Math.ceil(0.05 * s.length));
  for (let j = 0; j < k; j++) total += s[j];
  return total / k;
};
const sharpe = (returns, rf) => {
  const ex = returns.map((r, k) => r - rf[k]);
  const s = sd(ex);
  return s > 0 ? (avg(ex) / s) * Math.sqrt(12) : 0;
};
/** Constant share c so that c*base + (1-c)*rf has the target swing. */
function matchScale(target, base, rf) {
  const ex = base.map((s, k) => s - rf[k]);
  const me = avg(ex);
  const mr = avg(rf);
  const n1 = Math.max(1, ex.length - 1);
  const vx = ex.reduce((a, b) => a + (b - me) ** 2, 0) / n1;
  const vr = rf.reduce((a, b) => a + (b - mr) ** 2, 0) / n1;
  const cv = ex.reduce((a, b, k) => a + (b - me) * (rf[k] - mr), 0) / n1;
  const disc = cv * cv - vx * (vr - target * target);
  return (-cv + Math.sqrt(Math.max(0, disc))) / vx;
}

/**
 * Every fall of 20%+ from a high in the yardstick's path. A fall starts at the
 * high and ends at the month the yardstick gets back to that high (or the end
 * of the period). Over the same months the rule's depth is its lowest value
 * divided by its value at the yardstick's high.
 */
function episodes(yard, rule) {
  const out = [];
  let wy = 1;
  let wr = 1;
  let peakY = 1;
  let peakAt = -1;
  let ruleAtPeak = 1;
  let minY = 1;
  let minR = 1;
  let crossed = false;
  const close = () => out.push({ peakAt, yardDepth: 1 - minY, ruleDepth: Math.max(0, 1 - minR), gain: 1 - minY - Math.max(0, 1 - minR) });
  for (let t = 0; t < yard.length; t++) {
    wy *= 1 + yard[t];
    wr *= 1 + rule[t];
    if (wy >= peakY) {
      if (crossed) {
        minR = Math.min(minR, wr / ruleAtPeak);
        close();
      }
      peakY = wy;
      peakAt = t;
      ruleAtPeak = wr;
      minY = 1;
      minR = 1;
      crossed = false;
    } else {
      minY = Math.min(minY, wy / peakY);
      minR = Math.min(minR, wr / ruleAtPeak);
      if (minY <= 1 - FALL) crossed = true;
    }
  }
  if (crossed) close();
  return out;
}

/**
 * One arm on one period for a set of series. `inputs` holds, per series, the
 * rule's returns, the yardstick base's returns and T-bill returns over the same
 * months. Returns the pooled episodes and the per-series side figures.
 */
function evaluate(inputs) {
  const eps = [];
  let ulcerGain = 0;
  let worst5Gain = 0;
  let sharpeGain = 0;
  let ruleUlcer = 0;
  let yardUlcer = 0;
  let ruleWorst5 = 0;
  let yardWorst5 = 0;
  let ruleSharpe = 0;
  let yardSharpe = 0;
  let scale = 0;
  for (const s of inputs) {
    const c = matchScale(sd(s.rule), s.base, s.rf);
    const yard = s.base.map((b, k) => c * b + (1 - c) * s.rf[k]);
    for (const e of episodes(yard, s.rule)) eps.push({ series: s.name, ...e });
    const ur = ulcer(s.rule);
    const uy = ulcer(yard);
    const wr = worst5(s.rule);
    const wy = worst5(yard);
    const sr = sharpe(s.rule, s.rf);
    const sy = sharpe(yard, s.rf);
    ulcerGain += uy - ur;
    worst5Gain += wr - wy;
    sharpeGain += sr - sy;
    ruleUlcer += ur;
    yardUlcer += uy;
    ruleWorst5 += wr;
    yardWorst5 += wy;
    ruleSharpe += sr;
    yardSharpe += sy;
    scale += c;
  }
  const n = inputs.length;
  return {
    eps,
    depthGain: eps.length ? avg(eps.map((e) => e.gain)) : null,
    ulcerGain: ulcerGain / n,
    worst5Gain: worst5Gain / n,
    sharpeGain: sharpeGain / n,
    sides: { scale: scale / n, ruleUlcer: ruleUlcer / n, yardUlcer: yardUlcer / n, ruleWorst5: ruleWorst5 / n, yardWorst5: yardWorst5 / n, ruleSharpe: ruleSharpe / n, yardSharpe: yardSharpe / n },
  };
}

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
/** Circular block bootstrap of whole months, all series resampled together. */
function bootstrap(inputs, block, seed) {
  const random = seeded(seed);
  const n = inputs[0].rule.length;
  const draws = { depthGain: [], ulcerGain: [], worst5Gain: [], sharpeGain: [] };
  for (let b = 0; b < DRAWS; b++) {
    const pick = [];
    while (pick.length < n) {
      const start = Math.floor(random() * n);
      for (let k = 0; k < block && pick.length < n; k++) pick.push((start + k) % n);
    }
    const r = evaluate(inputs.map((s) => ({ name: s.name, rule: pick.map((k) => s.rule[k]), base: pick.map((k) => s.base[k]), rf: pick.map((k) => s.rf[k]) })));
    for (const key of Object.keys(draws)) if (r[key] != null) draws[key].push(r[key]);
  }
  return Object.fromEntries(Object.entries(draws).map(([key, list]) => [key, list.length > 1 ? sd(list) : null]));
}

/** Standard error of the episode average, clustered by the calendar year each fall started. */
function clusteredSe(eps) {
  if (eps.length < 2) return null;
  const m = avg(eps.map((e) => e.gain));
  const sums = new Map();
  for (const e of eps) sums.set(e.year, (sums.get(e.year) ?? 0) + (e.gain - m));
  const g = sums.size;
  if (g < 2) return null;
  let total = 0;
  for (const v of sums.values()) total += v * v;
  return Math.sqrt((g / (g - 1)) * total) / eps.length;
}

const tOf = (mean, se) => (mean != null && se != null && se > 0 ? mean / se : null);
const stat = (mean, seBoot36, seBoot48) => ({ mean, seBoot36, tBoot36: tOf(mean, seBoot36), seBoot48, tBoot48: tOf(mean, seBoot48) });

const ARMS = {
  A: { label: "Arm A: volatility share against buy-and-hold at the same swing", rule: "vol", base: "stock" },
  B: { label: "Arm B: ten-month rule holding the volatility share while in, against the ten-month rule at the same swing", rule: "armB", base: "trend" },
};
const PLACEBO = { A: "volPlacebo", B: "armBPlacebo" };

/** Inputs for one arm on given months of each series. */
function inputsFor(seriesList, arm, placebo, period) {
  return seriesList.map((s) => {
    const idx = s.labels.map((_, i) => i).filter((i) => i >= s.firstScored && s.labels[i] >= period.from && s.labels[i] <= period.to);
    const shares = s.shares[placebo ? PLACEBO[arm] : ARMS[arm].rule];
    const base = ARMS[arm].base === "stock" ? idx.map((i) => s.stock[i]) : ruleReturns(s, s.shares.trend, idx);
    return { name: s.name, idx, labels: s.labels, rule: ruleReturns(s, shares, idx), base, rf: idx.map((i) => s.rf[i]) };
  });
}

/** Episode counts and distinct start years, before any gain is read. */
function census(inputs) {
  const { eps } = evaluate(inputs);
  const years = new Set();
  for (const e of eps) {
    const s = inputs.find((x) => x.name === e.series);
    const at = e.peakAt >= 0 ? s.idx[e.peakAt] : s.idx[0] - 1;
    years.add(Number(s.labels[at].slice(0, 4)));
  }
  return { episodes: eps.length, startYears: years.size };
}

function score(inputs, seed) {
  const point = evaluate(inputs);
  for (const e of point.eps) {
    const s = inputs.find((x) => x.name === e.series);
    const at = e.peakAt >= 0 ? s.idx[e.peakAt] : s.idx[0] - 1;
    e.start = s.labels[at];
    e.year = Number(e.start.slice(0, 4));
  }
  const b36 = bootstrap(inputs, 36, seed);
  const b48 = bootstrap(inputs, 48, seed + 1);
  const seC = clusteredSe(point.eps);
  const ses = [seC, b36.depthGain, b48.depthGain];
  const se = ses.every((x) => x != null) ? Math.max(...ses) : null;
  const years = new Set(point.eps.map((e) => e.year));
  const mean = point.depthGain;
  const depth = {
    mean,
    count: point.eps.length,
    startYears: years.size,
    yardDepth: point.eps.length ? avg(point.eps.map((e) => e.yardDepth)) : null,
    ruleDepth: point.eps.length ? avg(point.eps.map((e) => e.ruleDepth)) : null,
    seClustered: seC,
    tClustered: tOf(mean, seC),
    seBoot36: b36.depthGain,
    tBoot36: tOf(mean, b36.depthGain),
    seBoot48: b48.depthGain,
    tBoot48: tOf(mean, b48.depthGain),
    se,
    t: tOf(mean, se),
    smallestDetectable: se != null ? 2 * se : null,
  };
  const clears = depth.t != null && depth.t >= 2;
  const enough = depth.startYears >= MIN_YEARS;
  return {
    depthGain: depth,
    clears,
    enough,
    ulcerGain: stat(point.ulcerGain, b36.ulcerGain, b48.ulcerGain),
    worst5Gain: stat(point.worst5Gain, b36.worst5Gain, b48.worst5Gain),
    sharpeGain: stat(point.sharpeGain, b36.sharpeGain, b48.sharpeGain),
    sides: point.sides,
    worstEpisodes: [...point.eps].sort((a, b) => b.yardDepth - a.yardDepth).slice(0, 5).map((e) => ({ series: e.series, start: e.start, yardDepth: e.yardDepth, ruleDepth: e.ruleDepth })),
  };
}

const pc = (x, d = 1) => (x == null ? "n/a" : `${(100 * x).toFixed(d)}%`);
const tt = (x) => (x == null ? "n/a" : x.toFixed(2));

console.log(notes.industries);
console.log(`${industries.length} industries; first scored month ${industries[0].labels[industries[0].firstScored]}; last month ${industries[0].labels.at(-1)}.`);
console.log(`Developed ex US: ${developed.labels[0]} to ${developed.labels.at(-1)}, first scored ${developed.labels[developed.firstScored]}.`);

// Step 1: episode counts and distinct start years, before any gain is read.
console.log("\nStep 1. Falls of 20%+ in each yardstick's path, before any gain is read:");
const counts = {};
for (const arm of ["A", "B"]) {
  counts[arm] = {};
  for (const h of HALVES) {
    const c = census(inputsFor(industries, arm, false, h));
    counts[arm][h.label] = c;
    console.log(`  Arm ${arm}, ${h.label}: ${c.episodes} falls, ${c.startYears} distinct start years (${MIN_YEARS} needed)`);
  }
}

// Step 2: placebo first, which also gives the smallest detectable effect.
console.log("\nStep 2. Placebo (volatility share moved 25 years) and the smallest detectable depth gain (2 SE):");
const placebo = {};
for (const arm of ["A", "B"]) {
  placebo[arm] = HALVES.map((h, k) => {
    const r = score(inputsFor(industries, arm, true, h), 900 + 10 * k + (arm === "B" ? 100 : 0));
    console.log(`  Arm ${arm}, ${h.label}: ${r.depthGain.count} falls, ${r.depthGain.startYears} start years; gain ${pc(r.depthGain.mean)} (t clustered ${tt(r.depthGain.tClustered)}, boot36 ${tt(r.depthGain.tBoot36)}, boot48 ${tt(r.depthGain.tBoot48)}); smallest detectable ${pc(r.depthGain.smallestDetectable)}; worst-5% t ${tt(r.worst5Gain.tBoot36)}`);
    return { id: h.id, label: h.label, ...r };
  });
}
const placeboPasses = (arm) => placebo[arm].every((h) => h.clears && h.enough);

// Step 3: the real comparison.
console.log("\nStep 3. The real comparison (gain = yardstick's depth minus rule's depth; positive = rule fell less):");
const arms = {};
for (const arm of ["A", "B"]) {
  const halves = HALVES.map((h, k) => {
    const r = score(inputsFor(industries, arm, false, h), 100 + 10 * k + (arm === "B" ? 100 : 0));
    return { id: h.id, label: h.label, ...r };
  });
  const tooFew = halves.some((h) => !h.enough);
  const clearsBoth = halves.every((h) => h.clears);
  const pPass = placeboPasses(arm);
  const pass = !tooFew && clearsBoth && !pPass;
  const verdict = tooFew ? "too few to tell" : pass ? "PASS" : clearsBoth && pPass ? "no pass: the placebo also passed" : "no pass";
  arms[arm] = { label: ARMS[arm].label, halves, placeboPass: pPass, pass, verdict };
  console.log(`  ${ARMS[arm].label}`);
  for (const h of halves) {
    const d = h.depthGain;
    console.log(`    ${h.label}: ${d.count} falls, ${d.startYears} start years; yardstick depth ${pc(d.yardDepth)} vs rule ${pc(d.ruleDepth)}; gain ${pc(d.mean, 2)}`);
    console.log(`      SE clustered ${pc(d.seClustered, 2)} (t ${tt(d.tClustered)}), boot36 ${pc(d.seBoot36, 2)} (t ${tt(d.tBoot36)}), boot48 ${pc(d.seBoot48, 2)} (t ${tt(d.tBoot48)}); deciding t ${tt(d.t)}; smallest detectable ${pc(d.smallestDetectable, 2)}`);
    console.log(`      yardstick share ${pc(h.sides.scale)}; Ulcer rule ${h.sides.ruleUlcer.toFixed(2)} vs ${h.sides.yardUlcer.toFixed(2)} (lower by ${h.ulcerGain.mean.toFixed(2)}, t36 ${tt(h.ulcerGain.tBoot36)}, t48 ${tt(h.ulcerGain.tBoot48)})`);
    console.log(`      worst-5% months rule ${pc(h.sides.ruleWorst5, 2)} vs ${pc(h.sides.yardWorst5, 2)} (milder by ${pc(h.worst5Gain.mean, 2)}, t36 ${tt(h.worst5Gain.tBoot36)}, t48 ${tt(h.worst5Gain.tBoot48)})`);
    console.log(`      return per unit of risk rule ${h.sides.ruleSharpe.toFixed(2)} vs ${h.sides.yardSharpe.toFixed(2)} (higher by ${h.sharpeGain.mean.toFixed(2)}, t36 ${tt(h.sharpeGain.tBoot36)}, t48 ${tt(h.sharpeGain.tBoot48)})`);
  }
  console.log(`    Placebo passes: ${pPass}. Verdict: ${verdict}`);
}

// Developed ex US: reported, not deciding.
console.log("\nDeveloped ex US (reported, not deciding):");
const devPeriod = { id: "all", label: `${developed.labels[developed.firstScored]} to ${developed.labels.at(-1)}`, from: "0000-00", to: "9999-99" };
const developedOut = {};
for (const arm of ["A", "B"]) {
  const r = score(inputsFor([developed], arm, false, devPeriod), arm === "A" ? 700 : 800);
  const p = score(inputsFor([developed], arm, true, devPeriod), arm === "A" ? 750 : 850);
  developedOut[arm] = { label: devPeriod.label, ...r, placebo: { depthGain: p.depthGain } };
  const d = r.depthGain;
  console.log(`  Arm ${arm}: ${d.count} falls, ${d.startYears} start years; yardstick ${pc(d.yardDepth)} vs rule ${pc(d.ruleDepth)}; gain ${pc(d.mean, 2)} (t clustered ${tt(d.tClustered)}, boot36 ${tt(d.tBoot36)}, boot48 ${tt(d.tBoot48)}); Ulcer lower by ${r.ulcerGain.mean.toFixed(2)}; worst-5% milder by ${pc(r.worst5Gain.mean, 2)}; risk-adjusted return higher by ${r.sharpeGain.mean.toFixed(2)}; placebo gain ${pc(p.depthGain.mean, 2)} (t ${tt(p.depthGain.t)})`);
}

const pass = arms.A.pass || arms.B.pass;
const verdict = `Arm A: ${arms.A.verdict}. Arm B: ${arms.B.verdict}.`;
const out = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: REGISTERED,
  source: BASE,
  notes,
  cost: COST,
  shiftMonths: SHIFT,
  draws: DRAWS,
  blocks: BLOCKS,
  minStartYears: MIN_YEARS,
  industries: industries.map((s) => s.name),
  firstScored: industries[0].labels[industries[0].firstScored],
  lastMonth: industries[0].labels.at(-1),
  passRule: entry.passRule,
  episodeCounts: counts,
  placebo,
  arms,
  developed: developedOut,
  mustAlsoReport: {
    countsBeforeReturns: "Episode counts and distinct start years were printed (step 1) before any gain was computed.",
    worst5NotDeciding: "The worst-5% month figure is reported, not deciding: an earlier placebo reached t -3.09 on it.",
    usIndustriesOnly: "A pass covers US stock industries only. It cannot be shown on TLT, IEF, GLD or DBC: there is no long free daily history for bond, gold or commodity funds, and Harvey et al. 2018 find little benefit there.",
    notIndependent: "The 30 industries are largely the same US market already read for the matched-risk test, so they repeat it rather than give fully new evidence.",
  },
  pass,
  verdict,
};

const header = `// Generated by \`node scripts/backtest-volshare.mjs\`. Do not edit by hand.
/** The average depth gain over every fall of 20%+ (yardstick's depth minus the rule's; positive = the rule fell less). se is the largest of the three errors and decides. */
export type VolShareDepth = { mean: number | null; count: number; startYears: number; yardDepth: number | null; ruleDepth: number | null; seClustered: number | null; tClustered: number | null; seBoot36: number | null; tBoot36: number | null; seBoot48: number | null; tBoot48: number | null; se: number | null; t: number | null; smallestDetectable: number | null };
/** A per-industry average gain (rule better = positive) with block-bootstrap errors at 36 and 48 months. */
export type VolShareStat = { mean: number; seBoot36: number | null; tBoot36: number | null; seBoot48: number | null; tBoot48: number | null };
export type VolShareSides = { scale: number; ruleUlcer: number; yardUlcer: number; ruleWorst5: number; yardWorst5: number; ruleSharpe: number; yardSharpe: number };
export type VolShareEpisode = { series: string; start: string; yardDepth: number; ruleDepth: number };
export type VolShareScore = { depthGain: VolShareDepth; clears: boolean; enough: boolean; ulcerGain: VolShareStat; worst5Gain: VolShareStat; sharpeGain: VolShareStat; sides: VolShareSides; worstEpisodes: VolShareEpisode[] };
export type VolShareHalf = VolShareScore & { id: string; label: string };
export type VolShareArm = { label: string; halves: VolShareHalf[]; placeboPass: boolean; pass: boolean; verdict: string };
export type VolShareCount = { episodes: number; startYears: number };
export type VolShareDeveloped = VolShareScore & { label: string; placebo: { depthGain: VolShareDepth } };
export type VolShare = { generatedAt: string; registerId: string; registered: string; source: string; notes: { industries: string; developed: string }; cost: number; shiftMonths: number; draws: number; blocks: number[]; minStartYears: number; industries: string[]; firstScored: string; lastMonth: string; passRule: string; episodeCounts: { A: Record<string, VolShareCount>; B: Record<string, VolShareCount> }; placebo: { A: VolShareHalf[]; B: VolShareHalf[] }; arms: { A: VolShareArm; B: VolShareArm }; developed: { A: VolShareDeveloped; B: VolShareDeveloped }; mustAlsoReport: { countsBeforeReturns: string; worst5NotDeciding: string; usIndustriesOnly: string; notIndependent: string }; pass: boolean; verdict: string };

export const volShare: VolShare = `;
const target = fileURLToPath(new URL("../src/lib/volshare-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out, null, 1)};\n`);
console.log(`\nVerdict: ${verdict}`);
console.log(out.mustAlsoReport.usIndustriesOnly);
console.log(`Wrote ${target}`);
