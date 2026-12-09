// Swing round 2's history tests (research/swing2-design.md), registered 2026-12-08 in research/register.json before
// this script was run on any data:
//   2026-12-08-sw2-families-history   nine strategy families scored as trades against the universe average
//   2026-12-08-sw2-flagship-history   the owner's combination
//   2026-12-08-sw2-checklist-history  the fixed-weight 100-point score
//   2026-12-08-sw2-ensemble-history   five engines stacked into one chance; arms L (the page's list) and U (research)
//   2026-12-08-sw2-horizons-history   per-asset chances over several horizons, expected return, interval, HAR
// Writes src/lib/swing2-results.ts (every figure the page shows) and src/lib/swing2-model.ts (the frozen model the
// nightly step scores with: the last walk-forward fit).
//
//   node --max-old-space-size=12000 --experimental-strip-types scripts/backtest-swing2.mjs
//   SW2_DEBUG=1 ...   plumbing check on every 13th stock with every outcome replaced by seeded noise; writes nothing
//
// Every definition is in the entries and in src/lib/swing2.ts (imported, never copied). Choices the entries left to
// the script, fixed here before any outcome was computed:
// - Symbols are matched across files upper-cased with "." and "/" as "-".
// - A FINRA short-interest report is usable from its settlement date plus 8 NYSE sessions (nyse-calendar nextSession).
// - Short-sale volume is aligned to the stock's bars by date; a bar with no file has no value.
// - Breadth of a day = the share of that day's qualifying stocks whose close is above their own 50-session average.
// - F5's sector rank is among the SPDR sector funds with a 63-session return on the day; the stock's percentile is the
//   share of its sector's other qualifying stocks that day with a lower 63-session return.
// - The universe average of a session and holding window is over every qualifying stock whose trade window is covered.
// - "The 60 highest baseline chances" and every top-N list rank by the uncalibrated chance (isotonic steps tie), ties
//   by symbol; the chance shown and the calibration test use the calibrated value.
// - A month's log loss comparison (logistic against trees) and the stack's training rows use rows whose trade ended
//   before the month's first day; "at least 6 months" counts distinct decision months among them.
// - The horizons' purge uses the end of the 20-session window (the day of close(t+21)).
// - Equal-count calibration bins: rows sorted by chance and cut into 10 runs of equal length.
// - Each entry's SHA-256 is written to data/cache/swing2/register-hash-<id>.json at the first scoring run; a later run
//   with a different entry refuses to score.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseYahooBars } from "../src/lib/breakout-rules.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import * as H from "../src/lib/harness.ts";
import { walkForwardSplits } from "../src/lib/model-eval.ts";
import { nextSession } from "../src/lib/nyse-calendar.ts";
import { isoWeek, quantile, worstFall } from "../src/lib/swing-rules.ts";
import { swingHistory } from "../src/lib/swing-results.ts";
import * as S from "../src/lib/swing2.ts";

const DEBUG = process.env.SW2_DEBUG === "1";
const IDS = [S.FAMILIES_ID, S.FLAGSHIP_ID, S.CHECKLIST_ID, S.ENSEMBLE_ID, S.HORIZONS_ID];
const CUTOFF = "2026-12-01";
const FIRST_SIGNAL = "2022-12-01";
const FAMILY_SPLIT = "2024-11-15";
const ENSEMBLE_SPLIT = "2025-05-15";
const HORIZON_SPLIT = "2025-02-15";
const HOLDOUT = "2025-12-01";
const DRAWS = 200;
const SEED_FAM = 2026120802;
const SEED_ENS = 2026120803;
const SEED_CHK = 2026120804;
const GBT = { loss: "logistic", rounds: 120, rate: 0.08, depth: 3, minLeaf: 500, bins: 32, subsample: 0.5 };
const GBT_SEED = 20261208;
const HOLDS = [10, 15, 20];
const EXPORTS = `/** One export per register entry (the test ledger reads each entry's own registerId and verdicts). */\nexport const sw2Families = swing2Results.families;\nexport const sw2Flagship = swing2Results.flagship;\nexport const sw2Checklist = swing2Results.checklist;\nexport const sw2Ensemble = swing2Results.ensemble;\nexport const sw2Horizons = swing2Results.horizons;\n`;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const SCACHE = `${CACHE}swing2/`;
const OUT = at("../src/lib/swing2-results.ts");
const OUT_MODEL = at("../src/lib/swing2-model.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r5 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e5) / 1e5);
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const pOne = (t) => (t == null || !Number.isFinite(t) ? 1 : 1 - H.normCdf(t));
const norm = (s) => String(s).toUpperCase().replace(/[./]/g, "-");
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

function guard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  mkdirSync(SCACHE, { recursive: true });
  const out = {};
  for (const id of IDS) {
    const e = reg.find((x) => x.id === id);
    if (!e) throw new Error(`register entry ${id} is missing`);
    const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
    out[id] = hash;
    if (DEBUG) continue;
    const f = `${SCACHE}register-hash-${id}.json`;
    if (existsSync(f)) {
      const stored = JSON.parse(readFileSync(f, "utf8"));
      if (stored.hash !== hash) throw new Error(`register entry ${id} changed since the first run (${stored.at}); refusing to score`);
    } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id, hash }));
  }
  return out;
}

const loadBars = (file) => parseYahooBars(JSON.parse(readFileSync(file, "utf8")), "equity", CUTOFF);
const closeMap = (name) => {
  const j = JSON.parse(readFileSync(`${CACHE}exploder/yahoo-${name}.json`, "utf8"));
  const r = j.chart.result[0];
  const m = new Map();
  r.timestamp.forEach((ts, k) => {
    const c = r.indicators.quote[0].close[k];
    const d = new Date(ts * 1000).toISOString().slice(0, 10);
    if (typeof c === "number" && Number.isFinite(c) && c > 0 && d <= CUTOFF) m.set(d, c);
  });
  return m;
};

/** Mean and Newey-West t of a series, rounded. */
const nw = (xs, lag) => {
  const v = xs.filter(Number.isFinite);
  if (v.length < 3) return { n: v.length, mean: v.length ? r5(H.mean(v)) : null, se: null, t: null, lag };
  const o = H.neweyWestT(v, lag);
  return { n: o.n, mean: r5(o.mean), se: r5(o.se), t: r2(o.t), lag };
};
/** Longest run of values below 0. */
const longestLosing = (xs) => {
  let best = 0, cur = 0;
  for (const x of xs) {
    cur = x < 0 ? cur + 1 : 0;
    best = Math.max(best, cur);
  }
  return best;
};
function auc(ps, ys) {
  const idx = [];
  for (let i = 0; i < ps.length; i++) if (Number.isFinite(ps[i])) idx.push(i);
  idx.sort((a, b) => ps[a] - ps[b]);
  let pos = 0, neg = 0, rankSum = 0;
  for (let k = 0; k < idx.length; ) {
    let j = k;
    while (j < idx.length && ps[idx[j]] === ps[idx[k]]) j++;
    const avg = (k + j + 1) / 2;
    for (let q = k; q < j; q++) {
      if (ys[idx[q]]) {
        pos++;
        rankSum += avg;
      } else neg++;
    }
    k = j;
  }
  return pos && neg ? (rankSum - (pos * (pos + 1)) / 2) / (pos * neg) : null;
}
/** Ten equal-count bins of the chances: mean chance, observed rate, gap. */
function equalBins(ps, ys, bins = 10) {
  const idx = [];
  for (let i = 0; i < ps.length; i++) if (Number.isFinite(ps[i])) idx.push(i);
  idx.sort((a, b) => ps[a] - ps[b]);
  const out = [];
  for (let b = 0; b < bins; b++) {
    const from = Math.floor((b * idx.length) / bins), to = Math.floor(((b + 1) * idx.length) / bins);
    if (to <= from) continue;
    let sp = 0, sy = 0;
    for (let q = from; q < to; q++) {
      sp += ps[idx[q]];
      sy += ys[idx[q]] ? 1 : 0;
    }
    const n = to - from;
    out.push({ n, meanP: r4(sp / n), rate: r4(sy / n), gap: r4(sp / n - sy / n) });
  }
  return out;
}
const brier = (p, y) => (p - y) * (p - y);
const logLoss = (p, y) => {
  const q = Math.min(1 - 1e-9, Math.max(1e-9, p));
  return -(y ? Math.log(q) : Math.log(1 - q));
};
const sig = (z) => 1 / (1 + Math.exp(-z));

