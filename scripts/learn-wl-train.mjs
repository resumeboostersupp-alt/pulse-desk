// learn1: the winners and losers model's walk-forward history test and the fit the site rates stocks with.
// Register 2026-12-14-learn1-wl-model-history (written before this script first ran on the data). Runs in GitHub
// Actions only (.github/workflows/learn1-model.yml) on the builders' encrypted daily-chart cache, decrypted there; no
// market-data host is asked. Every number it uses is fixed in src/lib/learn/wl-model.ts (WL).
//
//   node --max-old-space-size=12288 --experimental-strip-types scripts/learn-wl-train.mjs <out-dir>
//   LEARN_SMOKE=1 ... runs the mechanics on made-up random walks (small) and writes the same files, marked smoke.
//
// Writes <out-dir>/wl-results.json and <out-dir>/wl-model-results.ts (the kept copy: src/lib/learn/wl-model-results.ts,
// copied from the artifact unchanged).
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { argv } from "node:process";
import * as W from "../src/lib/learn/wl-model.ts";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = (process.env.PULSE_CACHE ?? here("../data/cache")).replace(/\/?$/, "/");
const SMOKE = process.env.LEARN_SMOKE === "1";
const OUT = process.argv[2] ?? here("../data/learn-out");
const t0 = Date.now();
let SPY_SOURCE = "made-up (smoke)";
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const L = W.WL;
const GBT = SMOKE ? { ...L.gbt, trees: 8, minLeaf: 50 } : L.gbt;
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);

function entryHash() {
  const reg = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === W.WL_REGISTER_ID);
  if (!e) throw new Error(`register entry ${W.WL_REGISTER_ID} is missing: register before running`);
  return createHash("sha256").update(JSON.stringify(e)).digest("hex");
}

// ------------------------------------------------------------------ loaders (the cache's Yahoo daily charts)
export function yahooBars(path, adj = false) {
  let j;
  try { j = JSON.parse(readFileSync(path, "utf8")); } catch { return null; }
  // Some cache files keep a chart as [day, close] pairs (below-line-swing-yahoo-SPY.json): no volume.
  if (Array.isArray(j)) {
    const pairs = j.filter((p) => Array.isArray(p) && typeof p[0] === "string" && p[1] > 0 && Number.isFinite(p[1])).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const d = [], c = [];
    for (const [day, close] of pairs) if (!d.length || day.slice(0, 10) > d[d.length - 1]) { d.push(day.slice(0, 10)); c.push(close); }
    return d.length ? { d, c: Float64Array.from(c), v: new Float64Array(d.length) } : null;
  }
  const res = j?.chart?.result?.[0];
  const ts = res?.timestamp, q = res?.indicators?.quote?.[0];
  if (!Array.isArray(ts) || !q?.close) return null;
  const ac = res?.indicators?.adjclose?.[0]?.adjclose;
  const off = Number(res?.meta?.gmtoffset ?? 0);
  const d = [], c = [], v = [];
  let last = "";
  for (let i = 0; i < ts.length; i++) {
    const cc = adj && ac ? ac[i] : q.close[i];
    if (!(cc > 0) || !Number.isFinite(cc)) continue;
    const day = new Date((ts[i] + off) * 1000).toISOString().slice(0, 10);
    if (day <= last) continue;
    last = day;
    d.push(day); c.push(cc); v.push(q.volume?.[i] > 0 ? q.volume[i] : 0);
  }
  return d.length ? { d, c: Float64Array.from(c), v: Float64Array.from(v) } : null;
}

function fakeBars(n, seed, drift = 0) {
  const R = W.rng(seed);
  const norm = () => Math.sqrt(-2 * Math.log(R() + 1e-12)) * Math.cos(2 * Math.PI * R());
  const d = [], c = [], v = [];
  let x = 5 + 60 * R();
  let t = Date.parse("2021-12-02T00:00:00Z");
  const sig = 0.01 + 0.03 * R();
  // LEARN_SMOKE_PLANT=1: a planted edge (the swingier a made-up stock, the more it drifts up) the walk must find.
  const plant = process.env.LEARN_SMOKE_PLANT === "1" && seed !== 7 ? 0.004 * (sig - 0.025) / 0.015 : 0;
  for (let i = 0; i < n; i++) {
    while ([0, 6].includes(new Date(t).getUTCDay())) t += 86_400_000;
    x *= Math.exp(drift + plant + sig * norm());
    d.push(new Date(t).toISOString().slice(0, 10)); c.push(x); v.push(2e5 * (1 + R()));
    t += 86_400_000;
  }
  return { d, c: Float64Array.from(c), v: Float64Array.from(v) };
}

