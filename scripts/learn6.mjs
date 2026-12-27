// learn6: the champion's held-out check on the price-screened export (register 2026-12-21-learn6-champion-on-screened-
// export, described only) and the signal-inputs challenger (2026-12-21-learn6-signal-inputs-challenger, judged by
// learn5's promotion rule). Both registered before this script existed. GitHub Actions only (.github/workflows/learn6-run.yml);
// no market-data host is asked. The deployed stores are read once by scripts/learn-wl-challenger.mjs fetch (store reads
// only); raw rows stay in the runner and are deleted, and only aggregate results leave it.
//
//   LEARN_CHALLENGER=a2 LEARN_PARTS=<parts-dir> node --max-old-space-size=13000 --experimental-strip-types scripts/learn6.mjs run <out>
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as W from "../src/lib/learn/wl-model.ts";
import * as C from "../src/lib/learn/wl-challengers.ts";
import { IDS, SCREEN_FILE, SCREEN_SHA256, holm, lagOf, modelPasses, promotionCell, scoreChances, screenInputs, spearman } from "../src/lib/learn/learn6.ts";
import * as T from "./learn-wl-train.mjs";
import * as X from "./learn-wl-challenger.mjs";
import { assemble } from "./learn3.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const L = W.WL;
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function entryHash(id) {
  const e = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing: register before running`);
  return createHash("sha256").update(JSON.stringify(e)).digest("hex");
}

/** tabs20's screen, pinned by its sha256 (the workflow fetches it from builder/tabs20 when main does not have it yet). */
async function loadScreen() {
  const p = here(`../${SCREEN_FILE}`);
  if (!existsSync(p)) throw new Error(`${SCREEN_FILE} is missing: the run stops with no result`);
  const sha = createHash("sha256").update(readFileSync(p)).digest("hex");
  if (sha !== SCREEN_SHA256) throw new Error(`${SCREEN_FILE} sha256 ${sha} is not the pinned ${SCREEN_SHA256}: the run stops with no result`);
  const m = await import("../src/lib/learn/price-screen.ts");
  return { screen: m.screenSeries, version: m.SCREEN_VERSION, sha };
}

export const keyOf = (id, day) => `${X.norm(id)}|${day}`;
export const spanOf = (part) => ({ from: part.from, to: part.to });
export const leanReport = (r) => ({ from: r.from, to: r.to, dates: r.dates, n: r.n, auc: r.auc, brier: r.brier, brierBase: r.brierBase, logLoss: r.logLoss, base: r.base, spreadAfterCosts: r.spreadAfterCosts, spreadAboveCosts: r.spreadAboveCosts, calibration: r.calibration });
export const byKOf = (D) => { D.byK = D.dates.map(() => []); D.rows.k.forEach((k, i) => D.byK[k].push(i)); return D; };

/** The champion's held-out chances, keyed by symbol and decision day. */
export function champMap(Dh, panelH, res) {
  const out = new Map();
  for (const x of res._report) out.set(keyOf(panelH.series[Dh.rows.s[x.i]].id, Dh.dates[x.k].day), x[res._key]);
  return out;
}

/** (2) The champion's report chances against another panel's labels, on the rows both have. */
function champOnLabels(D, panel, chances, h, span, base) {
  const by = new Map();
  for (let i = 0; i < D.rows.k.length; i++) {
    const d = D.dates[D.rows.k[i]];
    if (d.day < span.from || d.day > span.to) continue;
    const e = D.rows.ex[h][i];
    if (!Number.isFinite(e)) continue;
    const p = chances.get(keyOf(panel.series[D.rows.s[i]].id, d.day));
    if (p == null) continue;
    const k = D.rows.k[i];
    if (!by.has(k)) by.set(k, []);
    by.get(k).push({ p, ex: e, cost: T.costAt(D.rows, i) });
  }
  const s = scoreChances([...by.keys()].sort((a, b) => a - b).map((k) => by.get(k)), base, h);
  return { ...s, auc: r4(s.auc), brier: r6(s.brier), brierBase: r6(s.brierBase), spreadAfterCosts: { mean: r6(s.spreadAfterCosts.mean), t: r4(s.spreadAfterCosts.t), n: s.spreadAfterCosts.n } };
}

/** Head to head on shared rows (labels from D), as scripts/learn5.mjs headToHead. */
export function headToHead(Dc, panelC, rc, chances, h) {
  const byDate = new Map();
  let rows = 0;
  for (const x of rc._report) {
    const e = Dc.rows.ex[h][x.i];
    if (!Number.isFinite(e)) continue;
    const pc = chances.get(keyOf(panelC.series[Dc.rows.s[x.i]].id, Dc.dates[x.k].day));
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
  return { rows, dates: ks.length, champion: r6(mean(ks.map((k) => byDate.get(k)[0] / byDate.get(k)[2]))), challenger: r6(mean(ks.map((k) => byDate.get(k)[1] / byDate.get(k)[2]))), gain: r6(nw.mean), t: r4(nw.t), p: r6(nw.t == null || !Number.isFinite(nw.t) ? 1 : C.pUpperNormal(nw.t)) };
}

function extremes(D, h, span) {
  let n = 0, hi = 0, lo = 0, max = -Infinity, min = Infinity;
  for (let i = 0; i < D.rows.k.length; i++) {
    const d = D.dates[D.rows.k[i]].day;
    if (d < span.from || d > span.to) continue;
    const e = D.rows.ex[h][i];
    if (!Number.isFinite(e)) continue;
    n++; if (e > 1) hi++; if (e < -0.9) lo++; if (e > max) max = e; if (e < min) min = e;
  }
  return { from: span.from, to: span.to, rows: n, above100: hi, below90: lo, max: r4(max), min: r4(min) };
}

async function run(outDir) {
  const hashes = Object.fromEntries(Object.entries(IDS).map(([k, id]) => [k, { id, sha256: entryHash(id) }]));
  entryHash("2026-12-20-learn5-wl-promotion-rule");
  const scr = await loadScreen();
  // 1. The champion rerun on its own cache.
  const base = T.loadPanel();
  const Dh = byKOf(T.buildRows(base));
  const champ = {}, cmap = {};
  for (const h of L.horizons) { log(`champion h=${h}`); champ[h] = T.horizon(Dh, h); cmap[h] = champMap(Dh, base, champ[h]); }
  const kept1 = (await import("../src/lib/learn/wl-model-results.ts")).wlResults;
  const reproduces = L.horizons.every((h) => { const k = kept1?.horizons?.find((x) => x.h === h); return k && k.report.auc === champ[h].report.auc && k.report.spreadAfterCosts?.mean === champ[h].report.spreadAfterCosts.mean; });
  // 2. The export, unscreened (learn5's clean panel) and screened.
  const pre = X.readParts(process.env.LEARN_PARTS ?? "learn6-parts");
  if (!pre.versions.length || pre.versions.some((v) => v !== 3)) throw new Error(`export body versions ${JSON.stringify(pre.versions)}: every part must be version 3; the run stops with no result`);
  const U = assemble(true, pre);
  const S = assemble(true, pre, { screen: scr.screen });
  log(`screen: ${JSON.stringify(S.rep.screen)}`);
  const Du = byKOf(T.buildRows(U.panel));
  const Ds = byKOf(T.buildRows(S.panel));
  if (Ds.dates.length < 100) throw new Error(`only ${Ds.dates.length} decision dates: the run stops with no result`);
  const screened = { horizons: [] };
  for (const h of L.horizons) {
    const rep = spanOf(champ[h].report), b = champ[h].selection.base;
    log(`screened h=${h}: champion on labels, refit`);
    const onU = champOnLabels(Du, U.panel, cmap[h], h, rep, b);
    const onS = champOnLabels(Ds, S.panel, cmap[h], h, rep, b);
    const refit = T.horizon(Ds, h, { selection: spanOf(champ[h].selection), report: rep });
    screened.horizons.push({
      h, champion: { chosen: champ[h].chosen, report: leanReport(champ[h].report) },
      championOnUnscreenedLabels: onU, championOnScreenedLabels: onS,
      refit: { chosen: refit.chosen, report: leanReport(refit.report), passesModelRule: modelPasses(refit.report), headToHead: headToHead(Ds, S.panel, refit, cmap[h], h) },
      labelsUnscreened: extremes(Du, h, rep), labelsScreened: extremes(Ds, h, rep),
    });
    log(`h=${h}: ${JSON.stringify(screened.horizons.at(-1).championOnScreenedLabels)} refit AUC ${refit.report.auc} spread ${JSON.stringify(refit.report.spreadAfterCosts)}`);
  }
  // 3. The challenger: every candidate input on the screened panel, the selection-span screen, then wl-1 on the kept.
  const stores = S.stores;
  const names0 = new Set();
  for (const r of stores.fl) for (const [k, v] of Object.entries(r.f ?? {})) if (typeof v === "number" && Number.isFinite(v)) names0.add(k);
  const fundNames = [...names0].sort();
  const caches = X.loadCaches(S.panel);
  const { extra, coverage } = X.makeExtra(S.panel, caches, stores, fundNames);
  extra.market = null;
  const Da = byKOf(T.buildRows(S.panel, extra));
  let names = [...W.FEATURES, ...C.A1_STOCK, ...C.A2_STOCK, ...fundNames.map((f) => `fund:${f}`)];
  const sel20 = spanOf(champ[20].selection);
  let rowsN = 0;
  const cnt = new Array(fundNames.length).fill(0);
  for (const d of Da.dates) { if (d.day < sel20.from || d.day > sel20.to) continue; const c = coverage.get(d.m); if (!c) continue; rowsN += c[0]; c[1].forEach((x, q) => { cnt[q] += x; }); }
  const fundCoverage = fundNames.map((f, q) => ({ name: f, coverage: rowsN ? r4(cnt[q] / rowsN) : 0 }));
  const fundKeep = new Set(fundCoverage.filter((x) => x.coverage >= C.SETTINGS.fundCoverage).map((x) => `fund:${x.name}`));
  const candidates = names.filter((n) => !n.startsWith("fund:") || fundKeep.has(n));
  log(`challenger: ${candidates.length} candidates (${fundKeep.size} fundamentals of ${fundNames.length} at 30% coverage)`);
  const challenger = { candidates: candidates.length, fundamentals: fundCoverage, revisions: "not stored point in time in any export: none can enter", horizons: [] };
  const fits = {};
  for (const h of L.horizons) {
    const sp = spanOf(champ[h].selection);
    const per = candidates.map(() => []);
    const colOf = candidates.map((n) => names.indexOf(n));
    for (let k = 0; k < Da.dates.length; k++) {
      const d = Da.dates[k];
      if (d.day < sp.from || d.day > sp.to) continue;
      const is = Da.byK[k].filter((i) => Number.isFinite(Da.rows.ex[h][i]));
      const y = is.map((i) => Da.rows.ex[h][i] - T.costAt(Da.rows, i));
      colOf.forEach((a, q) => { per[q].push(spearman(is.map((i) => Da.rows.ranks[i][a]), y)); });
    }
    const sc = screenInputs(candidates, per, h);
    const cell = { h, inputs: sc.inputs.map((x) => ({ ...x, ic: r6(x.ic), t: r4(x.t) })), kept: sc.kept, formed: sc.formed };
    if (sc.formed) {
      const keepCols = new Set(sc.kept.map((n) => names.indexOf(n)));
      const Dk = { ...Da, rows: { ...Da.rows, ranks: Da.rows.ranks.map((r) => Float32Array.from(r, (v, a) => (keepCols.has(a) ? v : 0))) } };
      log(`challenger h=${h}: ${sc.kept.length} inputs kept: ${sc.kept.join(", ")}`);
      const res = T.horizon(Dk, h, { selection: sp, report: spanOf(champ[h].report) });
      fits[h] = res;
      Object.assign(cell, { chosen: res.chosen, report: leanReport(res.report), passes: modelPasses(res.report), headToHead: headToHead(Dk, S.panel, res, cmap[h], h) });
      log(`challenger h=${h}: AUC ${res.report.auc} spread ${JSON.stringify(res.report.spreadAfterCosts)} h2h ${JSON.stringify(cell.headToHead)}`);
    }
    challenger.horizons.push(cell);
  }
  const hk = holm(challenger.horizons.map((c) => (c.formed ? c.headToHead.p ?? 1 : 1)));
  const promotion = challenger.horizons.map((c, i) => promotionCell(c.h, c.formed, Boolean(c.passes), c.headToHead?.gain ?? null, c.headToHead?.t ?? null, hk[i]));
  challenger.verdict = promotion.some((p) => p.promoted) ? (promotion.every((p) => p.promoted) ? "passed" : "passed in part") : "did not pass";
  const res = {
    generatedAt: new Date().toISOString(), entries: hashes, screen: { file: SCREEN_FILE, sha256: scr.sha, version: scr.version, ...S.rep.screen },
    data: {
      champion: { stocks: base.series.length, decisionDates: Dh.dates.length, rows: Dh.rows.k.length, reproducesWl1: reproduces },
      unscreened: { stocks: U.panel.series.length, decisionDates: Du.dates.length, rows: Du.rows.k.length, exportVersions: U.rep.exportVersions },
      screened: { stocks: S.panel.series.length, decisionDates: Ds.dates.length, rows: Ds.rows.k.length },
    },
    screened, challenger, promotion: { rule: "2026-12-20-learn5-wl-promotion-rule", cells: promotion },
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/learn6.json`, JSON.stringify(res, T.hidden));
  writeFileSync(`${outDir}/learn6-results.ts`, `// Generated by scripts/learn6.mjs run (registers ${Object.values(IDS).join(", ")}). Copied from the Actions artifact unchanged.\n/* eslint-disable */\nexport const learn6Results: Record<string, any> | null = ${JSON.stringify(res, T.hidden)};\n`);
  log(`done: challenger ${challenger.verdict}; promotion ${promotion.map((p) => `${p.h}:${p.promoted}`).join(" ")}`);
}

const [mode, a] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported: no command */ }
else if (mode === "run") await run(a ?? "learn6-out");
else throw new Error("mode is run");