async function main() {
  const hashes = guard();
  const noise = H.mulberry32(99);
  const gauss = () => Math.sqrt(-2 * Math.log(noise() + 1e-12)) * Math.cos(2 * Math.PI * noise());

  // ------------------------------------------------------------------ outside series
  const spy = closeMap("SPY");
  const spyDays = [...spy.keys()].sort();
  const funds = new Map(S.SECTOR_FUNDS.map((f) => [f, closeMap(f)]));
  const vix = closeMap("_VIX"), hyg = closeMap("HYG"), ief = closeMap("IEF"), tnx = closeMap("_TNX");
  const decisionDays = new Set();
  {
    const from = spyDays.findIndex((d) => d >= FIRST_SIGNAL);
    for (let i = from; i < spyDays.length; i += S.R2.step) decisionDays.add(spyDays[i]);
  }
  // sector rank by day
  const sectorRank = new Map(); // day -> Map(fund -> rank)
  for (let i = 63; i < spyDays.length; i++) {
    const d = spyDays[i], d0 = spyDays[i - 63];
    const s = spy.get(d) / spy.get(d0) - 1;
    const xs = [];
    for (const [f, m] of funds) {
      const a = m.get(d0), b = m.get(d);
      if (a > 0 && b > 0) xs.push([f, b / a - 1 - s]);
    }
    xs.sort((a, b) => b[1] - a[1]);
    sectorRank.set(d, new Map(xs.map(([f], k) => [f, k + 1])));
  }
  // earnings
  const earnings = new Map();
  const edir = `${CACHE}earnings-swing-nasdaq/`;
  for (const f of readdirSync(edir)) {
    if (!f.endsWith(".json") || f < "2021-06") continue;
    const j = JSON.parse(readFileSync(edir + f, "utf8"));
    for (const row of j.rows ?? []) {
      if (!row.symbol) continue;
      const s = norm(row.symbol);
      if (!earnings.has(s)) earnings.set(s, []);
      earnings.get(s).push(j.date);
    }
  }
  for (const [k, v] of earnings) earnings.set(k, [...new Set(v)].sort());
  log(`earnings calendar: ${earnings.size} symbols`);
  // short-sale volume
  const svDir = `${CACHE}squeeze-shortvol/`;
  const svFiles = readdirSync(svDir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  const svDayIdx = new Map(svFiles.map((f, k) => [f.slice(0, 10), k]));
  const svShort = new Map(), svTotal = new Map();
  for (const [k, f] of svFiles.entries()) {
    const j = JSON.parse(readFileSync(svDir + f, "utf8"));
    for (const [sym, row] of Object.entries(j.rows ?? {})) {
      const s = norm(sym);
      if (!svShort.has(s)) {
        svShort.set(s, new Float64Array(svFiles.length).fill(Number.NaN));
        svTotal.set(s, new Float64Array(svFiles.length).fill(Number.NaN));
      }
      svShort.get(s)[k] = row[0];
      svTotal.get(s)[k] = row[1];
    }
  }
  log(`short-sale volume: ${svFiles.length} days, ${svShort.size} symbols`);
  // short interest
  const siBySym = new Map(); // sym -> [{pub, dtc, chg}]
  const fdir = `${CACHE}explosive/finra/`;
  for (const f of readdirSync(fdir).filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort()) {
    const j = JSON.parse(readFileSync(fdir + f, "utf8"));
    let pub = j.date;
    for (let k = 0; k < 8; k++) pub = nextSession(pub);
    for (const [sym, row] of Object.entries(j.rows ?? {})) {
      const s = norm(sym);
      if (!siBySym.has(s)) siBySym.set(s, []);
      siBySym.get(s).push({ pub, dtc: Number.isFinite(row[3]) ? row[3] : null, chg: row[1] > 0 && Number.isFinite(row[0]) ? row[0] / row[1] - 1 : null });
    }
  }
  const siOf = (sym) => {
    const list = siBySym.get(sym);
    if (!list) return () => null;
    return (day) => {
      let lo = 0, hi = list.length;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (list[m].pub <= day) lo = m + 1;
        else hi = m;
      }
      return lo > 0 ? list[lo - 1] : null;
    };
  };
  const sectorOf = new Map(cheapUniverse.markets.map((m) => [norm(m.s), m.sec]));

  // ------------------------------------------------------------------ pass A: who qualifies when, breadth, sector percentiles
  let files = readdirSync(CACHE).filter((f) => f.startsWith("cheap-stocks-yahoo-") && f.endsWith(".json")).sort();
  if (DEBUG) files = files.filter((_, k) => k % 13 === 0);
  const stocks = []; // { sym, file, days, close, fund, q: [{t, atr}] }
  const qualByDay = new Map(); // day -> [{i, t, atr}]
  const above = new Map(); // day -> [n above, n]
  const secRets = new Map(); // day|fund -> number[] (63-session returns of qualifying stocks)
  for (const f of files) {
    const sym = norm(f.slice("cheap-stocks-yahoo-".length, -5));
    let bars;
    try {
      bars = loadBars(CACHE + f);
    } catch {
      continue;
    }
    if (!bars || bars.close.length < S.R2.minBars + 2 || !bars.volume) continue;
    const p = S.prepare(bars);
    const i = stocks.length;
    const fund = S.sectorFund(sectorOf.get(sym));
    const st = { sym, file: f, days: bars.days, close: Float64Array.from(bars.close), fund, q: [] };
    for (let t = S.R2.minBars - 1; t < bars.close.length - 1; t++) {
      const day = bars.days[t];
      if (day < FIRST_SIGNAL) continue;
      const q = S.qualifies2(p, t);
      if (!q.ok) continue;
      st.q.push({ t, atr: q.atr });
      if (!qualByDay.has(day)) qualByDay.set(day, []);
      qualByDay.get(day).push({ i, t, atr: q.atr });
      const a = above.get(day) ?? [0, 0];
      if (p.sma50[t] != null && bars.close[t] > p.sma50[t]) a[0]++;
      a[1]++;
      above.set(day, a);
      if (fund && bars.close[t - 63] > 0) {
        const key = `${day}|${fund}`;
        if (!secRets.has(key)) secRets.set(key, []);
        secRets.get(key).push(bars.close[t] / bars.close[t - 63] - 1);
      }
    }
    stocks.push(st);
    if (stocks.length % 500 === 0) log(`pass A: ${stocks.length}/${files.length}`);
  }
  for (const v of secRets.values()) v.sort((a, b) => a - b);
  const breadth = new Map([...above].map(([d, [a, n]]) => [d, n ? a / n : null]));
  const market = S.marketDays({ spy: spyDays.map((d) => [d, spy.get(d)]), vix, hyg, ief, tnx, breadth });
  const marketOf = (day) => market.get(day) ?? null;
  log(`pass A done: ${stocks.length} stocks, ${qualByDay.size} sessions, ${[...qualByDay.values()].reduce((s, x) => s + x.length, 0)} qualifying stock-days`);

  // ------------------------------------------------------------------ pass B: features, family triggers, decision rows, universe averages
  const uni = Object.fromEntries(HOLDS.map((h) => [h, new Map()])); // hold -> day -> [sum, n]
  const famTrades = Object.fromEntries(S.FAMILIES2.map((f) => [f.id, []]));
  const famSkipped = Object.fromEntries(S.FAMILIES2.map((f) => [f.id, { open: 0, noWindow: 0 }]));
  const rowMeta = []; // { i, t, day, exitDay, winEnd, net, y, reason, spy, score, band, flag }
  const Xparts = [];
  const hy = []; // horizon labels per row
  const coverage = new Float64Array(S.NF);
  let nFeat = 0;
  for (const [i, st] of stocks.entries()) {
    if (!st.q.length) continue;
    const bars = loadBars(CACHE + st.file);
    const p = S.prepare(bars);
    const sv = svShort.get(st.sym);
    const svT = svTotal.get(st.sym);
    const ext = {
      spy,
      sector: st.fund ? funds.get(st.fund) : null,
      market: marketOf,
      earnings: earnings.get(st.sym) ?? [],
      svShort: sv ? bars.days.map((d) => (svDayIdx.has(d) ? sv[svDayIdx.get(d)] : null)) : null,
      svTotal: svT ? bars.days.map((d) => (svDayIdx.has(d) ? svT[svDayIdx.get(d)] : null)) : null,
      si: siOf(st.sym),
    };
    const openUntil = Object.fromEntries(S.FAMILIES2.map((f) => [f.id, ""]));
    let prevT = -1, prevF = null;
    for (const { t, atr } of st.q) {
      const day = bars.days[t];
      const tr = {};
      for (const h of HOLDS) {
        tr[h] = S.trade2(bars.days, bars.close, t, atr, h);
        if (tr[h]) {
          const m = uni[h].get(day) ?? [0, 0];
          m[0] += tr[h].net;
          m[1]++;
          uni[h].set(day, m);
        }
      }
      const f = S.featuresAt(p, t, ext);
      const fPrev = prevT === t - 1 ? prevF : S.featuresAt(p, t - 1, ext);
      prevT = t;
      prevF = f;
      // F5 cross-section
      let xs = null;
      if (st.fund && bars.close[t - 63] > 0) {
        const list = secRets.get(`${day}|${st.fund}`) ?? [];
        const r = bars.close[t] / bars.close[t - 63] - 1;
        let lo = 0, hi = list.length;
        while (lo < hi) {
          const m = (lo + hi) >> 1;
          if (list[m] < r) lo = m + 1;
          else hi = m;
        }
        xs = { sectorRank: sectorRank.get(day)?.get(st.fund) ?? null, stockPct: list.length > 1 ? lo / (list.length - 1) : null };
      }
      for (const fam of S.FAMILIES2) {
        if (!S.fires(fam.id, p, t, f, fPrev, xs)) continue;
        if (openUntil[fam.id] && day <= openUntil[fam.id]) {
          famSkipped[fam.id].open++;
          continue;
        }
        const x = tr[fam.hold];
        if (!x || !spy.has(x.entryDay) || !spy.has(x.exitDay)) {
          famSkipped[fam.id].noWindow++;
          continue;
        }
        openUntil[fam.id] = x.exitDay;
        const e = S.earningsAround(ext.earnings, x.signal);
        famTrades[fam.id].push({ i, t, sym: st.sym, atr, signal: x.signal, entryDay: x.entryDay, exitDay: x.exitDay, net: DEBUG ? gauss() * 0.08 : x.net, reason: x.reason, spy: spy.get(x.exitDay) / spy.get(x.entryDay) - 1, earn: e.next != null && e.next <= x.exitDay });
      }
      if (decisionDays.has(day)) {
        const x = tr[20];
        const hl = S.horizonLabels(bars.close, t);
        if (!x || !hl || !spy.has(x.entryDay) || !spy.has(x.exitDay)) continue;
        const ck = S.checklist(f);
        rowMeta.push({ i, t, sym: st.sym, day, exitDay: x.exitDay, winEnd: bars.days[t + 21], net: x.net, y: x.reason === "target" ? 1 : 0, reason: x.reason, spy: spy.get(x.exitDay) / spy.get(x.entryDay) - 1, score: ck.score, parts: ck.parts.map((q) => q.got), fund: st.fund, har: [S.lnRv(bars.close, t, 1), S.lnRv(bars.close, t, 5), S.lnRv(bars.close, t, 22)] });
        Xparts.push(f);
        hy.push(hl);
        for (let j = 0; j < S.NF; j++) if (Number.isFinite(f[j])) coverage[j]++;
        nFeat++;
      }
    }
    if ((i + 1) % 500 === 0) log(`pass B: ${i + 1}/${stocks.length}; rows ${rowMeta.length}; trades ${S.FAMILIES2.map((x) => `${x.id} ${famTrades[x.id].length}`).join(", ")}`);
  }
  const N = rowMeta.length;
  log(`pass B done: ${N} decision rows on ${new Set(rowMeta.map((r) => r.day)).size} dates`);
  if (DEBUG) {
    // Replace every outcome by seeded noise so a plumbing run shows nothing real.
    for (const r of rowMeta) {
      r.net = gauss() * 0.08;
      r.y = noise() < 0.2 ? 1 : 0;
      r.reason = r.y ? "target" : "time";
      r.spy = gauss() * 0.03;
    }
    for (const h of hy) {
      for (const k of Object.keys(h.y)) h.y[k] = noise() < 0.5 ? 1 : 0;
      h.r20 = gauss() * 0.1;
      h.rv20 = Math.exp(gauss()) * 0.01;
    }
    for (const h of HOLDS) for (const m of uni[h].values()) m[0] = 0;
  }
  const uniMean = (h, day) => {
    const m = uni[h].get(day);
    return m && m[1] ? m[0] / m[1] : null;
  };

  // ------------------------------------------------------------------ families and the flagship
  const rng = H.mulberry32(SEED_FAM);
  const weekly = (list, x) => {
    const by = new Map();
    for (const tr of list) {
      const v = x(tr);
      if (!Number.isFinite(v)) continue;
      const w = isoWeek(tr.entryDay);
      const cur = by.get(w) ?? [0, 0];
      cur[0] += v;
      cur[1]++;
      by.set(w, cur);
    }
    return [...by.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, [s, n]]) => s / n);
  };
  const famSummary = (list, hold) => {
    const n = list.length;
    if (!n) return { trades: 0, weeks: 0 };
    const w = weekly(list, (t) => t.excess);
    const m = (f) => list.reduce((s, t) => s + f(t), 0) / n;
    const worst = list.reduce((a, t) => (t.net < a.net ? t : a), list[0]);
    return {
      trades: n,
      weeks: w.length,
      winRate: r4(list.filter((t) => t.net > 0).length / n),
      meanNet: r4(m((t) => t.net)),
      meanUniverse: r4(m((t) => t.uni)),
      meanExcess: r4(m((t) => t.excess)),
      meanExcessSpy: r4(m((t) => t.net - t.spy)),
      nw: nw(w, Math.ceil(hold / 5)),
      target: r4(list.filter((t) => t.reason === "target").length / n),
      stop: r4(list.filter((t) => t.reason === "stop").length / n),
      time: r4(list.filter((t) => t.reason === "time").length / n),
      worstTrade: r4(worst.net),
      worstTradeAt: { symbol: worst.sym, signal: worst.signal },
      worstFall: r4(worstFall(w)),
      longestLosingWeeks: longestLosing(w),
    };
  };
  const famOut = [];
  for (const fam of S.FAMILIES2) {
    const list = famTrades[fam.id].map((t) => {
      const u = uniMean(fam.hold, t.signal);
      return { ...t, uni: u, excess: u == null ? Number.NaN : t.net - u, half: t.signal < FAMILY_SPLIT ? 1 : 2 };
    }).filter((t) => Number.isFinite(t.excess));
    const halves = [1, 2].map((h) => famSummary(list.filter((t) => t.half === h), fam.hold));
    const full = famSummary(list, fam.hold);
    const drawMeans = [];
    let meetA = 0;
    for (let d = 0; d < DRAWS; d++) {
      const drawn = [];
      for (const tr of list) {
        const pool = qualByDay.get(tr.signal) ?? [];
        if (pool.length < 2) continue;
        let got = null;
        for (let k = 0; k < 5 && !got; k++) {
          const c = pool[Math.floor(rng() * pool.length)];
          if (c.i === tr.i) continue;
          const st = stocks[c.i];
          const rt = S.trade2(st.days, st.close, c.t, c.atr, fam.hold);
          if (!rt) continue;
          got = { entryDay: rt.entryDay, excess: (DEBUG ? gauss() * 0.08 : rt.net) - tr.uni, half: tr.half };
        }
        if (got) drawn.push(got);
      }
      const all = weekly(drawn, (x) => x.excess);
      drawMeans.push(all.length ? H.mean(all) : Number.NaN);
      const okA = [1, 2].every((hh) => {
        const o = nw(weekly(drawn.filter((x) => x.half === hh), (x) => x.excess), Math.ceil(fam.hold / 5));
        return o.mean != null && o.mean > 0 && o.t != null && o.t >= 2;
      });
      if (okA) meetA++;
    }
    const finite = drawMeans.filter(Number.isFinite);
    const wFull = weekly(list, (t) => t.excess);
    const actual = wFull.length ? H.mean(wFull) : null;
    const pRandom = actual == null ? 1 : (1 + finite.filter((m) => m >= actual).length) / (finite.length + 1);
    const few = halves.some((h) => h.trades < 100);
    famOut.push({
      id: fam.id, n: fam.n, name: fam.name, rule: fam.rule, hold: fam.hold, engine: fam.engine,
      full, halves,
      last12: famSummary(list.filter((t) => t.signal >= HOLDOUT), fam.hold),
      withoutEarnings: fam.id === "FLAG" ? null : famSummary(list.filter((t) => !t.earn), fam.hold),
      earningsShare: r4(list.filter((t) => t.earn).length / Math.max(1, list.length)),
      random: { draws: finite.length, mean: r4(finite.length ? H.mean(finite) : null), p5: r4(quantile(finite, 0.05)), p95: r4(quantile(finite, 0.95)), pRandom: r4(pRandom), drawsMeetingA: meetA },
      skipped: famSkipped[fam.id],
      few,
      pFull: few ? 1 : pOne(full.nw?.t ?? null),
    });
    log(`${fam.id}: ${list.length} trades; excess ${full.meanExcess} t ${full.nw?.t}; halves ${halves.map((h) => h.nw?.t).join(" / ")}; random p ${r4(pRandom)}`);
  }

  // ------------------------------------------------------------------ the model matrices
  const NFt = S.NF;
  const X = new Float64Array(N * NFt);
  for (let r = 0; r < N; r++) X.set(Xparts[r], r * NFt);
  Xparts.length = 0;
  const y = Float64Array.from(rowMeta, (r) => r.y);
  const sub = (names) => {
    const k = names.length;
    const M = new Float64Array(N * k);
    const cols = names.map((nm) => S.FI[nm]);
    for (let r = 0; r < N; r++) for (let j = 0; j < k; j++) M[r * k + j] = X[r * NFt + cols[j]];
    return M;
  };
  const take = (M, k, rows) => {
    const o = new Float64Array(rows.length * k);
    for (let r = 0; r < rows.length; r++) o.set(M.subarray(rows[r] * k, rows[r] * k + k), r * k);
    return o;
  };
  const engineSpec = S.ENGINES.map((e) => {
    const names = S.featuresOf(e.id);
    return { id: e.id, names, k: names.length, M: sub(names), mono: names.map((nm) => S.FEATURES[S.FI[nm]].mono) };
  });
  const Mbase = sub(S.BASELINE);
  const kBase = S.BASELINE.length;
  const Mctx = sub(S.STACK_CONTEXT);
  const kStack = S.ENGINES.length + S.STACK_CONTEXT.length;
  const stackNames = [...S.ENGINES.map((e) => `engine:${e.id}`), ...S.STACK_CONTEXT];
  const Mh = sub(S.HORIZON_FEATURES);
  const kH = S.HORIZON_FEATURES.length;
  const evalRows = (exitOf) => rowMeta.map((r) => ({ day: r.day, symbol: r.sym, features: {}, exitDay: exitOf(r) }));
  const splits = walkForwardSplits(evalRows((r) => r.exitDay), { minTrainBlocks: 6, embargoDays: 7 });
  log(`ensemble splits: ${splits.length} months from ${splits[0]?.key}`);

  const oosLogit = engineSpec.map(() => new Float64Array(N).fill(Number.NaN));
  const oosGbt = engineSpec.map(() => new Float64Array(N).fill(Number.NaN));
  const engOut = engineSpec.map(() => new Float64Array(N).fill(Number.NaN));
  const formUsed = engineSpec.map(() => ({}));
  const baseRaw = new Float64Array(N).fill(Number.NaN);
  const baseP = new Float64Array(N).fill(Number.NaN);
  const baseRate = new Float64Array(N).fill(Number.NaN);
  const ensRaw = new Float64Array(N).fill(Number.NaN);
  const ensP = new Float64Array(N).fill(Number.NaN);
  const monthOfRow = rowMeta.map((r) => r.day.slice(0, 7));

  /** Which form an engine uses for a block starting at `start`, from rows already predicted out of sample. */
  const chooseForm = (e, start) => {
    let a = 0, b = 0, n = 0;
    const months = new Set();
    for (let i = 0; i < N; i++) {
      if (!Number.isFinite(oosLogit[e][i]) || !Number.isFinite(oosGbt[e][i]) || !(rowMeta[i].exitDay < start)) continue;
      a += logLoss(sig(oosLogit[e][i]), y[i]);
      b += logLoss(sig(oosGbt[e][i]), y[i]);
      n++;
      months.add(monthOfRow[i]);
    }
    return months.size >= 6 && n > 0 && b / n < a / n ? "gbt" : "logit";
  };
  /** Stack training rows for a block starting at `start`. */
  const stackTrain = (start) => {
    const cut = addDays(start, -7);
    const rows = [];
    const months = new Set();
    for (let i = 0; i < N; i++) {
      if (!Number.isFinite(engOut[0][i]) || !(rowMeta[i].exitDay < start) || rowMeta[i].day >= cut) continue;
      rows.push(i);
      months.add(monthOfRow[i]);
    }
    return months.size >= 6 ? rows : null;
  };
  const stackX = (rows) => {
    const o = new Float64Array(rows.length * kStack);
    for (let r = 0; r < rows.length; r++) {
      for (let e = 0; e < engineSpec.length; e++) o[r * kStack + e] = engOut[e][rows[r]];
      for (let j = 0; j < S.STACK_CONTEXT.length; j++) o[r * kStack + engineSpec.length + j] = Mctx[rows[r] * S.STACK_CONTEXT.length + j];
    }
    return o;
  };
  const isoOf = (ps, ys) => {
    const f = H.isotonicFit(ps, ys);
    return { knots: f.knots, values: f.values };
  };
  const seqRows = (n) => Int32Array.from({ length: n }, (_, k) => k);

  const fitBlock = (train, start, test) => {
    const ytr = Float64Array.from(train, (i) => y[i]);
    const out = { engines: [], baseline: null, baselineIso: null, stack: null, iso: null };
    engineSpec.forEach((e, k) => {
      const lg = S.fitLogit(e.names, e.M, e.k, y, train);
      const Xtr = take(e.M, e.k, train);
      const gb = H.gbtFit(Xtr, ytr, train.length, e.k, GBT_SEED, { ...GBT, monotone: e.mono });
      const use = chooseForm(k, start);
      if (test.length) {
        const Xte = take(e.M, e.k, test);
        const gp = H.gbtPredict(gb, Xte, test.length, e.k);
        test.forEach((i, q) => {
          oosLogit[k][i] = lg ? S.logitScore(lg, e.M, i * e.k) : Number.NaN;
          oosGbt[k][i] = gp[q];
          engOut[k][i] = use === "gbt" ? gp[q] : oosLogit[k][i];
        });
        formUsed[k][start.slice(0, 7)] = use;
      }
      out.engines.push({ id: e.id, names: e.names, logit: lg, gbt: gb, use });
    });
    const bl = S.fitLogit(S.BASELINE, Mbase, kBase, y, train);
    const blIso = isoOf(Float64Array.from(train, (i) => S.logitP(bl, Mbase, i * kBase)), ytr);
    const br = H.mean(ytr);
    for (const i of test) {
      baseRaw[i] = S.logitP(bl, Mbase, i * kBase);
      baseP[i] = S.isoApply(blIso, baseRaw[i]);
      baseRate[i] = br;
    }
    out.baseline = bl;
    out.baselineIso = blIso;
    return out;
  };
  const fitStack = (start, test) => {
    const rows = stackTrain(start);
    if (!rows) return null;
    const Xs = stackX(rows);
    const ys = Float64Array.from(rows, (i) => y[i]);
    const st = S.fitLogit(stackNames, Xs, kStack, ys, seqRows(rows.length));
    if (!st) return null;
    const iso = isoOf(Float64Array.from(rows, (_, r) => S.logitP(st, Xs, r * kStack)), ys);
    if (test.length) {
      const Xt = stackX(test);
      test.forEach((i, q) => {
        ensRaw[i] = S.logitP(st, Xt, q * kStack);
        ensP[i] = S.isoApply(iso, ensRaw[i]);
      });
    }
    return { stack: st, iso, rows: rows.length };
  };
  for (const [k, s] of splits.entries()) {
    fitBlock(s.train, s.start, s.test);
    const st = fitStack(s.start, s.test);
    if (k % 6 === 0) log(`month ${s.key}: train ${s.train.length}, test ${s.test.length}, forms ${engineSpec.map((_, e) => formUsed[e][s.key]).join("/")}, stack ${st ? st.rows : "not yet"}`);
  }

  // ------------------------------------------------------------------ ensemble arms
  const byDate = new Map();
  for (let i = 0; i < N; i++) {
    if (!byDate.has(rowMeta[i].day)) byDate.set(rowMeta[i].day, []);
    byDate.get(rowMeta[i].day).push(i);
  }
  const dates = [...byDate.keys()].sort();
  const symCmp = (a, b) => (rowMeta[a].sym < rowMeta[b].sym ? -1 : 1);
  const topBy = (rows, score, n) => rows.filter((i) => Number.isFinite(score[i])).sort((a, b) => score[b] - score[a] || symCmp(a, b)).slice(0, n);
  const meanNet = (rows) => (rows.length ? rows.reduce((s, i) => s + rowMeta[i].net, 0) / rows.length : Number.NaN);
  const rngE = H.mulberry32(SEED_ENS);
  const armReport = (pick, basePick, split, seedRng, scoredOnly) => {
    const series = []; // { day, top, uni, base, n, rows }
    for (const d of dates) {
      const rows = byDate.get(d);
      if (scoredOnly && !Number.isFinite(ensRaw[rows[0]])) continue;
      const top = pick(rows);
      if (!top.length) continue;
      const bp = basePick ? basePick(rows, top.length) : [];
      series.push({ day: d, rows, top, topNet: meanNet(top), uni: meanNet(rows), base: bp.length ? meanNet(bp) : Number.NaN });
    }
    const diffU = series.map((s) => s.topNet - s.uni);
    const diffB = series.map((s) => s.topNet - s.base);
    const part = (f) => {
      const idx = series.map((s, k) => (f(s.day) ? k : -1)).filter((k) => k >= 0);
      return { dates: idx.length, from: idx.length ? series[idx[0]].day : null, to: idx.length ? series[idx.at(-1)].day : null, vsUniverse: nw(idx.map((k) => diffU[k]), 4), vsBaseline: basePick ? nw(idx.map((k) => diffB[k]), 4) : null, meanNet: r4(H.mean(idx.map((k) => series[k].topNet))), meanUniverse: r4(H.mean(idx.map((k) => series[k].uni))) };
    };
    const full = part(() => true);
    const halves = [part((d) => d < split), part((d) => d >= split)];
    const holdout = part((d) => d >= HOLDOUT);
    // random entries
    const actual = H.mean(diffU);
    let ge = 0;
    const dm = [];
    for (let k = 0; k < DRAWS; k++) {
      let s = 0;
      for (const sr of series) {
        let t = 0;
        for (let q = 0; q < sr.top.length; q++) t += rowMeta[sr.rows[Math.floor(seedRng() * sr.rows.length)]].net;
        s += t / sr.top.length - sr.uni;
      }
      const m = s / series.length;
      dm.push(m);
      if (m >= actual) ge++;
    }
    const all = series.flatMap((s) => s.top);
    const sectors = {};
    for (const i of all) sectors[rowMeta[i].fund ?? "other"] = (sectors[rowMeta[i].fund ?? "other"] ?? 0) + 1;
    const ds = H.deflatedSharpe(diffU, 18);
    const worstK = diffU.indexOf(Math.min(...diffU));
    return {
      full, halves, holdout,
      pRandom: r4((1 + ge) / (DRAWS + 1)),
      random: { mean: r5(H.mean(dm)), p5: r5(quantile(dm, 0.05)), p95: r5(quantile(dm, 0.95)) },
      picks: all.length,
      hitRate: r4(all.filter((i) => rowMeta[i].reason === "target").length / all.length),
      stopRate: r4(all.filter((i) => rowMeta[i].reason === "stop").length / all.length),
      winRate: r4(all.filter((i) => rowMeta[i].net > 0).length / all.length),
      meanExcessSpy: r4(H.mean(all.map((i) => rowMeta[i].net - rowMeta[i].spy))),
      worstDate: series.length ? { day: series[worstK].day, diff: r4(diffU[worstK]) } : null,
      worstFall: r4(worstFall(diffU)),
      longestLosingDates: longestLosing(diffU),
      deflatedSharpe: ds ? { sr: r4(ds.sr), sr0: r4(ds.sr0), dsr: r4(ds.dsr) } : null,
      sectors,
      pFull: pOne(full.vsUniverse.t),
      series: series.map((s) => [s.day, r4(s.topNet), r4(s.uni), r4(s.base)]),
    };
  };
  const pickL = (rows) => topBy(topBy(rows, baseRaw, S.R2.prescreen), ensRaw, S.R2.top);
  const pickU = (rows) => topBy(rows, ensRaw, Math.ceil(rows.filter((i) => Number.isFinite(ensRaw[i])).length / 10));
  const armL = armReport(pickL, (rows, n) => topBy(rows, baseRaw, n), ENSEMBLE_SPLIT, rngE, true);
  const armU = armReport(pickU, (rows, n) => topBy(rows, baseRaw, n), ENSEMBLE_SPLIT, rngE, true);
  log(`arm L: vs universe ${armL.full.vsUniverse.mean} t ${armL.full.vsUniverse.t} (halves ${armL.halves.map((h) => h.vsUniverse.t).join(" / ")}), vs baseline t ${armL.full.vsBaseline.t}, random p ${armL.pRandom}`);
  log(`arm U: vs universe ${armU.full.vsUniverse.mean} t ${armU.full.vsUniverse.t} (halves ${armU.halves.map((h) => h.vsUniverse.t).join(" / ")}), vs baseline t ${armU.full.vsBaseline.t}, random p ${armU.pRandom}`);
  // probability quality
  const scored = [];
  for (let i = 0; i < N; i++) if (Number.isFinite(ensP[i])) scored.push(i);
  const probReport = (ps) => {
    const idx = scored.filter((i) => Number.isFinite(ps[i]));
    const perDate = new Map();
    for (const i of idx) {
      const cur = perDate.get(rowMeta[i].day) ?? [0, 0, 0];
      cur[0] += brier(baseRate[i], y[i]) - brier(ps[i], y[i]);
      cur[1] += logLoss(baseRate[i], y[i]) - logLoss(ps[i], y[i]);
      cur[2]++;
      perDate.set(rowMeta[i].day, cur);
    }
    const ds = [...perDate.keys()].sort();
    return { rows: idx.length, auc: r4(auc(idx.map((i) => ps[i]), idx.map((i) => y[i]))), brierGain: nw(ds.map((d) => perDate.get(d)[0] / perDate.get(d)[2]), 4), logLossGain: nw(ds.map((d) => perDate.get(d)[1] / perDate.get(d)[2]), 4) };
  };
  const calib = equalBins(scored.map((i) => ensP[i]), scored.map((i) => y[i]));
  const calibOk = calib.every((b) => Math.abs(b.gap) <= 0.03);
  const enginesReport = engineSpec.map((e, k) => {
    const idx = [];
    for (let i = 0; i < N; i++) if (Number.isFinite(engOut[k][i])) idx.push(i);
    const forms = Object.values(formUsed[k]);
    return {
      id: e.id, features: e.names,
      aucUsed: r4(auc(idx.map((i) => engOut[k][i]), idx.map((i) => y[i]))),
      aucLogit: r4(auc(idx.map((i) => oosLogit[k][i]), idx.map((i) => y[i]))),
      aucTrees: r4(auc(idx.map((i) => oosGbt[k][i]), idx.map((i) => y[i]))),
      monthsTrees: forms.filter((f) => f === "gbt").length, months: forms.length,
    };
  });

  // ------------------------------------------------------------------ checklist
  const score = Float64Array.from(rowMeta, (r) => r.score);
  const rs63 = Float64Array.from({ length: N }, (_, i) => X[i * NFt + S.FI.rs63]);
  const rngC = H.mulberry32(SEED_CHK);
  const pickChk = (rows) => rows.slice().sort((a, b) => score[b] - score[a] || (Number.isFinite(rs63[b]) ? rs63[b] : -9) - (Number.isFinite(rs63[a]) ? rs63[a] : -9) || symCmp(a, b)).slice(0, S.R2.top);
  const chkTop = armReport(pickChk, null, FAMILY_SPLIT, rngC, false);
  const chkBand = armReport((rows) => rows.filter((i) => score[i] >= 80), null, FAMILY_SPLIT, H.mulberry32(SEED_CHK + 1), false);
  const bandStats = S.CHECKLIST_BANDS.map((b, k) => {
    const hi = k === 0 ? 101 : S.CHECKLIST_BANDS[k - 1].min;
    const idx = [];
    for (let i = 0; i < N; i++) if (score[i] >= b.min && score[i] < hi) idx.push(i);
    return { band: b.name, rows: idx.length, share: r4(idx.length / N), meanNet: r4(meanNet(idx)), hitRate: r4(idx.filter((i) => y[i]).length / Math.max(1, idx.length)) };
  });
  const scoreDeciles = (() => {
    const idx = Array.from({ length: N }, (_, i) => i).sort((a, b) => score[a] - score[b]);
    const out = [];
    for (let b = 0; b < 10; b++) {
      const part = idx.slice(Math.floor((b * N) / 10), Math.floor(((b + 1) * N) / 10));
      out.push({ from: score[part[0]], to: score[part.at(-1)], meanNet: r4(meanNet(part)), hitRate: r4(part.filter((i) => y[i]).length / part.length) });
    }
    return out;
  })();
  const partNames = S.checklist(new Float64Array(S.NF)).parts.map((p) => ({ id: p.id, name: p.name, max: p.max }));
  const partsReport = partNames.map((p, k) => {
    const full = [], none = [];
    for (let i = 0; i < N; i++) {
      if (rowMeta[i].parts[k] === p.max) full.push(i);
      else if (rowMeta[i].parts[k] === 0) none.push(i);
    }
    return { ...p, fullRows: full.length, fullMeanNet: r4(meanNet(full)), noneRows: none.length, noneMeanNet: r4(meanNet(none)) };
  });
  // checklist TOP against the ensemble's list, on the dates both exist
  const lByDay = new Map(armL.series.map((s) => [s[0], s[1]]));
  const chkVsEns = nw(chkTop.series.filter((s) => lByDay.has(s[0])).map((s) => s[1] - lByDay.get(s[0])), 4);
  log(`checklist TOP: vs universe ${chkTop.full.vsUniverse.mean} t ${chkTop.full.vsUniverse.t} (halves ${chkTop.halves.map((h) => h.vsUniverse.t).join(" / ")}); band 80+ rows ${bandStats[0].rows}; vs ensemble ${chkVsEns.mean} t ${chkVsEns.t}`);

  // ------------------------------------------------------------------ horizons
  const hSplits = walkForwardSplits(evalRows((r) => r.winEnd), { minTrainBlocks: 6, embargoDays: 7 });
  const targets = S.HORIZON_TARGETS.map((t) => ({ ...t, yv: Float64Array.from(hy, (h) => h.y[t.id]), p: new Float64Array(N).fill(Number.NaN), base: new Float64Array(N).fill(Number.NaN) }));
  const r20 = Float64Array.from(hy, (h) => h.r20);
  const vAhead = Float64Array.from(hy, (h) => Math.log(h.rv20 / 20 + 1e-10));
  const atrPct = Float64Array.from({ length: N }, (_, i) => X[i * NFt + S.FI.atr_pct]);
  const retPred = new Float64Array(N).fill(Number.NaN), retBase = new Float64Array(N).fill(Number.NaN), retLo = new Float64Array(N).fill(Number.NaN), retHi = new Float64Array(N).fill(Number.NaN);
  const harPred = new Float64Array(N).fill(Number.NaN);
  const SQ20 = Math.sqrt(20);
  const fitRet = (train) => {
    const k = kH;
    const mu = new Array(k).fill(0), sd = new Array(k).fill(1);
    for (let j = 0; j < k; j++) {
      const v = [];
      for (const i of train) if (Number.isFinite(Mh[i * k + j])) v.push(Mh[i * k + j]);
      mu[j] = v.length ? H.mean(v) : 0;
      const s = H.sd(v);
      sd[j] = s > 0 ? s : 1;
    }
    const z = (i, j) => {
      const v = Mh[i * k + j];
      return Number.isFinite(v) ? Math.max(-5, Math.min(5, (v - mu[j]) / sd[j])) : 0;
    };
    const A = new Float64Array(train.length * (k + 1));
    const yy = new Float64Array(train.length);
    train.forEach((i, r) => {
      A[r * (k + 1)] = 1;
      for (let j = 0; j < k; j++) A[r * (k + 1) + 1 + j] = z(i, j);
      yy[r] = r20[i];
    });
    const w = Array.from(H.ridgeFit(A, yy, train.length, k + 1, 1));
    const pred = (i) => {
      let s = w[0];
      for (let j = 0; j < k; j++) s += w[1 + j] * z(i, j);
      return s;
    };
    const res = [];
    for (const i of train) if (atrPct[i] > 0) res.push((r20[i] - pred(i)) / (atrPct[i] * SQ20));
    return { mu, sd, w, q10: quantile(res, 0.1), q90: quantile(res, 0.9), pred };
  };
  const fitHar = (train) => {
    const rows = train.filter((i) => rowMeta[i].har.every((x) => x != null));
    const A = new Float64Array(rows.length * 4);
    const yy = new Float64Array(rows.length);
    rows.forEach((i, r) => {
      A[r * 4] = 1;
      A[r * 4 + 1] = rowMeta[i].har[0];
      A[r * 4 + 2] = rowMeta[i].har[1];
      A[r * 4 + 3] = rowMeta[i].har[2];
      yy[r] = vAhead[i];
    });
    return Array.from(H.olsFit(A, yy, rows.length, 4));
  };
  const fitHorizons = (train, test) => {
    const out = { horizons: [], ret: null, har: null };
    for (const tg of targets) {
      const lg = S.fitLogit(S.HORIZON_FEATURES, Mh, kH, tg.yv, train);
      const ytr = Float64Array.from(train, (i) => tg.yv[i]);
      const iso = isoOf(Float64Array.from(train, (i) => S.logitP(lg, Mh, i * kH)), ytr);
      const br = H.mean(ytr);
      for (const i of test) {
        tg.p[i] = S.isoApply(iso, S.logitP(lg, Mh, i * kH));
        tg.base[i] = br;
      }
      out.horizons.push({ id: tg.id, label: tg.label, logit: lg, iso, baseRate: br });
    }
    const rr = fitRet(train);
    const rb = H.mean(train.map((i) => r20[i]));
    for (const i of test) {
      retPred[i] = rr.pred(i);
      retBase[i] = rb;
      if (atrPct[i] > 0) {
        retLo[i] = retPred[i] + rr.q10 * atrPct[i] * SQ20;
        retHi[i] = retPred[i] + rr.q90 * atrPct[i] * SQ20;
      }
    }
    out.ret = { mu: rr.mu, sd: rr.sd, w: rr.w, q10: rr.q10, q90: rr.q90 };
    const hw = fitHar(train);
    for (const i of test) {
      const h = rowMeta[i].har;
      if (h.every((x) => x != null)) harPred[i] = hw[0] + hw[1] * h[0] + hw[2] * h[1] + hw[3] * h[2];
    }
    out.har = hw;
    return out;
  };
  for (const s of hSplits) fitHorizons(s.train, s.test);
  log(`horizons: ${hSplits.length} months from ${hSplits[0]?.key}`);
  const perDateGain = (gain, ok) => {
    const by = new Map();
    for (let i = 0; i < N; i++) {
      if (!ok(i)) continue;
      const cur = by.get(rowMeta[i].day) ?? [0, 0];
      cur[0] += gain(i);
      cur[1]++;
      by.set(rowMeta[i].day, cur);
    }
    const ds = [...by.keys()].sort();
    const xs = ds.map((d) => by.get(d)[0] / by.get(d)[1]);
    const part = (f) => nw(xs.filter((_, k) => f(ds[k])), 4);
    return { full: part(() => true), halves: [part((d) => d < HORIZON_SPLIT), part((d) => d >= HORIZON_SPLIT)], last12: part((d) => d >= HOLDOUT), dates: ds.length };
  };
  const horizonArms = targets.map((tg) => {
    const ok = (i) => Number.isFinite(tg.p[i]);
    const idx = [];
    for (let i = 0; i < N; i++) if (ok(i)) idx.push(i);
    const g = perDateGain((i) => brier(tg.base[i], tg.yv[i]) - brier(tg.p[i], tg.yv[i]), ok);
    const cal = equalBins(idx.map((i) => tg.p[i]), idx.map((i) => tg.yv[i]));
    return { id: tg.id, label: tg.label, kind: "chance", rows: idx.length, baseRate: r4(H.mean(idx.map((i) => tg.yv[i]))), auc: r4(auc(idx.map((i) => tg.p[i]), idx.map((i) => tg.yv[i]))), gain: g, calibration: cal, calibrated: cal.every((b) => Math.abs(b.gap) <= 0.03), pFull: pOne(g.full.t) };
  });
  {
    const ok = (i) => Number.isFinite(retPred[i]);
    const g = perDateGain((i) => (r20[i] - retBase[i]) ** 2 - (r20[i] - retPred[i]) ** 2, ok);
    let a = 0, b = 0;
    for (let i = 0; i < N; i++) if (ok(i)) {
      a += (r20[i] - retBase[i]) ** 2;
      b += (r20[i] - retPred[i]) ** 2;
    }
    horizonArms.push({ id: "ret20", label: "Expected 20-session return", kind: "return", gain: g, relMse: r4(1 - b / a), pFull: pOne(g.full.t) });
    const cov = (f) => {
      let n = 0, k = 0, w = 0;
      for (let i = 0; i < N; i++) {
        if (!Number.isFinite(retLo[i]) || !f(rowMeta[i].day)) continue;
        n++;
        if (r20[i] >= retLo[i] && r20[i] <= retHi[i]) k++;
        w += retHi[i] - retLo[i];
      }
      return { rows: n, coverage: r4(k / Math.max(1, n)), meanWidth: r4(w / Math.max(1, n)) };
    };
    horizonArms.push({ id: "interval80", label: "80% interval of the 20-session return", kind: "interval", full: cov(() => true), halves: [cov((d) => d < HORIZON_SPLIT), cov((d) => d >= HORIZON_SPLIT)], last12: cov((d) => d >= HOLDOUT) });
    const okH = (i) => Number.isFinite(harPred[i]);
    const gh = perDateGain((i) => (vAhead[i] - rowMeta[i].har[2]) ** 2 - (vAhead[i] - harPred[i]) ** 2, okH);
    let c = 0, d = 0;
    for (let i = 0; i < N; i++) if (okH(i)) {
      c += (vAhead[i] - rowMeta[i].har[2]) ** 2;
      d += (vAhead[i] - harPred[i]) ** 2;
    }
    horizonArms.push({ id: "har", label: "Expected swing over 20 sessions (HAR)", kind: "volatility", gain: gh, relMse: r4(1 - d / c), pFull: pOne(gh.full.t) });
  }
  {
    const ps = horizonArms.filter((a) => a.pFull != null).map((a) => a.pFull);
    const bhH = H.benjaminiHochberg(ps, 0.1);
    let k = 0;
    for (const a of horizonArms) {
      if (a.kind === "interval") {
        a.passed = a.halves.every((h) => h.coverage >= 0.77 && h.coverage <= 0.83);
        a.verdict = a.passed ? "passed" : "did not pass";
        continue;
      }
      a.pBH = r4(bhH.adjusted[k]);
      const bh = bhH.survives[k];
      k++;
      const tOk = a.gain.halves.every((h) => h.mean != null && h.mean > 0 && h.t != null && h.t >= 2);
      a.pFull = r4(a.pFull);
      a.bars = { halves: tOk, bh, calibrated: a.kind === "chance" ? a.calibrated : null };
      a.passed = tOk && bh && (a.kind !== "chance" || a.calibrated);
      a.verdict = a.passed ? "passed" : a.kind === "chance" && tOk && bh ? "not calibrated" : "no better than the base rate";
    }
  }
  const toTarget = Object.fromEntries(["hit3", "hit5", "hit10"].map((id) => {
    const v = hy.map((h) => h.toTarget[id]).filter((x) => x != null);
    return [id, { reached: r4(v.length / N), medianSessions: quantile(v, 0.5) }];
  }));
  for (const a of horizonArms) log(`horizon ${a.id}: ${a.verdict}${a.gain ? ` (gain t ${a.gain.full.t}, halves ${a.gain.halves.map((h) => h.t).join(" / ")})` : ` (coverage ${a.halves.map((h) => h.coverage).join(" / ")})`}`);

  // ------------------------------------------------------------------ one multiple-testing family, verdicts
  const old = swingHistory.families.map((f) => ({ id: `old:${f.id}`, p: f.pFull }));
  const members = [
    ...famOut.filter((f) => f.id !== "FLAG").map((f) => ({ id: f.id, p: f.pFull })),
    { id: "FLAG", p: famOut.find((f) => f.id === "FLAG").pFull },
    { id: "checklist", p: chkTop.pFull },
    { id: "ensemble-L", p: armL.pFull },
    { id: "ensemble-U", p: armU.pFull },
    ...old,
  ];
  const bh = H.benjaminiHochberg(members.map((m) => m.p), 0.1);
  const bhOf = (id) => {
    const k = members.findIndex((m) => m.id === id);
    return { pBH: r4(bh.adjusted[k]), survives: bh.survives[k] };
  };
  for (const f of famOut) {
    const b = bhOf(f.id);
    f.pFull = r4(f.pFull);
    f.pBH = b.pBH;
    const a = f.halves.every((h) => h.nw?.mean != null && h.nw.mean > 0 && h.nw.t != null && h.nw.t >= 2);
    const voided = f.random.drawsMeetingA / Math.max(1, f.random.draws) > 0.07;
    f.bars = { a, b: f.random.pRandom <= 0.05, c: b.survives, d: !f.few };
    f.verdict = f.few ? "too few to tell" : voided ? "void" : a && f.bars.b && f.bars.c ? "passed" : "did not pass";
  }
  const armVerdict = (arm, id) => {
    const b = bhOf(id);
    const a = arm.halves.every((h) => h.vsUniverse.mean != null && h.vsUniverse.mean > 0 && h.vsUniverse.t != null && h.vsUniverse.t >= 2);
    const c = arm.halves.every((h) => h.vsBaseline && h.vsBaseline.mean != null && h.vsBaseline.mean > 0 && h.vsBaseline.t != null && h.vsBaseline.t >= 2);
    const bars = { a, b: arm.pRandom <= 0.05, c, d: calibOk, e: b.survives, f: arm.holdout.vsUniverse.mean != null && arm.holdout.vsUniverse.mean > 0 };
    const verdict = Object.values(bars).every(Boolean) ? "passed" : !a || !bars.b || !bars.e || !bars.f ? "no better than the universe" : !c ? "no better than the simple model" : "not calibrated";
    return { ...arm, pFull: r4(arm.pFull), pBH: b.pBH, bars, verdict };
  };
  const L = armVerdict(armL, "ensemble-L");
  const U = armVerdict(armU, "ensemble-U");
  const chkB = bhOf("checklist");
  const chkA = chkTop.halves.every((h) => h.vsUniverse.mean != null && h.vsUniverse.mean > 0 && h.vsUniverse.t != null && h.vsUniverse.t >= 2);
  const bandRows = bandStats[0].rows;
  const bandOk = bandRows < 100 ? true : chkBand.full.vsUniverse.mean != null && chkBand.full.vsUniverse.mean > 0;
  const chkVerdict = chkA && chkTop.pRandom <= 0.05 && chkB.survives && bandOk ? "passed" : "did not pass";
  log(`verdicts: families ${famOut.map((f) => `${f.id} ${f.verdict}`).join(", ")}; checklist ${chkVerdict}; ensemble L ${L.verdict}, U ${U.verdict}`);

  // ------------------------------------------------------------------ the frozen model (the last walk-forward fit)
  const all = Array.from({ length: N }, (_, i) => i);
  const endStart = addDays(CUTOFF, 1);
  const last = fitBlock(all, endStart, []);
  // The final stack needs the engines' out-of-sample outputs, which exist for the scored months only.
  const lastStack = fitStack(endStart, []);
  const lastH = fitHorizons(all, []);
  const gbtPlain = (m) => ({ base: m.base, rate: m.rate, loss: m.loss, edges: [], trees: m.trees });
  const model = {
    trainedThrough: rowMeta.reduce((m, r) => (r.day > m ? r.day : m), ""),
    rows: N,
    baseline: last.baseline,
    baselineIso: last.baselineIso,
    engines: last.engines.map((e) => ({ id: e.id, names: e.names, logit: e.logit, gbt: e.use === "gbt" ? gbtPlain(e.gbt) : null, use: e.use })),
    stack: lastStack?.stack ?? null,
    iso: lastStack?.iso ?? null,
    horizons: lastH.horizons,
    ret: lastH.ret,
    har: lastH.har,
  };

  const result = {
    generatedAt: new Date().toISOString(),
    registerHashes: hashes,
    data: {
      stocks: stocks.length, listed: files.length, from: FIRST_SIGNAL, cutoff: CUTOFF, survivorsOnly: true, cost: S.R2.cost,
      qualifyingStockDays: [...qualByDay.values()].reduce((s, x) => s + x.length, 0), decisionRows: N, decisionDates: dates.length,
      baseRate: r4(H.mean(y)), meanNet: r4(H.mean(rowMeta.map((r) => r.net))), meanSpy: r4(H.mean(rowMeta.map((r) => r.spy))),
      coverage: Object.fromEntries(S.FEATURES.map((f, j) => [f.id, r4(coverage[j] / Math.max(1, nFeat))])),
      notOnFile: ["options IV and skew", "dark-pool share", "insider and congress trades", "13F changes", "news count and tone", "8-K items", "analysts' earnings surprise"],
    },
    families: { registerId: S.FAMILIES_ID, split: FAMILY_SPLIT, draws: DRAWS, seed: SEED_FAM, arms: famOut.filter((f) => f.id !== "FLAG") },
    flagship: { registerId: S.FLAGSHIP_ID, ...famOut.find((f) => f.id === "FLAG") },
    checklist: { registerId: S.CHECKLIST_ID, verdict: chkVerdict, split: FAMILY_SPLIT, pFull: r4(chkTop.pFull), pBH: chkB.pBH, top: { ...chkTop, pFull: r4(chkTop.pFull) }, band80: { ...chkBand, pFull: r4(chkBand.pFull), series: undefined }, bands: bandStats, deciles: scoreDeciles, parts: partsReport, vsEnsemble: chkVsEns },
    ensemble: {
      registerId: S.ENSEMBLE_ID, verdict: L.verdict, split: ENSEMBLE_SPLIT, holdoutFrom: HOLDOUT,
      scoredRows: scored.length, scoredFrom: scored.length ? rowMeta[scored[0]].day : null,
      L, U,
      quality: { ensemble: probReport(ensP), baseline: probReport(baseP) },
      calibration: calib, calibrated: calibOk,
      engines: enginesReport,
      stackWeights: model.stack ? Object.fromEntries(stackNames.map((nm, j) => [nm, r4(model.stack.beta[j + 1])])) : null,
    },
    horizons: { registerId: S.HORIZONS_ID, split: HORIZON_SPLIT, arms: horizonArms, toTarget },
    bhFamily: { name: S.FAMILY_BH, q: 0.1, members: members.map((m, k) => ({ id: m.id, p: r4(m.p), pBH: r4(bh.adjusted[k]), survives: bh.survives[k] })) },
  };
  if (DEBUG) {
    log("DEBUG run (outcomes were noise): nothing written");
    log(JSON.stringify({ L: L.full, U: U.full, model: { engines: model.engines.map((e) => e.use), stack: !!model.stack, horizons: model.horizons.length } }).slice(0, 800));
    return;
  }
  writeFileSync(OUT, `// Generated by \`node --experimental-strip-types scripts/backtest-swing2.mjs\`. Do not edit by hand.\n/** Results of the swing round 2 register entries (2026-12-08-sw2-*): families, the owner's combination, the checklist, the ensemble and the per-asset horizons, on today's listings (survivors only), after a 0.5% round trip. */\nexport const swing2Results = ${JSON.stringify(result, null, 1)};\n${EXPORTS}`);
  writeFileSync(OUT_MODEL, `// Generated by \`node --experimental-strip-types scripts/backtest-swing2.mjs\`. Do not edit by hand.\n// The frozen model of register entry ${S.ENSEMBLE_ID}: the last walk-forward fit, on every decision row with a\n// complete label at the cutoff. The nightly step scores with it; it is not refitted while the forward record runs.\nimport type { FrozenModel } from "./swing2.ts";\n\nexport const swing2Model = ${JSON.stringify(model)} as unknown as FrozenModel;\n`);
  log(`wrote ${OUT} and ${OUT_MODEL}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
