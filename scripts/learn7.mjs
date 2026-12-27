// learn7's quality and value challenger (register 2026-12-21-learn7-quality-value-challenger), run by buys2
// (2026-12-27) once the company filings covered enough stock-dates. The registered rule is learn6's procedure
// (scripts/learn6.mjs, 2026-12-21-learn6-signal-inputs-challenger) with one difference the entry names: each filings
// input is joined on its own newest value (fund-join.ts "per-input"). GitHub Actions only (.github/workflows/
// buys2-run.yml); no market-data host is asked; raw rows stay in the runner and are deleted.
//
// The trigger is checked before any fit: at least two of the seven quality and value inputs on 30% of the champion's
// 20-session selection-span rows. Not met: the coverage table alone is written, and that is not a result.
//
// The export is body version 4 now (learn6 read version 3 and applied the same price screen itself): the server applies
// price-screen.ts version 1, the file learn6 pinned, so the panel is the screened one the entry names (as learn8).
//
//   LEARN_CHALLENGER=a2 LEARN_PARTS=<parts-dir> node --max-old-space-size=13000 --experimental-strip-types scripts/learn7.mjs run <out>
//   LEARN_SMOKE=1 ... on made-up random walks (mechanics only; marked smoke)
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as W from "../src/lib/learn/wl-model.ts";
import * as C from "../src/lib/learn/wl-challengers.ts";
import { SCREEN_FILE, SCREEN_SHA256, holm, modelPasses, promotionCell, screenInputs, spearman } from "../src/lib/learn/learn6.ts";
import { ID7, TRIGGER, triggerMet } from "../src/lib/learn/learn7.ts";
import * as T from "./learn-wl-train.mjs";
import * as X from "./learn-wl-challenger.mjs";
import { assemble } from "./learn3.mjs";
import { byKOf, champMap, entryHash, headToHead, leanReport, spanOf } from "./learn6.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const SMOKE = process.env.LEARN_SMOKE === "1";
const t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const L = W.WL;
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);

/** Each input's share of the rows on decision dates in [from, to]. */
function coverageIn(D, coverage, names, from, to) {
  let rows = 0, dates = 0;
  const cnt = new Array(names.length).fill(0);
  for (const d of D.dates) {
    if (d.day < from || d.day > to) continue;
    const c = coverage.get(d.m);
    if (!c) continue;
    dates++; rows += c[0];
    c[1].forEach((x, q) => { cnt[q] += x; });
  }
  return { rows, dates, share: Object.fromEntries(names.map((f, q) => [f, rows ? r4(cnt[q] / rows) : 0])) };
}

