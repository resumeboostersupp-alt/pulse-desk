// learn3 items 1-3: the second-source split screen S3b, the trade-less rerun on it (register
// 2026-12-20-learn3-second-source-rerun) and where the laggard edge lives (2026-12-20-learn3-laggard-where). Both entries
// were written before this script first ran on the data. GitHub Actions only (.github/workflows/learn3-run.yml); no
// market-data host is asked. The deployed stores are read once by scripts/learn-wl-challenger.mjs fetch (store reads
// only); raw rows stay in the runner and are deleted, and only aggregate results leave it.
//
//   LEARN_CHALLENGER=a2 LEARN_PARTS=<parts-dir> node --max-old-space-size=13000 --experimental-strip-types scripts/learn3.mjs run <out>
//   LEARN_SMOKE=1 ... run on made-up random walks (a second source is made up for half the series).
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as W from "../src/lib/learn/wl-model.ts";
import * as C from "../src/lib/learn/wl-challengers.ts";
import * as Q from "../src/lib/learn/learn2.ts";
import * as R from "../src/lib/learn/learn3.ts";
import * as SR from "../src/lib/learn/split-repair.ts";
import { WORLD_SUFFIX } from "../src/lib/marketstack.ts";
import { universe } from "../src/lib/universe-data.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import * as T from "./learn-wl-train.mjs";
import * as X from "./learn-wl-challenger.mjs";
import { buildRows, arms } from "./learn2-wl.mjs";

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

/** The stored splits of a cached Yahoo chart (events.splits) as NY calendar day -> factors (numerator / denominator). */
function yahooSplits(id) {
  const out = new Map();
  if (SMOKE) return out;
  try {
    const j = JSON.parse(readFileSync(`${CACHE}cheap-stocks-yahoo-${id}.json`, "utf8"));
    const res = j?.chart?.result?.[0];
    const off = Number(res?.meta?.gmtoffset ?? 0);
    for (const x of Object.values(res?.events?.splits ?? {})) {
      const day = new Date((Number(x.date) + off) * 1000).toISOString().slice(0, 10);
      const f = Number(x.numerator) / Number(x.denominator);
      if (f > 0 && Number.isFinite(f)) { if (!out.has(day)) out.set(day, []); out.get(day).push(f); }
    }
  } catch { /* no file: no stored split */ }
  return out;
}

const addSplits = (into, from) => { for (const [d, fs] of from) { if (!into.has(d)) into.set(d, []); into.get(d).push(...fs); } };
const closeMap = (s) => new Map(s.d.map((d, i) => [d, s.c[i]]));

// ------------------------------------------------------------------ data: US only, S1 as learn2, S2 as learn2, S3b (second source)
/**
 * `repair`: null = the export's Marketstack closes as served (the registered rerun); true = with the split repair step
 * (src/lib/learn/split-repair.ts) applied, as body version 3 serves them; false = without it (a version-3 part's `rp` log
 * undone). Stage B's repair-check compares false with true.
 * `opts.screen` (learn6 only, register 2026-12-21-learn6-champion-on-screened-export): the price screen of
 * 2026-12-21-tabs20-history-price-screen (price-screen.ts screenSeries), applied to each US Marketstack series right
 * after the split repair; the sessions it leaves out are removed. Without it nothing changes.
 */
