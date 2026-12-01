// Does taking the profit early (at +20%, or after a year) cost return, compared
// with selling at a random time that leaves the same amount of time before the
// ten-month rule's own exit?
//
//   node scripts/backtest-cut-winners.mjs
//
// Register id: 2026-12-01-cut-winners (research/register.json), written down
// on 2026-12-01 before any of this data was read. Tests 45 (P) and 46 (T).
//
// Each trade starts on a fresh ten-month buy: the next day's close after a
// month end where the reading (month-end close above the average of the last
// ten month-end closes, current one included, as in compare-fund-trend.mjs)
// turns in. The base exit is the next day's close after the first later month
// end below the line. Two candidates sell earlier, then earn T-bills until the
// base exit date:
//   P: the next day's close after the first close 20% above the buy price;
//   T: the next day's close after the first month end 12+ months after the buy.
// Yardstick: 500 seeded random sale dates per trade, drawn from the candidate's
// own spread of "trading days before the base exit". Score per trade:
// candidate log growth minus the mean of its 500 random sales. Standard error:
// a two-way bootstrap over calendar years (entry year and exit year resampled
// separately). Cost 0.1% per sale. Confirmed "cutting gains cost return" only
// if a candidate is below its random sale by 2 SE in both halves, P and T
// separately. Above by 2 SE in both: a surprise, reported, needing a repeat.
// Otherwise: "no difference seen".
//
// Data: Kenneth French's 49 US industry portfolios, daily, value-weighted
// (deciding), with French daily T-bill rate. The nine funds (Yahoo adjusted
// closes, BIL as cash) are shown for reference only. Downloads are cached
// under data/cache/cut-winners-*. Before the real comparison the script runs
// the same test on memoryless random paths (each industry's own drift and
// swing) and prints the smallest effect each half could detect.
// Writes src/lib/cut-winners-results.ts.
import { inflateRawSync } from "node:zlib";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REGISTER_ID = "2026-12-01-cut-winners";
const REGISTERED = "2026-12-01";
const BASE = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/";
const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
const COST = 0.001; // 0.1% per sale
const GAIN = 0.2; // P: +20% over the buy price
const HOLD_MONTHS = 12; // T: first month end 12+ months after the buy
const PLACEBO_DRAWS = 500; // random sale dates per trade
const BOOT = 2000; // bootstrap resamples for the real data
const PATHS = 20; // memoryless placebo path sets
const PATH_BOOT = 500; // bootstrap resamples per placebo path set
const LC = Math.log(1 - COST);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
mkdirSync(CACHE, { recursive: true });

// ---------------------------------------------------------------- download
/** One zipped French table as text, cached. Same zip reading as backtest-matched-risk.mjs. */
async function frenchText(file, cacheName) {
  if (existsSync(cacheName)) return readFileSync(cacheName, "latin1");
  const res = await fetch(`${BASE}${file}_CSV.zip`, { signal: AbortSignal.timeout(180000) });
  if (res.status === 429 || res.status === 403) throw new Error(`The data library refused the request (${res.status}). Stop; do not retry.`);
  if (!res.ok) throw new Error(`The data library answered ${res.status} for ${file}.`);
  const zip = Buffer.from(await res.arrayBuffer());
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error(`${file} is not a zip file (a bot challenge?). Stop.`);
  const central = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(central + 10);
  const packed = zip.readUInt32LE(central + 20);
  const local = zip.readUInt32LE(central + 42);
  const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const body = zip.subarray(dataAt, dataAt + packed);
  const text = (method === 8 ? inflateRawSync(body) : body).toString("latin1");
  writeFileSync(cacheName, text, "latin1");
  return text;
}

