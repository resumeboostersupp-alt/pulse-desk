// Should a fund be sold mid-month after a bad day, or should it wait for the
// month-end check?
//
//   node scripts/backtest-deep-break.mjs
//
// Register id: 2026-12-01-deep-break-exit (research/register.json), written
// down before any of this data was read. Test 47 in
// research/entry-exit-2026-12-01.md.
//
// The site's one kept stock rule (the "ten-month rule") holds a fund only while
// its month-end close is above the average of its last ten month-end closes,
// and sits in T-bills otherwise. It is checked once a month. This script asks
// whether adding one extra sale makes falls shallower: if, in the middle of a
// month, any daily close is 5% or more below the current line, sell at the
// next close and stay in T-bills until the next month-end check, which alone
// can buy back. The 5% is fixed and is not tuned.
//
// For every series, two strategies run continuously with every re-entry, at
// 0.1% per switch, earning T-bills when out:
//   base      = the plain ten-month rule (month-end exit and entry)
//   candidate = the base plus the 5% mid-month break sale
// The candidate is rescaled (the rest in T-bills, or borrowed at the T-bill
// rate when the scale is above 1) to the base's month-to-month swing in each
// half. Scores, per half (1927-1975 and 1976-2025):
//   - depth gain: for every fall of 20%+ from a high in the base's path, the
//     base's depth minus the candidate's depth over the same months, averaged
//     over every such fall in every series (positive = candidate fell less);
//   - the monthly log-return difference (candidate minus base), averaged across
//     series each month;
//   - return per unit of risk (Sharpe) difference, averaged across series.
// Standard errors: calendar-year block bootstrap (whole years of all series
// together). Placebo: the same number of mid-month sales, each on a random day
// of a random month the base held, with the same time out of stocks as the
// real sale it copies. The placebo is run first, and the smallest gap the test
// could detect (2 standard errors on the placebo) is printed before the real
// comparison is computed.
//
// Data: Kenneth French's data library (no key): 49 industry portfolios daily,
// value-weighted (deciding), size deciles daily, value-weighted (replication),
// and the daily T-bill rate. The nine funds (SPY IWM EFA EEM VNQ TLT IEF GLD
// DBC) from Yahoo adjusted closes, BIL as cash, are reported for reference.
// Downloads are cached under data/cache/deep-break-*.
// Writes src/lib/deep-break-results.ts.
import { inflateRawSync } from "node:zlib";
import { writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REGISTER_ID = "2026-12-01-deep-break-exit";
const register = JSON.parse(readFileSync(fileURLToPath(new URL("../research/register.json", import.meta.url)), "utf8")).entries.find((e) => e.id === REGISTER_ID);
if (!register) throw new Error("The registered test is missing from research/register.json.");
const REGISTERED = register.registered;
const BASE_URL = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/";
const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
const COST = 0.001; // 0.1% each time a strategy switches in or out
const BREAK = 0.05; // a close 5% or more below the current line. Fixed, not tuned.
const FALL = 0.2; // a fall of 20%+ from a high is one episode
const DRAWS = 1000; // bootstrap resamples
const PLACEBO_PATHS = 10; // seeded random-sale paths per series
const MIN_EPISODES = 40; // market-wide break episodes needed per half
const MERGE_DAYS = 60; // market-wide break days within 60 days are one episode
const HALVES = [
  { id: "first", label: "1927-1975", from: "1927-01", to: "1975-12" },
  { id: "second", label: "1976-2025", from: "1976-01", to: "2025-12" },
];
const FUNDS = ["SPY", "IWM", "EFA", "EEM", "VNQ", "TLT", "IEF", "GLD", "DBC"];
const CASH = "BIL";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
mkdirSync(CACHE, { recursive: true });

// ---------- download (same zip handling as backtest-matched-risk.mjs) ----------
const refused = [];
let lastFrench = 0;
async function fetchLines(file, alsoTry = []) {
  for (const path of [`${CACHE}deep-break-${file}.csv`, ...alsoTry]) if (existsSync(path)) return readFileSync(path, "latin1").split(/\r?\n/);
  const wait = 500 - (Date.now() - lastFrench);
  if (wait > 0) await sleep(wait);
  lastFrench = Date.now();
  const res = await fetch(`${BASE_URL}${file}_CSV.zip`, { signal: AbortSignal.timeout(180000) });
  if (res.status === 429 || res.status === 403) {
    refused.push(`mba.tuck.dartmouth.edu (${res.status})`);
    throw new Error(`The data library refused the request (${res.status}). Stop; do not retry.`);
  }
  if (!res.ok) throw new Error(`The data library answered ${res.status} for ${file}.`);
  const zip = Buffer.from(await res.arrayBuffer());
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error(`${file} is not a zip file.`);
  const central = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(central + 10);
  const packed = zip.readUInt32LE(central + 20);
  const local = zip.readUInt32LE(central + 42);
  const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const body = zip.subarray(dataAt, dataAt + packed);
  const text = (method === 8 ? inflateRawSync(body) : body).toString("latin1");
  writeFileSync(`${CACHE}deep-break-${file}.csv`, text, "latin1");
  return text.split(/\r?\n/);
}

/** The value-weighted daily table: column names and rows of { date, vals } (fractions, null = missing). */
function vwTable(lines) {
  const at = lines.findIndex((l) => /Average Value Weighted Returns -- Daily/i.test(l));
  if (at < 0) throw new Error("Value-weighted daily table not found.");
  const names = lines[at + 1].split(",").map((c) => c.trim()).slice(1);
  const rows = [];
  for (let i = at + 2; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!/^\d{8}$/.test(cells[0])) break;
    const vals = cells.slice(1).map((c) => {
      const x = Number(c);
      return Number.isFinite(x) && x > -99 ? x / 100 : null;
    });
    rows.push({ date: `${cells[0].slice(0, 4)}-${cells[0].slice(4, 6)}-${cells[0].slice(6)}`, vals });
  }
  return { names, rows };
}