export function assemble(repair = null, storesIn = null, opts = {}) {
  const base = T.loadPanel();
  const stores = storesIn ?? (SMOKE ? X.fakeStores(base.series) : X.readParts(process.env.LEARN_PARTS ?? "learn3-parts"));
  if (!SMOKE) {
    const old = stores.c5.filter((x) => !x.foreign && foreignSymbol(x.s));
    if (old.length) throw new Error(`the export is the old one (${old.length} foreign listings not marked): the run stops with no result`);
    const v = stores.versions ?? [];
    // the registered rerun read version 2 and only that; the repair check reads 2 (repairs it) or 3 (undoes its log)
    // learn8 names the version it was registered on (4, the price screen applied by the server); nothing else passes one
    const okV = opts.versions ?? (repair == null ? [2] : R.L3.exportVersions);
    if (!v.length || v.some((x) => !okV.includes(x))) throw new Error(`export body versions ${JSON.stringify(v)}: every part must be version ${okV.join(" or ")}; the run stops with no result`);
  }
  const rep = {
    exportVersions: stores.versions ?? null, cacheSeries: base.series.length, foreignLeftOut: 0,
    s1: { replaced: 0, keptYahoo: 0, added: 0, notLonger: 0 },
    s2: { series: 0, days: 0 },
    classes: Object.fromEntries(["confirmed", "disagree", "unclear", "split-record", "uncovered-whole", "extreme"].map((k) => [k, { days: 0, series: 0, examples: [] }])),
    uncovered: null,
    s3b: { seriesCut: 0, daysCut: 0 },
    learn2S3: { seriesCut: 0, daysCut: 0 },
    keptByS3bCutByLearn2: 0, cutByS3bKeptByLearn2: 0,
    abvx: null,
    keptDays: 0,
    repair: { mode: repair, series: 0, repairs: 0, kinds: {}, examples: [], agreeYahooBefore: 0, agreeYahooAfter: 0, withYahoo: 0, left: 0, leftExamples: [], stepWithYahoo: 0, stepAgreeBefore: 0, stepAgreeAfter: 0, retDays: 0, retAgreeBefore: 0, retAgreeAfter: 0, flipped: [], aapl: [] },
  };
  // Every US symbol: its chosen series (u), the second source (o) and both sources' stored splits.
  const sym = new Map();
  for (const y of base.series) {
    if (foreignSymbol(y.id)) continue;
    const sp = yahooSplits(y.id);
    y.own = new Set(sp.keys());
    sym.set(X.norm(y.id), { u: y, o: null, splits: new Map(sp) });
  }
  if (SMOKE) {
    // a second source for half the series; a doubling on day 400 in every third series, shown by the second source in
    // one in twelve (confirmed), not shown in the others that have one (disagree), uncovered in the rest
    let k = 0;
    for (const e of sym.values()) {
      if (k % 2) e.o = { d: e.u.d, c: Float64Array.from(e.u.c, (x) => x * 1.001) };
      if (k % 3 === 0 && e.u.c.length > 500) { for (let i = 400; i < e.u.c.length; i++) e.u.c[i] *= 2; if (k % 12 === 3 && e.o) for (let i = 400; i < e.o.c.length; i++) e.o.c[i] *= 2; }
      k++;
    }
  }
  for (const x of stores.c5) {
    if (x.foreign || foreignSymbol(x.s)) { if (x.src === "ms") rep.foreignLeftOut++; continue; }
    if (x.src !== "ms" || !x.d?.length) continue;
    const d = x.d.map(X.dayOfNo);
    const msSp = new Map();
    d.forEach((day, i) => { const f = Number(x.sf?.[i]); if (x.sf && f !== 1 && f > 0) { if (!msSp.has(day)) msSp.set(day, []); msSp.get(day).push(f); } });
    const s = { id: x.s, d, c: Float64Array.from(x.c), v: Float64Array.from(x.v ?? [], (q) => (q > 0 ? q : 0)), own: new Set(msSp.keys()) };
    if (s.v.length !== s.d.length) s.v = new Float64Array(s.d.length);
    const e = sym.get(X.norm(x.s));
    if (repair != null) {
      // the closes as stored (a version-3 part's rp log undone), then the repair step with the Yahoo cache series as the
      // second source: a step Yahoo shows too is left
      const before = x.rp?.length ? Float64Array.from(SR.undoRepairs(d, Array.from(s.c), x.rp)) : s.c;
      const fix = SR.repairSplits(d, Array.from(before), msSp, "marketstack split_factor", e?.u ? closeMap(e.u) : null);
      const after = Float64Array.from(fix.c), log = fix.repairs;
      rep.repair.left += fix.left.length;
      for (const r of fix.left) if (rep.repair.leftExamples.length < 20) rep.repair.leftExamples.push({ s: x.s, ...r });
      const use = repair ? after : before;
      if (use !== s.c && use.some((q, i) => q !== s.c[i])) { const k = Float64Array.from(use, (q, i) => s.c[i] / q); s.v = Float64Array.from(s.v, (q, i) => q * k[i]); s.c = use; }
      if (log.length && repair) {
        const R0 = rep.repair;
        R0.series++; R0.repairs += log.length;
        for (const r of log) { R0.kinds[r.kind] = (R0.kinds[r.kind] ?? 0) + 1; if (R0.examples.length < 40) R0.examples.push({ s: x.s, day: r.day, splitDay: r.splitDay, factor: r.factor, kind: r.kind }); }
        const y = e?.u; // the Yahoo cache series of the same symbol, when there is one
        if (y) {
          R0.withYahoo++;
          const ab = Q.crossSourceAgree({ d, c: before }, y).agree, aa = Q.crossSourceAgree({ d, c: after }, y).agree;
          if (ab) R0.agreeYahooBefore++;
          if (aa) R0.agreeYahooAfter++;
          // the step day itself: Yahoo's return across it beside ours, before and after the repair
          const ym = closeMap(y);
          for (const r of log) {
            const i = d.indexOf(r.day), p0 = ym.get(d[i - 1]), p1 = ym.get(d[i]);
            if (!(i > 0 && p0 > 0 && p1 > 0)) continue;
            R0.stepWithYahoo++;
            if (Math.abs(Math.log(after[i] / after[i - 1] / (p1 / p0))) < Math.log(1.25)) R0.stepAgreeAfter++;
            if (Math.abs(Math.log(before[i] / before[i - 1] / (p1 / p0))) < Math.log(1.25)) R0.stepAgreeBefore++;
          }
          // every overlap day's daily return, ours beside Yahoo's (within 1 point), before and after: the returns are what a
          // study reads; a level that differs by one constant factor (another share basis) changes no return
          const retAgree = (c) => { let n = 0, k = 0; for (let i = 1; i < d.length; i++) { const p0 = ym.get(d[i - 1]), p1 = ym.get(d[i]); if (!(p0 > 0 && p1 > 0 && c[i - 1] > 0)) continue; n++; if (Math.abs(c[i] / c[i - 1] - p1 / p0) <= 0.01) k++; } return { n, k }; };
          const rb = retAgree(before), ra = retAgree(after);
          R0.retDays += ra.n; R0.retAgreeBefore += rb.k; R0.retAgreeAfter += ra.k;
          const ratios = d.map((q, i) => (ym.get(q) > 0 ? after[i] / ym.get(q) : null)).filter((q) => q != null).sort((p, q) => p - q);
          const qn = (f) => ratios[Math.min(ratios.length - 1, Math.floor(f * ratios.length))];
          if (ab && !aa && R0.flipped.length < 20) R0.flipped.push({ s: x.s, repairs: log.map((r) => `${r.day} ${r.factor} ${r.kind}`), yahooLast: y.d[y.d.length - 1], levelRatio: { p10: r6(qn(0.1)), p50: r6(qn(0.5)), p90: r6(qn(0.9)) }, retAgreeBefore: rb, retAgreeAfter: ra });
        }
      }
      if (X.norm(x.s) === "AAPL") {
        for (const [day, yahoo] of SR.AAPL_YAHOO) {
          const i = d.indexOf(day);
          rep.repair.aapl.push({ day, yahooReturn: yahoo, before: i > 0 ? r6(before[i] / before[i - 1] - 1) : null, after: i > 0 ? r6(after[i] / after[i - 1] - 1) : null, agrees: i > 0 && Math.abs(after[i] / after[i - 1] - 1 - yahoo) <= 0.01 });
        }
      }
    }
    if (opts.screen) {
      const sc = opts.screen(s.d, Array.from(s.c), Array.from(s.v), x.sf ? x.sf.map(Number) : null);
      const R1 = (rep.screen ??= { series: 0, hits: {}, sessionsLeftOut: 0 });
      if (sc.hits.length) R1.series++;
      for (const h of sc.hits) R1.hits[h.kind] = (R1.hits[h.kind] ?? 0) + 1;
      const idx = sc.keep.map((k, i) => (k ? i : -1)).filter((i) => i >= 0);
      R1.sessionsLeftOut += s.d.length - idx.length;
      s.d = idx.map((i) => s.d[i]);
      s.c = Float64Array.from(idx, (i) => sc.c[i]);
      s.v = Float64Array.from(idx, (i) => { const q = sc.v ? sc.v[i] : 0; return q > 0 ? q : 0; });
      if (!s.d.length) continue;
    }
    if (!e) { sym.set(X.norm(x.s), { u: s, o: null, splits: msSp }); rep.s1.added++; continue; }
    addSplits(e.splits, msSp);
    if (s.d.length <= e.u.d.length) { e.o = s; rep.s1.notLonger++; continue; }
    if (Q.crossSourceAgree(s, e.u).agree) { e.o = e.u; e.u = s; rep.s1.replaced++; }
    else { e.o = s; rep.s1.keptYahoo++; }
  }
  // First pass: S2 and the S3b classes of every candidate day; learn2's S3 on the same series beside it.
  const work = [];
  const all = [];
  for (const e of sym.values()) {
    const { u } = e;
    const { kept, badPrints } = R.s2(u.c);
    if (badPrints.length) { rep.s2.series++; rep.s2.days += badPrints.length; }
    const jumps = R.classifyJumps(u.d, u.c, kept, e.o ? closeMap(e.o) : null, e.splits);
    all.push(...jumps);
    const l2 = Q.screenSeries(u.c, u.d.map((d) => u.own?.has(d) ?? false));
    work.push({ u, kept, badPrints, jumps, l2 });
  }
  rep.uncovered = R.uncoveredDecision(all);
  // Second pass: cut.
  const out = [];
  for (const w of work) {
    const { u, kept, badPrints, jumps, l2 } = w;
    const sc = R.screen3(kept, badPrints, jumps, rep.uncovered.keep);
    const seen = new Set();
    for (const j of jumps) {
      const k = rep.classes[j.cls];
      k.days++;
      if (!seen.has(j.cls)) { k.series++; seen.add(j.cls); }
      if (k.examples.length < 20) k.examples.push({ s: u.id, day: u.d[j.i] });
    }
    if (sc.cutAt != null) { rep.s3b.seriesCut++; rep.s3b.daysCut += kept.length - sc.keep.length; }
    if (l2.cutAt != null) { rep.learn2S3.seriesCut++; rep.learn2S3.daysCut += u.d.length - l2.badPrints.length - l2.keep.length; }
    const a = new Set(sc.keep), b = new Set(l2.keep);
    for (const i of a) if (!b.has(i)) rep.keptByS3bCutByLearn2++;
    for (const i of b) if (!a.has(i)) rep.cutByS3bKeptByLearn2++;
    if (X.norm(u.id) === "ABVX") {
      const i = u.d.indexOf("2025-07-23");
      const j = jumps.find((x) => x.i === i);
      rep.abvx = { day: "2025-07-23", inSeries: i >= 0, cls: j?.cls ?? null, keptByS3b: a.has(i), keptByLearn2: b.has(i) };
    }
    rep.keptDays += sc.keep.length;
    if (sc.keep.length < W.WINDOW + 5) continue;
    out.push({ id: u.id, d: sc.keep.map((i) => u.d[i]), c: Float64Array.from(sc.keep, (i) => u.c[i]), v: Float64Array.from(sc.keep, (i) => u.v[i] ?? 0) });
  }
  rep.seriesUsed = out.length;
  log(`data: ${JSON.stringify({ ...rep, classes: Object.fromEntries(Object.entries(rep.classes).map(([k, v]) => [k, { days: v.days, series: v.series }])) })}`);
  return { panel: X.finishPanel(out, base.spy), stores, rep };
}