async function run(outDir) {
  const hash = SMOKE ? "smoke" : entryHash(ID7);
  if (!SMOKE) { entryHash("2026-12-20-learn5-wl-promotion-rule"); entryHash("2026-12-21-learn6-signal-inputs-challenger"); }
  const sha = createHash("sha256").update(readFileSync(here(`../${SCREEN_FILE}`))).digest("hex");
  if (sha !== SCREEN_SHA256) throw new Error(`${SCREEN_FILE} sha256 ${sha} is not the pinned ${SCREEN_SHA256}: the run stops with no result`);
  mkdirSync(outDir, { recursive: true });
  const kept = (await import("../src/lib/learn/wl-model-results.ts")).wlResults;
  const pre = SMOKE ? null : X.readParts(process.env.LEARN_PARTS ?? "learn7-parts");
  const S = SMOKE ? assemble(true) : assemble(true, pre, { versions: [4] });
  const stores = S.stores;
  const names0 = new Set();
  for (const r of stores.fl) for (const [k, v] of Object.entries(r.f ?? {})) if (typeof v === "number" && Number.isFinite(v)) names0.add(k);
  const fundNames = [...names0].sort();
  const caches = X.loadCaches(S.panel);

  // 1. Coverage, before any fit and before any return is read.
  const build = (join) => {
    const { extra, coverage } = X.makeExtra(S.panel, caches, stores, fundNames, join);
    extra.market = null;
    return { D: byKOf(T.buildRows(S.panel, extra)), coverage };
  };
  const lat = build("latest-row");
  const latest = { D: { dates: lat.D.dates }, coverage: lat.coverage };
  lat.D = null;
  const { D: Da, coverage } = build("per-input");
  const span20 = SMOKE ? { from: Da.dates[0].day, to: Da.dates.at(-1).day } : spanOf(kept.horizons.find((x) => x.h === 20).selection);
  const per = coverageIn(Da, coverage, fundNames, span20.from, span20.to);
  const old = coverageIn(latest.D, latest.coverage, fundNames, span20.from, span20.to);
  const years = [...new Set(Da.dates.map((d) => d.day.slice(0, 4)))];
  const byYear = years.map((y) => ({ year: y, ...coverageIn(Da, coverage, fundNames, `${y}-01-01`, `${y}-12-31`) }));
  const met = SMOKE ? true : triggerMet(per.share);
  const cov = {
    registerId: ID7, entrySha256: hash, smoke: SMOKE, generatedAt: new Date().toISOString(), filingsRows: stores.fl.length,
    companiesWithFigures: new Set(stores.fl.filter((r) => TRIGGER.inputs.some((k) => typeof r.f?.[k] === "number")).map((r) => r.symbol)).size,
    selectionSpan: span20, rows: per.rows, dates: per.dates,
    inputs: fundNames.map((f) => ({ name: f, perInput: per.share[f], latestRow: old.share[f] })), byYear, trigger: { ...TRIGGER, met },
  };
  writeFileSync(`${outDir}/learn7-coverage.json`, JSON.stringify(cov));
  for (const x of cov.inputs) log(`coverage ${x.name}: per input ${x.perInput}, latest row ${x.latestRow}`);
  log(`trigger ${met ? "met" : "NOT met"}`);
  if (!met) return;

  // 2. The champion rerun on its own cache.
  const base = T.loadPanel();
  const Dh = byKOf(T.buildRows(base));
  const champ = {}, cmap = {};
  for (const h of L.horizons) { log(`champion h=${h}`); champ[h] = T.horizon(Dh, h); cmap[h] = champMap(Dh, base, champ[h]); }
  const reproduces = L.horizons.every((h) => { const k = kept?.horizons?.find((x) => x.h === h); return k && k.report.auc === champ[h].report.auc && k.report.spreadAfterCosts?.mean === champ[h].report.spreadAfterCosts.mean; });
  const s20 = spanOf(champ[20].selection);
  if (!SMOKE && (s20.from !== span20.from || s20.to !== span20.to)) throw new Error("the champion rerun's selection span is not the one coverage was read on: the run stops with no result");

  // 3. learn6's step 3, unchanged: candidates, the selection-span screen, wl-1 on the kept inputs.
  const names = [...W.FEATURES, ...C.A1_STOCK, ...C.A2_STOCK, ...fundNames.map((f) => `fund:${f}`)];
  const fundKeep = new Set(fundNames.filter((f) => per.share[f] >= C.SETTINGS.fundCoverage).map((f) => `fund:${f}`));
  const candidates = names.filter((n) => !n.startsWith("fund:") || fundKeep.has(n));
  log(`challenger: ${candidates.length} candidates (${fundKeep.size} fundamentals of ${fundNames.length} at 30% coverage)`);
  const horizons = [];
  for (const h of L.horizons) {
    const sp = spanOf(champ[h].selection);
    const perDate = candidates.map(() => []);
    const colOf = candidates.map((n) => names.indexOf(n));
    for (let k = 0; k < Da.dates.length; k++) {
      const d = Da.dates[k];
      if (d.day < sp.from || d.day > sp.to) continue;
      const is = Da.byK[k].filter((i) => Number.isFinite(Da.rows.ex[h][i]));
      const y = is.map((i) => Da.rows.ex[h][i] - T.costAt(Da.rows, i));
      colOf.forEach((a, q) => { perDate[q].push(spearman(is.map((i) => Da.rows.ranks[i][a]), y)); });
    }
    const sc = screenInputs(candidates, perDate, h);
    const cell = { h, inputs: sc.inputs.map((x) => ({ ...x, ic: r6(x.ic), t: r4(x.t) })), kept: sc.kept, formed: sc.formed };
    if (sc.formed) {
      const keepCols = new Set(sc.kept.map((n) => names.indexOf(n)));
      const Dk = { ...Da, rows: { ...Da.rows, ranks: Da.rows.ranks.map((r) => Float32Array.from(r, (v, a) => (keepCols.has(a) ? v : 0))) } };
      log(`challenger h=${h}: ${sc.kept.length} inputs kept: ${sc.kept.join(", ")}`);
      const res = T.horizon(Dk, h, { selection: sp, report: spanOf(champ[h].report) });
      Object.assign(cell, { chosen: res.chosen, report: leanReport(res.report), passes: modelPasses(res.report), headToHead: headToHead(Dk, S.panel, res, cmap[h], h) });
      log(`challenger h=${h}: AUC ${res.report.auc} spread ${JSON.stringify(res.report.spreadAfterCosts)} h2h ${JSON.stringify(cell.headToHead)}`);
    }
    horizons.push(cell);
  }
  const hk = holm(horizons.map((c) => (c.formed ? c.headToHead.p ?? 1 : 1)));
  const promotion = horizons.map((c, i) => promotionCell(c.h, c.formed, Boolean(c.passes), c.headToHead?.gain ?? null, c.headToHead?.t ?? null, hk[i]));
  const verdict = promotion.some((p) => p.promoted) ? (promotion.every((p) => p.promoted) ? "passed" : "passed in part") : "did not pass";
  const res = {
    registerId: ID7, entrySha256: hash, smoke: SMOKE, generatedAt: new Date().toISOString(), verdict,
    data: { stocks: S.panel.series.length, decisionDates: Da.dates.length, rows: Da.rows.k.length, exportVersions: S.rep.exportVersions, championReproducesWl1: reproduces },
    coverage: { selectionSpan: span20, rows: per.rows, companiesWithFigures: cov.companiesWithFigures, inputs: cov.inputs, trigger: cov.trigger },
    candidates: candidates.length, horizons, promotion: { rule: "2026-12-20-learn5-wl-promotion-rule", cells: promotion },
  };
  writeFileSync(`${outDir}/learn7.json`, JSON.stringify(res, T.hidden));
  writeFileSync(`${outDir}/learn7-results.ts`, `// Generated by scripts/learn7.mjs run (register ${ID7}). Copied from the Actions artifact unchanged.\n/* eslint-disable */\nexport const learn7Results: Record<string, any> | null = ${JSON.stringify(res, T.hidden)};\n`);
  log(`done: ${verdict}; ${promotion.map((p) => `${p.h}: ${p.why}`).join(" | ")}`);
}

const [mode, a] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported: no command */ }
else if (mode === "run") await run(a ?? "learn7-out");
else throw new Error("mode is run");
