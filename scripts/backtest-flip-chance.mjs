// Can a simple formula say how likely the ten-month rule's next month-end
// check is to turn its reading out?
//
//   node scripts/backtest-flip-chance.mjs
//
// Register id: 2026-12-01-check-flip-chance (research/register.json),
// written down on 2026-12-01 before any of this data was read.
//
// While the ten-month rule holds a series, the next month-end check keeps it
// in only if that month's last close is above L, the average of the last nine
// finished month-end closes (exact arithmetic: see nextExitLevel in
// src/lib/portfolio.ts). On every session of every held month the formula
//
//   p = NormalCDF( ln(L / today's close) / (s60 x sqrt(sessions left)) )
//
// gives a chance that the check turns the reading out. s60 is the swing of the
// last 60 daily returns (dailySwing in src/lib/portfolio.ts). Nothing in it is
// fitted. The yardstick is the plain past flip rate for the same distance band
// (0-1%, 1-2%, 2-4%, 4-8%, 8%+ above L) and sessions-left band, counted only
// from earlier calendar months. Both chances are held between 1% and 99%.
// Score per session: the yardstick's log loss minus the formula's (positive =
// the formula did better). All sessions of all series in one calendar month
// count as one unit for the standard error.
//
// PASS: the gain is at least 2 SE above zero in both halves of the 49 US
// industries, the 21 funds' gain is above zero, and the formula's calibration
// test (Spiegelhalter z) is inside +-2 in every half of both samples.
// Otherwise no chance is shown; the tracker shows the level, the distance and
// the band's raw past flip rate with its count.
//
// Before the real comparison is scored, the same steps run on placebo paths
// with no memory (each day's returns drawn at random from the same half), and
// the smallest gain each half could have detected is printed.
//
// Data: Kenneth French's 49 industry portfolios, daily, value-weighted,
// 1926-07 to 2025-12 (main sample); Yahoo adjusted daily closes for the nine
// funds and the twelve R2 funds (repeat). Cached under data/cache/flip-chance-*.
// Writes src/lib/flip-chance-results.ts.
import { inflateRawSync } from "node:zlib";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => new URL(p, import.meta.url).href;
const { PORTFOLIO_ASSETS, dailySwing, nextExitLevel } = await import(at("../src/lib/portfolio.ts"));

const REGISTER_ID = "2026-12-01-check-flip-chance";
const register = JSON.parse(readFileSync(fileURLToPath(new URL("../research/register.json", import.meta.url)), "utf8")).entries.find((e) => e.id === REGISTER_ID);
if (!register) throw new Error("The registered test is missing from research/register.json.");
const BASE = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/";
const FRENCH_FILE = "49_Industry_Portfolios_daily";
const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const NINE = PORTFOLIO_ASSETS.map(([s]) => s);
const R2 = "QQQ DIA MDY EWJ EWG EWU EWC EWA LQD HYG SLV USO".split(" "); // as in backtest-pullback-repeat.mjs
const PAYOUT_FUNDS = ["TLT", "IEF", "LQD", "HYG"];
const LO = 0.01;
const HI = 0.99;
const SWING_DAYS = 60;
const PLACEBO_PATHS = 20;
const DIST_BANDS = ["0-1% above L", "1-2% above L", "2-4% above L", "4-8% above L", "8%+ above L", "at or below L (reported only)"];
const LEFT_BANDS = ["1-7 sessions left", "8-14 sessions left", "15+ sessions left"];
const MISS_MONTHS = ["2008-10", "2020-03"];

