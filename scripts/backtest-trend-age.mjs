// Fresh buy or late buy: does the month after a ten-month uptrend starts do
// differently from a month deep into an old uptrend?
//
//   node scripts/backtest-trend-age.mjs
//
// Register id: 2026-12-01-trend-age (research/register.json), written down
// before any of this data was read.
//
// The site's one stock rule holds a series only while its month-end close is
// above the average of its last ten month-end closes. The owner will usually
// log a purchase months into such an uptrend. This asks whether that late buy
// has a different record from a buy at the uptrend's start.
//
// Each industry-month with the rule's reading "in" is a case. Its age is how
// many month ends in a row the reading has been in (1 = it turned in at this
// month end). Buckets are fixed: 1, 2-6, 7+. The outcome is the next month's
// return over Treasury bills. The deciding figure is the gap: average outcome
// at age 1 minus average outcome at age 7+. Standard errors treat each
// calendar month as one unit (all 30 industries in a month move together).
// PASS only if the gap is 2 standard errors from zero, with the same sign, in
// both halves of the record.
//
// Before the real comparison is computed, 1,000 made-up "memoryless" paths
// (each industry's own average and swing, no memory from month to month, so
// age cannot matter) are run through the same measure. They give the smallest
// gap each half could have detected, and they check the measure: it must reach
// 2 standard errors on fewer than 5 paths in 100.
//
// Data: Kenneth French's data library, 30 US industry portfolios (value
// weighted, monthly, from 1926-07) and the one-month T-bill rate. No key.
// The nine funds (Yahoo adjusted closes, BIL as cash) are run the same way as
// a reference only. Downloads are cached under data/cache/trend-age-*.
// Writes src/lib/trend-age-results.ts.
import { inflateRawSync } from "node:zlib";
import { writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REGISTER_ID = "2026-12-01-trend-age";
const REGISTERED = "2026-12-01";
const BASE = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/";
const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
const COST = 0.001; // 0.1% on each purchase (staging figure only)
const PATHS = 1000;
const SEED = 4848;
const FUNDS = ["SPY", "IWM", "EFA", "EEM", "VNQ", "TLT", "IEF", "GLD", "DBC"];
const CASH = "BIL";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const register = JSON.parse(readFileSync(fileURLToPath(new URL("../research/register.json", import.meta.url)), "utf8")).entries.find((e) => e.id === REGISTER_ID);
if (!register) throw new Error("The registered test is missing from research/register.json.");
mkdirSync(CACHE, { recursive: true });

// ---------- downloads (zip reader and cache as in backtest-matched-risk.mjs) ----------
async function fetchLines(file) {
  const own = `${CACHE}trend-age-${file}.csv`;
  // The T-bill table was already cached by backtest-matched-risk.mjs; read it, never rewrite it.
  const shared = `${CACHE}matched-risk-${file}.csv`;
  if (existsSync(own)) return readFileSync(own, "latin1").split(/\r?\n/);
  if (existsSync(shared)) return readFileSync(shared, "latin1").split(/\r?\n/);
  const res = await fetch(`${BASE}${file}_CSV.zip`, { signal: AbortSignal.timeout(120000) });
  if (res.status === 429 || res.status === 403) throw new Error(`The data library refused the request (${res.status}). Stop; do not retry.`);
  if (!res.ok) throw new Error(`The data library answered ${res.status} for ${file}.`);
  const zip = Buffer.from(await res.arrayBuffer());
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error(`${file} is not a zip file (a bot challenge?). Stop; do not retry.`);
  const central = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(central + 10);
  const packed = zip.readUInt32LE(central + 20);
  const local = zip.readUInt32LE(central + 42);
  const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const body = zip.subarray(dataAt, dataAt + packed);
  const text = (method === 8 ? inflateRawSync(body) : body).toString("latin1");
  writeFileSync(own, text, "latin1");
  await sleep(400);
  return text.split(/\r?\n/);
}

/** RF by YYYY-MM, as a fraction. */
function parseRf(lines) {
  const head = lines.findIndex((line) => /Mkt-RF/.test(line));
  const cols = lines[head].split(",").map((c) => c.trim());
  const iR = cols.indexOf("RF");
  const out = new Map();
  for (let i = head + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!/^\d{6}$/.test(cells[0])) break;
    const r = Number(cells[iR]);
    if (Number.isFinite(r) && r > -99) out.set(`${cells[0].slice(0, 4)}-${cells[0].slice(4)}`, r / 100);
  }
  return out;
}