function prepare() {
  const { panel, stores, rep } = assemble();
  const caches = X.loadCaches(panel);
  const { extra } = X.makeExtra(panel, caches, stores, []);
  extra.market = null; // as learn2: the market-condition inputs are dropped
  if (SMOKE) extra.minNames = 30;
  const names = [...W.FEATURES, ...C.A1_STOCK, ...C.A2_STOCK];
  const kept = new Set(Q.INPUTS);
  const cols = [...W.FEATURES.map((f, a) => (kept.has(f) ? a : -1)), ...Q.INPUTS.filter((n) => !W.FEATURES.includes(n)).map((n) => { const a = names.indexOf(n); if (a < 0) throw new Error(`input ${n} not found`); return a; })];
  const D = buildRows(panel, extra, cols);
  if (D.dates.length < 150) throw new Error(`only ${D.dates.length} decision dates: the run stops with no result`);
  D.byK = D.dates.map(() => []);
  D.rows.k.forEach((k, i) => D.byK[k].push(i));
  return { panel, rep, D };
}

// ------------------------------------------------------------------ the laggard cells (2026-12-20-learn3-laggard-where)
const SECTOR = (() => {
  const m = new Map();
  for (const x of [...universe.markets, ...cheapUniverse.markets]) { const k = X.norm(x.s); if (!m.has(k) && x.sec) m.set(k, x.sec); }
  return m;
})();

