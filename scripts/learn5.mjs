// learn5 stage b: the champion refitted on the split-repaired export (register 2026-12-20-learn5-wl-refit-repaired-history,
// decided by 2026-12-20-learn5-wl-promotion-rule), the Platt recalibration of the shown chance
// (2026-12-20-learn5-chance-recalibration-history) and the combined best-buy formula's selection and held-out backtest
// (2026-12-20-learn5-best-buy-formula). All four were registered before this script existed. GitHub Actions only
// (.github/workflows/learn5-run.yml); no market-data host is asked. The deployed stores are read once by
// scripts/learn-wl-challenger.mjs fetch (store reads only); raw rows stay in the runner and are deleted, and only
// aggregate results leave it.
//
//   LEARN_CHALLENGER=a2 LEARN_PARTS=<parts-dir> node --max-old-space-size=13000 --experimental-strip-types scripts/learn5.mjs run <out>
//   LEARN_SMOKE=1 LEARN_CHALLENGER=a2 ... run on made-up random walks (mechanics only; marked smoke).
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as W from "../src/lib/learn/wl-model.ts";
import * as C from "../src/lib/learn/wl-challengers.ts";
import * as Q from "../src/lib/learn/learn2.ts";
import { factsOf, indicatorRule, strongBuy } from "../src/lib/signals/asset-signal.ts";
import { F, IDS, applyPlatt, chooseWeights, dateMean, ece, fitPlatt, holm, placeboOf, topOf } from "../src/lib/learn/learn5.ts";
import * as T from "./learn-wl-train.mjs";
import * as X from "./learn-wl-challenger.mjs";
import { buildRows as buildRows2 } from "./learn2-wl.mjs";
import { assemble } from "./learn3.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const SMOKE = process.env.LEARN_SMOKE === "1";
const t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const L = W.WL;
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function entryHash(id) {
  const reg = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing: register before running`);
  return createHash("sha256").update(JSON.stringify(e)).digest("hex");
}

/** Rows are matched across panels by symbol and decision DAY (the panels' session grids can differ). */
const keyOf = (id, day) => `${X.norm(id)}|${day}`;
const lagOf = (h) => Math.max(1, Math.ceil(h / L.step) - 1);
const spanOf = (part) => ({ from: part.from, to: part.to });

// ------------------------------------------------------------------ the run
export function chanceMap(D, panel, res) {
  const out = new Map();
  for (const x of [...res._selection, ...res._report]) out.set(keyOf(panel.series[D.rows.s[x.i]].id, D.dates[x.k].day), x[res._key]);
  return out;
}

function headToHead(Dc, panelC, rc, Dh, panelH, rh, h) {
  const champ = new Map();
  for (const x of rh._report) champ.set(keyOf(panelH.series[Dh.rows.s[x.i]].id, Dh.dates[x.k].day), x[rh._key]);
  const byDate = new Map();
  let rows = 0;
  for (const x of rc._report) {
    const e = Dc.rows.ex[h][x.i];
    if (!Number.isFinite(e)) continue;
    const pc = champ.get(keyOf(panelC.series[Dc.rows.s[x.i]].id, Dc.dates[x.k].day));
    if (pc == null) continue;
    const y = e - T.costAt(Dc.rows, x.i) > 0 ? 1 : 0;
    const ll = (q) => { const c = Math.min(1 - 1e-6, Math.max(1e-6, q)); return y ? -Math.log(c) : -Math.log(1 - c); };
    const d = byDate.get(x.k) ?? [0, 0, 0];
    d[0] += ll(pc); d[1] += ll(x[rc._key]); d[2]++;
    byDate.set(x.k, d);
    rows++;
  }
  const ks = [...byDate.keys()].sort((a, b) => a - b);
  const diff = ks.map((k) => { const d = byDate.get(k); return d[0] / d[2] - d[1] / d[2]; });
  const nw = W.neweyWest(diff, lagOf(h));
  return { rows, dates: ks.length, champion: r6(mean(ks.map((k) => byDate.get(k)[0] / byDate.get(k)[2]))), refit: r6(mean(ks.map((k) => byDate.get(k)[1] / byDate.get(k)[2]))), gain: r6(nw.mean), t: r4(nw.t), p: r6(nw.t == null || !Number.isFinite(nw.t) ? 1 : C.pUpperNormal(nw.t)) };
}

const modelPasses = (rep) => Boolean(rep.spreadAboveCosts && rep.auc > 0.5 && rep.brier < rep.brierBase);
const leanReport = (r) => ({ from: r.from, to: r.to, dates: r.dates, n: r.n, auc: r.auc, brier: r.brier, brierBase: r.brierBase, logLoss: r.logLoss, base: r.base, spreadGross: r.spreadGross, spreadAfterCosts: r.spreadAfterCosts, spreadAboveCosts: r.spreadAboveCosts, calibration: r.calibration, bands: r.bands?.map((b) => ({ rating: b.rating, n: b.n, hit: b.hit, meanAfterCosts: b.meanAfterCosts, t: b.t, heldUp: b.heldUp })) });

function recalibrate(Dh, res, h) {
  const y = (x) => (Dh.rows.ex[h][x.i] - T.costAt(Dh.rows, x.i) > 0 ? 1 : 0);
  const sel = res._selection, rep = res._report, key = res._key;
  const m = fitPlatt(sel.map((x) => x[key]), sel.map(y));
  const byK = new Map();
  for (const x of rep) {
    const yy = y(x), p = x[key], q = applyPlatt(m, p);
    const d = byK.get(x.k) ?? [0, 0, 0];
    d[0] += (p - yy) ** 2; d[1] += (q - yy) ** 2; d[2]++;
    byK.set(x.k, d);
  }
  const ks = [...byK.keys()].sort((a, b) => a - b);
  const gain = ks.map((k) => { const d = byK.get(k); return (d[0] - d[1]) / d[2]; });
  const nw = W.neweyWest(gain, lagOf(h));
  const P = rep.map((x) => x[key]), Y = rep.map(y), Qs = P.map((p) => applyPlatt(m, p));
  return {
    h, a: r6(m.a), b: r6(m.b), dates: ks.length, n: rep.length,
    brierShown: r6(W.brier(P, Y)), brierRecal: r6(W.brier(Qs, Y)), gain: r6(nw.mean), t: r4(nw.t), p: r6(nw.t == null || !Number.isFinite(nw.t) ? 1 : C.pUpperNormal(nw.t)),
    eceShown: r6(ece(P, Y)), eceRecal: r6(ece(Qs, Y)),
    calibrationShown: W.calibrationCurve(P, Y), calibrationRecal: W.calibrationCurve(Qs, Y),
  };
}

function insiderIndex(stores, master) {
  const out = new Map();
  for (const x of stores.c5) {
    const ms = [];
    for (const [dn, type] of x.ev ?? []) if (type === "insider-buy") ms.push(X.onOrAfter(master, X.dayOfNo(dn)));
    if (ms.length) out.set(X.norm(x.s), ms.sort((a, b) => a - b));
  }
  return out;
}

function formula(panel, Dc, model, lag, stores, promotedAt20) {
  const { master, spy } = panel;
  const ins = insiderIndex(stores, master);
  const spyBars = master.map((d, i) => ({ day: d, close: spy.c[i] }));
  // the dates: decision dates (the refit rows' grid) where both chances exist
  const byDate = new Map();
  for (let i = 0; i < Dc.rows.k.length; i++) {
    const k = Dc.rows.k[i], m = Dc.dates[k].m, s = panel.series[Dc.rows.s[i]];
    const key = keyOf(s.id, Dc.dates[k].day);
    const lc = lag.get(key);
    if (lc == null) continue;
    if (!byDate.has(m)) byDate.set(m, { m, day: Dc.dates[k].day, all: [], cands: [] });
    const d = byDate.get(m);
    d.all.push(lc);
    const mc = model.get(key);
    if (mc != null) d.cands.push({ s, t: s.at[m], sym: X.norm(s.id), chance: mc, lag: lc });
  }
  const dates = [...byDate.values()].filter((d) => d.cands.length).sort((a, b) => a.m - b.m);
  let ruleReads = 0, buys = 0;
  for (const d of dates) {
    const sorted = [...d.all].sort((a, b) => a - b);
    const cut = sorted[Math.floor(sorted.length * F.vetoShare)] ?? -Infinity;
    const lo = Math.max(0, d.m - F.barsForRule + 1);
    const bench = spyBars.slice(lo, d.m + 1);
    d.pool = [];
    d.vetoed = 0;
    for (const c of d.cands) {
      const { s, t } = c;
      const from = Math.max(0, t - F.barsForRule + 1);
      const bars = [];
      for (let i = from; i <= t; i++) bars.push({ day: s.d[i], close: s.c[i], volume: s.v[i] });
      const f = factsOf(bars, "equity", bench);
      ruleReads++;
      const r = f ? indicatorRule(f, bars.length) : null;
      if (r?.reading !== "buy") continue;
      buys++;
      if (c.lag < cut) { d.vetoed++; continue; }
      const ex = {};
      for (const h of F.horizons) {
        const u = t + h;
        ex[h] = u < s.c.length && s.mi[u] >= 0 && s.mi[u] - d.m <= h + 3 && s.spy[u] > 0 && s.spy[t] > 0 ? s.c[u] / s.c[t] - s.spy[u] / s.spy[t] - W.costOf(s.c[t]) : NaN;
      }
      const im = ins.get(c.sym) ?? [];
      const n = im.filter((q) => q > d.m - F.insiderWindow && q <= d.m).length;
      d.pool.push({ sym: c.sym, chance: c.chance, strong: strongBuy(f) ? 1 : 0, insiders: n >= F.insiderMin ? 1 : 0, ex });
    }
    delete d.cands; delete d.all;
  }
  log(`formula: ${dates.length} dates with both chances; ${ruleReads} rule reads, ${buys} BUYs`);
  const half = Math.floor(dates.length / 2);
  const selection = dates.slice(0, half).filter((d) => d.pool.length >= F.minPool);
  const report = dates.slice(half + F.purgeDates).filter((d) => d.pool.length >= F.minPool);
  const choice = chooseWeights(selection);
  const out = {
    registerId: IDS.formula, entrySha256: SMOKE ? "smoke" : entryHash(IDS.formula),
    modelSource: promotedAt20 ? "refit (promoted at 20 sessions)" : "champion",
    dates: dates.length, selection: { dates: selection.length, from: selection[0]?.day ?? null, to: selection.at(-1)?.day ?? null },
    report: { dates: report.length, from: report[0]?.day ?? null, to: report.at(-1)?.day ?? null },
    meanPool: r4(mean(dates.map((d) => d.pool.length))), meanVetoed: r4(mean(dates.map((d) => d.vetoed))),
    insiderShare: r4(mean(dates.flatMap((d) => d.pool.map((x) => x.insiders)))), strongShare: r4(mean(dates.flatMap((d) => d.pool.map((x) => x.strong)))),
    weights: choice.chosen, tried: choice.tried, horizons: [],
  };
  if (!choice.chosen) return { ...out, verdict: "too few to tell", why: "no selection date had a pool" };
  const { wS, wI } = choice.chosen;
  for (const h of F.horizons) {
    const top = [], plac = [], pool = [], chanceOnly = [], hits = [];
    for (const d of report) {
      const tn = topOf(d.pool, wS, wI);
      const m = dateMean(tn, h);
      if (m == null) continue;
      top.push(m);
      hits.push(...tn.map((x) => x.ex[h]).filter(Number.isFinite).map((v) => (v > 0 ? 1 : 0)));
      const pm = dateMean(placeboOf(d.pool, d.day), h);
      if (pm != null) plac.push(pm);
      const am = dateMean(d.pool, h);
      if (am != null) pool.push(am);
      const cm = dateMean(topOf(d.pool, 0, 0), h);
      if (cm != null) chanceOnly.push(cm);
    }
    const nw = W.neweyWest(top, lagOf(h)), np = W.neweyWest(plac, lagOf(h));
    out.horizons.push({
      h, dates: top.length, mean: r6(nw.mean), t: r4(nw.t), p: r6(nw.t == null || !Number.isFinite(nw.t) ? 1 : C.pUpperNormal(nw.t)), hit: r4(mean(hits)),
      placebo: { mean: r6(np.mean), t: r4(np.t) }, poolMean: r6(mean(pool)), chanceOnlyMean: r6(mean(chanceOnly)),
      void: np.t != null && Number.isFinite(np.t) && Math.abs(np.t) >= F.placeboVoidT,
    });
  }
  const keep = holm(out.horizons.map((x) => x.p ?? 1));
  out.horizons.forEach((x, i) => { x.holm = keep[i]; x.passes = !x.void && x.dates >= F.minReportDates && x.mean != null && x.mean > 0 && (x.t ?? -Infinity) >= 2 && keep[i]; });
  const at20 = out.horizons.find((x) => x.h === 20);
  out.verdict = out.horizons.every((x) => x.void) ? "void" : report.length < F.minReportDates ? "too few to tell" : out.horizons.every((x) => x.passes) ? "passed" : out.horizons.some((x) => x.passes) ? "passed in part" : "did not pass";
  out.forwardStarts = Boolean(at20?.passes);
  out._report = report;
  return out;
}

async function run(outDir) {
  for (const id of Object.values(IDS)) if (!SMOKE) entryHash(id);
  // 1. The champion, rerun unchanged on its own data (the cache alone).
  const base = T.loadPanel();
  const Dh = T.buildRows(base);
  Dh.byK = Dh.dates.map(() => []);
  Dh.rows.k.forEach((k, i) => Dh.byK[k].push(i));
  const champ = {};
  for (const h of L.horizons) { log(`champion h=${h}`); champ[h] = T.horizon(Dh, h); }
  // 2. The clean, split-repaired panel and the refit on it, judged on the champion's held-out spans.
  const pre = SMOKE ? null : X.readParts(process.env.LEARN_PARTS ?? "learn5-parts");
  if (pre && (!pre.versions.length || pre.versions.some((v) => v !== 3))) throw new Error(`export body versions ${JSON.stringify(pre.versions)}: every part must be version 3; the run stops with no result`);
  const { panel, stores, rep } = assemble(true, pre);
  const Dc = T.buildRows(panel);
  if (Dc.dates.length < 100 && !SMOKE) throw new Error(`only ${Dc.dates.length} decision dates: the run stops with no result`);
  Dc.byK = Dc.dates.map(() => []);
  Dc.rows.k.forEach((k, i) => Dc.byK[k].push(i));
  const refit = {}, h2h = {};
  for (const h of L.horizons) {
    log(`refit h=${h}`);
    refit[h] = T.horizon(Dc, h, { selection: spanOf(champ[h].selection), report: spanOf(champ[h].report) });
    h2h[h] = headToHead(Dc, panel, refit[h], Dh, base, champ[h], h);
    log(`h=${h}: refit AUC ${refit[h].report.auc} spread ${JSON.stringify(refit[h].report.spreadAfterCosts)}; champion AUC ${champ[h].report.auc}; head to head ${JSON.stringify(h2h[h])}`);
  }
  const keep = holm(L.horizons.map((h) => h2h[h].p ?? 1));
  const promotion = L.horizons.map((h, i) => {
    const passes = modelPasses(refit[h].report);
    const beats = (h2h[h].gain ?? 0) > 0 && (h2h[h].t ?? -Infinity) >= 2;
    const promoted = passes && beats && keep[i];
    return { h, passes, beats, holm: keep[i], promoted, live: false, why: promoted ? "promoted, not live (the live inputs check comes first)" : !passes ? "the refit did not pass its model rule, so the champion is kept" : !beats ? "the refit did not beat the champion's log loss with t of 2 or more, so the champion is kept" : "the gain did not survive Holm across the two horizons, so the champion is kept" };
  });
  // 3. The recalibration of the shown chance (the champion's).
  const recal = L.horizons.map((h) => recalibrate(Dh, champ[h], h));
  const rk = holm(recal.map((x) => x.p ?? 1));
  recal.forEach((x, i) => { x.holm = rk[i]; x.passes = x.gain != null && x.gain > 0 && (x.t ?? -Infinity) >= 2 && rk[i] && x.eceRecal < x.eceShown; });
  const shipRecal = Boolean(recal.find((x) => x.h === 20)?.passes);
  // 4. The formula: the laggard chance (learn2's trade-less model at 120 sessions on the clean panel), then the backtest.
  const promoted20 = promotion.find((x) => x.h === 20)?.promoted ?? false;
  const caches = X.loadCaches(panel);
  const { extra } = X.makeExtra(panel, caches, stores, []);
  extra.market = null;
  if (SMOKE) extra.minNames = 30;
  const names = [...W.FEATURES, ...C.A1_STOCK, ...C.A2_STOCK];
  const kept = new Set(Q.INPUTS);
  const cols = [...W.FEATURES.map((f, a) => (kept.has(f) ? a : -1)), ...Q.INPUTS.filter((n) => !W.FEATURES.includes(n)).map((n) => { const a = names.indexOf(n); if (a < 0) throw new Error(`input ${n} not found`); return a; })];
  const Dl = buildRows2(panel, extra, cols);
  Dl.byK = Dl.dates.map(() => []);
  Dl.rows.k.forEach((k, i) => Dl.byK[k].push(i));
  log("laggard h=120");
  const lg = T.horizon(Dl, 120);
  const lagMap = chanceMap(Dl, panel, lg);
  const modelMap = promoted20 ? chanceMap(Dc, panel, refit[20]) : chanceMap(Dh, base, champ[20]);
  const fo = formula(panel, Dc, modelMap, lagMap, stores, promoted20);
  log(`formula: ${JSON.stringify({ weights: fo.weights, verdict: fo.verdict, horizons: fo.horizons?.map((x) => ({ h: x.h, mean: x.mean, t: x.t, passes: x.passes })) })}`);

  const kept1 = (await import("../src/lib/learn/wl-model-results.ts")).wlResults;
  const res = {
    generatedAt: new Date().toISOString(), smoke: SMOKE,
    entries: SMOKE ? null : Object.fromEntries(Object.entries(IDS).map(([k, id]) => [k, { id, sha256: entryHash(id) }])),
    data: {
      champion: { stocks: base.series.length, decisionDates: Dh.dates.length, rows: Dh.rows.k.length, from: Dh.dates[0]?.day ?? null, to: Dh.dates.at(-1)?.day ?? null },
      clean: { stocks: panel.series.length, decisionDates: Dc.dates.length, rows: Dc.rows.k.length, from: Dc.dates[0]?.day ?? null, to: Dc.dates.at(-1)?.day ?? null, exportVersions: rep.exportVersions, repair: { series: rep.repair.series, repairs: rep.repair.repairs }, keptDays: rep.keptDays, seriesUsed: rep.seriesUsed },
    },
    refit: {
      registerId: IDS.refit,
      horizons: L.horizons.map((h) => ({
        h, chosen: refit[h].chosen, cuts: refit[h].cuts, selection: { from: refit[h].selection.from, to: refit[h].selection.to, dates: refit[h].selection.dates, n: refit[h].selection.n, logLoss: refit[h].selection.logLoss },
        report: leanReport(refit[h].report), passes: modelPasses(refit[h].report),
        champion: { chosen: champ[h].chosen, report: leanReport(champ[h].report), keptWl1: kept1 && !kept1.smoke ? (() => { const k = kept1.horizons.find((x) => x.h === h); return k ? { auc: k.report.auc, spread: k.report.spreadAfterCosts, from: k.report.from, to: k.report.to } : null; })() : null },
        headToHead: h2h[h], ...(promotion.find((p) => p.h === h)?.promoted ? { final: refit[h].final } : {}),
      })),
    },
    promotion: { registerId: IDS.promotion, cells: promotion },
    recalibration: { registerId: IDS.recal, method: "Platt on logit(p), selection period only", horizons: recal, shipped: shipRecal },
    formula: { ...fo, laggard: { chosen: lg.chosen, auc: lg.report.auc, from: lg.report.from, to: lg.report.to } },
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/learn5.json`, JSON.stringify(res, T.hidden));
  writeFileSync(`${outDir}/learn5-results.ts`, `// Generated by scripts/learn5.mjs run (registers ${Object.values(IDS).join(", ")}). Copied from the Actions artifact unchanged.\n/* eslint-disable */\nexport const learn5Results: Record<string, any> | null = ${JSON.stringify(res, T.hidden)};\n`);
  log(`done: promotion ${promotion.map((p) => `${p.h}:${p.promoted}`).join(" ")}; recalibration shipped ${shipRecal}; formula ${fo.verdict}`);
}