/** The first monthly table (value weighted): names and rows of returns as fractions (null where missing). */
function parseIndustries(lines) {
  const title = lines.findIndex((line) => /Average Value Weighted Returns -- Monthly/i.test(line));
  if (title < 0) throw new Error("Value-weighted monthly table not found.");
  const head = lines.slice(title + 1).findIndex((line) => line.trim().length > 0) + title + 1;
  const names = lines[head].split(",").slice(1).map((c) => c.trim());
  const rows = [];
  for (let i = head + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!/^\d{6}$/.test(cells[0])) break;
    rows.push({ month: `${cells[0].slice(0, 4)}-${cells[0].slice(4)}`, r: cells.slice(1).map((c) => { const v = Number(c); return Number.isFinite(v) && v > -99 ? v / 100 : null; }) });
  }
  return { names, rows };
}

const factorLines = await fetchLines("F-F_Research_Data_Factors");
const industryLines = await fetchLines("30_Industry_Portfolios");
const note = industryLines[0].trim() || industryLines[1].trim();
const rfMap = parseRf(factorLines);
const ind = parseIndustries(industryLines);
const months = ind.rows.filter((row) => rfMap.has(row.month)).map((row) => row.month);
const rowByMonth = new Map(ind.rows.map((row) => [row.month, row]));
const rf = months.map((m) => rfMap.get(m));
const K = ind.names.length;
const T = months.length;
/** returns[k][t] = industry k's total return in month t (null if missing). */
const returns = ind.names.map((_, k) => months.map((m) => rowByMonth.get(m).r[k]));

// ---------- the rule, ages and cases (shared by real data, placebo and funds) ----------
const avg = (list) => list.reduce((a, b) => a + b, 0) / list.length;
/**
 * For one series of month-end levels (null = unknown), the rule's reading and the uptrend age at each month end.
 * The reading at index i is level[i] > average(level[i-9..i]), as in compare-fund-trend.mjs line 55.
 * age is null when the reading is out, unknown, or the uptrend began before the first reading we can make.
 */
function readAges(level) {
  const n = level.length;
  const inside = new Array(n).fill(null);
  const age = new Array(n).fill(null);
  let run = null; // null = not yet readable; 0 = out; -1 = in, start unknown; >0 = known age
  for (let i = 0; i < n; i++) {
    let ok = i >= 9;
    let sum = 0;
    for (let j = i - 9; ok && j <= i; j++) {
      if (level[j] == null) ok = false;
      else sum += level[j];
    }
    if (!ok) {
      run = null;
      continue;
    }
    const up = level[i] > sum / 10;
    inside[i] = up;
    if (!up) run = 0;
    else if (run === null) run = -1; // first readable month: start of this uptrend unseen
    else if (run === -1) run = -1;
    else run += 1;
    age[i] = up && run > 0 ? run : null;
  }
  return { inside, age };
}
/** Level (total-return index) from monthly returns; null after a missing month until the index restarts. */
function levels(rets) {
  const out = [];
  let lv = 1;
  for (const r of rets) {
    if (r == null || lv == null) {
      lv = r == null ? null : 1;
      out.push(r == null ? null : lv);
      continue;
    }
    lv *= 1 + r;
    out.push(lv);
  }
  // The level series "restarts" after a gap; the ten-month window then needs ten fresh values.
  return out;
}
const bucketOf = (a) => (a === 1 ? "age1" : a <= 6 ? "age2to6" : "age7plus");
const BUCKETS = ["age1", "age2to6", "age7plus"];