export function loadPanel() {
  let series, spy;
  if (SMOKE) {
    series = Array.from({ length: 260 }, (_, j) => ({ id: `S${j}`, ...fakeBars(Number(process.env.LEARN_SMOKE_DAYS ?? 820), 100 + j) }));
    spy = fakeBars(Number(process.env.LEARN_SMOKE_DAYS ?? 820), 7, 0.0003);
  } else {
    const files = readdirSync(CACHE).filter((f) => /^cheap-stocks-yahoo-.+\.json$/.test(f));
    series = [];
    for (const f of files) {
      const s = yahooBars(CACHE + f);
      const id = f.slice("cheap-stocks-yahoo-".length, -5);
      if (s && id !== "SPY") series.push({ id, ...s });
    }
    log(`stocks: ${series.length} of ${files.length} files read`);
    // SPY: the first of these chart files the cache holds (register 2026-12-14-learn1-wl-model-history and its two
    // addenda), adjusted closes where the file has them, else split-adjusted closes.
    for (const f of ["xasset-yahoo-SPY.json", "cheap-stocks-yahoo-SPY.json", "below-line-swing-yahoo-SPY.json"]) {
      spy = yahooBars(`${CACHE}${f}`, true);
      if (spy) { SPY_SOURCE = `${f} (adjusted closes where the file has them, else its closes as stored)`; break; }
    }
    if (!spy) throw new Error("no SPY chart in the cache");
    log(`SPY: ${SPY_SOURCE}, ${spy.d.length} sessions, ${spy.d[0]} to ${spy.d[spy.d.length - 1]}`);
  }
  const master = spy.d;
  const mIdx = new Map(master.map((d, i) => [d, i]));
  for (const s of series) {
    s.mi = Int32Array.from(s.d, (d) => mIdx.get(d) ?? -1);
    s.at = new Int32Array(master.length).fill(-1);
    s.mi.forEach((m, i) => { if (m >= 0) s.at[m] = i; });
    s.spy = Float64Array.from(s.mi, (m) => (m >= 0 ? spy.c[m] : NaN));
  }
  return { series, spy, master };
}

/** A row's round-trip cost: the champion's (0.5%, 1% under $5) unless the rows carry their own (learn2 only). */
export const costAt = (rows, i) => (rows.cost ? rows.cost[i] : W.costOf(rows.close[i]));

export function medianDollarVol(s, t) {
  const dv = [];
  for (let i = t - 19; i <= t; i++) dv.push(s.c[i] * s.v[i]);
  dv.sort((a, b) => a - b);
  return (dv[9] + dv[10]) / 2;
}

/** Every decision date's eligible rows: ranks, close, and the excess return over SPY at each horizon.
 *  `extra` (challengers only, 2026-12-19 entries) adds stock-level inputs (ranked like the 21) and market-level inputs
 *  (not ranked) after the 21; without it the rows are the champion's, unchanged. */