/** Daily T-bill rate by date (fractions). Same parsing as backtest-turn-of-month.mjs. */
function rfTable(lines) {
  const start = lines.findIndex((line) => /^\s*,?\s*Mkt-RF/i.test(line));
  if (start < 0) throw new Error("Daily factor table heading not found.");
  const head = lines[start].split(",").map((c) => c.trim());
  const iRf = head.indexOf("RF");
  const out = new Map();
  for (let i = start + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!/^\d{8}$/.test(cells[0])) {
      if (out.size) break;
      continue;
    }
    const rf = Number(cells[iRf]);
    if (Number.isFinite(rf) && rf > -99) out.set(`${cells[0].slice(0, 4)}-${cells[0].slice(4, 6)}-${cells[0].slice(6)}`, rf / 100);
  }
  return out;
}

// ---------- Yahoo adjusted closes (same request as compare-fund-trend.mjs) ----------
let yahooRefused = false;
async function adjusted(symbol) {
  const cached = `${CACHE}deep-break-yahoo-${symbol}.json`;
  if (existsSync(cached)) return new Map(JSON.parse(readFileSync(cached, "utf8")));
  if (yahooRefused) return null;
  await sleep(500);
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&period1=0&period2=${Math.floor(Date.now() / 1000)}`, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(30000) });
  if (res.status === 429 || res.status === 403) {
    yahooRefused = true;
    refused.push(`query1.finance.yahoo.com (${res.status} on ${symbol})`);
    return null;
  }
  if (!res.ok) throw new Error(`Yahoo ${res.status} for ${symbol}`);
  const body = await res.text();
  if (!body.trim().startsWith("{")) {
    yahooRefused = true;
    refused.push(`query1.finance.yahoo.com (non-JSON answer on ${symbol}, treated as a challenge)`);
    return null;
  }
  const r = JSON.parse(body).chart.result[0];
  const adj = r.indicators.adjclose?.[0]?.adjclose ?? [];
  const pairs = [];
  r.timestamp.forEach((stamp, i) => {
    if (adj[i] != null && Number.isFinite(adj[i]) && adj[i] > 0) pairs.push([new Date(stamp * 1000).toISOString().slice(0, 10), adj[i]]);
  });
  writeFileSync(cached, JSON.stringify(pairs));
  return new Map(pairs);
}

// ---------- small statistics ----------
const avg = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const sd = (list) => {
  const m = avg(list);
  return Math.sqrt(list.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, list.length - 1));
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
/** Constant scale c so that c*x + (1-c)*rf has the target swing (from backtest-matched-risk.mjs). */
function matchScale(target, x, rf) {
  const n = x.length;
  let me = 0;
  let mr = 0;
  for (let k = 0; k < n; k++) {
    me += x[k] - rf[k];
    mr += rf[k];
  }
  me /= n;
  mr /= n;
  let vx = 0;
  let vr = 0;
  let cv = 0;
  for (let k = 0; k < n; k++) {
    const a = x[k] - rf[k] - me;
    const b = rf[k] - mr;
    vx += a * a;
    vr += b * b;
    cv += a * b;
  }
  const n1 = Math.max(1, n - 1);
  vx /= n1;
  vr /= n1;
  cv /= n1;
  if (!(vx > 0)) return 1;
  const disc = cv * cv - vx * (vr - target * target);
  return (-cv + Math.sqrt(Math.max(0, disc))) / vx;
}
function sharpeOf(r, rf) {
  const n = r.length;
  let m = 0;
  for (let k = 0; k < n; k++) m += r[k] - rf[k];
  m /= n;
  let v = 0;
  for (let k = 0; k < n; k++) v += (r[k] - rf[k] - m) ** 2;
  const s = Math.sqrt(v / Math.max(1, n - 1));
  return s > 0 ? (m / s) * Math.sqrt(12) : 0;
}

// ---------- one series: base, candidate and placebo paths ----------
/**
 * dates: global trading days; ret[i]: the series' return on day i (null = missing);
 * rf[i]: the T-bill (or BIL) return on day i. Returns month-by-month returns of
 * every strategy plus trade and break records.
 */
function simulate(name, dates, ret, rf, isME, seed) {
  const N = dates.length;
  // Used from the first month after its last missing value.
  let last = -1;
  for (let i = 0; i < N; i++) if (ret[i] == null || rf[i] == null) last = i;
  let s0 = last + 1;
  if (last >= 0) while (s0 < N && dates[s0].slice(0, 7) === dates[last].slice(0, 7)) s0++;
  const lvl = new Float64Array(N);
  let l = 1;
  for (let i = s0; i < N; i++) lvl[i] = l *= 1 + ret[i];
  const mes = [];
  for (let i = s0; i < N; i++) if (isME[i]) mes.push(i);
  if (mes.length < 12) return null;
  const line = mes.map((_, k) => (k >= 9 ? avg(mes.slice(k - 9, k + 1).map((i) => lvl[i])) : null));
  // held[i]: in stocks over the step from day i to day i+1.
  const base = new Uint8Array(N);
  for (let k = 9; k + 1 < mes.length; k++) {
    const on = lvl[mes[k]] > line[k] ? 1 : 0;
    for (let i = mes[k]; i < mes[k + 1]; i++) base[i] = on;
  }
  const cand = Uint8Array.from(base);
  const sales = []; // effective mid-month sales
  const triggerDays = []; // first close 5%+ below the line in a held month
  const stateDays = []; // every mid-month close 5%+ below the line in a held month
  const lineDays = []; // days on which the series has a line
  for (let k = 9; k + 1 < mes.length; k++) {
    const end = mes[k + 1];
    for (let d = mes[k] + 1; d < end; d++) lineDays.push(d);
    if (!base[mes[k]]) continue;
    const floor = (1 - BREAK) * line[k];
    let fired = false;
    for (let d = mes[k] + 1; d < end; d++) {
      if (lvl[d] > floor) continue;
      stateDays.push(d);
      if (fired) continue;
      fired = true;
      triggerDays.push(d);
      // Sell at the next close, d+1. If that is the month end, the month-end check decides.
      if (d + 1 < end) {
        for (let j = d + 1; j < end; j++) cand[j] = 0;
        sales.push({ k, d, out: end - 1 - d });
      }
    }
  }
  const monthLabel = (i) => dates[i].slice(0, 7);
  const halfOf = (lbl) => HALVES.find((h) => lbl >= h.from && lbl <= h.to)?.id ?? "none";
  // Placebo paths: each real sale is copied once, into a random month the base held
  // in the same half, with the sale placed so the time out of stocks is the same.
  const placebos = [];
  const placeboMissed = [];
  for (let p = 0; p < PLACEBO_PATHS; p++) {
    const random = seeded(seed * 1000 + p + 1);
    const held = Uint8Array.from(base);
    const used = new Set();
    let missed = 0;
    for (const s of sales) {
      const half = halfOf(monthLabel(mes[s.k + 1]));
      const options = [];
      for (let k = 9; k + 1 < mes.length; k++) {
        if (!base[mes[k]] || used.has(k) || halfOf(monthLabel(mes[k + 1])) !== half) continue;
        const e = mes[k + 1] - s.out;
        if (e >= mes[k] + 2) options.push(k);
      }
      if (!options.length) {
        missed++;
        continue;
      }
      const k = options[Math.floor(random() * options.length)];
      used.add(k);
      for (let j = mes[k + 1] - s.out; j < mes[k + 1]; j++) held[j] = 0;
    }
    placebos.push(held);
    placeboMissed.push(missed);
  }
  const start = mes[9];
  const stop = mes.at(-1);
  function monthly(held) {
    const out = [];
    let v = 1;
    let prev = 0;
    let k = 10;
    let vAt = 1;
    for (let i = start; i < stop; i++) {
      if (held[i] !== prev) {
        v *= 1 - COST;
        prev = held[i];
      }
      v *= held[i] ? 1 + ret[i + 1] : 1 + rf[i + 1];
      if (i + 1 === mes[k]) {
        out.push(v / vAt - 1);
        vAt = v;
        k++;
      }
    }
    return out;
  }
  const labels = mes.slice(10).map(monthLabel);
  const rfm = mes.slice(10).map((end, j) => {
    let g = 1;
    for (let i = mes[9 + j] + 1; i <= end; i++) g *= 1 + rf[i];
    return g - 1;
  });
  // Trades of the candidate: from a buy to the next sale; ended by the break or by the month-end check.
  const saleDays = new Set(sales.map((s) => s.d + 1));
  const trades = [];
  for (let i = start + 1; i <= stop; i++) {
    if (cand[i - 1] && !cand[i]) trades.push({ month: monthLabel(i), byBreak: saleDays.has(i) });
  }
  const outShare = (held, from, to) => {
    let out = 0;
    let n = 0;
    for (let i = start; i < stop; i++) {
      const lbl = monthLabel(i + 1);
      if (lbl < from || lbl > to) continue;
      n++;
      if (!held[i]) out++;
    }
    return n ? out / n : null;
  };
  return {
    name,
    from: monthLabel(mes[0]),
    labels,
    base: monthly(base),
    cand: monthly(cand),
    plac: placebos.map(monthly),
    rf: rfm,
    sales: sales.map((s) => ({ month: monthLabel(s.d + 1), out: s.out })),
    placeboMissed,
    trades,
    triggerDays,
    stateDays,
    lineDays,
    outShare: (from, to) => ({ base: outShare(base, from, to), candidate: outShare(cand, from, to), placebo: avg(placebos.map((h) => outShare(h, from, to))) }),
  };
}

// ---------- scoring one half ----------
/** Base depth minus another path's depth, for every 20%+ fall in the base's path. */
function episodes(base, others) {
  const out = [];
  let w = 1;
  let peak = 1;
  let peakAt = -1;
  let open = false;
  const close = (endAt) => {
    let baseDepth = 0;
    let wb = peak;
    for (let t = peakAt + 1; t <= endAt; t++) {
      wb *= 1 + base[t];
      baseDepth = Math.max(baseDepth, 1 - wb / peak);
    }
    const gains = others.map((o) => {
      let wo = 1;
      let high = 1;
      let depth = 0;
      for (let t = peakAt + 1; t <= endAt; t++) {
        wo *= 1 + o[t];
        if (wo > high) high = wo;
        depth = Math.max(depth, 1 - wo / high);
      }
      return baseDepth - depth;
    });
    out.push({ baseDepth, gains });
  };
  for (let t = 0; t < base.length; t++) {
    w *= 1 + base[t];
    if (w >= peak) {
      if (open) close(t);
      open = false;
      peak = w;
      peakAt = t;
    } else if (!open && w / peak - 1 <= -FALL) open = true;
  }
  if (open) close(base.length - 1);
  return out;
}

/**
 * Scores on a sequence of calendar months (the real order, or a resample of whole years).
 * withCandidate=false computes the placebo figures only.
 */
function score(sample, seq, withCandidate) {
  const gainC = [];
  const gainP = [];
  const sharpeC = [];
  const sharpeP = [];
  const sumC = new Float64Array(seq.length);
  const sumP = new Float64Array(seq.length);
  const cnt = new Float64Array(seq.length);
  for (const s of sample) {
    const idx = [];
    const pos = [];
    seq.forEach((lbl, q) => {
      const i = s.index.get(lbl);
      if (i != null) {
        idx.push(i);
        pos.push(q);
      }
    });
    if (idx.length < 24) continue;
    const base = idx.map((i) => s.base[i]);
    const rf = idx.map((i) => s.rf[i]);
    const target = sd(base);
    const scale = (x) => {
      const c = matchScale(target, x, rf);
      return x.map((r, k) => c * r + (1 - c) * rf[k]);
    };
    const others = [];
    const cand = withCandidate ? scale(idx.map((i) => s.cand[i])) : null;
    if (cand) others.push(cand);
    const plac = s.plac.map((p) => scale(idx.map((i) => p[i])));
    others.push(...plac);
    for (const e of episodes(base, others)) {
      if (cand) gainC.push(e.gains[0]);
      gainP.push(avg(e.gains.slice(cand ? 1 : 0)));
    }
    const sb = sharpeOf(base, rf);
    if (cand) sharpeC.push(sharpeOf(cand, rf) - sb);
    sharpeP.push(avg(plac.map((p) => sharpeOf(p, rf))) - sb);
    for (let k = 0; k < base.length; k++) {
      const lb = Math.log(1 + base[k]);
      if (cand) sumC[pos[k]] += Math.log(1 + cand[k]) - lb;
      let lp = 0;
      for (const p of plac) lp += Math.log(1 + p[k]) - lb;
      sumP[pos[k]] += lp / plac.length;
      cnt[pos[k]]++;
    }
  }
  const monthAvg = (sum) => {
    const list = [];
    for (let q = 0; q < seq.length; q++) if (cnt[q]) list.push(sum[q] / cnt[q]);
    return list.length ? avg(list) : null;
  };
  const out = {
    episodes: gainP.length,
    placebo: { depthGain: gainP.length ? avg(gainP) : null, logGap: monthAvg(sumP), sharpeGain: sharpeP.length ? avg(sharpeP) : null },
  };
  if (withCandidate) {
    out.depthGain = gainC.length ? avg(gainC) : null;
    out.logGap = monthAvg(sumC);
    out.sharpeGain = sharpeC.length ? avg(sharpeC) : null;
    out.candMinusPlacebo = gainC.length ? avg(gainC.map((g, k) => g - gainP[k])) : null;
  }
  return out;
}

/** Point estimate with its calendar-year bootstrap SE. smallestDetectable = 2 SE. */
function stat(point, draws, count) {
  const ok = draws.filter((x) => x != null && Number.isFinite(x));
  const se = point != null && ok.length > 10 ? sd(ok) : null;
  return { mean: point, se, t: point != null && se ? point / se : null, count, smallestDetectable: se != null ? 2 * se : null };
}

function bootstrapDraws(years, fn, seed) {
  const random = seeded(seed);
  const draws = [];
  for (let b = 0; b < DRAWS; b++) {
    const seq = [];
    for (let y = 0; y < years.length; y++) seq.push(...years[Math.floor(random() * years.length)]);
    draws.push(fn(seq));
  }
  return draws;
}

/** Market-wide break days: more than a third of the series with a line break that day; merged within 60 days. */
function marketBreaks(sample, dates, from, to, key) {
  const N = dates.length;
  const hits = new Float64Array(N);
  const have = new Float64Array(N);
  for (const s of sample) {
    for (const d of s.lineDays) have[d]++;
    for (const d of s[key]) hits[d]++;
  }
  const days = [];
  for (let d = 0; d < N; d++) {
    const lbl = dates[d].slice(0, 7);
    if (lbl < from || lbl > to || !have[d]) continue;
    if (hits[d] > have[d] / 3) days.push(dates[d]);
  }
  let episodesCount = 0;
  let lastDay = null;
  const starts = [];
  for (const day of days) {
    if (lastDay == null || (Date.parse(day) - Date.parse(lastDay)) / 86400000 > MERGE_DAYS) {
      episodesCount++;
      starts.push(day);
    }
    lastDay = day;
  }
  return { days: days.length, episodes: episodesCount, starts };
}

function runSample(id, label, sample, dates, halves, seedBase, printLabel) {
  for (const s of sample) s.index = new Map(s.labels.map((l, i) => [l, i]));
  console.log(`\n=== ${printLabel} ===`);
  return halves.map((h, hi) => {
    const months = [...new Set(sample.flatMap((s) => s.labels))].filter((l) => l >= h.from && l <= h.to).sort();
    const byYear = new Map();
    for (const m of months) {
      const y = m.slice(0, 4);
      if (!byYear.has(y)) byYear.set(y, []);
      byYear.get(y).push(m);
    }
    const years = [...byYear.values()];
    const inHalf = (lbl) => lbl >= h.from && lbl <= h.to;
    const used = sample.filter((s) => s.labels.some(inHalf));
    const trades = used.flatMap((s) => s.trades.filter((t) => inHalf(t.month)));
    const sales = used.flatMap((s) => s.sales.filter((t) => inHalf(t.month)));
    const outs = used.map((s) => s.outShare(h.from, h.to));
    const outMean = (k) => {
      const list = outs.map((o) => o[k]).filter((x) => x != null);
      return list.length ? avg(list) : null;
    };
    const breaks = marketBreaks(used, dates, h.from, h.to, "triggerDays");
    const breaksState = marketBreaks(used, dates, h.from, h.to, "stateDays");
    // Counts first, before any return is read.
    console.log(`\n${h.label} (${months[0]} to ${months.at(-1)}, ${months.length} months, ${used.length} series)`);
    console.log(`  market-wide break episodes (more than a third of series break on the same day, merged within ${MERGE_DAYS} days): ${breaks.episodes} from ${breaks.days} days; need ${MIN_EPISODES}`);
    console.log(`    (other reading, counting every day a series sits 5%+ below its line while held: ${breaksState.episodes} episodes from ${breaksState.days} days)`);
    console.log(`  candidate trades ended: ${trades.length}, by the 5% break ${trades.filter((t) => t.byBreak).length} (${trades.length ? ((100 * trades.filter((t) => t.byBreak).length) / trades.length).toFixed(1) : "n/a"}%); mid-month sales ${sales.length}`);
    // Placebo first: the smallest effect this test could detect.
    const p0 = score(used, months, false);
    const pDraws = bootstrapDraws(years, (seq) => score(used, seq, false), seedBase + 10 * hi + 1);
    const placebo = {
      depthGain: stat(p0.placebo.depthGain, pDraws.map((d) => d.placebo.depthGain), p0.episodes),
      logGap: stat(p0.placebo.logGap, pDraws.map((d) => d.placebo.logGap), months.length),
      sharpeGain: stat(p0.placebo.sharpeGain, pDraws.map((d) => d.placebo.sharpeGain), used.length),
    };
    console.log(`  20%+ falls in the base's path: ${p0.episodes}`);
    console.log(`  PLACEBO (random-day sales, same count and time out), printed before the real comparison:`);
    console.log(`    smallest detectable depth gain ${pp(placebo.depthGain.smallestDetectable)} points; placebo depth gain ${fs(placebo.depthGain, true)}`);
    console.log(`    smallest detectable monthly log-return gap ${bp(placebo.logGap.smallestDetectable)}; placebo gap ${fs(placebo.logGap, false)}`);
    console.log(`    placebo Sharpe gain ${fs(placebo.sharpeGain, false, true)}`);
    // The real comparison.
    const r0 = score(used, months, true);
    const rDraws = bootstrapDraws(years, (seq) => score(used, seq, true), seedBase + 10 * hi + 2);
    const depthGain = stat(r0.depthGain, rDraws.map((d) => d.depthGain), r0.episodes);
    const logGap = stat(r0.logGap, rDraws.map((d) => d.logGap), months.length);
    const sharpeGain = stat(r0.sharpeGain, rDraws.map((d) => d.sharpeGain), used.length);
    const candidateMinusPlacebo = stat(r0.candMinusPlacebo, rDraws.map((d) => d.candMinusPlacebo), r0.episodes);
    console.log(`  CANDIDATE against the plain ten-month rule (rescaled to the same swing):`);
    console.log(`    depth gain ${fs(depthGain, true)}`);
    console.log(`    against the placebo ${fs(candidateMinusPlacebo, true)}`);
    console.log(`    monthly log-return gap ${fs(logGap, false)}`);
    console.log(`    Sharpe gain ${fs(sharpeGain, false, true)}`);
    console.log(`    time out of stocks: base ${pc(outMean("base"))}, candidate ${pc(outMean("candidate"))}, placebo ${pc(outMean("placebo"))}`);
    return {
      id: h.id,
      label: h.label,
      from: months[0] ?? null,
      to: months.at(-1) ?? null,
      months: months.length,
      years: years.length,
      series: used.length,
      fallEpisodes: r0.episodes,
      marketBreakEpisodes: breaks.episodes,
      marketBreakDays: breaks.days,
      marketBreakEpisodeStarts: breaks.starts,
      marketBreakEpisodesEveryDayReading: breaksState.episodes,
      trades: trades.length,
      tradesEndedByBreak: trades.filter((t) => t.byBreak).length,
      shareEndedByBreak: trades.length ? trades.filter((t) => t.byBreak).length / trades.length : null,
      midMonthSales: sales.length,
      placeboSalesMissed: avg(used.map((s) => avg(s.placeboMissed))),
      timeOut: { base: outMean("base"), candidate: outMean("candidate"), placebo: outMean("placebo") },
      placebo,
      smallestDetectable: { depthGainFromPlacebo: placebo.depthGain.smallestDetectable, logGapFromPlacebo: placebo.logGap.smallestDetectable, depthGain: depthGain.smallestDetectable, logGap: logGap.smallestDetectable },
      depthGain,
      candidateMinusPlacebo,
      logGap,
      sharpeGain,
    };
  });
}