/** Per-month sums and counts of next-month excess returns for each bucket. outcome month = t+1; cluster = t+1. */
function blankSums(n) {
  return Object.fromEntries(BUCKETS.map((b) => [b, { sum: new Float64Array(n), cnt: new Float64Array(n) }]));
}
function addSeries(sums, level, excess) {
  const { age } = readAges(level);
  for (let i = 0; i + 1 < level.length; i++) {
    if (age[i] == null || excess[i + 1] == null) continue;
    const s = sums[bucketOf(age[i])];
    s.sum[i + 1] += excess[i + 1];
    s.cnt[i + 1] += 1;
  }
}
/** Mean, clustered SE, t and count for one bucket over months [from, to). */
function bucketStat(s, from, to) {
  let S = 0;
  let N = 0;
  for (let t = from; t < to; t++) {
    S += s.sum[t];
    N += s.cnt[t];
  }
  if (N === 0) return { mean: null, se: null, t: null, count: 0 };
  const m = S / N;
  let v = 0;
  let G = 0;
  for (let t = from; t < to; t++) {
    if (s.cnt[t] === 0) continue;
    G++;
    v += ((s.sum[t] - s.cnt[t] * m) / N) ** 2;
  }
  const se = G > 1 ? Math.sqrt((v * G) / (G - 1)) : null;
  return { mean: m, se, t: se ? m / se : null, count: N };
}
/** Gap = mean(a) - mean(b), SE from calendar-month sums of both groups together. */
function gapStat(a, b, from, to) {
  let Sa = 0, Na = 0, Sb = 0, Nb = 0;
  for (let t = from; t < to; t++) {
    Sa += a.sum[t]; Na += a.cnt[t]; Sb += b.sum[t]; Nb += b.cnt[t];
  }
  if (Na === 0 || Nb === 0) return { mean: null, se: null, t: null, count: Na + Nb, countA: Na, countB: Nb };
  const ma = Sa / Na;
  const mb = Sb / Nb;
  let v = 0;
  let G = 0;
  for (let t = from; t < to; t++) {
    if (a.cnt[t] === 0 && b.cnt[t] === 0) continue;
    G++;
    v += ((a.sum[t] - a.cnt[t] * ma) / Na - (b.sum[t] - b.cnt[t] * mb) / Nb) ** 2;
  }
  const se = G > 1 ? Math.sqrt((v * G) / (G - 1)) : null;
  return { mean: ma - mb, se, t: se ? (ma - mb) / se : null, count: Na + Nb, countA: Na, countB: Nb };
}

// Halves: the outcome months from the first possible case (index 10) to the end, split at the middle month.
const FIRST_OUTCOME = 10;
const MID = FIRST_OUTCOME + Math.floor((T - FIRST_OUTCOME) / 2);
const HALVES = [
  { id: "first", from: FIRST_OUTCOME, to: MID },
  { id: "second", from: MID, to: T },
].map((h) => ({ ...h, label: `${months[h.from]} to ${months[h.to - 1]}` }));

const excessOf = (k) => returns[k].map((r, t) => (r == null ? null : r - rf[t]));