export function buildRows(panel, extra = null) {
  const { series, spy, master } = panel;
  const dates = [];
  const rows = { k: [], s: [], close: [], ranks: [], ex: { 5: [], 20: [] } };
  for (let m = W.WINDOW - 1; m < master.length; m += L.step) {
    const raw = [], who = [];
    for (let j = 0; j < series.length; j++) {
      const s = series[j];
      const t = s.at[m];
      if (t < W.WINDOW - 1 || s.c[t] < L.minPrice) continue;
      if (s.mi[t - (W.WINDOW - 1)] < m - (W.WINDOW - 1) - 10) continue; // a long gap inside the window
      if (medianDollarVol(s, t) < L.minDollarVol) continue;
      let f = W.featureRow(s.c.subarray(t - (W.WINDOW - 1), t + 1), s.spy.subarray(t - (W.WINDOW - 1), t + 1));
      if (!f) continue;
      if (extra) {
        const e = extra.stock(s, t, m);
        const g = new Float64Array(f.length + e.length);
        g.set(f); g.set(e, f.length);
        f = g;
      }
      raw.push(f); who.push(j);
    }
    if (raw.length < (extra?.minNames ?? 30)) continue;
    if (extra?.date) extra.date(m, who.map((j) => series[j]), raw);
    let ranks = W.rankDate(raw);
    if (extra?.market) {
      const mk = extra.market(m);
      ranks = ranks.map((r) => { const g = new Float64Array(r.length + mk.length); g.set(r); g.set(mk, r.length); return g; });
    }
    const k = dates.length;
    const spyUp = m >= 63 ? spy.c[m] / spy.c[m - 63] - 1 : 0;
    let q = 0, s1 = 0;
    for (let i = m - 19; i <= m; i++) { const x = Math.log(spy.c[i] / spy.c[i - 1]); s1 += x; q += x * x; }
    const spyVol = Math.sqrt(Math.max(0, q / 20 - (s1 / 20) ** 2) * 252);
    dates.push({ m, day: master[m], up: spyUp >= 0, highVol: spyVol >= 0.2, names: raw.length });
    for (let i = 0; i < raw.length; i++) {
      const s = series[who[i]];
      const t = s.at[m];
      rows.k.push(k); rows.s.push(who[i]); rows.close.push(s.c[t]); rows.ranks.push(Float32Array.from(ranks[i]));
      for (const h of L.horizons) {
        let e = NaN;
        const u = t + h;
        if (u < s.c.length && s.mi[u] >= 0 && s.mi[u] - m <= h + 3 && s.spy[u] > 0 && s.spy[t] > 0) e = s.c[u] / s.c[t] - s.spy[u] / s.spy[t];
        rows.ex[h].push(e);
      }
    }
  }
  log(`decision dates: ${dates.length}; rows: ${rows.k.length}`);
  return { dates, rows };
}