const pc = (x, d = 1) => (x == null ? "n/a" : `${(100 * x).toFixed(d)}%`);
const pp = (x) => (x == null ? "n/a" : (100 * x).toFixed(2));
const bp = (x) => (x == null ? "n/a" : `${(10000 * x).toFixed(1)}bp`);
function fs(s, points, plain = false) {
  if (s.mean == null) return "n/a";
  const f = plain ? (x) => x.toFixed(3) : points ? (x) => `${(100 * x).toFixed(2)} pts` : (x) => `${(10000 * x).toFixed(1)}bp`;
  return `${f(s.mean)} (SE ${s.se == null ? "n/a" : f(s.se)}, t ${s.t == null ? "n/a" : s.t.toFixed(2)}, n ${s.count}, smallest detectable ${s.smallestDetectable == null ? "n/a" : f(s.smallestDetectable)})`;
}

// ---------- French data ----------
const rfMap = rfTable(await fetchLines("F-F_Research_Data_Factors_daily", [`${CACHE}matched-risk-F-F_Research_Data_Factors_daily.csv`]));
const indLines = await fetchLines("49_Industry_Portfolios_daily");
const sizeLines = await fetchLines("Portfolios_Formed_on_ME_daily");
const note = indLines.slice(0, 2).map((l) => l.trim()).join(" ");
const ind = vwTable(indLines);
const size = vwTable(sizeLines);

