// learn2 stage 1: the trade-less winners and losers test. Register 2026-12-19-learn2-wl-trade-less-history (written
// before this script first ran on the data). GitHub Actions only (.github/workflows/learn2-run.yml); no market-data host
// is asked. The deployed stores are read once by scripts/learn-wl-challenger.mjs fetch (store reads only); the raw rows
// stay in the runner and are deleted, and only aggregate results leave it.
//
//   LEARN_CHALLENGER=a2 LEARN_PARTS=<parts-dir> node --max-old-space-size=13000 --experimental-strip-types scripts/learn2-wl.mjs run <out>
//   node --experimental-strip-types scripts/learn2-wl.mjs combine <out> <a2-rerun.json> <learn2.json>   (writes learn2-results.ts)
//   LEARN_SMOKE=1 ... run on made-up random walks.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as W from "../src/lib/learn/wl-model.ts";
import * as C from "../src/lib/learn/wl-challengers.ts";
import * as Q from "../src/lib/learn/learn2.ts";
import { WORLD_SUFFIX } from "../src/lib/marketstack.ts";
import * as T from "./learn-wl-train.mjs";
import * as X from "./learn-wl-challenger.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = (process.env.PULSE_CACHE ?? here("../data/cache")).replace(/\/?$/, "/");
const SMOKE = process.env.LEARN_SMOKE === "1";
const t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const L = W.WL;
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);