export function sample(list, max, seed) {
  if (list.length <= max) return list;
  const a = Int32Array.from(list);
  const R = W.rng(seed);
  for (let i = 0; i < max; i++) { const j = i + Math.floor(R() * (a.length - i)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return Array.from(a.subarray(0, max)).sort((x, y) => x - y);
}

/** Fits the three families on the fit dates and calibrates each on the later calibration dates. */
export function fitFamilies(D, h, fitDates, calDates, seed, prevGbt) {
  const { rows } = D;
  const win = (i) => (rows.ex[h][i] - costAt(rows, i) > 0 ? 1 : 0);
  const byK = D.byK;
  const fitRows = fitDates.flatMap((k) => byK[k]).filter((i) => Number.isFinite(rows.ex[h][i]));
  const calRows = calDates.flatMap((k) => byK[k]).filter((i) => Number.isFinite(rows.ex[h][i]));
  const lr = sample(fitRows, L.logit.maxRows, seed);
  const logit = W.fitLogit(lr.map((i) => W.logitDesign(rows.ranks[i])), lr.map(win));
  const rank = W.fitRank(fitRows.map((i) => rows.ranks[i]), fitRows.map(win));
  let gbt = prevGbt;
  if (!gbt) {
    const gr = sample(fitRows, L.gbt.maxRows, seed + 1);
    gbt = W.fitGbt(gr.map((i) => rows.ranks[i]), gr.map(win), GBT);
  }
  const y = calRows.map(win);
  const cal = (model) => ({ model, iso: W.fitIsotonic(calRows.map((i) => W.scoreOf(model, rows.ranks[i])), y) });
  return { logit: cal(logit), gbt: cal(gbt), rank: cal(rank), fitRows: fitRows.length, calRows: calRows.length };
}

/** The dates whose labels (h sessions on) and an embargo of h more sessions end at or before master index `m`. */
const trainable = (D, h, m) => D.dates.map((d, k) => [d, k]).filter(([d]) => d.m + 2 * h <= m).map(([, k]) => k);

function splitFitCal(D, h, ks) {
  const nCal = Math.max(1, Math.round(ks.length * L.calibShare));
  const fit = ks.slice(0, ks.length - nCal);
  const lastFitM = D.dates[fit[fit.length - 1]].m;
  const cal = ks.slice(ks.length - nCal).filter((k) => D.dates[k].m > lastFitM + h); // purge: no overlap with the fit labels
  return { fit, cal };
}

function walk(D, h) {
  const { dates, rows } = D;
  const first = L.firstTrainDates + Math.ceil((2 * h) / L.step) + 2;
  const held = []; // row index, pL, pG, pR
  let refits = 0, gbtFits = 0, gbtCache = null, fams = null, lastGbtAt = -Infinity;
  const models = []; // each refit's calibrated families (challengers' permutation importance reads them)
  for (let k = first; k < dates.length; k += L.refitEvery) {
    const ks = trainable(D, h, dates[k].m);
    const { fit, cal } = splitFitCal(D, h, ks);
    if (fit.length < 20 || cal.length < 3) continue;
    const newGbt = k - lastGbtAt >= L.gbtRefitEvery;
    fams = fitFamilies(D, h, fit, cal, L.seed + k, newGbt ? null : gbtCache);
    if (newGbt) { gbtCache = fams.gbt.model; lastGbtAt = k; gbtFits++; }
    refits++;
    models.push(fams);
    for (let q = k; q < Math.min(dates.length, k + L.refitEvery); q++) {
      for (const i of D.byK[q]) {
        if (!Number.isFinite(rows.ex[h][i])) continue;
        const r = rows.ranks[i];
        const pL = W.applyIsotonic(fams.logit.iso, W.scoreOf(fams.logit.model, r));
        const pG = W.applyIsotonic(fams.gbt.iso, W.scoreOf(fams.gbt.model, r));
        const pR = W.applyIsotonic(fams.rank.iso, W.scoreOf(fams.rank.model, r));
        held.push({ i, k: q, pL, pG, pR, pE: (pL + pG + pR) / 3, f: models.length - 1 });
      }
    }
    log(`h=${h} refit ${refits} at ${dates[k].day}: fit ${fams.fitRows} rows, calibration ${fams.calRows}`);
  }
  return { held, refits, gbtFits, models };
}

export const FAM = { logit: "pL", gbt: "pG", rank: "pR", ensemble: "pE" };

function bandRecords(D, h, part, key, cuts) {
  const { rows, dates } = D;
  const out = [];
  for (const rating of W.RATINGS) {
    const sel = part.filter((x) => W.ratingOf(x[key], cuts) === rating);
    const sell = W.isSellSide(rating);
    const val = (x) => {
      const e = rows.ex[h][x.i], c = costAt(rows, x.i);
      return sell ? { hit: e < -c ? 1 : 0, ret: -e - c } : { hit: e - c > 0 ? 1 : 0, ret: e - c };
    };
    const byDate = new Map();
    let hits = 0;
    const yr = new Map(), rg = new Map();
    for (const x of sel) {
      const v = val(x);
      hits += v.hit;
      if (!byDate.has(x.k)) byDate.set(x.k, []);
      byDate.get(x.k).push(v.ret);
      const d = dates[x.k];
      const y = d.day.slice(0, 4);
      const yc = yr.get(y) ?? { n: 0, h: 0 };
      yc.n++; yc.h += v.hit; yr.set(y, yc);
      for (const g of [d.up ? "up market" : "down market", d.highVol ? "high volatility" : "calm"]) {
        const c = rg.get(g) ?? { n: 0, h: 0 };
        c.n++; c.h += v.hit; rg.set(g, c);
      }
    }
    const ks = [...byDate.keys()].sort((a, b) => a - b);
    const nw = W.neweyWest(ks.map((k) => byDate.get(k).reduce((a, b) => a + b, 0) / byDate.get(k).length), Math.max(1, Math.ceil(h / L.step) - 1));
    const hit = sel.length ? hits / sel.length : null;
    const byRegime = ["up market", "down market", "high volatility", "calm"].map((g) => ({ regime: g, n: rg.get(g)?.n ?? 0, hit: rg.get(g) ? r4(rg.get(g).h / rg.get(g).n) : null }));
    out.push({
      rating,
      n: sel.length,
      dates: ks.length,
      from: ks.length ? dates[ks[0]].day : null,
      to: ks.length ? dates[ks[ks.length - 1]].day : null,
      hit: r4(hit),
      meanAfterCosts: r6(nw.mean),
      t: r4(nw.t),
      heldUp: rating !== "HOLD" && hit != null && hit > 0.5 && nw.mean > 0 && nw.t >= 2,
      byYear: [...yr].sort().map(([year, c]) => ({ year, n: c.n, hit: r4(c.h / c.n) })),
      byRegime,
      failsIn: rating === "HOLD" ? [] : byRegime.filter((g) => g.n >= L.minCell && g.hit != null && g.hit < 0.5).map((g) => g.regime),
    });
  }
  return out;
}

function curve(D, h, part, key) {
  const { rows } = D;
  const sorted = [...part].sort((a, b) => b[key] - a[key]);
  const out = [];
  for (const cov of [0.02, 0.05, 0.1, 0.2, 0.3, 0.5]) {
    const nTop = Math.max(1, Math.floor(sorted.length * cov));
    const top = sorted.slice(0, nTop), bot = sorted.slice(sorted.length - nTop);
    const hitTop = top.reduce((s, x) => s + (rows.ex[h][x.i] - costAt(rows, x.i) > 0 ? 1 : 0), 0) / nTop;
    const hitBot = bot.reduce((s, x) => s + (rows.ex[h][x.i] < -costAt(rows, x.i) ? 1 : 0), 0) / nTop;
    out.push({ coverage: cov, n: nTop, buyHit: r4(hitTop), sellHit: r4(hitBot), buyFrom: r4(top[top.length - 1][key]), sellTo: r4(bot[0][key]) });
  }
  return out;
}

function partStats(D, h, part, key, baseFromSelection) {
  const { rows } = D;
  const p = part.map((x) => x[key]);
  const y = part.map((x) => (rows.ex[h][x.i] - costAt(rows, x.i) > 0 ? 1 : 0));
  const base = y.reduce((a, b) => a + b, 0) / (y.length || 1);
  // Top tenth minus bottom tenth per date, each leg after its own cost.
  const byK = new Map();
  for (const x of part) { if (!byK.has(x.k)) byK.set(x.k, []); byK.get(x.k).push(x); }
  const spreads = [], gross = [], turn = [];
  let prevTop = null;
  for (const k of [...byK.keys()].sort((a, b) => a - b)) {
    const xs = byK.get(k).sort((a, b) => b[key] - a[key]);
    const n = Math.floor(xs.length / 10);
    if (n < 3) continue;
    const top = xs.slice(0, n), bot = xs.slice(xs.length - n);
    const m = (arr, f) => arr.reduce((s, x) => s + f(x), 0) / arr.length;
    const g = m(top, (x) => rows.ex[h][x.i]) - m(bot, (x) => rows.ex[h][x.i]);
    gross.push(g);
    spreads.push(g - m(top, (x) => costAt(rows, x.i)) - m(bot, (x) => costAt(rows, x.i)));
    const ids = new Set(top.map((x) => rows.s[x.i]));
    if (prevTop) turn.push(1 - [...ids].filter((s) => prevTop.has(s)).length / ids.size);
    prevTop = ids;
  }
  const lag = Math.max(1, Math.ceil(h / L.step) - 1);
  const net = W.neweyWest(spreads, lag), gr = W.neweyWest(gross, lag);
  return {
    n: part.length,
    dates: byK.size,
    auc: r4(W.auc(p, y)),
    brier: r6(W.brier(p, y)),
    brierBase: r6(W.brier(p.map(() => baseFromSelection), y)),
    logLoss: r6(W.logLoss(p, y)),
    base: r4(base),
    calibration: W.calibrationCurve(p, y),
    spreadGross: { mean: r6(gr.mean), t: r4(gr.t), n: gr.n },
    spreadAfterCosts: { mean: r6(net.mean), t: r4(net.t), n: net.n },
    spreadAboveCosts: net.mean > 0 && net.t >= 2,
    topTurnover: r4(turn.length ? turn.reduce((a, b) => a + b, 0) / turn.length : null),
  };
}

/** `spans` (learn5 only, register 2026-12-20-learn5-wl-refit-repaired-history): fixed selection and report date spans
 *  ({ selection: { from, to }, report: { from, to } }, ISO days) in place of the halves of this run's own held-out dates,
 *  so a refit is judged on the same held-out years as the champion. Without it nothing changes. */
export function horizon(D, h, spans = null) {
  const { held, refits, gbtFits, models } = walk(D, h);
  const ks = [...new Set(held.map((x) => x.k))].sort((a, b) => a - b);
  const half = Math.floor(ks.length / 2);
  const purge = Math.ceil(h / L.step);
  const within = (k, sp) => D.dates[k].day >= sp.from && D.dates[k].day <= sp.to;
  const selKs = new Set(spans ? ks.filter((k) => within(k, spans.selection)) : ks.slice(0, half));
  const repKs = new Set(spans ? ks.filter((k) => within(k, spans.report)) : ks.slice(half + purge));
  const selection = held.filter((x) => selKs.has(x.k));
  const report = held.filter((x) => repKs.has(x.k));
  const { rows, dates } = D;
  const y = (x) => (rows.ex[h][x.i] - costAt(rows, x.i) > 0 ? 1 : 0);
  const selY = selection.map(y);
  const selLoss = Object.fromEntries(Object.entries(FAM).map(([f, key]) => [f, r6(W.logLoss(selection.map((x) => x[key]), selY))]));
  const singles = ["logit", "gbt", "rank"].sort((a, b) => selLoss[a] - selLoss[b]);
  const chosen = selLoss.ensemble < selLoss[singles[0]] ? "ensemble" : singles[0];
  const key = FAM[chosen];
  const win = selection.map(y);
  const lose = selection.map((x) => (rows.ex[h][x.i] < -costAt(rows, x.i) ? 1 : 0));
  const cuts = W.chooseCuts(selection.map((x) => x[key]), win, lose);
  const selBase = selY.reduce((a, b) => a + b, 0) / (selY.length || 1);
  const span = (arr) => {
    if (!arr.length) return { from: null, to: null };
    let lo = Infinity, hi = -Infinity;
    for (const x of arr) { if (x.k < lo) lo = x.k; if (x.k > hi) hi = x.k; }
    return { from: dates[lo].day, to: dates[hi].day };
  };
  const families = Object.fromEntries(Object.entries(FAM).map(([f, kk]) => [f, partStats(D, h, report, kk, selBase)]));
  // The fit the site rates with: every labelled date, the same split, the chosen family.
  const lastM = dates[dates.length - 1].m;
  const { fit, cal } = splitFitCal(D, h, trainable(D, h, lastM + 2 * h));
  const fams = fitFamilies(D, h, fit, cal, L.seed + 999, null);
  const members = chosen === "ensemble" ? [fams.logit, fams.gbt, fams.rank] : [fams[chosen]];
  return {
    h,
    refits,
    gbtFits,
    heldOutRows: held.length,
    selection: { ...span(selection), dates: selKs.size, n: selection.length, logLoss: selLoss, base: r4(selBase), curve: curve(D, h, selection, key) },
    chosen,
    ensembleBeatBest: chosen === "ensemble",
    cuts: { strongBuy: r4(cuts.strongBuy), buy: r4(cuts.buy), sell: r4(cuts.sell), strongSell: r4(cuts.strongSell) },
    report: { ...span(report), dates: repKs.size, ...families[chosen], families, curve: curve(D, h, report, key), bands: bandRecords(D, h, report, key, cuts) },
    final: {
      through: dates[fit.concat(cal).at(-1)].day,
      fitDates: fit.length,
      calDates: cal.length,
      champion: { family: chosen, members: members.map((m) => ({ model: m.model, iso: m.iso })) },
    },
    // Kept in memory for the challengers' comparisons; never written (see hidden below).
    _selection: selection,
    _report: report,
    _key: key,
    _models: models,
  };
}

/** JSON without the in-memory fields (names starting with _). */
export const hidden = (k, v) => (k.startsWith("_") ? undefined : v);

function main() {
  const hash = SMOKE ? "smoke" : entryHash();
  const panel = loadPanel();
  const D = buildRows(panel);
  D.byK = D.dates.map(() => []);
  D.rows.k.forEach((k, i) => D.byK[k].push(i));
  const horizons = L.horizons.map((h) => horizon(D, h));
  const res = {
    registerId: W.WL_REGISTER_ID,
    entrySha256: hash,
    version: W.WL_VERSION,
    smoke: SMOKE,
    generatedAt: new Date().toISOString(),
    data: {
      source: "builders' cached Yahoo daily charts (split-adjusted closes and volume) of today's listed US stocks",
      spy: SPY_SOURCE,
      survivorsOnly: true,
      stocks: panel.series.length,
      from: D.dates[0]?.day ?? null,
      to: D.dates.at(-1)?.day ?? null,
      decisionDates: D.dates.length,
      rows: D.rows.k.length,
    },
    horizons,
  };
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/wl-results.json`, JSON.stringify(res, hidden));
  writeFileSync(
    `${OUT}/wl-model-results.ts`,
    `// Generated by scripts/learn-wl-train.mjs (register ${W.WL_REGISTER_ID}). Copied from the Actions artifact unchanged.\n/* eslint-disable */\nimport type { WlResults } from "./wl-results-type.ts";\nexport const wlResults: WlResults | null = ${JSON.stringify(res, hidden)};\n`,
  );
  for (const h of horizons) log(`h=${h.h}: chosen ${h.chosen}; report AUC ${h.report.auc}; spread after costs ${JSON.stringify(h.report.spreadAfterCosts)}; cuts ${JSON.stringify(h.cuts)}`);
  log("done");
}

if (argv[1] && fileURLToPath(import.meta.url) === argv[1]) main();