function frenchSample(table, columns, seedBase) {
  const rows = table.rows.filter((r) => rfMap.has(r.date));
  const dates = rows.map((r) => r.date);
  const N = dates.length;
  const isME = dates.map((d, i) => i + 1 < N && dates[i + 1].slice(0, 7) !== d.slice(0, 7));
  const rf = dates.map((d) => rfMap.get(d));
  const series = columns
    .map((c, j) => simulate(table.names[c], dates, rows.map((r) => r.vals[c]), rf, isME, seedBase + j))
    .filter(Boolean);
  return { dates, series };
}

console.log(note);
const industries = frenchSample(ind, ind.names.map((_, c) => c), 1);
console.log(`49 industries daily: ${industries.dates[0]} to ${industries.dates.at(-1)}, ${industries.series.length} series used.`);
const decileCols = ["Lo 10", "Dec 2", "Dec 3", "Dec 4", "Dec 5", "Dec 6", "Dec 7", "Dec 8", "Dec 9", "Hi 10"].map((n) => size.names.indexOf(n));
if (decileCols.some((c) => c < 0)) throw new Error("Size decile columns not found.");
const deciles = frenchSample(size, decileCols, 101);

const indHalves = runSample("industries", "49 US industries", industries.series, industries.dates, HALVES, 7000, "49 US industries, value-weighted (deciding)");
const sizeHalves = runSample("sizeDeciles", "Size deciles", deciles.series, deciles.dates, HALVES, 8000, "US size deciles, value-weighted (replication)");