// ---------- placebo FIRST: memoryless paths, each industry's own drift and swing ----------
// Excess returns drawn fresh each month from a normal law with each industry's
// own average and swing, and the industries' real co-movement (one shared
// covariance), so nothing carries from month to month and age cannot matter.
const exAll = ind.names.map((_, k) => excessOf(k));
const full = months.map((_, t) => exAll.every((x) => x[t] != null));
const fullIdx = months.map((_, t) => t).filter((t) => full[t]);
const drift = exAll.map((x) => avg(fullIdx.map((t) => x[t])));
const cov = drift.map((mi, i) => drift.map((mj, j) => fullIdx.reduce((a, t) => a + (exAll[i][t] - mi) * (exAll[j][t] - mj), 0) / (fullIdx.length - 1)));
const swing = cov.map((row, i) => Math.sqrt(row[i]));
const chol = cov.map(() => new Array(K).fill(0));
for (let i = 0; i < K; i++) {
  for (let j = 0; j <= i; j++) {
    let s = cov[i][j];
    for (let p = 0; p < j; p++) s -= chol[i][p] * chol[j][p];
    chol[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / chol[j][j];
  }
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
const random = seeded(SEED);
const gauss = () => {
  let u = 0;
  while (u === 0) u = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
};
const placeboRuns = HALVES.map(() => []);
for (let p = 0; p < PATHS; p++) {
  const sims = ind.names.map(() => new Array(T));
  const z = new Array(K);
  for (let t = 0; t < T; t++) {
    for (let k = 0; k < K; k++) z[k] = gauss();
    for (let k = 0; k < K; k++) {
      let e = drift[k];
      for (let j = 0; j <= k; j++) e += chol[k][j] * z[j];
      sims[k][t] = e;
    }
  }
  const sums = blankSums(T);
  for (let k = 0; k < K; k++) {
    const ex = sims[k];
    addSeries(sums, levels(ex.map((e, t) => e + rf[t])), ex);
  }
  HALVES.forEach((h, n) => placeboRuns[n].push(gapStat(sums.age1, sums.age7plus, h.from, h.to)));
}
const median = (list) => {
  const s = [...list].sort((a, b) => a - b);
  const k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
};
const quantile = (list, q) => {
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
const placeboHalves = HALVES.map((h, n) => {
  const runs = placeboRuns[n].filter((r) => r.t != null);
  return {
    id: h.id,
    label: h.label,
    paths: runs.length,
    smallestDetectable: 2 * median(runs.map((r) => r.se)),
    gap95: quantile(runs.map((r) => Math.abs(r.mean)), 0.95),
    reached2se: runs.filter((r) => Math.abs(r.t) >= 2).length,
    rate: runs.filter((r) => Math.abs(r.t) >= 2).length / runs.length,
  };
});
const bothSameSign = placeboRuns[0].filter((r, i) => {
  const s = placeboRuns[1][i];
  return r.t != null && s.t != null && Math.abs(r.t) >= 2 && Math.abs(s.t) >= 2 && Math.sign(r.t) === Math.sign(s.t);
}).length;
const placeboOk = placeboHalves.every((h) => h.rate < 0.05);
const placebo = {
  paths: PATHS,
  seed: SEED,
  halves: placeboHalves,
  passedRuleCount: bothSameSign,
  ok: placeboOk,
  text: `On ${PATHS} memoryless paths the gap reached 2 SE in ${placeboHalves.map((h) => `${h.reached2se} (${h.label})`).join(" and ")}; it met the full pass rule on ${bothSameSign}. The register requires fewer than 5 in 100 per half: ${placeboOk ? "met" : "NOT met"}.`,
};
const pct = (x, d = 2) => (x == null ? "n/a" : `${(100 * x).toFixed(d)}%`);
console.log(note);
console.log(`\nPlacebo first (${PATHS} memoryless paths, ${K} industries, nothing read yet about age and outcome):`);
for (const h of placeboHalves) console.log(`  ${h.label}: smallest detectable gap (2 x median SE) ${pct(h.smallestDetectable, 3)} a month; 95% of chance gaps within ${pct(h.gap95, 3)}; reached 2 SE on ${h.reached2se} of ${h.paths} (${pct(h.rate, 1)})`);
console.log(`  ${placebo.text}`);

// ---------- the real comparison ----------
const sums = blankSums(T);
const levelsAll = ind.names.map((_, k) => levels(returns[k]));
const ages = levelsAll.map((lv) => readAges(lv));
for (let k = 0; k < K; k++) addSeries(sums, levelsAll[k], exAll[k]);
const halves = HALVES.map((h, n) => {
  const gap = gapStat(sums.age1, sums.age7plus, h.from, h.to);
  return {
    id: h.id,
    label: h.label,
    from: months[h.from],
    to: months[h.to - 1],
    months: h.to - h.from,
    industries: K,
    gap,
    // Reviewer fix: X is the larger of the placebo figure and 2 SE on the real data. The placebo's
    // constant swings miss the 1930s volatility, so on its own it overstated what the first half could detect.
    smallestDetectable: Math.max(placeboHalves[n].smallestDetectable, gap.se == null ? 0 : 2 * gap.se),
    smallestDetectablePlacebo: placeboHalves[n].smallestDetectable,
    smallestDetectableReal: gap.se == null ? null : 2 * gap.se,
    buckets: Object.fromEntries(BUCKETS.map((b) => [b, bucketStat(sums[b], h.from, h.to)])),
  };
});
const sameSign = halves.every((h) => h.gap.t != null) && Math.sign(halves[0].gap.mean) === Math.sign(halves[1].gap.mean);
const ruleMet = halves.every((h) => h.gap.t != null && Math.abs(h.gap.t) >= 2) && sameSign;
const pass = ruleMet && placeboOk;
const xText = halves.map((h) => `${pct(h.smallestDetectable)} a month (${h.label})`).join(" or ");
const verdict = pass
  ? `PASS: the age-1 minus age-7+ gap is 2 SE from zero, ${halves[0].gap.mean > 0 ? "positive" : "negative"}, in both halves`
  : `no pass: no difference larger than ${xText} was found`;
const yMax = Math.max(...halves.map((h) => h.smallestDetectable));
const killText = pass ? null : `Buying 7 or more months into an uptrend showed no difference larger than ${pct(yMax)} a month from buying at its start, and the same exit applies.`;

// ---------- must also report (none of these decides anything) ----------
const halfOfOutcome = (t) => (t >= HALVES[0].from && t < HALVES[0].to ? 0 : t >= HALVES[1].from && t < HALVES[1].to ? 1 : null);
/** Plain list stats with SE clustered by a month key. */
function listStat(items) {
  if (!items.length) return { mean: null, se: null, t: null, count: 0 };
  const m = avg(items.map((x) => x.v));
  const by = new Map();
  for (const x of items) by.set(x.t, (by.get(x.t) ?? 0) + (x.v - m) / items.length);
  const G = by.size;
  const se = G > 1 ? Math.sqrt(([...by.values()].reduce((a, b) => a + b * b, 0) * G) / (G - 1)) : null;
  return { mean: m, se, t: se ? m / se : null, count: items.length };
}
// 1. Outcome to the rule's own exit, by age bucket: from this month end to the first later month end with the reading out.
const toExit = HALVES.map(() => Object.fromEntries(BUCKETS.map((b) => [b, { items: [], monthsHeld: [], censored: 0 }])));
// 3. Fresh buys split by whether the 6-month and 12-month readings agree (both higher than 6 and 12 months ago).
const agreeSplit = HALVES.map(() => ({ agree: [], disagree: [] }));
// 4. Staging a fresh buy in thirds over three month ends, against buying all at once.
const staging = HALVES.map(() => ({ lump: [], thirds: [], diff: [] }));
for (let k = 0; k < K; k++) {
  const lv = levelsAll[k];
  const { inside, age } = ages[k];
  const r = returns[k];
  for (let i = 0; i + 1 < T; i++) {
    if (age[i] == null) continue;
    const n = halfOfOutcome(i + 1);
    if (n == null) continue;
    const b = bucketOf(age[i]);
    let e = i + 1;
    while (e < T && inside[e] !== false) {
      if (inside[e] == null) break;
      e++;
    }
    if (e >= T || inside[e] !== false) {
      toExit[n][b].censored++;
    } else {
      let g = 1;
      let ok = true;
      for (let j = i + 1; j <= e; j++) {
        if (r[j] == null) ok = false;
        else g *= (1 + r[j]) / (1 + rf[j]);
      }
      if (ok) {
        toExit[n][b].items.push({ v: g - 1, t: i + 1 });
        toExit[n][b].monthsHeld.push(e - i);
      }
    }
    if (age[i] !== 1) continue;
    if (i >= 12 && lv[i - 6] != null && lv[i - 12] != null && exAll[k][i + 1] != null) {
      const agree = lv[i] > lv[i - 6] && lv[i] > lv[i - 12];
      agreeSplit[n][agree ? "agree" : "disagree"].push({ v: exAll[k][i + 1], t: i + 1 });
    }
    if (i + 3 < T && [1, 2, 3].every((d) => r[i + d] != null)) {
      const g = (j) => 1 + r[j];
      const c = (j) => 1 + rf[j];
      const bills = c(i + 1) * c(i + 2) * c(i + 3);
      const lump = ((1 - COST) * g(i + 1) * g(i + 2) * g(i + 3)) / bills - 1;
      const thirds = ((1 - COST) * (g(i + 1) * g(i + 2) * g(i + 3) + c(i + 1) * g(i + 2) * g(i + 3) + c(i + 1) * c(i + 2) * g(i + 3))) / 3 / bills - 1;
      staging[n].lump.push({ v: lump, t: i + 1 });
      staging[n].thirds.push({ v: thirds, t: i + 1 });
      staging[n].diff.push({ v: thirds - lump, t: i + 1 });
    }
  }
}
const worstTenth = (items) => {
  if (!items.length) return null;
  const s = items.map((x) => x.v).sort((a, b) => a - b);
  return avg(s.slice(0, Math.max(1, Math.ceil(0.1 * s.length))));
};
const mustAlsoReport = {
  outcomeToExit: HALVES.map((h, n) => ({
    id: h.id,
    label: h.label,
    buckets: Object.fromEntries(BUCKETS.map((b) => [b, { ...listStat(toExit[n][b].items), averageMonthsHeld: toExit[n][b].monthsHeld.length ? avg(toExit[n][b].monthsHeld) : null, stillOpenAtEnd: toExit[n][b].censored }])),
  })),
  bucket2to6: halves.map((h) => ({ id: h.id, label: h.label, ...h.buckets.age2to6, gapVsAge7plus: gapStat(sums.age2to6, sums.age7plus, HALVES.find((x) => x.id === h.id).from, HALVES.find((x) => x.id === h.id).to) })),
  freshBuyAgreement: HALVES.map((h, n) => {
    const a = listStat(agreeSplit[n].agree);
    const d = listStat(agreeSplit[n].disagree);
    return { id: h.id, label: h.label, agree: a, disagree: d, gap: a.mean != null && d.mean != null ? a.mean - d.mean : null };
  }),
  stagingInThirds: HALVES.map((h, n) => ({
    id: h.id,
    label: h.label,
    cases: staging[n].diff.length,
    cost: listStat(staging[n].diff),
    lumpMean: staging[n].lump.length ? avg(staging[n].lump.map((x) => x.v)) : null,
    thirdsMean: staging[n].thirds.length ? avg(staging[n].thirds.map((x) => x.v)) : null,
    lumpWorstTenth: worstTenth(staging[n].lump),
    thirdsWorstTenth: worstTenth(staging[n].thirds),
  })),
  text: "Reported only; none of these decides anything. Outcome to exit: cases inside one uptrend overlap (an age-7 case is the tail of an earlier age-1 case), so its SE is too small. Agreement: 'agree' means the close is also higher than 6 and 12 months ago. Staging: thirds bought at this month end and the next two, idle money in T-bills, 0.1% on each purchase, scored over the three months against buying all at once; figures are over T-bills.",
};

// ---------- the nine funds, as a reference only ----------
async function adjusted(symbol) {
  const cached = `${CACHE}trend-age-yahoo-${symbol}.json`;
  if (existsSync(cached)) return new Map(JSON.parse(readFileSync(cached, "utf8")));
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&period1=0&period2=${Math.floor(Date.now() / 1000)}`, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(30000) });
  if (res.status === 429 || res.status === 403) throw new Error(`Yahoo refused the request (${res.status}). Stop; do not retry.`);
  if (!res.ok) throw new Error(`Yahoo ${res.status} for ${symbol}`);
  const r = (await res.json()).chart.result[0];
  const adj = r.indicators.adjclose?.[0]?.adjclose ?? [];
  const out = new Map();
  r.timestamp.forEach((stamp, i) => {
    if (adj[i] != null && Number.isFinite(adj[i]) && adj[i] > 0) out.set(new Date(stamp * 1000).toISOString().slice(0, 10), adj[i]);
  });
  writeFileSync(cached, JSON.stringify([...out]));
  await sleep(400);
  return out;
}
let funds = null;
try {
  const maps = [];
  for (const s of [...FUNDS, CASH]) maps.push(await adjusted(s));
  const days = [...maps[0].keys()].filter((d) => maps.every((m) => m.has(d))).sort();
  const ends = [];
  days.forEach((d, i) => {
    if (i + 1 < days.length && days[i + 1].slice(0, 7) !== d.slice(0, 7)) ends.push(d);
  });
  const closes = maps.map((m) => ends.map((d) => m.get(d)));
  const cash = closes.at(-1);
  const FT = ends.length;
  const fsums = blankSums(FT);
  for (let k = 0; k < FUNDS.length; k++) {
    const c = closes[k];
    const ex = c.map((v, t) => (t === 0 ? null : v / c[t - 1] - 1 - (cash[t] / cash[t - 1] - 1)));
    addSeries(fsums, c, ex);
  }
  const fMid = FIRST_OUTCOME + Math.floor((FT - FIRST_OUTCOME) / 2);
  funds = {
    symbols: FUNDS,
    cash: CASH,
    halves: [
      { id: "first", from: FIRST_OUTCOME, to: fMid },
      { id: "second", from: fMid, to: FT },
    ].map((h) => ({
      id: h.id,
      label: `${ends[h.from].slice(0, 7)} to ${ends[h.to - 1].slice(0, 7)}`,
      gap: gapStat(fsums.age1, fsums.age7plus, h.from, h.to),
      buckets: Object.fromEntries(BUCKETS.map((b) => [b, bucketStat(fsums[b], h.from, h.to)])),
    })),
    error: null,
  };
} catch (err) {
  funds = { symbols: FUNDS, cash: CASH, halves: [], error: String(err.message ?? err) };
}

// ---------- write ----------
const out = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: REGISTERED,
  claim: register.claim,
  passRule: register.passRule,
  source: BASE,
  note,
  industries: ind.names,
  buckets: { age1: "1 (turned in at this month end)", age2to6: "2 to 6 month ends in", age7plus: "7 or more month ends in" },
  halves,
  placebo,
  sameSign,
  ruleMet,
  pass,
  verdict,
  killText,
  mustAlsoReport,
  funds,
};
const header = `// Generated by \`node scripts/backtest-trend-age.mjs\`. Do not edit by hand.
/** Mean, standard error (calendar months as units), t, and number of cases. null where there were no cases. */
export type TrendAgeStat = { mean: number | null; se: number | null; t: number | null; count: number };
/** Age-1 average minus another bucket's average; countA and countB are the cases on each side. */
export type TrendAgeGap = TrendAgeStat & { countA: number; countB: number };
export type TrendAgeBuckets = { age1: TrendAgeStat; age2to6: TrendAgeStat; age7plus: TrendAgeStat };
export type TrendAgeHalf = { id: "first" | "second"; label: string; from: string; to: string; months: number; industries: number; gap: TrendAgeGap; smallestDetectable: number; smallestDetectablePlacebo: number; smallestDetectableReal: number | null; buckets: TrendAgeBuckets };
export type TrendAgePlaceboHalf = { id: "first" | "second"; label: string; paths: number; smallestDetectable: number; gap95: number; reached2se: number; rate: number };
export type TrendAgeToExit = TrendAgeStat & { averageMonthsHeld: number | null; stillOpenAtEnd: number };
export type TrendAgeStaging = { id: "first" | "second"; label: string; cases: number; cost: TrendAgeStat; lumpMean: number | null; thirdsMean: number | null; lumpWorstTenth: number | null; thirdsWorstTenth: number | null };
export type TrendAgeFundHalf = { id: "first" | "second"; label: string; gap: TrendAgeGap; buckets: TrendAgeBuckets };
export type TrendAge = {
  generatedAt: string; registerId: string; registered: string; claim: string; passRule: string; source: string; note: string;
  industries: string[];
  buckets: { age1: string; age2to6: string; age7plus: string };
  halves: TrendAgeHalf[];
  placebo: { paths: number; seed: number; halves: TrendAgePlaceboHalf[]; passedRuleCount: number; ok: boolean; text: string };
  sameSign: boolean; ruleMet: boolean; pass: boolean; verdict: string; killText: string | null;
  mustAlsoReport: {
    outcomeToExit: { id: "first" | "second"; label: string; buckets: { age1: TrendAgeToExit; age2to6: TrendAgeToExit; age7plus: TrendAgeToExit } }[];
    bucket2to6: (TrendAgeStat & { id: "first" | "second"; label: string; gapVsAge7plus: TrendAgeGap })[];
    freshBuyAgreement: { id: "first" | "second"; label: string; agree: TrendAgeStat; disagree: TrendAgeStat; gap: number | null }[];
    stagingInThirds: TrendAgeStaging[];
    text: string;
  };
  funds: { symbols: string[]; cash: string; halves: TrendAgeFundHalf[]; error: string | null };
};

export const trendAge: TrendAge = `;
const target = fileURLToPath(new URL("../src/lib/trend-age-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out, null, 1)};\n`);

const st = (s) => `${pct(s.mean, 3)} (SE ${pct(s.se, 3)}, t ${s.t == null ? "n/a" : s.t.toFixed(2)}, n ${s.count})`;
console.log(`\nReal comparison, ${K} industries, next month's return over T-bills:`);
for (const h of halves) {
  console.log(`  ${h.label} (${h.months} months)`);
  console.log(`    gap age 1 minus age 7+: ${st(h.gap)} [age 1 cases ${h.gap.countA}, age 7+ cases ${h.gap.countB}]; 2 SE on this data ${pct(h.smallestDetectableReal, 3)}`);
  for (const b of BUCKETS) console.log(`    ${b.padEnd(9)} ${st(h.buckets[b])}`);
}
console.log(`\nSame sign: ${sameSign}. Pass rule met: ${ruleMet}. Placebo check met: ${placeboOk}.`);
console.log(`Verdict: ${verdict}`);
if (killText) console.log(`Kill wording: ${killText}`);
console.log("\nReported only:");
for (const h of mustAlsoReport.outcomeToExit) for (const b of BUCKETS) { const x = h.buckets[b]; console.log(`  to the rule's exit, ${h.label}, ${b}: ${st(x)}, average ${x.averageMonthsHeld?.toFixed(1)} months, still open at end ${x.stillOpenAtEnd}`); }
for (const h of mustAlsoReport.bucket2to6) console.log(`  2-6 bucket ${h.label}: ${st(h)}; minus 7+: ${st(h.gapVsAge7plus)}`);
for (const h of mustAlsoReport.freshBuyAgreement) console.log(`  fresh buys ${h.label}: 6 and 12-month readings agree ${st(h.agree)}; disagree ${st(h.disagree)}; gap ${pct(h.gap, 3)}`);
for (const h of mustAlsoReport.stagingInThirds) console.log(`  thirds vs all at once ${h.label} (${h.cases} fresh buys, 3 months): cost ${st(h.cost)}; average lump ${pct(h.lumpMean)} vs thirds ${pct(h.thirdsMean)}; worst tenth lump ${pct(h.lumpWorstTenth)} vs thirds ${pct(h.thirdsWorstTenth)}`);
if (funds.error) console.log(`\nNine funds: not run (${funds.error})`);
else {
  console.log(`\nNine funds (reference only, BIL as cash):`);
  for (const h of funds.halves) console.log(`  ${h.label}: gap ${st(h.gap)}; age1 ${st(h.buckets.age1)}; 2-6 ${st(h.buckets.age2to6)}; 7+ ${st(h.buckets.age7plus)}`);
}
console.log(`Wrote ${target}`);