/** Yahoo adjusted daily closes, as in compare-fund-trend.mjs. */
async function adjusted(symbol) {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&period1=0&period2=${Math.floor(Date.now() / 1000)}`, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(30000) });
  if (res.status === 429 || res.status === 403) throw new Error(`Yahoo refused the request (${res.status}). Stop; do not retry.`);
  if (!res.ok) throw new Error(`Yahoo ${res.status} for ${symbol}`);
  const r = (await res.json()).chart.result[0];
  const adj = r.indicators.adjclose?.[0]?.adjclose ?? [];
  const out = [];
  r.timestamp.forEach((stamp, i) => {
    if (adj[i] != null && Number.isFinite(adj[i]) && adj[i] > 0) out.push([new Date(stamp * 1000).toISOString().slice(0, 10), adj[i]]);
  });
  return out;
}

// ---------------------------------------------------------------- parse
/** The daily RF column, keyed by YYYYMMDD, as fractions. */
function rfTable(text) {
  const lines = text.split(/\r?\n/);
  const head = lines.findIndex((l) => /Mkt-RF/.test(l));
  const cols = lines[head].split(",").map((c) => c.trim());
  const iR = cols.indexOf("RF");
  const out = new Map();
  for (let i = head + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!/^\d{8}$/.test(cells[0])) {
      if (out.size) break;
      continue;
    }
    const r = Number(cells[iR]);
    if (Number.isFinite(r) && r > -99) out.set(cells[0], r / 100);
  }
  return out;
}

/** The first table (value-weighted daily returns) of the 49-industry file. */
function industryTable(text) {
  const lines = text.split(/\r?\n/);
  const title = lines.findIndex((l) => /Average Value Weighted Returns -- Daily/i.test(l));
  if (title < 0) throw new Error("Value-weighted daily table not found.");
  let head = title + 1;
  while (!lines[head].includes(",")) head++;
  const names = lines[head].split(",").slice(1).map((c) => c.trim());
  const dates = [];
  const rows = [];
  for (let i = head + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!/^\d{8}$/.test(cells[0])) break;
    dates.push(cells[0]);
    rows.push(cells.slice(1).map(Number));
  }
  return { names, dates, rows };
}

// ---------------------------------------------------------------- statistics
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
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const sd = (list) => {
  const m = mean(list);
  return Math.sqrt(list.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, list.length - 1));
};
const median = (list) => {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  const k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
};

/**
 * Mean of per-trade values with a two-way calendar-year bootstrap SE: the
 * entry years and the exit years are each resampled with replacement
 * (independently), and each trade is weighted by (times its entry year was
 * drawn) x (times its exit year was drawn).
 */
function twoWay(items, value, seed, draws) {
  const n = items.length;
  if (n < 3) return { mean: n ? mean(items.map(value)) : null, se: null, t: null, count: n, smallestDetectable: null };
  const vals = items.map(value);
  const years = [...new Set(items.flatMap((x) => [x.ey, x.xy]))].sort((a, b) => a - b);
  const pos = new Map(years.map((y, k) => [y, k]));
  const ei = items.map((x) => pos.get(x.ey));
  const xi = items.map((x) => pos.get(x.xy));
  const entryYears = [...new Set(items.map((x) => x.ey))];
  const exitYears = [...new Set(items.map((x) => x.xy))];
  const random = seeded(seed);
  const wE = new Float64Array(years.length);
  const wX = new Float64Array(years.length);
  const out = [];
  for (let b = 0; b < draws; b++) {
    wE.fill(0);
    wX.fill(0);
    for (let k = 0; k < entryYears.length; k++) wE[pos.get(entryYears[Math.floor(random() * entryYears.length)])]++;
    for (let k = 0; k < exitYears.length; k++) wX[pos.get(exitYears[Math.floor(random() * exitYears.length)])]++;
    let sw = 0;
    let sv = 0;
    for (let k = 0; k < n; k++) {
      const w = wE[ei[k]] * wX[xi[k]];
      sw += w;
      sv += w * vals[k];
    }
    if (sw > 0) out.push(sv / sw);
  }
  const m = mean(vals);
  const se = sd(out);
  return { mean: m, se, t: se > 0 ? m / se : null, count: n, smallestDetectable: 2 * se };
}

// ---------------------------------------------------------------- trades
/**
 * series: [{ name, L: Float64Array cumulative log price, start }], R: cumulative
 * log(1+rf), ends: day indices of month ends (the last data day is never one).
 * Returns every completed base trade with its P and T sale days (or null).
 */
function trades(series, ends, years) {
  const out = [];
  const up = Math.log(1 + GAIN);
  for (const s of series) {
    const myEnds = ends.filter((d) => d >= s.start);
    const P = myEnds.map((d) => Math.exp(s.L[d] - s.L[s.start]));
    const read = P.map((p, k) => (k >= 9 ? p > mean(P.slice(k - 9, k + 1)) : null));
    for (let k = 10; k < myEnds.length; k++) {
      if (!(read[k] === true && read[k - 1] === false)) continue;
      let j = k + 1;
      while (j < myEnds.length && read[j] !== false) j++;
      if (j >= myEnds.length) continue; // still open at the end of the data
      const e = myEnds[k] + 1;
      const x = myEnds[j] + 1;
      let sP = null;
      for (let d = e + 1; d < myEnds[j]; d++) {
        if (s.L[d] - s.L[e] >= up) {
          sP = d + 1;
          break;
        }
      }
      // The buy is the first day of month k+1, so the first month end 12+ months after it is month end k+13.
      const sT = k + HOLD_MONTHS + 1 < j ? myEnds[k + HOLD_MONTHS + 1] + 1 : null;
      out.push({ series: s.name, L: s.L, e, x, sP, sT, ey: years[e], xy: years[x], month: s.months[e] });
    }
  }
  return out;
}

/** Scores every triggered trade for one arm against 500 random same-spread sales. */
function scoreArm(list, R, arm, seed) {
  const hit = list.filter((t) => t[arm] != null);
  const pool = hit.map((t) => t.x - t[arm]).sort((a, b) => a - b);
  const random = seeded(seed);
  const scored = hit.map((t) => {
    const s = t[arm];
    const L = t.L;
    const grow = (day) => L[day] - L[t.e] + R[t.x] - R[day] + LC;
    const cand = grow(s);
    const base = L[t.x] - L[t.e] + LC;
    // Feasible random sales leave a day after the buy: days-before-exit < x - e.
    let hi = 0;
    while (hi < pool.length && pool[hi] < t.x - t.e) hi++;
    let sum = 0;
    for (let k = 0; k < PLACEBO_DRAWS; k++) sum += grow(t.x - pool[Math.floor(random() * hi)]);
    const plc = sum / PLACEBO_DRAWS;
    return { ey: t.ey, xy: t.xy, month: t.month, vsPlacebo: cand - plc, vsBase: cand - base, placeboVsBase: plc - base };
  });
  return { scored, poolMedian: median(pool), poolCount: pool.length };
}

const ARMS = [
  { id: "P", key: "sP", label: "Sell at the next close after the first close 20% above the buy price" },
  { id: "T", key: "sT", label: "Sell at the next close after the first month end 12+ months after the buy" },
];

/** Everything for one sample: per half, per arm. */
function analyse(series, R, ends, years, months, split, seedBase, draws) {
  const all = trades(series, ends, years);
  const HALVES = [
    { id: "first", pick: (t) => t.month < split },
    { id: "second", pick: (t) => t.month >= split },
  ];
  const halves = HALVES.map((h) => {
    const list = all.filter(h.pick);
    return { id: h.id, trades: list.length, distinctEntryYears: new Set(list.map((t) => t.ey)).size, from: list.length ? list.reduce((a, t) => (t.month < a ? t.month : a), "9999") : null, to: list.length ? list.reduce((a, t) => (t.month > a ? t.month : a), "0000") : null, series: new Set(list.map((t) => t.series)).size };
  });
  const arms = ARMS.map((arm, ai) => {
    const { scored, poolMedian, poolCount } = scoreArm(all, R, arm.key, seedBase + 17 * (ai + 1));
    const base = (t) => t.L[t.x] - t.L[t.e] + LC;
    const halvesOut = HALVES.map((h, hi) => {
      const list = all.filter(h.pick);
      const hit = list.filter((t) => t[arm.key] != null);
      const sc = scored.filter((s) => h.pick(s));
      const totalGain = list.reduce((a, t) => a + base(t), 0);
      const hitGain = hit.reduce((a, t) => a + base(t), 0);
      return {
        id: h.id,
        triggered: hit.length,
        triggeredEntryYears: new Set(hit.map((t) => t.ey)).size,
        vsPlacebo: twoWay(sc, (s) => s.vsPlacebo, seedBase + 101 * (ai + 1) + hi, draws),
        vsBase: twoWay(sc, (s) => s.vsBase, seedBase + 202 * (ai + 1) + hi, draws),
        placeboVsBase: twoWay(sc, (s) => s.placeboVsBase, seedBase + 303 * (ai + 1) + hi, draws),
        baseLogGainAll: totalGain,
        baseLogGainTriggered: hitGain,
        gainShare: totalGain > 0 ? hitGain / totalGain : null,
      };
    });
    const below = halvesOut.every((h) => h.vsPlacebo.t != null && h.vsPlacebo.t <= -2);
    const above = halvesOut.every((h) => h.vsPlacebo.t != null && h.vsPlacebo.t >= 2);
    return { id: arm.id, label: arm.label, daysBeforeExitMedian: poolMedian, daysBeforeExitCount: poolCount, halves: halvesOut, confirmed: below, surprise: above, call: below ? "confirmed: cutting gains cost return" : above ? "surprise: did better than a random sale (must repeat on size deciles before any use)" : "no difference seen" };
  });
  return { tradesTotal: all.length, halves, arms };
}

// ---------------------------------------------------------------- industries
const indText = await frenchText("49_Industry_Portfolios_daily", `${CACHE}cut-winners-49_Industry_Portfolios_daily.csv`);
const rfSource = existsSync(`${CACHE}matched-risk-F-F_Research_Data_Factors_daily.csv`) ? `${CACHE}matched-risk-F-F_Research_Data_Factors_daily.csv` : `${CACHE}cut-winners-F-F_Research_Data_Factors_daily.csv`;
const rfText = await frenchText("F-F_Research_Data_Factors_daily", rfSource);
const note = indText.split(/\r?\n/).slice(0, 3).map((l) => l.trim()).filter(Boolean).join(" ");
const rfMap = rfTable(rfText);
const ind = industryTable(indText);
// Days present in both files.
const keep = ind.dates.map((d, i) => (rfMap.has(d) ? i : -1)).filter((i) => i >= 0);
const iDates = keep.map((i) => `${ind.dates[i].slice(0, 4)}-${ind.dates[i].slice(4, 6)}-${ind.dates[i].slice(6)}`);
const N = iDates.length;
const iMonths = iDates.map((d) => d.slice(0, 7));
const iYears = iDates.map((d) => Number(d.slice(0, 4)));
const iR = new Float64Array(N);
for (let k = 1; k < N; k++) iR[k] = iR[k - 1] + Math.log(1 + rfMap.get(ind.dates[keep[k]]));
const iEnds = [];
for (let k = 0; k + 1 < N; k++) if (iMonths[k + 1] !== iMonths[k]) iEnds.push(k);
const monthList = [...new Set(iMonths)];
const SPLIT = monthList[Math.floor(monthList.length / 2)];

// An industry is used only from the day after its last missing (-99.99) value.
const industries = ind.names.map((name, c) => {
  let start = 0;
  const L = new Float64Array(N);
  for (let k = 0; k < N; k++) {
    const r = ind.rows[keep[k]][c];
    if (!Number.isFinite(r) || r <= -99) {
      start = k + 1;
      continue;
    }
    if (k > 0) L[k] = L[k - 1] + Math.log(1 + r / 100);
  }
  return { name, L, start, months: iMonths };
});
const usable = industries.filter((s) => s.start < N - 300);
const seriesPerHalf = [usable.filter((s) => iMonths[s.start] < SPLIT).length, usable.length];

console.log(note);
console.log(`49 industries daily, value-weighted: ${N} trading days, ${iDates[0]} to ${iDates.at(-1)}. ${usable.length} industries usable. Halves split at ${SPLIT} (trades assigned by entry month).`);
console.log(`Industries with data in the first half: ${seriesPerHalf[0]}; in the second half: ${seriesPerHalf[1]}.`);

// ---------------------------------------------------------------- memoryless placebo paths (before the real comparison)
// Each industry becomes a random walk with its own average daily log return and swing, on the same calendar and T-bills.
const shape = usable.map((s) => {
  const d = [];
  for (let k = s.start + 1; k < N; k++) d.push(s.L[k] - s.L[k - 1]);
  return { mu: mean(d), sd: sd(d) };
});
const pathRuns = [];
for (let p = 0; p < PATHS; p++) {
  const random = seeded(9000 + p);
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const fake = usable.map((s, c) => {
    const L = new Float64Array(N);
    for (let k = s.start + 1; k < N; k++) L[k] = L[k - 1] + shape[c].mu + shape[c].sd * normal();
    return { name: s.name, L, start: s.start, months: iMonths };
  });
  pathRuns.push(analyse(fake, iR, iEnds, iYears, iMonths, SPLIT, 50000 + 1000 * p, PATH_BOOT));
}
const memoryless = {
  paths: PATHS,
  bootstrapDraws: PATH_BOOT,
  arms: ARMS.map((arm, ai) => ({
    id: arm.id,
    halves: ["first", "second"].map((hid, hi) => {
      const rows = pathRuns.map((r) => r.arms[ai].halves[hi].vsPlacebo);
      return {
        id: hid,
        smallestDetectable: median(rows.map((r) => r.smallestDetectable).filter((v) => v != null)),
        meanScore: mean(rows.map((r) => r.mean ?? 0)),
        shareBeyond2SE: rows.filter((r) => r.t != null && Math.abs(r.t) >= 2).length / rows.length,
        medianCount: median(rows.map((r) => r.count)),
      };
    }),
    falseCallShare: pathRuns.filter((r) => r.arms[ai].confirmed || r.arms[ai].surprise).length / PATHS,
  })),
};
// Plain-words reading of the memoryless run. Descriptive only: it does not change the registered call.
for (const a of memoryless.arms) {
  const pct = Math.round(100 * a.falseCallShare);
  a.caution = a.falseCallShare >= 0.05
    ? `On random paths with no memory (each industry's own drift and swing, nothing to predict), this same test gave a call in ${pct}% of ${PATHS} path sets, with an average score of ${a.halves.map((h) => `${(100 * h.meanScore).toFixed(1)}%`).join(" and ")} per trade in the two halves. So the random same-length sale is not a neutral yardstick for ${a.id}: a call on ${a.id} cannot be told apart from what a market without memory would give.`
    : `On random paths with no memory, this test gave a call in ${pct}% of ${PATHS} path sets, under the 5% a fair test allows.`;
}
const bp = (x) => (x == null ? "n/a" : `${x >= 0 ? "+" : "-"}${Math.abs(100 * x).toFixed(2)}%`);
const tt = (x) => (x == null ? "n/a" : x.toFixed(2));
console.log(`\nSmallest detectable effect, from ${PATHS} memoryless random-path sets (no real returns used), per trade, in log growth:`);
for (const a of memoryless.arms) {
  for (const h of a.halves) console.log(`  ${a.id} ${h.id} half: smallest detectable ${bp(h.smallestDetectable)} (2 SE), typical triggered trades ${h.medianCount}, average score on random paths ${bp(h.meanScore)}, share of path sets past 2 SE ${(100 * h.shareBeyond2SE).toFixed(0)}%`);
  console.log(`  ${a.id}: share of path sets giving a call (both halves past 2 SE, same side): ${(100 * a.falseCallShare).toFixed(0)}%`);
  console.log(`  ${a.caution}`);
}

// ---------------------------------------------------------------- real comparison
const real = analyse(usable, iR, iEnds, iYears, iMonths, SPLIT, 1, BOOT);

// ---------------------------------------------------------------- nine funds, reference only
const FUNDS = ["SPY", "IWM", "EFA", "EEM", "VNQ", "TLT", "IEF", "GLD", "DBC"];
const CASH = "BIL";
let funds = null;
let fundNote = null;
try {
  const cached = `${CACHE}cut-winners-yahoo.json`;
  let closes;
  if (existsSync(cached)) closes = JSON.parse(readFileSync(cached, "utf8"));
  else {
    closes = {};
    for (const sym of [...FUNDS, CASH]) {
      closes[sym] = await adjusted(sym);
      await sleep(450);
    }
    writeFileSync(cached, JSON.stringify(closes));
  }
  const maps = [...FUNDS, CASH].map((s) => new Map(closes[s]));
  const fDays = [...maps[0].keys()].filter((d) => maps.every((m) => m.has(d))).sort();
  if (fDays.at(-1) === new Date().toISOString().slice(0, 10)) fDays.pop();
  const M = fDays.length;
  const fMonths = fDays.map((d) => d.slice(0, 7));
  const fYears = fDays.map((d) => Number(d.slice(0, 4)));
  const fEnds = [];
  for (let k = 0; k + 1 < M; k++) if (fMonths[k + 1] !== fMonths[k]) fEnds.push(k);
  const bil = maps.at(-1);
  const fR = new Float64Array(M);
  for (let k = 1; k < M; k++) fR[k] = fR[k - 1] + Math.log(bil.get(fDays[k]) / bil.get(fDays[k - 1]));
  const fSeries = FUNDS.map((sym, c) => {
    const L = new Float64Array(M);
    const base = maps[c].get(fDays[0]);
    for (let k = 0; k < M; k++) L[k] = Math.log(maps[c].get(fDays[k]) / base);
    return { name: sym, L, start: 0, months: fMonths };
  });
  const fMonthList = [...new Set(fMonths)];
  const fSplit = fMonthList[Math.floor(fMonthList.length / 2)];
  funds = { from: fDays[0], to: fDays.at(-1), split: fSplit, cash: CASH, ...analyse(fSeries, fR, fEnds, fYears, fMonths, fSplit, 7, BOOT) };
} catch (err) {
  fundNote = `Nine-fund reference not run: ${err.message}`;
  console.log(fundNote);
}

// ---------------------------------------------------------------- verdict and output
const pArm = real.arms.find((a) => a.id === "P");
const tArm = real.arms.find((a) => a.id === "T");
const pass = pArm.confirmed && tArm.confirmed;
const verdict = `P (+20%): ${pArm.call}. T (12 months): ${tArm.call}.`;
const label = (h) => (h === "first" ? `${monthList[0]} to ${monthList[monthList.indexOf(SPLIT) - 1]}` : `${SPLIT} to ${monthList.at(-1)}`);

const out = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: REGISTERED,
  source: `${BASE}49_Industry_Portfolios_daily_CSV.zip and F-F_Research_Data_Factors_daily_CSV.zip`,
  note,
  dataFrom: iDates[0],
  dataTo: iDates.at(-1),
  split: SPLIT,
  cost: COST,
  placeboDraws: PLACEBO_DRAWS,
  bootstrapDraws: BOOT,
  industries: {
    usable: usable.length,
    seriesPerHalf,
    tradesTotal: real.tradesTotal,
    halves: real.halves.map((h) => ({ ...h, label: label(h.id) })),
    arms: real.arms,
  },
  memoryless,
  funds,
  fundNote,
  passRule: "Confirmed 'cutting gains cost return': the candidate is below its random same-length sale by 2 SE in both halves, for P and T separately. Above by 2 SE in both: the surprise is reported and must repeat on size deciles before any use. Otherwise: 'no difference seen'.",
  pass,
  verdict,
  mustAlsoReport: {
    tradeCounts: real.halves.map((h) => ({ half: h.id, label: label(h.id), trades: h.trades, distinctEntryYears: h.distinctEntryYears, triggeredP: pArm.halves.find((x) => x.id === h.id).triggered, triggeredT: tArm.halves.find((x) => x.id === h.id).triggered })),
    againstRawExit: real.arms.map((a) => ({ arm: a.id, halves: a.halves.map((h) => ({ half: h.id, vsBase: h.vsBase })) })),
    gainShare: real.arms.map((a) => ({ arm: a.id, halves: a.halves.map((h) => ({ half: h.id, share: h.gainShare, baseLogGainAll: h.baseLogGainAll, baseLogGainTriggered: h.baseLogGainTriggered })) })),
    gainShareText: "Descriptive only: the share of the ten-month rule's total log gain (summed over all its completed trades in the half) that came from trades which would have hit +20% (P) or 12 months (T).",
    tax: "Tax is ignored. Selling early can turn a long-term gain into a short-term one, or bring a tax bill forward; none of that is in these figures.",
    baskets: "These are baskets (49 US industry portfolios, and nine funds), not single stocks. Studies of people selling winners too early (Odean 1998; Shefrin and Statman 1985) are about single stocks and are outside evidence only.",
    sameMarket: "The 49 industries are largely the same US market already read for direction, after-exit returns and matched risk; they repeat it rather than give new evidence for those questions.",
  },
  kill: "No difference: the tracker says selling at +20% or after a year was tested and showed no difference from a random sale of the same length. It does not claim the rule's gains come from long trades.",
};