function entryHash(id) {
  const reg = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing: register before running`);
  return createHash("sha256").update(JSON.stringify(e)).digest("hex");
}

const foreignSymbol = (s) => {
  const m = /\.([A-Z]{2,5})$/.exec(String(s).toUpperCase());
  return m != null && m[1] in WORLD_SUFFIX;
};

/** The stored split days of a cached Yahoo chart (the file's events.splits), as NY calendar days like yahooBars. */
function yahooSplitDays(id) {
  if (SMOKE) return new Set();
  try {
    const j = JSON.parse(readFileSync(`${CACHE}cheap-stocks-yahoo-${id}.json`, "utf8"));
    const res = j?.chart?.result?.[0];
    const off = Number(res?.meta?.gmtoffset ?? 0);
    return new Set(Object.values(res?.events?.splits ?? {}).map((x) => new Date((Number(x.date) + off) * 1000).toISOString().slice(0, 10)));
  } catch {
    return new Set();
  }
}

// ------------------------------------------------------------------ data: US only, S1 cross-source, S2 bad prints, S3 split errors
function assemble() {
  const base = T.loadPanel();
  const stores = SMOKE ? X.fakeStores(base.series) : X.readParts(process.env.LEARN_PARTS ?? "learn2-parts");
  if (!SMOKE) {
    const old = stores.c5.filter((x) => !x.foreign && foreignSymbol(x.s));
    if (old.length) throw new Error(`the export is the old one (${old.length} foreign listings not marked): the run stops with no result`);
  }
  const rep = { exportVersions: stores.versions ?? null, cacheSeries: base.series.length, foreignLeftOut: 0, s1: { replaced: 0, keptYahoo: 0, added: 0, examples: [] }, s2: { series: 0, days: 0, examples: [] }, s3: { seriesCut: 0, daysCut: 0, examples: [] }, extremeKept: { series: 0, days: 0 } };
  const series = base.series.filter((s) => !foreignSymbol(s.id));
  for (const s of series) s.split = yahooSplitDays(s.id);
  const byId = new Map(series.map((s, j) => [X.norm(s.id), j]));
  for (const x of stores.c5) {
    if (x.foreign || foreignSymbol(x.s)) { if (x.src === "ms") rep.foreignLeftOut++; continue; }
    if (x.src !== "ms" || !x.d?.length) continue;
    const d = x.d.map(X.dayOfNo);
    const s = { id: x.s, d, c: Float64Array.from(x.c), v: Float64Array.from(x.v ?? [], (q) => (q > 0 ? q : 0)), split: new Set(d.filter((_, i) => x.sf && Number(x.sf[i]) !== 1 && Number(x.sf[i]) > 0)) };
    if (s.v.length !== s.d.length) s.v = new Float64Array(s.d.length);
    const j = byId.get(X.norm(x.s));
    if (j == null) { series.push(s); byId.set(X.norm(x.s), series.length - 1); rep.s1.added++; continue; }
    if (s.d.length <= series[j].d.length) continue;
    const agree = Q.crossSourceAgree(s, series[j]);
    if (agree.agree) { series[j] = s; rep.s1.replaced++; }
    else { rep.s1.keptYahoo++; if (rep.s1.examples.length < 20) rep.s1.examples.push({ s: x.s, common: agree.common, median: r4(agree.median), bigShare: r4(agree.bigShare) }); }
  }
  const out = [];
  for (const s of series) {
    const flags = s.d.map((d) => s.split.has(d));
    const sc = Q.screenSeries(s.c, flags);
    if (sc.badPrints.length) { rep.s2.series++; rep.s2.days += sc.badPrints.length; if (rep.s2.examples.length < 20) rep.s2.examples.push({ s: s.id, day: s.d[sc.badPrints[0]], n: sc.badPrints.length }); }
    if (sc.cutAt != null) { rep.s3.seriesCut++; rep.s3.daysCut += s.d.length - sc.badPrints.length - sc.keep.length; if (rep.s3.examples.length < 20) rep.s3.examples.push({ s: s.id, day: s.d[sc.cutAt] }); }
    if (sc.extremeKept.length) { rep.extremeKept.series++; rep.extremeKept.days += sc.extremeKept.length; }
    if (sc.keep.length < W.WINDOW + 5) continue;
    out.push({ id: s.id, d: sc.keep.map((i) => s.d[i]), c: Float64Array.from(sc.keep, (i) => s.c[i]), v: Float64Array.from(sc.keep, (i) => s.v[i] ?? 0) });
  }
  rep.seriesUsed = out.length;
  log(`data: ${JSON.stringify({ ...rep, s1: { ...rep.s1, examples: undefined }, s2: { ...rep.s2, examples: undefined }, s3: { ...rep.s3, examples: undefined } })}`);
  return { panel: X.finishPanel(out, base.spy), stores, rep };
}

// ------------------------------------------------------------------ rows (the champion's, at 60 and 120 sessions, own costs, 16 inputs)
export function buildRows(panel, extra, cols) {
  const { series, spy, master } = panel;
  const dates = [];
  const rows = { k: [], s: [], close: [], cost: [], dv: [], ranks: [], ex: Object.fromEntries(Q.L2.horizons.map((h) => [h, []])) };
  for (let m = W.WINDOW - 1; m < master.length; m += L.step) {
    const raw = [], who = [], dvs = [];
    for (let j = 0; j < series.length; j++) {
      const s = series[j];
      const t = s.at[m];
      if (t < W.WINDOW - 1 || s.c[t] < L.minPrice) continue;
      if (s.mi[t - (W.WINDOW - 1)] < m - (W.WINDOW - 1) - 10) continue;
      const dv = [];
      for (let i = t - 19; i <= t; i++) dv.push(s.c[i] * s.v[i]);
      dv.sort((a, b) => a - b);
      const med = (dv[9] + dv[10]) / 2;
      if (!(med >= L.minDollarVol)) continue;
      const f = W.featureRow(s.c.subarray(t - (W.WINDOW - 1), t + 1), s.spy.subarray(t - (W.WINDOW - 1), t + 1));
      if (!f) continue;
      const e = extra.stock(s, t, m);
      const g = new Float64Array(f.length + e.length);
      g.set(f); g.set(e, f.length);
      raw.push(g); who.push(j); dvs.push(med);
    }
    if (raw.length < extra.minNames) continue;
    extra.date(m, who.map((j) => series[j]), raw);
    const ranks = W.rankDate(raw);
    const k = dates.length;
    const spyUp = m >= 63 ? spy.c[m] / spy.c[m - 63] - 1 : 0;
    let q = 0, s1 = 0;
    for (let i = m - 19; i <= m; i++) { const x = Math.log(spy.c[i] / spy.c[i - 1]); s1 += x; q += x * x; }
    const spyVol = Math.sqrt(Math.max(0, q / 20 - (s1 / 20) ** 2) * 252);
    dates.push({ m, day: master[m], up: spyUp >= 0, highVol: spyVol >= 0.2, names: raw.length });
    for (let i = 0; i < raw.length; i++) {
      const s = series[who[i]];
      const t = s.at[m];
      rows.k.push(k); rows.s.push(who[i]); rows.close.push(s.c[t]); rows.cost.push(Q.costRT(s.c[t], dvs[i])); rows.dv.push(dvs[i]);
      rows.ranks.push(Float32Array.from(cols, (a) => (a < 0 ? 0 : ranks[i][a])));
      for (const h of Q.L2.horizons) {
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

// ------------------------------------------------------------------ the arms
function priceAt(s, m, floor) {
  for (let q = m; q >= floor; q--) { const t = s.at[q]; if (t >= 0) return s.c[t]; }
  return NaN;
}

/** The 8 primary and 8 secondary arms at one horizon. `hook` (learn3 only) is handed the arm's check lists. */
export function arms(D, panel, h, res, hook) {
  const { rows, dates } = D;
  const { series, spy } = panel;
  const key = res._key;
  const sel = res._selection;
  const w = Q.winsorize(sel.map((x) => rows.ex[h][x.i]));
  const exMap = W.fitIsotonic(sel.map((x) => x[key]), w.out);
  const byK = new Map();
  for (const x of res._report) { if (!byK.has(x.k)) byK.set(x.k, []); byK.get(x.k).push(x); }
  const ks = [...byK.keys()].sort((a, b) => a - b);
  const ret = (j, m0, m1) => { const s = series[j]; const a = priceAt(s, m0, m0 - 10), b = priceAt(s, m1, m0); return a > 0 && b > 0 ? b / a - 1 : NaN; };
  const spyRet = (m0, m1) => spy.c[m1] / spy.c[m0] - 1;
  const dateOfM = new Map(dates.map((d) => [d.m, d]));
  const checksFor = (side, scoring) => ks.map((k) => ({
    m: dates[k].m,
    picks: byK.get(k).map((x) => {
      const p = x[key], cost = rows.cost[x.i];
      const mapped = W.applyIsotonic(exMap, p);
      const score = scoring === "edge" ? (side === "BUY" ? mapped - cost : -mapped - cost) : side === "BUY" ? p : -p;
      return { s: rows.s[x.i], score, cost, i: x.i };
    }),
  }));
  const modelOk = (res.report.auc ?? 0) > 0.5 && (res.report.brier ?? 1) < (res.report.brierBase ?? 0);
  const one = (rule, side, scoring) => {
    let checks = checksFor(side, scoring);
    if (rule === "M") checks = checks.filter((_, q) => q % Q.L2.monthlyEvery === 0);
    const periods = Q.simulate(checks, rule, side, ret, spyRet);
    const lag = rule === "H" ? Q.L2.lagH : Q.L2.lagM;
    const st = Q.armStats(periods, lag, rule === "H" ? L.step : L.step * Q.L2.monthlyEvery);
    const cell = (f) => { const ps = periods.filter(f); const s2 = Q.armStats(ps, lag, rule === "H" ? L.step : L.step * Q.L2.monthlyEvery); return { periods: ps.length, mean: r6(s2.mean), t: r4(s2.t) }; };
    const regimes = [
      ["up market", (p) => dateOfM.get(p.m0)?.up === true],
      ["down market", (p) => dateOfM.get(p.m0)?.up === false],
      ["high volatility", (p) => dateOfM.get(p.m0)?.highVol === true],
      ["calm", (p) => dateOfM.get(p.m0)?.highVol === false],
    ].map(([g, f]) => ({ regime: g, ...cell(f) }));
    const years = [...new Set(periods.map((p) => String(dateOfM.get(p.m0)?.day ?? "").slice(0, 4)))].sort().map((y) => ({ year: y, ...cell((p) => String(dateOfM.get(p.m0)?.day ?? "").startsWith(y)) }));
    const minCell = rule === "H" ? Q.L2.regimeMinH : Q.L2.regimeMinM;
    return {
      h, rule, side, scoring,
      from: periods.length ? dateOfM.get(periods[0].m0)?.day ?? null : null,
      to: periods.length ? panel.master[periods.at(-1).m1] : null,
      periods: st.periods, meanNet: r6(st.mean), t: r4(st.t), annualNet: r4(st.annual), meanGross: r6(st.grossMean), meanCost: r6(st.costMean), turnoverYear: r4(st.turnoverYear), held: r4(st.held),
      modelOk,
      rulesMet: Q.armPasses(st, rule, modelOk),
      regimes, years,
      failsIn: regimes.filter((g) => g.periods >= minCell && (g.mean ?? 0) < 0).map((g) => g.regime),
    };
  };
  if (hook) hook({ checksFor, ret, spyRet, dateOfM, modelOk });
  const primary = [], secondary = [];
  for (const rule of ["H", "M"]) for (const side of ["BUY", "SELL"]) { primary.push(one(rule, side, "edge")); secondary.push(one(rule, side, "chance")); }
  return { exMap: { lo: r6(w.lo), hi: r6(w.hi), blocks: exMap.x.length }, primary, secondary };
}

function prepare() {
  const { panel, stores, rep } = assemble();
  const caches = X.loadCaches(panel);
  const { extra } = X.makeExtra(panel, caches, stores, []);
  extra.market = null; // register: the market-condition inputs are dropped
  if (SMOKE) extra.minNames = 30;
  const names = [...W.FEATURES, ...C.A1_STOCK, ...C.A2_STOCK];
  // The champion's 21-column layout is kept (its logistic squares columns by position): a dropped closes-only input is
  // held at 0, the middle rank, so it carries nothing; the kept added inputs follow.
  const kept = new Set(Q.INPUTS);
  const cols = [...W.FEATURES.map((f, a) => (kept.has(f) ? a : -1)), ...Q.INPUTS.filter((n) => !W.FEATURES.includes(n)).map((n) => { const a = names.indexOf(n); if (a < 0) throw new Error(`input ${n} not found`); return a; })];
  const D = buildRows(panel, extra, cols);
  if (D.dates.length < 150) throw new Error(`only ${D.dates.length} decision dates: the run stops with no result`);
  D.byK = D.dates.map(() => []);
  D.rows.k.forEach((k, i) => D.byK[k].push(i));
  return { panel, rep, D };
}

async function run(outDir) {
  const hash = SMOKE ? "smoke" : entryHash(Q.TRADE_LESS_ID);
  const { panel, rep, D } = prepare();
  const horizons = [];
  for (const h of Q.L2.horizons) {
    log(`h=${h}: walk`);
    const res = T.horizon(D, h);
    const a = arms(D, panel, h, res);
    const { final, ...lean } = res;
    horizons.push({ ...lean, report: { ...lean.report, families: undefined }, final, arms: a });
    log(`h=${h}: chosen ${res.chosen}; AUC ${res.report.auc}; ${a.primary.map((x) => `${x.rule}-${x.side} net ${x.meanNet} t ${x.t}`).join("; ")}`);
  }
  const prim = horizons.flatMap((x) => x.arms.primary);
  const ps = prim.map((a) => (a.t == null ? 1 : C.pUpperNormal(a.t)));
  const keep = C.holm(ps);
  prim.forEach((a, i) => { a.p = r6(ps[i]); a.holm = keep[i]; a.passes = a.rulesMet && keep[i]; });
  const out = {
    registerId: Q.TRADE_LESS_ID,
    entrySha256: hash,
    smoke: SMOKE,
    generatedAt: new Date().toISOString(),
    inputs: [...Q.INPUTS],
    data: { ...rep, survivorsOnly: true, from: D.dates[0]?.day ?? null, to: D.dates.at(-1)?.day ?? null, decisionDates: D.dates.length, rows: D.rows.k.length },
    horizons,
    passed: prim.filter((a) => a.passes).map((a) => `${a.h}-${a.rule}-${a.side}`),
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/learn2.json`, JSON.stringify(out, T.hidden));
  log(`passed: ${out.passed.length ? out.passed.join(", ") : "none"}`);
}