function where(D, panel, got) {
  const { rows } = D;
  const { series } = panel;
  const checks = got.checksFor("SELL", "edge").filter((_, q) => q % Q.L2.monthlyEvery === 0);
  const sizeName = ["small", "middle", "large"];
  const lists = checks.map(({ m, picks }) => {
    const third = R.sizeThirds(picks.map((p) => rows.dv[p.i]));
    const tagged = picks.map((p, z) => ({ ...p, third: third[z] }));
    const sorted = [...tagged].sort((a, b) => b.score - a.score);
    const top = sorted.slice(0, Math.max(1, Math.floor(sorted.length * Q.L2.top)));
    return { m, names: top.map((p) => ({ s: p.s, cost: p.cost, cells: [`size:${sizeName[p.third]}`, ...(SECTOR.has(X.norm(series[p.s].id)) ? [`sector:${SECTOR.get(X.norm(series[p.s].id))}`] : [])] })) };
  });
  const cellIds = [...new Set(lists.flatMap((l) => l.names.flatMap((x) => x.cells)))].sort();
  const whole = Q.simulate(checks, "M", "SELL", got.ret, got.spyRet);
  const wholeSt = Q.armStats(whole, Q.L2.lagM, L.step * Q.L2.monthlyEvery);
  const cells = cellIds.map((id) => {
    const ps = R.cellPeriods(lists, id, "SELL", got.ret, got.spyRet);
    const st = Q.armStats(ps, Q.L2.lagM, L.step * Q.L2.monthlyEvery);
    // share of the list's names and contribution to its mean net (every period, no minimum)
    const any = R.cellPeriods(lists, id, "SELL", got.ret, got.spyRet, 1);
    const byM = new Map(any.map((p) => [p.m0, p]));
    let share = 0, contrib = 0;
    for (let q = 0; q + 1 < lists.length; q++) {
      const n = lists[q].names.length, g = lists[q].names.filter((x) => x.cells.includes(id)).length;
      share += n ? g / n : 0;
      const p = byM.get(lists[q].m);
      if (p && n) contrib += (g / n) * p.net;
    }
    const P = Math.max(1, lists.length - 1);
    return { id, periods: st.periods, meanNames: r4(st.held), meanNet: r6(st.mean), t: r4(st.t), annualNet: r4(st.annual), meanGross: r6(st.grossMean), meanCost: r6(st.costMean), share: r4(share / P), contribution: r6(contrib / P), inFamily: st.periods >= R.L3.cellMinPeriods };
  });
  const fam = cells.filter((c) => c.inFamily);
  const ps = fam.map((c) => (c.t == null ? 1 : C.pUpperNormal(c.t)));
  const keep = C.holm(ps);
  fam.forEach((c, i) => { c.p = r6(ps[i]); c.holm = keep[i]; c.passes = got.modelOk && c.meanNet != null && c.meanNet > 0 && (c.t ?? -Infinity) >= 2 && keep[i]; });
  for (const c of cells) if (!c.inFamily) { c.p = null; c.holm = false; c.passes = false; }
  return {
    registerId: R.WHERE_ID,
    entrySha256: SMOKE ? "smoke" : entryHash(R.WHERE_ID),
    arm: { h: 120, rule: "M", side: "SELL", periods: wholeSt.periods, meanNet: r6(wholeSt.mean), t: r4(wholeSt.t), annualNet: r4(wholeSt.annual), held: r4(wholeSt.held) },
    modelOk: got.modelOk,
    family: fam.length,
    cells,
    passed: cells.filter((c) => c.passes).map((c) => c.id),
  };
}