// ------------------------------------------------------------------ robust: descriptive only (register 2026-12-20-learn5-formula-robustness)
const CAP = [-0.9, 1];
const capEx = (v) => Math.min(CAP[1], Math.max(CAP[0], v));
const median = (xs) => { if (!xs.length) return null; const a = [...xs].sort((p, q) => p - q), k = a.length >> 1; return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2; };

async function robust(outDir) {
  const id = "2026-12-20-learn5-formula-robustness";
  const hash = SMOKE ? "smoke" : entryHash(id);
  const kept = (await import("../src/lib/learn/learn5-results.ts")).learn5Results;
  if (!SMOKE && (!kept || kept.smoke)) throw new Error("the formula's results file is not in: run first");
  const base = T.loadPanel();
  const Dh = T.buildRows(base);
  Dh.byK = Dh.dates.map(() => []);
  Dh.rows.k.forEach((k, i) => Dh.byK[k].push(i));
  log("champion h=20");
  const ch20 = T.horizon(Dh, 20);
  const pre = SMOKE ? null : X.readParts(process.env.LEARN_PARTS ?? "learn5-parts");
  if (pre && (!pre.versions.length || pre.versions.some((v) => v !== 3))) throw new Error(`export body versions ${JSON.stringify(pre.versions)}: every part must be version 3; the run stops with no result`);
  const { panel, stores } = assemble(true, pre);
  const Dc = T.buildRows(panel);
  // (1) extreme 20-session labels on the champion's report dates
  const from = ch20.report.from, to = ch20.report.to;
  let n = 0, hi = 0, lo = 0, max = -Infinity, min = Infinity;
  for (let i = 0; i < Dc.rows.k.length; i++) {
    const d = Dc.dates[Dc.rows.k[i]].day;
    if (d < from || d > to) continue;
    const e = Dc.rows.ex[20][i];
    if (!Number.isFinite(e)) continue;
    n++;
    if (e > CAP[1]) hi++;
    if (e < CAP[0]) lo++;
    if (e > max) max = e;
    if (e < min) min = e;
  }
  // (2) the formula, recomputed with the weights the run chose
  const caches = X.loadCaches(panel);
  const { extra } = X.makeExtra(panel, caches, stores, []);
  extra.market = null;
  if (SMOKE) extra.minNames = 30;
  const names = [...W.FEATURES, ...C.A1_STOCK, ...C.A2_STOCK];
  const keep = new Set(Q.INPUTS);
  const cols = [...W.FEATURES.map((f, a) => (keep.has(f) ? a : -1)), ...Q.INPUTS.filter((q) => !W.FEATURES.includes(q)).map((q) => { const a = names.indexOf(q); if (a < 0) throw new Error(`input ${q} not found`); return a; })];
  const Dl = buildRows2(panel, extra, cols);
  Dl.byK = Dl.dates.map(() => []);
  Dl.rows.k.forEach((k, i) => Dl.byK[k].push(i));
  log("laggard h=120");
  const lg = T.horizon(Dl, 120);
  const fo = formula(panel, Dc, chanceMap(Dh, base, ch20), chanceMap(Dl, panel, lg), stores, false);
  const same = SMOKE || (fo.weights?.wS === kept.formula.weights?.wS && fo.weights?.wI === kept.formula.weights?.wI && fo.report.dates === kept.formula.report.dates);
  const { wS, wI } = SMOKE ? fo.weights : kept.formula.weights;
  const horizons = F.horizons.map((h) => {
    const per = [], capped = [], plac = [], pool = [];
    let names = 0, big = 0;
    for (const d of fo._report) {
      const top = topOf(d.pool, wS, wI).filter((x) => Number.isFinite(x.ex[h]));
      if (!top.length) continue;
      per.push(mean(top.map((x) => x.ex[h])));
      capped.push(mean(top.map((x) => capEx(x.ex[h]))));
      names += top.length; big += top.filter((x) => x.ex[h] > CAP[1]).length;
      const pl = placeboOf(d.pool, d.day).filter((x) => Number.isFinite(x.ex[h]));
      if (pl.length) plac.push(mean(pl.map((x) => capEx(x.ex[h]))));
      const all = d.pool.filter((x) => Number.isFinite(x.ex[h]));
      if (all.length) pool.push(mean(all.map((x) => capEx(x.ex[h]))));
    }
    const best = per.indexOf(Math.max(...per));
    const without = per.filter((_, i) => i !== best);
    const nwC = W.neweyWest(capped, lagOf(h)), nwW = W.neweyWest(without, lagOf(h)), nwP = W.neweyWest(plac, lagOf(h));
    return { h, dates: per.length, mean: r6(mean(per)), median: r6(median(per)), capped: { mean: r6(nwC.mean), t: r4(nwC.t) }, withoutBestDate: { mean: r6(nwW.mean), t: r4(nwW.t), bestDate: r6(per[best] ?? null) }, topNames: names, shareAbove100: r4(names ? big / names : null), placeboCapped: { mean: r6(nwP.mean), t: r4(nwP.t) }, poolCapped: r6(mean(pool)) };
  });
  const res = {
    registerId: id, entrySha256: hash, smoke: SMOKE, generatedAt: new Date().toISOString(), cap: CAP,
    reproduces: same,
    labels20: { from, to, rows: n, above100: hi, below90: lo, max: r4(max), min: r4(min) },
    formula: { weights: { wS, wI }, reportDates: fo.report.dates, horizons },
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/learn5-robust.json`, JSON.stringify(res));
  writeFileSync(`${outDir}/learn5-robust-results.ts`, `// Generated by scripts/learn5.mjs robust (register ${id}, descriptive). Copied from the Actions artifact unchanged.\n/* eslint-disable */\nexport const learn5Robust: Record<string, any> | null = ${JSON.stringify(res)};\n`);
  log(`robust: ${JSON.stringify(res)}`);
}

const [mode, a] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported (tests): no command */ }
else if (mode === "run") await run(a ?? "learn5-out");
else if (mode === "robust") await robust(a ?? "learn5-out");
else throw new Error("mode is run or robust");