const header = `// Generated by \`node scripts/backtest-cut-winners.mjs\`. Do not edit by hand.
/** Mean per-trade log-growth gap, two-way calendar-year bootstrap SE, t, number of trades, and 2 SE (the smallest gap the half could show as real). */
export type CutWinnersStat = { mean: number | null; se: number | null; t: number | null; count: number; smallestDetectable: number | null };
export type CutWinnersBaseHalf = { id: string; trades: number; distinctEntryYears: number; from: string | null; to: string | null; series: number };
export type CutWinnersArmHalf = { id: string; triggered: number; triggeredEntryYears: number; vsPlacebo: CutWinnersStat; vsBase: CutWinnersStat; placeboVsBase: CutWinnersStat; baseLogGainAll: number; baseLogGainTriggered: number; gainShare: number | null };
export type CutWinnersArm = { id: string; label: string; daysBeforeExitMedian: number | null; daysBeforeExitCount: number; halves: CutWinnersArmHalf[]; confirmed: boolean; surprise: boolean; call: string };
export type CutWinnersSample = { tradesTotal: number; halves: CutWinnersBaseHalf[]; arms: CutWinnersArm[] };
export type CutWinners = {
  generatedAt: string; registerId: string; registered: string; source: string; note: string; dataFrom: string; dataTo: string; split: string;
  cost: number; placeboDraws: number; bootstrapDraws: number;
  industries: { usable: number; seriesPerHalf: number[]; tradesTotal: number; halves: Array<CutWinnersBaseHalf & { label: string }>; arms: CutWinnersArm[] };
  memoryless: { paths: number; bootstrapDraws: number; arms: Array<{ id: string; halves: Array<{ id: string; smallestDetectable: number | null; meanScore: number; shareBeyond2SE: number; medianCount: number | null }>; falseCallShare: number; caution: string }> };
  funds: (CutWinnersSample & { from: string; to: string; split: string; cash: string }) | null;
  fundNote: string | null;
  passRule: string; pass: boolean; verdict: string;
  mustAlsoReport: {
    tradeCounts: Array<{ half: string; label: string; trades: number; distinctEntryYears: number; triggeredP: number; triggeredT: number }>;
    againstRawExit: Array<{ arm: string; halves: Array<{ half: string; vsBase: CutWinnersStat }> }>;
    gainShare: Array<{ arm: string; halves: Array<{ half: string; share: number | null; baseLogGainAll: number; baseLogGainTriggered: number }> }>;
    gainShareText: string; tax: string; baskets: string; sameMarket: string;
  };
  kill: string;
};

export const cutWinners: CutWinners = `;
const target = fileURLToPath(new URL("../src/lib/cut-winners-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out, null, 1)};\n`);

// ---------------------------------------------------------------- print
const st = (s) => `${bp(s.mean)} (SE ${bp(s.se)}, t ${tt(s.t)}, trades ${s.count}, 2 SE ${bp(s.smallestDetectable)})`;
function show(title, sample, labelOf) {
  console.log(`\n${title}: ${sample.tradesTotal} completed ten-month trades.`);
  for (const h of sample.halves) console.log(`  ${labelOf(h)}: ${h.trades} trades, ${h.distinctEntryYears} distinct entry years, ${h.series} series, entries ${h.from}..${h.to}`);
  for (const a of sample.arms) {
    console.log(`  ${a.id}: ${a.label}. Median ${a.daysBeforeExitMedian} trading days before the base exit (${a.daysBeforeExitCount} trades).`);
    for (const h of a.halves) {
      console.log(`    ${h.id} half: triggered ${h.triggered} (${h.triggeredEntryYears} entry years)`);
      console.log(`      candidate minus random same-length sale: ${st(h.vsPlacebo)}`);
      console.log(`      candidate minus the raw ten-month exit:  ${st(h.vsBase)}`);
      console.log(`      random sale minus the raw ten-month exit: ${st(h.placeboVsBase)}`);
      console.log(`      share of the rule's log gain from these trades: ${h.gainShare == null ? "n/a" : `${(100 * h.gainShare).toFixed(1)}%`} (${h.baseLogGainTriggered.toFixed(2)} of ${h.baseLogGainAll.toFixed(2)})`);
    }
    console.log(`    call: ${a.call}`);
  }
}
show("49 industries (deciding)", { ...real, halves: real.halves }, (h) => `${h.id} half (${label(h.id)})`);
if (funds) show(`Nine funds, reference only, ${funds.from} to ${funds.to}, split at ${funds.split}, ${CASH} as cash`, funds, (h) => `${h.id} half`);
console.log(`\nVERDICT: ${verdict} pass=${pass}`);
for (const a of memoryless.arms) console.log(`Caution (${a.id}, descriptive, does not change the call): ${a.caution}`);
console.log(out.mustAlsoReport.tax);
console.log(out.mustAlsoReport.baskets);
console.log(`Wrote ${target}`);