// ------------------------------------------------------------------ run
async function run(outDir) {
  const hash = SMOKE ? "smoke" : entryHash(R.RERUN_ID);
  const { panel, rep, D } = prepare();
  const horizons = [];
  let whereOut = null;
  for (const h of Q.L2.horizons) {
    log(`h=${h}: walk`);
    const res = T.horizon(D, h);
    let got = null;
    const a = arms(D, panel, h, res, h === 120 ? (x) => { got = x; } : undefined);
    if (h === 120) whereOut = where(D, panel, got);
    const { final, ...lean } = res;
    horizons.push({ ...lean, report: { ...lean.report, families: undefined }, final, arms: a });
    log(`h=${h}: chosen ${res.chosen}; AUC ${res.report.auc}; ${a.primary.map((x) => `${x.rule}-${x.side} net ${x.meanNet} t ${x.t}`).join("; ")}`);
  }
  const prim = horizons.flatMap((x) => x.arms.primary);
  const ps = prim.map((a) => (a.t == null ? 1 : C.pUpperNormal(a.t)));
  const keep = C.holm(ps);
  prim.forEach((a, i) => { a.p = r6(ps[i]); a.holm = keep[i]; a.passes = a.rulesMet && keep[i]; });
  const passed = prim.filter((a) => a.passes).map((a) => `${a.h}-${a.rule}-${a.side}`);
  const leanRep = (r) => ({ from: r.from, to: r.to, dates: r.dates, n: r.n, auc: r.auc, brier: r.brier, brierBase: r.brierBase, logLoss: r.logLoss, base: r.base, spreadGross: r.spreadGross, spreadAfterCosts: r.spreadAfterCosts, topTurnover: r.topTurnover, calibration: r.calibration });
  const rerun = {
    registerId: R.RERUN_ID, entrySha256: hash, smoke: SMOKE, generatedAt: new Date().toISOString(), inputs: [...Q.INPUTS],
    data: { ...rep, survivorsOnly: true, from: D.dates[0]?.day ?? null, to: D.dates.at(-1)?.day ?? null, decisionDates: D.dates.length, rows: D.rows.k.length },
    passed,
    horizons: horizons.map((x) => ({ h: x.h, chosen: x.chosen, selection: { from: x.selection.from, to: x.selection.to, dates: x.selection.dates, n: x.selection.n, logLoss: x.selection.logLoss }, report: leanRep(x.report), cuts: x.cuts, bands: x.report.bands, arms: x.arms, ...(passed.some((p) => p.startsWith(`${x.h}-`)) ? { final: x.final } : {}) })),
  };
  const res = { generatedAt: new Date().toISOString(), smoke: SMOKE, rerun, where: whereOut };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/learn3.json`, JSON.stringify(res, T.hidden));
  writeFileSync(`${outDir}/learn3-results.ts`, `// Generated by scripts/learn3.mjs run (registers ${R.RERUN_ID}, ${R.WHERE_ID}). Copied from the Actions artifact unchanged.\n/* eslint-disable */\nexport const learn3Results: Record<string, any> | null = ${JSON.stringify(res, T.hidden)};\n`);
  log(`rerun passed: ${passed.length ? passed.join(", ") : "none"}; where passed: ${whereOut?.passed?.length ? whereOut.passed.join(", ") : "none"}`);
}