// ---------- nine funds (reference) ----------
const fundMaps = [];
for (const s of [...FUNDS, CASH]) {
  const m = await adjusted(s);
  if (!m) break;
  fundMaps.push(m);
}
let funds = null;
if (fundMaps.length === FUNDS.length + 1) {
  let days = [...fundMaps[0].keys()].filter((d) => fundMaps.every((m) => m.has(d))).sort();
  // Month ends are marked on the full record (a month's last day is known once a
  // later month has traded), then the running month is left out, so the last
  // completed month is kept.
  const markME = (list) => list.map((d, i) => i + 1 < list.length && list[i + 1].slice(0, 7) !== d.slice(0, 7));
  const lastME = markME(days).lastIndexOf(true);
  days = days.slice(0, lastME + 1);
  const N = days.length;
  const isME = markME(days);
  if (N) isME[N - 1] = true;
  const series = fundMaps.map((m) => days.map((d, i) => (i ? m.get(d) / m.get(days[i - 1]) - 1 : null)));
  const cashRet = series.at(-1).map((x) => (x == null ? null : x));
  const sims = FUNDS.map((s, j) => simulate(s, days, series[j], cashRet, isME, 201 + j)).filter(Boolean);
  const scored = [...new Set(sims.flatMap((s) => s.labels))].sort();
  const mid = scored[Math.floor(scored.length / 2)];
  const fundHalves = [
    { id: "first", label: `${scored[0].slice(0, 4)}-${scored[Math.floor(scored.length / 2) - 1].slice(0, 4)}`, from: scored[0], to: scored[Math.floor(scored.length / 2) - 1] },
    { id: "second", label: `${mid.slice(0, 4)}-${scored.at(-1).slice(0, 4)}`, from: mid, to: scored.at(-1) },
  ];
  funds = { from: days[0], to: days.at(-1), cash: CASH, halves: runSample("funds", "Nine funds", sims, days, fundHalves, 9000, "Nine funds, Yahoo adjusted closes, BIL as cash (reference only)") };
} else {
  console.log("\nNine funds: Yahoo data could not be read in full; the reference result is skipped.");
}