mkdirSync(CACHE, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const refused = [];

// ---------- downloads ----------
/** The 49 industries daily zip (same zip reading as backtest-matched-risk.mjs), cached as the zip itself. */
async function frenchLines(file) {
  const cached = `${CACHE}flip-chance-${file}.zip`;
  let zip;
  if (existsSync(cached)) zip = readFileSync(cached);
  else {
    const res = await fetch(`${BASE}${file}_CSV.zip`, { signal: AbortSignal.timeout(180000) });
    if (res.status === 429 || res.status === 403) {
      refused.push(`mba.tuck.dartmouth.edu ${res.status}`);
      throw new Error(`The data library refused the request (${res.status}). Stop; do not retry.`);
    }
    if (!res.ok) throw new Error(`The data library answered ${res.status} for ${file}.`);
    zip = Buffer.from(await res.arrayBuffer());
    writeFileSync(cached, zip);
  }
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error(`${file} is not a zip file.`);
  const central = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(central + 10);
  const packed = zip.readUInt32LE(central + 20);
  const local = zip.readUInt32LE(central + 42);
  const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const body = zip.subarray(dataAt, dataAt + packed);
  return (method === 8 ? inflateRawSync(body) : body).toString("latin1").split(/\r?\n/);
}

/** Yahoo daily adjusted and quoted closes, cached as [[day, adjusted, quoted], ...]. */
async function yahoo(symbol) {
  const cached = `${CACHE}flip-chance-yahoo-${symbol}.json`;
  if (existsSync(cached)) return JSON.parse(readFileSync(cached, "utf8"));
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&period1=0&period2=${Math.floor(Date.now() / 1000)}`, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
  if (res.status === 429 || res.status === 403) {
    refused.push(`query1.finance.yahoo.com ${res.status} (${symbol})`);
    throw new Error(`Yahoo refused the request for ${symbol} (${res.status}). Stop; do not retry.`);
  }
  if (!res.ok) throw new Error(`Yahoo ${res.status} for ${symbol}`);
  const text = await res.text();
  if (!text.trim().startsWith("{")) {
    refused.push(`query1.finance.yahoo.com non-JSON answer (${symbol})`);
    throw new Error(`Yahoo answered ${symbol} with something other than data (a possible bot challenge). Stop.`);
  }
  const r = JSON.parse(text).chart.result[0];
  const adj = r.indicators.adjclose?.[0]?.adjclose ?? [];
  const raw = r.indicators.quote?.[0]?.close ?? [];
  const out = [];
  r.timestamp.forEach((stamp, i) => {
    if (adj[i] != null && Number.isFinite(adj[i]) && adj[i] > 0) out.push([new Date(stamp * 1000).toISOString().slice(0, 10), adj[i], raw[i] != null && Number.isFinite(raw[i]) ? raw[i] : null]);
  });
  writeFileSync(cached, JSON.stringify(out));
  return out;
}

// ---------- parse the 49 industries (value-weighted table) ----------
function industryTable(lines) {
  const title = lines.findIndex((l) => /Average Value Weighted Returns/i.test(l));
  if (title < 0) throw new Error("Value-weighted table not found.");
  const headAt = lines.findIndex((l, i) => i > title && /^\s*,/.test(l));
  const names = lines[headAt].split(",").slice(1).map((c) => c.trim());
  const dates = [];
  const rows = [];
  for (let i = headAt + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!/^\d{8}$/.test(cells[0])) break;
    if (cells[0] > "20251231") break; // the registered sample ends 2025-12
    dates.push(`${cells[0].slice(0, 4)}-${cells[0].slice(4, 6)}-${cells[0].slice(6)}`);
    rows.push(cells.slice(1).map(Number));
  }
  return { names, dates, rows };
}

// ---------- small maths ----------
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const sdOf = (list) => {
  const m = mean(list);
  return Math.sqrt(list.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, list.length - 1));
};
/** Normal CDF via erf (Abramowitz and Stegun 7.1.26, error under 2e-7). */
function normCdf(z) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}
const clip = (p) => Math.min(HI, Math.max(LO, p));
const logLoss = (y, q) => -(y ? Math.log(q) : Math.log(1 - q));
const monthNum = (day) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
const monthStr = (n) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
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
const distBand = (d) => (d <= 0 ? 5 : d < 0.01 ? 0 : d < 0.02 ? 1 : d < 0.04 ? 2 : d < 0.08 ? 3 : 4);
const leftBand = (n) => (n <= 7 ? 0 : n <= 14 ? 1 : 2);

// ---------- month ends and scorable range (shape only, no outcomes) ----------
/** Indexes of the last session of each finished month. The running month is left out. */
function monthEnds(dates) {
  const ends = [];
  for (let i = 0; i + 1 < dates.length; i++) if (dates[i + 1].slice(0, 7) !== dates[i].slice(0, 7)) ends.push(i);
  return ends;
}
/** First and last month that can be scored (needs ten month ends before it), from dates alone. */
function scorableRange(seriesList) {
  let first = Infinity;
  let last = -Infinity;
  for (const s of seriesList) {
    const ends = monthEnds(s.dates);
    if (ends.length < 11) continue;
    first = Math.min(first, monthNum(s.dates[ends[10]]));
    last = Math.max(last, monthNum(s.dates[ends.at(-1)]));
  }
  // Halves by the middle month of the scorable range.
  return { first, last, split: first + Math.floor((last - first + 1) / 2) };
}

// ---------- scoring ----------
/** Every session of every held series-month: band, sessions left, outcome, formula chance. */
function sessions(seriesList) {
  const rec = { month: [], band: [], left: [], y: [], p: [], series: [] };
  let skipped = 0;
  let heldMonths = 0;
  seriesList.forEach((s, k) => {
    const c = s.closes;
    const ends = monthEnds(s.dates);
    for (let j = 9; j + 1 < ends.length; j++) {
      const mThis = monthNum(s.dates[ends[j]]);
      const mNext = monthNum(s.dates[ends[j + 1]]);
      if (mNext !== mThis + 1) continue; // a gap in the record
      const tenEnds = ends.slice(j - 9, j + 1).map((e) => c[e]);
      const line = mean(tenEnds);
      if (!(c[ends[j]] > line)) continue; // the rule is out next month: not a held series-month
      const L = nextExitLevel(tenEnds); // average of the last nine finished month-end closes
      const y = c[ends[j + 1]] <= L ? 1 : 0; // the check turns the reading out unless the close is above L
      heldMonths++;
      for (let t = ends[j] + 1; t < ends[j + 1]; t++) {
        const left = ends[j + 1] - t;
        const s60 = dailySwing(c, t, SWING_DAYS);
        if (s60 == null || !(s60 > 0)) {
          skipped++;
          continue;
        }
        rec.month.push(mNext);
        rec.band.push(distBand(c[t] / L - 1));
        rec.left.push(leftBand(left));
        rec.y.push(y);
        rec.p.push(clip(normCdf(Math.log(L / c[t]) / (s60 * Math.sqrt(left)))));
        rec.series.push(k);
      }
    }
  });
  return { rec, skipped, heldMonths };
}

/** Sum-by-calendar-month statistics: ratio mean and its cluster standard error. */
function clusterStat(byMonth) {
  const months = [...byMonth.values()];
  const S = months.reduce((a, m) => a + m.s, 0);
  const N = months.reduce((a, m) => a + m.n, 0);
  const M = months.length;
  const m = N ? S / N : 0;
  const v = M > 1 ? (M / (M - 1)) * months.reduce((a, x) => a + (x.s - m * x.n) ** 2, 0) : 0;
  const se = N ? Math.sqrt(v) / N : 0;
  return { mean: m, se, t: se > 0 ? m / se : 0, count: N, months: M, smallestDetectable: 2 * se };
}

/** Expanding-window yardstick, the score per half, calibration, band tables. */
function evaluate(rec, split, names, full) {
  const n = rec.y.length;
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => rec.month[a] - rec.month[b]);
  const yard = new Float64Array(n);
  const fell = new Uint8Array(n);
  const cellN = new Array(18).fill(0);
  const cellF = new Array(18).fill(0);
  let allN = 0;
  let allF = 0;
  let fallbacks = 0;
  for (let g = 0; g < n; ) {
    let h = g;
    while (h < n && rec.month[order[h]] === rec.month[order[g]]) h++;
    for (let k = g; k < h; k++) {
      const i = order[k];
      const cell = rec.band[i] * 3 + rec.left[i];
      let q;
      if (cellN[cell] > 0) q = cellF[cell] / cellN[cell];
      else {
        fallbacks++;
        fell[i] = 1;
        q = allN > 0 ? allF / allN : 0.5;
      }
      yard[i] = clip(q);
    }
    for (let k = g; k < h; k++) {
      const i = order[k];
      const cell = rec.band[i] * 3 + rec.left[i];
      cellN[cell]++;
      cellF[cell] += rec.y[i];
      allN++;
      allF += rec.y[i];
    }
    g = h;
  }
  const halfOf = (i) => (rec.month[i] < split ? 0 : 1);
  const halves = [0, 1].map(() => ({ gain: new Map(), below: new Map(), calib: new Map(), calibAll: new Map(), varInd: 0, llP: 0, llY: 0, nAbove: 0, sumP: 0, sumY: 0, ps: [], monthsSeen: [Infinity, -Infinity], bands: DIST_BANDS.map(() => ({ sessions: 0, flips: 0, sm: new Map() })), cells: Array.from({ length: 18 }, () => ({ sessions: 0, flips: 0 })), series: new Set(), fallbacks: 0 }));
  const whole = new Map();
  const add = (map, key, s, cnt = 1) => {
    const x = map.get(key);
    if (x) {
      x.s += s;
      x.n += cnt;
    } else map.set(key, { s, n: cnt });
  };
  for (let i = 0; i < n; i++) {
    const H = halves[halfOf(i)];
    const y = rec.y[i];
    const p = rec.p[i];
    const q = yard[i];
    const g = logLoss(y, q) - logLoss(y, p);
    const b = rec.band[i];
    H.monthsSeen[0] = Math.min(H.monthsSeen[0], rec.month[i]);
    H.monthsSeen[1] = Math.max(H.monthsSeen[1], rec.month[i]);
    H.series.add(rec.series[i]);
    H.fallbacks += fell[i];
    H.bands[b].sessions++;
    H.bands[b].flips += y;
    H.bands[b].sm.set(rec.series[i] * 100000 + rec.month[i], y);
    H.cells[b * 3 + rec.left[i]].sessions++;
    H.cells[b * 3 + rec.left[i]].flips += y;
    const a = (y - p) * (1 - 2 * p);
    add(H.calibAll, rec.month[i], a);
    if (b === 5) {
      add(H.below, rec.month[i], g);
      continue;
    }
    add(H.gain, rec.month[i], g);
    add(whole, rec.month[i], g);
    add(H.calib, rec.month[i], a);
    H.varInd += (1 - 2 * p) ** 2 * p * (1 - p);
    H.llP += logLoss(y, p);
    H.llY += logLoss(y, q);
    H.nAbove++;
    H.sumP += p;
    H.sumY += y;
    if (full) H.ps.push(p);
  }
  const out = halves.map((H, k) => {
    const gain = clusterStat(H.gain);
    if (!full) return { gain };
    // Spiegelhalter: sum of (y - p)(1 - 2p). Month-clustered z decides; the classic z treats sessions as independent.
    const A = [...H.calib.values()].map((x) => x.s);
    const sumA = A.reduce((x, y) => x + y, 0);
    const M = A.length;
    const seSum = Math.sqrt(M) * sdOf(A);
    const z = seSum > 0 ? sumA / seSum : 0;
    const zIndependent = H.varInd > 0 ? sumA / Math.sqrt(H.varInd) : 0;
    const Aall = [...H.calibAll.values()].map((x) => x.s);
    const zAll = Math.sqrt(Aall.length) * sdOf(Aall) > 0 ? Aall.reduce((x, y) => x + y, 0) / (Math.sqrt(Aall.length) * sdOf(Aall)) : 0;
    // Power: if the true chance were logistic(gamma x logit(p)), the expected z is E/seSum.
    const expectedZ = (gamma) => {
      let e = 0;
      for (const p of H.ps) {
        const lo = Math.log(p / (1 - p));
        const qTrue = 1 / (1 + Math.exp(-gamma * lo));
        e += (qTrue - p) * (1 - 2 * p);
      }
      return seSum > 0 ? e / seSum : 0;
    };
    const powerAt = (gamma) => {
      const ez = Math.abs(expectedZ(gamma));
      return normCdf(ez - 2) + normCdf(-ez - 2);
    };
    const gammaAt80 = (lo, hi) => {
      // |expected z| = 2.84 gives 80% power. Search between lo (far) and hi (= 1).
      const target = 2 + 0.8416;
      if (Math.abs(expectedZ(lo)) < target) return null;
      let a = lo;
      let b = hi;
      for (let it = 0; it < 40; it++) {
        const m = (a + b) / 2;
        if (Math.abs(expectedZ(m)) >= target) a = m;
        else b = m;
      }
      return (a + b) / 2;
    };
    return {
      id: k === 0 ? "first" : "second",
      label: k === 0 ? "First half" : "Second half",
      from: monthStr(H.monthsSeen[0]),
      to: monthStr(H.monthsSeen[1]),
      series: H.series.size,
      yardstickFallbacks: H.fallbacks,
      gain,
      belowLineGain: clusterStat(H.below),
      meanLogLossForecast: H.nAbove ? H.llP / H.nAbove : 0,
      meanLogLossYardstick: H.nAbove ? H.llY / H.nAbove : 0,
      calibration: {
        z,
        zIndependent,
        zAllSessions: zAll,
        rejects: Math.abs(z) >= 2,
        sessions: H.nAbove,
        months: M,
        meanForecast: H.nAbove ? H.sumP / H.nAbove : 0,
        observedRate: H.nAbove ? H.sumY / H.nAbove : 0,
        power: { tooExtreme080: powerAt(0.8), tooTimid125: powerAt(1.25), gammaLowAt80: gammaAt80(0.05, 1), gammaHighAt80: gammaAt80(5, 1) },
      },
      bands: H.bands.map((b, i) => {
        const sm = [...b.sm.values()];
        const smFlips = sm.reduce((x, y) => x + y, 0);
        return { band: DIST_BANDS[i], sessions: b.sessions, flips: b.flips, rate: b.sessions ? b.flips / b.sessions : null, seriesMonths: sm.length, seriesMonthFlips: smFlips, seriesMonthRate: sm.length ? smFlips / sm.length : null };
      }),
      cells: H.cells.map((c, i) => ({ band: DIST_BANDS[Math.floor(i / 3)], left: LEFT_BANDS[i % 3], sessions: c.sessions, flips: c.flips, rate: c.sessions ? c.flips / c.sessions : null })),
    };
  });
  if (!full) return { halves: out };
  // Misses in the top band in October 2008 and March 2020.
  const misses = MISS_MONTHS.map((ms) => {
    const mn = monthNum(`${ms}-01`);
    let top = 0;
    let missed = 0;
    let sumP = 0;
    let sumQ = 0;
    const seriesTop = new Set();
    const flipped = new Set();
    for (let i = 0; i < n; i++) {
      if (rec.month[i] !== mn || rec.band[i] !== 4) continue;
      top++;
      seriesTop.add(rec.series[i]);
      if (rec.y[i]) {
        missed++;
        sumP += rec.p[i];
        sumQ += yard[i];
        flipped.add(rec.series[i]);
      }
    }
    return { month: ms, topBandSessions: top, missedSessions: missed, seriesInTopBand: seriesTop.size, seriesFlipped: [...flipped].map((k) => names[k]), meanForecastOnMisses: missed ? sumP / missed : null, meanYardstickOnMisses: missed ? sumQ / missed : null };
  });
  return { halves: out, whole: clusterStat(whole), fallbacks, misses };
}

// ---------- placebo paths: each day's returns drawn from a random day in the same half ----------
function placeboIndustries(base, split, random) {
  const { dates, rets, starts } = base;
  const D = dates.length;
  const halfOfDay = dates.map((d) => (monthNum(d) < split ? 0 : 1));
  const lastOfHalf = [halfOfDay.lastIndexOf(0), D - 1];
  const sortedStarts = [...starts].sort((a, b) => a - b);
  const closes = starts.map(() => new Float64Array(D).fill(NaN));
  const level = starts.map(() => 1);
  for (let t = 0; t < D; t++) {
    // Latest start among industries already trading on day t: draw u only from days on which all of them trade.
    let sStar = 0;
    for (const s of sortedStarts) if (s <= t) sStar = s;
    const h = halfOfDay[t];
    const lo = Math.max(sStar, h === 0 ? 0 : lastOfHalf[0] + 1);
    const hi = lastOfHalf[h];
    const u = lo + Math.floor(random() * (hi - lo + 1));
    starts.forEach((s, i) => {
      if (t < s) return;
      level[i] *= 1 + rets[i][u];
      closes[i][t] = level[i];
    });
  }
  return starts.map((s, i) => ({ dates: dates.slice(s), closes: Array.from(closes[i].subarray(s)) }));
}
function placeboFunds(fundSeries, split, random) {
  return fundSeries.map((s) => {
    const r = s.closes.map((c, i) => (i ? c / s.closes[i - 1] - 1 : 0));
    const half = s.dates.map((d) => (monthNum(d) < split ? 0 : 1));
    const idx = [[], []];
    for (let i = 1; i < r.length; i++) idx[half[i]].push(i);
    const closes = [1];
    for (let t = 1; t < r.length; t++) {
      const pool = idx[half[t]];
      closes.push(closes[t - 1] * (1 + r[pool[Math.floor(random() * pool.length)]]));
    }
    return { dates: s.dates, closes };
  });
}
function runPlacebo(makePaths, split, seed) {
  const random = seeded(seed);
  const perHalf = [[], []];
  let clearing = 0;
  for (let k = 0; k < PLACEBO_PATHS; k++) {
    const { rec } = sessions(makePaths(random));
    const { halves } = evaluate(rec, split, [], false);
    halves.forEach((h, i) => perHalf[i].push(h.gain));
    if (halves.every((h) => h.gain.t >= 2)) clearing++;
  }
  return {
    paths: PLACEBO_PATHS,
    pathsClearingBarInBothHalves: clearing,
    halves: perHalf.map((list, i) => ({
      id: i === 0 ? "first" : "second",
      meanGain: mean(list.map((g) => g.mean)),
      sdAcrossPaths: sdOf(list.map((g) => g.mean)),
      typicalSe: mean(list.map((g) => g.se)),
      smallestDetectable: 2 * mean(list.map((g) => g.se)),
    })),
  };
}

// ================================================================ run
// Main sample: the 49 industries.
const lines = await frenchLines(FRENCH_FILE);
const note = lines.slice(0, 4).map((l) => l.trim()).filter(Boolean).join(" ");
const table = industryTable(lines);
const indBase = { dates: table.dates, rets: [], starts: [] };
const industries = [];
table.names.forEach((name, i) => {
  const r = table.rows.map((row) => row[i]);
  // Used from the day after its last missing value (-99.99 or -999), so the record is unbroken.
  let start = 0;
  r.forEach((x, t) => {
    if (!Number.isFinite(x) || x <= -99) start = t + 1;
  });
  const rets = r.map((x) => (Number.isFinite(x) && x > -99 ? x / 100 : 0));
  const closes = [];
  let lv = 1;
  for (let t = start; t < r.length; t++) closes.push((lv *= 1 + rets[t]));
  indBase.rets.push(rets);
  indBase.starts.push(start);
  industries.push({ name, dates: table.dates.slice(start), closes });
});
console.log(`French 49 industries, value-weighted daily: ${table.dates.length} sessions, ${table.dates[0]} to ${table.dates.at(-1)}, ${industries.length} industries (${industries.filter((s) => s.dates[0] > table.dates[0]).length} start later than the first day).`);

// Repeat sample: the nine funds and the twelve R2 funds.
const fundSymbols = [...NINE, ...R2];
const fundRaw = {};
for (const symbol of fundSymbols) {
  const fromCache = existsSync(`${CACHE}flip-chance-yahoo-${symbol}.json`);
  fundRaw[symbol] = await yahoo(symbol);
  if (!fromCache) await sleep(450);
}
const today = new Date().toISOString().slice(0, 10);
const funds = fundSymbols.map((symbol) => {
  const rows = fundRaw[symbol].filter(([d]) => d < today);
  return { name: symbol, dates: rows.map((r) => r[0]), closes: rows.map((r) => r[1]) };
});
console.log(`Yahoo adjusted closes: ${funds.length} funds, ${funds.map((f) => `${f.name} from ${f.dates[0]}`).join(", ")}; last session ${funds[0].dates.at(-1)}.`);

const indRange = scorableRange(industries);
const fundRange = scorableRange(funds);
console.log(`\nHalves (middle month of the scorable range, fixed from dates alone): industries ${monthStr(indRange.first)}..${monthStr(indRange.split - 1)} | ${monthStr(indRange.split)}..${monthStr(indRange.last)}; funds ${monthStr(fundRange.first)}..${monthStr(fundRange.split - 1)} | ${monthStr(fundRange.split)}..${monthStr(fundRange.last)}.`);

// ---------- 1. placebo first: the smallest gain each half could detect ----------
console.log(`\nStep 1, before any real comparison: ${PLACEBO_PATHS} placebo paths per sample (each day's returns drawn from a random day of the same half, so the paths have no memory).`);
const t0 = Date.now();
const indPlacebo = runPlacebo((random) => placeboIndustries(indBase, indRange.split, random), indRange.split, 4201);
const fundPlacebo = runPlacebo((random) => placeboFunds(funds, fundRange.split, random), fundRange.split, 4202);
const lp = (x) => `${x >= 0 ? "+" : ""}${x.toFixed(4)}`;
for (const [label, pl] of [["Industries", indPlacebo], ["Funds", fundPlacebo]]) {
  for (const h of pl.halves) console.log(`  ${label}, ${h.id} half: smallest detectable log-loss gain ${h.smallestDetectable.toFixed(4)} nats per session (2 x typical SE ${h.typicalSe.toFixed(4)}); placebo gain ${lp(h.meanGain)} (spread across paths ${h.sdAcrossPaths.toFixed(4)})`);
  console.log(`  ${label}: placebo paths clearing 2 SE in both halves: ${pl.pathsClearingBarInBothHalves} of ${pl.paths}. (On memoryless paths the formula is the right model, so this is its power, not a false alarm rate.)`);
}
console.log(`  (${((Date.now() - t0) / 1000).toFixed(0)}s)`);

// ---------- 2. the real comparison ----------
const indS = sessions(industries);
const fundS = sessions(funds);
const indE = evaluate(indS.rec, indRange.split, industries.map((s) => s.name), true);
const fundE = evaluate(fundS.rec, fundRange.split, funds.map((s) => s.name), true);

// Payout funds: how far the quoted price falls short of the adjusted one each month (one payout).
const payouts = PAYOUT_FUNDS.map((symbol) => {
  const rows = fundRaw[symbol].filter(([d, , q]) => d < today && q != null);
  const ends = monthEnds(rows.map((r) => r[0])).slice(-25);
  const steps = [];
  for (let k = 1; k < ends.length; k++) {
    const a = rows[ends[k - 1]];
    const b = rows[ends[k]];
    steps.push(b[2] / b[1] / (a[2] / a[1]) - 1);
  }
  const s = [...steps].sort((x, y) => x - y);
  const med = s.length ? (s.length % 2 ? s[s.length >> 1] : (s[(s.length >> 1) - 1] + s[s.length >> 1]) / 2) : null;
  return { symbol, months: steps.length, medianMonthlyPayout: med };
});

const pass1 = indE.halves.every((h) => h.gain.t >= 2);
const fundsSameWay = fundE.whole.mean > 0;
const calibOk = [...indE.halves, ...fundE.halves].every((h) => !h.calibration.rejects);
const pass = pass1 && fundsSameWay && calibOk;
const verdict = pass ? "PASS: the tracker may show the chance this month-end check turns the reading out." : "no pass: no chance is shown. The tracker shows the level, the distance and the raw historical band flip rate with its count, but no forecast chance.";

const sample = (id, label, detail, list, S, E, range, placebo) => ({
  id,
  label,
  detail,
  series: list.length,
  from: E.halves[0].from,
  to: E.halves[1].to,
  split: monthStr(range.split),
  heldSeriesMonths: S.heldMonths,
  sessions: S.rec.y.length,
  skippedNoSwing: S.skipped,
  yardstickFallbacks: E.fallbacks,
  halves: E.halves,
  whole: E.whole,
  placebo,
  topBandMisses: E.misses,
});
const out = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: register.registered,
  source: { french: `${BASE}${FRENCH_FILE}_CSV.zip`, frenchNote: note, yahoo: "query1.finance.yahoo.com v8 chart, adjusted daily closes" },
  formula: "p = NormalCDF( ln(L / today's close) / (s60 x sqrt(sessions left)) ), held between 1% and 99%",
  bands: { distance: DIST_BANDS, sessionsLeft: LEFT_BANDS },
  passRule: register.passRule,
  samples: [
    sample("industries", "49 US industries (deciding)", "Kenneth French 49 industry portfolios, value-weighted, daily", industries, indS, indE, indRange, indPlacebo),
    sample("funds", "21 funds (repeat)", `Nine funds (${NINE.join(", ")}) and twelve R2 funds (${R2.join(", ")})`, funds, fundS, fundE, fundRange, fundPlacebo),
  ],
  checks: { industriesBothHalves: pass1, fundsSameWay, calibrationHolds: calibOk },
  pass,
  verdict,
  mustAlsoReport: {
    bandRates: "Per sample and half: observed flip rate and count per distance band (sessions and series-months), in samples[].halves[].bands; per band and sessions-left cell in cells.",
    smallestDetectable: {
      industries: indE.halves.map((h, i) => ({ half: h.id, fromPlacebo: indPlacebo.halves[i].smallestDetectable, fromRealData: h.gain.smallestDetectable })),
      funds: fundE.halves.map((h, i) => ({ half: h.id, fromPlacebo: fundPlacebo.halves[i].smallestDetectable, fromRealData: h.gain.smallestDetectable })),
    },
    topBandMisses: { industries: indE.misses, funds: fundE.misses },
    adjustedOnly: "L is exact only in adjusted terms: it is the average of adjusted month-end closes, which the data source rewrites after every payout. In quoted prices it is approximate, shown as 'about'.",
    payoutFunds: {
      text: "Funds with monthly payouts (TLT, IEF, LQD, HYG) drop by about one payout in quoted terms each month relative to the adjusted series, so a quoted-price L can be off by about that much.",
      median: payouts,
    },
  },
  refusedHosts: refused,
};

const header = `// Generated by \`node scripts/backtest-flip-chance.mjs\`. Do not edit by hand.
/** Mean log-loss gain per session (yardstick minus formula; positive = the formula did better), with calendar-month clustered SE. count = sessions, months = calendar months. smallestDetectable = 2 SE. */
export type FlipStat = { mean: number; se: number; t: number; count: number; months: number; smallestDetectable: number };
export type FlipBand = { band: string; sessions: number; flips: number; rate: number | null; seriesMonths: number; seriesMonthFlips: number; seriesMonthRate: number | null };
export type FlipCell = { band: string; left: string; sessions: number; flips: number; rate: number | null };
/** Spiegelhalter z (month-clustered decides; zIndependent treats sessions as independent). Power: chance of rejecting if true log-odds were 0.8x or 1.25x the formula's; gamma*At80 = the log-odds factor detected with 80% power. */
export type FlipCalibration = { z: number; zIndependent: number; zAllSessions: number; rejects: boolean; sessions: number; months: number; meanForecast: number; observedRate: number; power: { tooExtreme080: number; tooTimid125: number; gammaLowAt80: number | null; gammaHighAt80: number | null } };
export type FlipHalf = { id: string; label: string; from: string; to: string; series: number; gain: FlipStat; belowLineGain: FlipStat; meanLogLossForecast: number; meanLogLossYardstick: number; calibration: FlipCalibration; bands: FlipBand[]; cells: FlipCell[]; yardstickFallbacks: number };
export type FlipPlacebo = { paths: number; pathsClearingBarInBothHalves: number; halves: { id: string; meanGain: number; sdAcrossPaths: number; typicalSe: number; smallestDetectable: number }[] };
export type FlipMiss = { month: string; topBandSessions: number; missedSessions: number; seriesInTopBand: number; seriesFlipped: string[]; meanForecastOnMisses: number | null; meanYardstickOnMisses: number | null };
export type FlipSample = { id: string; label: string; detail: string; series: number; from: string; to: string; split: string; heldSeriesMonths: number; sessions: number; skippedNoSwing: number; yardstickFallbacks: number; halves: FlipHalf[]; whole: FlipStat; placebo: FlipPlacebo; topBandMisses: FlipMiss[] };
export type FlipDetectable = { half: string; fromPlacebo: number; fromRealData: number };
export type FlipChance = {
  generatedAt: string; registerId: string; registered: string;
  source: { french: string; frenchNote: string; yahoo: string };
  formula: string; bands: { distance: string[]; sessionsLeft: string[] }; passRule: string;
  samples: FlipSample[];
  checks: { industriesBothHalves: boolean; fundsSameWay: boolean; calibrationHolds: boolean };
  pass: boolean; verdict: string;
  mustAlsoReport: {
    bandRates: string;
    smallestDetectable: { industries: FlipDetectable[]; funds: FlipDetectable[] };
    topBandMisses: { industries: FlipMiss[]; funds: FlipMiss[] };
    adjustedOnly: string;
    payoutFunds: { text: string; median: { symbol: string; months: number; medianMonthlyPayout: number | null }[] };
  };
  refusedHosts: string[];
};

export const flipChance: FlipChance = `;
const target = fileURLToPath(new URL("../src/lib/flip-chance-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out, null, 1)};\n`);

// ---------- print ----------
const pc = (x, d = 1) => (x == null ? "n/a" : `${(100 * x).toFixed(d)}%`);
const st = (s) => `${lp(s.mean)} nats/session (SE ${s.se.toFixed(4)}, t ${s.t.toFixed(2)}, ${s.count} sessions in ${s.months} months, 2 SE = ${s.smallestDetectable.toFixed(4)})`;
console.log("\nStep 2, the real comparison. Gain = yardstick's log loss minus the formula's; positive means the formula forecast better.");
for (const s of out.samples) {
  console.log(`\n${s.label}: ${s.series} series, ${s.from} to ${s.to}, ${s.heldSeriesMonths} held series-months, ${s.sessions} sessions scored (${s.skippedNoSwing} skipped: under 60 days of swing). Yardstick cells with no earlier data (fell back to the overall past rate): ${s.yardstickFallbacks} sessions.`);
  for (const h of s.halves) {
    console.log(` ${h.label} ${h.from}..${h.to} (${h.series} series):`);
    console.log(`   gain above L: ${st(h.gain)}`);
    console.log(`   mean log loss: formula ${h.meanLogLossForecast.toFixed(4)}, yardstick ${h.meanLogLossYardstick.toFixed(4)}`);
    console.log(`   below L (reported only): ${st(h.belowLineGain)}`);
    const c = h.calibration;
    console.log(`   calibration: Spiegelhalter z ${c.z.toFixed(2)} (month-clustered; ${c.rejects ? "REJECTS" : "does not reject"}), ${c.zIndependent.toFixed(2)} if sessions were independent, ${c.zAllSessions.toFixed(2)} with below-L sessions too. Mean chance ${pc(c.meanForecast)}, observed ${pc(c.observedRate)}.`);
    console.log(`   calibration power: ${pc(c.power.tooExtreme080, 0)} if true log-odds were 0.8x the formula's, ${pc(c.power.tooTimid125, 0)} if 1.25x; 80% power at ${c.power.gammaLowAt80?.toFixed(2) ?? "n/a"}x and ${c.power.gammaHighAt80?.toFixed(2) ?? "n/a"}x.`);
    for (const b of h.bands) console.log(`     ${b.band.padEnd(30)} flip rate ${pc(b.rate).padStart(6)} of ${String(b.sessions).padStart(7)} sessions; ${pc(b.seriesMonthRate).padStart(6)} of ${b.seriesMonths} series-months`);
  }
  console.log(` Whole sample gain: ${st(s.whole)}`);
  for (const m of s.topBandMisses) console.log(` Top band (8%+ above L) in ${m.month}: ${m.topBandSessions} sessions on ${m.seriesInTopBand} series; ${m.missedSessions} missed (the check turned out anyway) on ${m.seriesFlipped.length} series${m.seriesFlipped.length ? ` (${m.seriesFlipped.join(", ")})` : ""}; mean formula chance on the misses ${pc(m.meanForecastOnMisses)}, yardstick ${pc(m.meanYardstickOnMisses)}.`);
}
console.log(`\nPayout funds, median monthly gap between quoted and adjusted (last 24 months): ${payouts.map((p) => `${p.symbol} ${pc(p.medianMonthlyPayout, 2)}`).join(", ")}.`);
console.log(out.mustAlsoReport.adjustedOnly);
console.log(`\nIndustries 2 SE better in both halves: ${pass1}. Funds point the same way (whole-sample gain above zero): ${fundsSameWay}. Calibration inside +-2 in every half: ${calibOk}.`);
console.log(`VERDICT: ${verdict}`);
console.log(`Wrote ${target}`);