// ------------------------------------------------------------------ stage B: the split repair, proved on the data
// Not a test and not registered: it scores nothing. It runs the same screen on the same stores without and with the
// repair step and reports what the repair changed. The registered entries are not re-scored and lg-1 is not refitted.
function repairCheck(outDir) {
  const stores = SMOKE ? null : X.readParts(process.env.LEARN_PARTS ?? "learn3-parts");
  const before = assemble(false, stores).rep;
  const after = assemble(true, stores).rep;
  const lean = (r) => ({ keptDays: r.keptDays, seriesUsed: r.seriesUsed, splitRecord: r.classes["split-record"], s3b: r.s3b, uncovered: r.uncovered });
  const res = {
    generatedAt: new Date().toISOString(), smoke: SMOKE, repairVersion: SR.REPAIR_VERSION, exportVersions: after.exportVersions,
    before: lean(before), after: lean(after), daysBack: after.keptDays - before.keptDays,
    repair: after.repair,
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/repair-check.json`, JSON.stringify(res, null, 1));
  log(`repair check: ${JSON.stringify({ ...res, repair: { ...res.repair, examples: res.repair.examples.slice(0, 5) } })}`);
}

const [mode, a] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported: no command */ }
else if (mode === "run") await run(a ?? "learn3-out");
else if (mode === "repair-check") repairCheck(a ?? "learn3-out");
else throw new Error("mode is run or repair-check");