// ------------------------------------------------------------------ freeze: the likely-laggard model (register 2026-12-20-learn2-laggard-forward)
async function freeze(outDir) {
  const id = "2026-12-20-learn2-laggard-forward";
  const hash = SMOKE ? "smoke" : entryHash(id);
  const { rep, D } = prepare();
  const h = 120;
  const res = T.horizon(D, h);
  const { rows } = D;
  const w = Q.winsorize(res._selection.map((x) => rows.ex[h][x.i]));
  const exMap = W.fitIsotonic(res._selection.map((x) => x[res._key]), w.out);
  const out = {
    registerId: id, entrySha256: hash, version: "lg-1", smoke: SMOKE, generatedAt: new Date().toISOString(), h,
    inputs: [...Q.INPUTS],
    data: { ...rep, from: D.dates[0]?.day ?? null, to: D.dates.at(-1)?.day ?? null, decisionDates: D.dates.length, rows: D.rows.k.length },
    chosen: res.chosen, through: res.final.through, champion: res.final.champion,
    exMap: { x: exMap.x, p: exMap.p, n: exMap.n, lo: r6(w.lo), hi: r6(w.hi) },
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/laggard-model.ts`, `// Generated by scripts/learn2-wl.mjs freeze (register ${id}). Copied from the Actions artifact unchanged.\n/* eslint-disable */\nexport const laggardModel: Record<string, any> | null = ${JSON.stringify(out)};\n`);
  log(`frozen lg-1: ${res.chosen}, through ${res.final.through}, map ${exMap.x.length} blocks`);
}

// ------------------------------------------------------------------ combine: the A2 rerun's promotion and one results file
function combine(outDir, rerunFile, learnFile) {
  const rr = JSON.parse(readFileSync(rerunFile, "utf8"));
  const l2 = JSON.parse(readFileSync(learnFile, "utf8"));
  const arms = rr.horizons.map((x) => ({ challenger: "a2", h: x.h, passes: x.passes, gain: x.gain, reportLogLoss: x.challenger.report.logLoss }));
  const promotion = C.promotion(arms);
  const leanRep = (r) => ({ from: r.from, to: r.to, dates: r.dates, n: r.n, auc: r.auc, brier: r.brier, brierBase: r.brierBase, logLoss: r.logLoss, base: r.base, spreadGross: r.spreadGross, spreadAfterCosts: r.spreadAfterCosts, topTurnover: r.topTurnover, calibration: r.calibration });
  const rerun = {
    registerId: rr.registerId, entrySha256: rr.entrySha256, smoke: rr.smoke, generatedAt: rr.generatedAt, data: rr.data,
    horizons: rr.horizons.map((x) => ({ h: x.h, chosen: x.challenger.chosen, passes: x.passes, gain: x.gain, report: leanRep(x.challenger.report), championSameRows: leanRep(x.championSameRows.report), importance: x.importance })),
    promotion,
  };
  const tradeLess = {
    registerId: l2.registerId, entrySha256: l2.entrySha256, smoke: l2.smoke, generatedAt: l2.generatedAt, inputs: l2.inputs, data: l2.data, passed: l2.passed,
    horizons: l2.horizons.map((x) => ({ h: x.h, chosen: x.chosen, selection: { from: x.selection.from, to: x.selection.to, dates: x.selection.dates, n: x.selection.n, logLoss: x.selection.logLoss }, report: leanRep(x.report), cuts: x.cuts, bands: x.report.bands, arms: x.arms, ...(l2.passed.some((p) => p.startsWith(`${x.h}-`)) ? { final: x.final } : {}) })),
  };
  const res = { generatedAt: new Date().toISOString(), smoke: Boolean(rr.smoke || l2.smoke), rerun, tradeLess };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/learn2-results.ts`, `// Generated by scripts/learn2-wl.mjs combine (registers ${rr.registerId}, ${l2.registerId}). Copied from the Actions artifact unchanged.\n/* eslint-disable */\nexport const learn2Results: Record<string, any> | null = ${JSON.stringify(res)};\n`);
  for (const c of promotion) log(`A2 rerun h=${c.h}: ${c.why}`);
  log(`trade-less passed: ${l2.passed.length ? l2.passed.join(", ") : "none"}`);
}

const [mode, a, ...rest] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported (laggard.test.ts): no command */ }
else if (mode === "run") await run(a ?? "learn2-out");
else if (mode === "freeze") await freeze(a ?? "learn2-out");
else if (mode === "combine") combine(a ?? "learn2-out", rest[0], rest[1]);
else throw new Error("mode is one of run, freeze, combine");