// ---------- verdict ----------
const both = (f) => indHalves.every(f);
const tooFew = !both((h) => h.marketBreakEpisodes >= MIN_EPISODES);
const checks = {
  depthGainBothHalves: both((h) => (h.depthGain.t ?? 0) >= 2),
  riskReturnNotLower: both((h) => h.sharpeGain.t != null && h.sharpeGain.t > -2),
  placeboBeaten: both((h) => (h.candidateMinusPlacebo.t ?? 0) >= 2),
  sizeDecilesSameWay: indHalves.every((h, k) => h.depthGain.mean != null && sizeHalves[k].depthGain.mean != null && Math.sign(h.depthGain.mean) === Math.sign(sizeHalves[k].depthGain.mean) && h.depthGain.mean > 0),
  enoughEpisodes: !tooFew,
};
const pass = Object.values(checks).every(Boolean);
const verdict = tooFew ? "too few to tell" : pass ? "PASS" : "no pass";
const killed = !tooFew && !pass;

const out = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: REGISTERED,
  source: BASE_URL,
  note,
  rule: "Ten-month rule: hold while the month-end close is above the average of the last ten month-end closes (current one included), T-bills otherwise. Candidate: also sell at the next close after any mid-month close 5% or more below the line set at the last month end; only a month-end check buys back.",
  cost: COST,
  breakLevel: BREAK,
  fallLevel: FALL,
  draws: DRAWS,
  placeboPaths: PLACEBO_PATHS,
  minEpisodes: MIN_EPISODES,
  mergeDays: MERGE_DAYS,
  passRule: register.passRule,
  kill: register.kill,
  industries: { series: industries.series.length, from: industries.dates[0], to: industries.dates.at(-1), halves: indHalves },
  sizeDeciles: { series: deciles.series.length, from: deciles.dates[0], to: deciles.dates.at(-1), halves: sizeHalves },
  funds,
  checks,
  pass,
  killed,
  verdict,
  verdictText: tooFew
    ? `Too few to tell: fewer than ${MIN_EPISODES} market-wide break episodes in a half (${indHalves.map((h) => `${h.label}: ${h.marketBreakEpisodes}`).join(", ")}). This decides nothing.`
    : pass
      ? "PASS"
      : register.kill,
  mustAlsoReport: {
    episodes: Object.fromEntries(indHalves.map((h) => [h.label, { marketBreakEpisodes: h.marketBreakEpisodes, fallEpisodes: h.fallEpisodes }])),
    shareOfTradesEndedByBreak: Object.fromEntries(indHalves.map((h) => [h.label, h.shareEndedByBreak])),
    smallestDetectableDepthGain: Object.fromEntries(indHalves.map((h) => [h.label, h.smallestDetectable.depthGainFromPlacebo])),
    smallestDetectableLogGap: Object.fromEntries(indHalves.map((h) => [h.label, h.smallestDetectable.logGapFromPlacebo])),
    nineFunds: funds
      ? funds.halves.map((h) => ({ label: h.label, depthGain: h.depthGain.mean, depthGainT: h.depthGain.t, logGap: h.logGap.mean, logGapT: h.logGap.t, sharpeGain: h.sharpeGain.mean, sharpeGainT: h.sharpeGain.t, shareEndedByBreak: h.shareEndedByBreak, fallEpisodes: h.fallEpisodes }))
      : null,
    caution: "The 49 industries are largely the same US market already read for the ten-month rule's direction and matched risk, so they repeat it rather than give fully new evidence. Industry results cannot be carried to TLT, IEF, GLD or DBC.",
  },
  refusedHosts: refused,
};

const header = `// Generated by \`node scripts/backtest-deep-break.mjs\`. Do not edit by hand.
/** One score with its calendar-year bootstrap standard error; smallestDetectable = 2 standard errors. */
export type DeepBreakStat = { mean: number | null; se: number | null; t: number | null; count: number; smallestDetectable: number | null };
export type DeepBreakTimeOut = { base: number | null; candidate: number | null; placebo: number | null };
/** Depth gains are base depth minus candidate depth over each 20%+ fall of the base (positive = the 5% break sale fell less). logGap is candidate minus base, per month. */
export type DeepBreakHalf = {
  id: string; label: string; from: string | null; to: string | null; months: number; years: number; series: number;
  fallEpisodes: number; marketBreakEpisodes: number; marketBreakDays: number; marketBreakEpisodeStarts: string[]; marketBreakEpisodesEveryDayReading: number;
  trades: number; tradesEndedByBreak: number; shareEndedByBreak: number | null; midMonthSales: number; placeboSalesMissed: number;
  timeOut: DeepBreakTimeOut;
  placebo: { depthGain: DeepBreakStat; logGap: DeepBreakStat; sharpeGain: DeepBreakStat };
  smallestDetectable: { depthGainFromPlacebo: number | null; logGapFromPlacebo: number | null; depthGain: number | null; logGap: number | null };
  depthGain: DeepBreakStat; candidateMinusPlacebo: DeepBreakStat; logGap: DeepBreakStat; sharpeGain: DeepBreakStat;
};
export type DeepBreakSample = { series: number; from: string; to: string; halves: DeepBreakHalf[] };
export type DeepBreakFundRow = { label: string; depthGain: number | null; depthGainT: number | null; logGap: number | null; logGapT: number | null; sharpeGain: number | null; sharpeGainT: number | null; shareEndedByBreak: number | null; fallEpisodes: number };
export type DeepBreak = {
  generatedAt: string; registerId: string; registered: string; source: string; note: string; rule: string;
  cost: number; breakLevel: number; fallLevel: number; draws: number; placeboPaths: number; minEpisodes: number; mergeDays: number;
  passRule: string; kill: string;
  industries: DeepBreakSample; sizeDeciles: DeepBreakSample;
  funds: { from: string; to: string; cash: string; halves: DeepBreakHalf[] } | null;
  checks: { depthGainBothHalves: boolean; riskReturnNotLower: boolean; placeboBeaten: boolean; sizeDecilesSameWay: boolean; enoughEpisodes: boolean };
  pass: boolean; killed: boolean; verdict: "PASS" | "no pass" | "too few to tell"; verdictText: string;
  mustAlsoReport: {
    episodes: Record<string, { marketBreakEpisodes: number; fallEpisodes: number }>;
    shareOfTradesEndedByBreak: Record<string, number | null>;
    smallestDetectableDepthGain: Record<string, number | null>;
    smallestDetectableLogGap: Record<string, number | null>;
    nineFunds: DeepBreakFundRow[] | null;
    caution: string;
  };
  refusedHosts: string[];
};

export const deepBreak: DeepBreak = `;
const target = fileURLToPath(new URL("../src/lib/deep-break-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out, null, 1)};\n`);

console.log(`\nChecks: ${Object.entries(checks).map(([k, v]) => `${k} ${v}`).join(", ")}`);
console.log(`VERDICT: ${verdict}. ${out.verdictText}`);
if (refused.length) console.log(`Refused hosts: ${refused.join("; ")}`);
console.log(`Wrote ${target}`);
