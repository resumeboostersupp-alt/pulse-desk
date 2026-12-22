// ratings5: the edge family (register 2026-12-22-ratings5-edge-family), registered and pushed before this script
// existed. GitHub Actions only (.github/workflows/ratings5-run.yml); no market-data host is asked. The deployed stores are
// read once per run by scripts/learn-wl-challenger.mjs fetch (store reads only); raw rows stay in the runner and are
// deleted, and only aggregate results leave it (research/ratings5/edge-results.json, from the artifact).
//
//   node ... scripts/ratings5.mjs edges <out>     the family's one scoring run
//   LEARN_SMOKE=1 ... on made-up random walks (mechanics only; marked smoke; reads no cache and no store)
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as W from "../src/lib/learn/wl-model.ts";
import * as Q from "../src/lib/learn/learn2.ts";
import * as C from "../src/lib/learn/wl-challengers.ts";
import * as E from "../src/lib/learn/events.ts";
import * as N from "../src/lib/learn/learn8.ts";
import * as R from "../src/lib/ratings5/edge.ts";
import * as T from "./learn-wl-train.mjs";
import * as X from "./learn-wl-challenger.mjs";
import { buildRows as buildRows2 } from "./learn2-wl.mjs";
import { assemble } from "./learn3.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const SMOKE = process.env.LEARN_SMOKE === "1";
const t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const dayNo = (d) => Math.round(Date.parse(d) / 86_400_000);
const tidy = (s) => ({ n: s.n, mean: r6(s.mean), t: r4(s.t), p: r6(s.p), firstHalf: r6(s.firstHalf), secondHalf: r6(s.secondHalf), newest: r6(s.newest) });

export function entryHash(id) {
  if (SMOKE) return "smoke";
  const e = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing: register before running`);
  return createHash("sha256").update(JSON.stringify(e)).digest("hex");
}

/** The clean panel on the export as served now (body version 4: the price screen already applied). */
function cleanPanel() {
  const pre = SMOKE ? null : X.readParts(process.env.LEARN_PARTS ?? "ratings5-parts");
  return assemble(true, pre, { versions: [4] });
}

/** One stock's outcome at master m held h: null when ineligible, without a close at m+h, or spanning an unconfirmed jump. */
function outcome(s, spy, m, h, n, need = R5ELIG) {
  const el = E.eligible(s, m);
  if (!el.ok || !(el.close >= need.minClose) || !(el.dv >= need.minDollarVolume)) return { why: "ineligible" };
  if (m + h >= n || s.at[m + h] < 0) return { why: "noLaterClose" };
  const i = s.at[m], j = s.at[m + h];
  if (!R.jumpFree(s.c, Math.max(0, i - 20), j)) return { why: "jump" };
  const r = E.netOf(s, spy, m, h, 0, n);
  if (!r) return { why: "noLaterClose" };
  return { gross: r.gross, cost: E.costRT(el.close, el.dv), close: el.close, dv: el.dv };
}
const R5ELIG = R.R5.eligible;

function capacity(evs) {
  const dv = evs.map((e) => e.dv).filter(Number.isFinite);
  return { events: evs.length, medianDollarVolume: r4(R.quantile5(dv, 0.5)), p10DollarVolume: r4(R.quantile5(dv, 0.1)), shareUnder5M: r4(dv.length ? dv.filter((x) => x < 5e6).length / dv.length : null), shareUnder5Dollars: r4(evs.length ? evs.filter((e) => e.close < 5).length / evs.length : null) };
}

// ------------------------------------------------------------------ LAG-SHORT
/** The laggard model's held-out dates (selection = earlier, report = later), each with its names' chances and laggard flags. */
function laggardDates(panel, stores) {
  const caches = X.loadCaches(panel);
  const { extra } = X.makeExtra(panel, caches, stores, []);
  extra.market = null;
  if (SMOKE) extra.minNames = 30;
  const names = [...W.FEATURES, ...C.A1_STOCK, ...C.A2_STOCK];
  const kept = new Set(Q.INPUTS);
  const cols = [...W.FEATURES.map((f, a) => (kept.has(f) ? a : -1)), ...Q.INPUTS.filter((nm) => !W.FEATURES.includes(nm)).map((nm) => { const a = names.indexOf(nm); if (a < 0) throw new Error(`input ${nm} not found`); return a; })];
  const Dl = buildRows2(panel, extra, cols);
  Dl.byK = Dl.dates.map(() => []); // as learn8's byKOf
  Dl.rows.k.forEach((k, i) => Dl.byK[k].push(i));
  log("laggard model h=120 (walk-forward)");
  const res = T.horizon(Dl, 120);
  const by = new Map();
  for (const [part, xs] of [["earlier", res._selection], ["later", res._report]]) {
    for (const x of xs) {
      const k = x.k;
      if (!by.has(k)) by.set(k, { k, m: Dl.dates[k].m, day: Dl.dates[k].day, part, rows: [] });
      by.get(k).rows.push({ q: Dl.rows.s[x.i], chance: x[res._key] });
    }
  }
  const dates = [...by.values()].sort((a, b) => a.m - b.m);
  for (const d of dates) {
    const sorted = d.rows.map((r) => r.chance).filter(Number.isFinite).sort((a, b) => a - b);
    const cut = sorted[Math.floor(sorted.length * R.R5.laggardShare)] ?? -Infinity;
    for (const r of d.rows) r.laggard = r.chance < cut;
  }
  return dates;
}

function lagCell(panel, dates, cell, scale = 1) {
  const { series, spy, master } = panel;
  const n = master.length;
  const B = R.R5.borrowable;
  const left = { ineligible: 0, noLaterClose: 0, jump: 0, thinDates: 0 };
  const obs = { earlier: [], later: [] };
  const evs = [];
  let hits = 0, hitN = 0;
  const netOn = (d, qs) => {
    const xs = [];
    for (const q of qs) {
      const o = outcome(series[q], spy.c, d.m, cell.h, n, B);
      if (o.gross == null) continue;
      xs.push(R.netOf5(o.gross, o.cost, cell, scale));
    }
    return xs;
  };
  for (const d of dates) {
    const lagNets = [], allNets = [];
    for (const r of d.rows) {
      const o = outcome(series[r.q], spy.c, d.m, cell.h, n, B);
      if (o.gross == null) { if (r.laggard) left[o.why]++; continue; }
      const net = R.netOf5(o.gross, o.cost, cell, scale);
      allNets.push(net);
      if (r.laggard) { lagNets.push(net); evs.push({ dv: o.dv, close: o.close }); hitN++; if (net > 0) hits++; }
    }
    if (lagNets.length < (SMOKE ? 1 : cell.minPer)) { left.thinDates++; continue; }
    const a = mean(lagNets), b = mean(allNets);
    obs[d.part].push({ day: d.day, k: d.k, net: a, any: b, gap: a - b, syms: d.rows.filter((r) => r.laggard).map((r) => r.q) });
  }
  const lag = R.lagForDates(cell.h);
  const st = (xs) => R.stat5(xs, lag, Math.ceil(xs.length / 4));
  const earlier = st(obs.earlier.map((x) => x.net)), later = st(obs.later.map((x) => x.net));
  const gap = st(obs.later.map((x) => x.gap)), any = st(obs.later.map((x) => x.any));
  return { obs, earlier, later, gap, any, left, evs, hit: hitN ? hits / hitN : null, netOn };
}

function lagPlacebo(panel, dates, cell, base) {
  const later = base.obs.later;
  const byK = new Map(dates.map((d) => [d.k, d]));
  const Rn = W.rng(R.R5.placeboSeed + cell.h);
  let reach = 0, paths = 0;
  if (base.later.t == null) return null;
  for (let p = 0; p < R.R5.placeboPaths; p++) {
    const xs = [];
    later.forEach((x, i) => {
      const j = R.otherIndex(i, later.length, R.R5.lagPlaceboMinGap, Rn);
      if (j == null) return;
      const nets = base.netOn(byK.get(x.k), later[j].syms);
      if (nets.length >= (SMOKE ? 1 : cell.minPer)) xs.push(mean(nets));
    });
    const s = R.stat5(xs, R.lagForDates(cell.h), 1);
    // a path with fewer than 3 dates that have a date 50 or more away gives no t: it is not counted, and with none
    // counted the placebo cannot be read, which the pass rule treats as void (never as passed)
    if (s.t == null) continue;
    paths++;
    if (s.t >= base.later.t) reach++;
  }
  return paths ? reach / paths : null;
}

// ------------------------------------------------------------------ SPIN and NOTICE
function eventEntries(panel, stores) {
  const { series, master } = panel;
  const n = master.length;
  const mOf = (dn) => X.onOrAfter(master, X.dayOfNo(dn));
  const bySym = new Map();
  for (const x of stores.c5) if (!x.foreign) { const k = X.norm(x.s); if (!bySym.has(k) || x.src === "ms") bySym.set(k, x); }
  const out = { "SPIN-120": [], "SPIN-250": [], "NOTICE-60": [] };
  const ratios = { spin: 0, removedFraction: 0, removedPercent: 0, other: 0, bands: { "1.005-1.05": 0, "1.05-1.25": 0, "1.25-3": 0 } };
  series.forEach((s, q) => {
    const x = bySym.get(X.norm(s.id));
    if (!x) return;
    if (x.sf) {
      const ms = [];
      x.d.forEach((dn, i) => {
        const f = Number(x.sf[i]);
        if (!(f !== 1) || !Number.isFinite(f)) return;
        if (R.spinRatio(f)) { ratios.spin++; ratios.bands[f < 1.05 ? "1.005-1.05" : f < 1.25 ? "1.05-1.25" : "1.25-3"]++; ms.push(mOf(dn)); }
        else if (f > 1.005 && f <= 3) { if (f < 1.25 && Math.abs(f * 100 - Math.round(f * 100)) < 0.05 && !isFraction(f)) ratios.removedPercent++; else ratios.removedFraction++; }
        else ratios.other++;
      });
      for (const id of ["SPIN-120", "SPIN-250"]) { const h = id === "SPIN-120" ? 120 : 250; for (const m of N.spaced(ms.filter((m) => m < n), h)) out[id].push([q, m]); }
    }
    const notices = (x.ev ?? []).filter(([, t]) => t === "listing-notice").map(([dn]) => dn);
    const firsts = N.firstInDays(notices, R.R5.noticeGap, dayNo(R.R5.noticeFrom)).map(mOf).filter((m) => m < n);
    for (const m of N.spaced(firsts, 60)) out["NOTICE-60"].push([q, m]);
  });
  return { out, ratios };
}
const isFraction = (f) => { for (let q = 1; q <= 10; q++) for (let p = 1; p <= 30; p++) if (Math.abs(f - p / q) < 0.0005) return true; return false; };

function eventObs(panel, cell, list, move = null, scale = 1) {
  const { series, spy, master } = panel;
  const n = master.length;
  const left = { ineligible: 0, noLaterClose: 0, jump: 0, outOfSpan: 0 };
  const parts = { earlier: [], later: [] }, evs = [];
  for (const [q, m0] of list) {
    const m = move ? move(q, m0) : m0;
    if (m == null || m < 0) continue;
    const month = master[m].slice(0, 7);
    const part = R.inSpan(month, cell.earlier) ? "earlier" : R.inSpan(month, cell.later) ? "later" : null;
    if (!part) { left.outOfSpan++; continue; }
    const o = outcome(series[q], spy.c, m, cell.h, n);
    if (o.gross == null) { left[o.why]++; continue; }
    const v = R.netOf5(o.gross, o.cost, cell, scale);
    parts[part].push({ key: R.unitKey(master[m], cell.unit), v, gross: o.gross, cost: o.cost });
    if (part === "later") evs.push({ dv: o.dv, close: o.close });
  }
  const g = { earlier: R.groupMeans(parts.earlier, cell.minPer), later: R.groupMeans(parts.later, cell.minPer) };
  const newestN = cell.unit === "quarter" ? 4 : 12;
  return {
    parts, g, evs, left,
    earlier: R.stat5(g.earlier.means, cell.lag, newestN),
    later: R.stat5(g.later.means, cell.lag, newestN),
  };
}

// ------------------------------------------------------------------ the whole-register family
async function m6Cells() {
  if (SMOKE) return Array.from({ length: 700 }, (_, i) => ({ registerId: `smoke-${i}`, p: 1 }));
  const entries = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.filter((e) => e && typeof e.id === "string");
  const { verdictFor } = await import("../src/lib/test-ledger.ts");
  const el = await import("./edge-ledger.mjs");
  const edgeCells = await el.family();
  const inEdge = new Set(edgeCells.map((c) => c.registerId));
  const NOT_TRIED = new Set(["withdrawn", "void", "descriptive record"]);
  const cells = edgeCells.map((c) => ({ registerId: c.registerId, p: c.p }));
  for (const e of entries) {
    let v = "see results file";
    try { v = (await verdictFor(e.id, entries)).verdict; } catch { /* counted as tried */ }
    if (NOT_TRIED.has(v) || inEdge.has(e.id) || e.id === "2026-12-14-m6-register-wide-fdr") continue;
    cells.push({ registerId: e.id, p: 1 });
  }
  return cells;
}

/** Smoke only: made-up spin-off ratios and listing notices on the made-up series, so every cell's mechanics run. */
function smokeEvents(stores, panel) {
  const Rn = W.rng(5);
  for (const x of stores.c5) {
    const s = panel.series.find((y) => X.norm(y.id) === X.norm(x.s));
    if (!s) continue;
    x.d = s.d.map(dayNo);
    x.sf = x.d.map(() => (Rn() < 0.004 ? 1 + 0.05 + Rn() * 0.3 + 0.00137 : 1));
    x.ev = [...(x.ev ?? []), ...x.d.filter(() => Rn() < 0.003).map((dn) => [dn, "listing-notice"])];
  }
}

// ------------------------------------------------------------------ the run
async function edges(outDir) {
  const hash = entryHash(R.IDS5.family);
  const { panel, stores, rep } = cleanPanel();
  const { series, master } = panel;
  if (SMOKE) smokeEvents(stores, panel);
  log(`panel: ${series.length} stocks, ${master[0]} to ${master.at(-1)}`);
  const dates = laggardDates(panel, stores);
  log(`laggard dates: ${dates.length} (${dates.filter((d) => d.part === "earlier").length} earlier, ${dates.filter((d) => d.part === "later").length} later)`);
  const { out: ent, ratios } = eventEntries(panel, stores);
  const years = series.map((s) => { const by = new Map(); for (const m of s.mi) if (m >= 0) { const y = master[m].slice(0, 4); if (!by.has(y)) by.set(y, []); by.get(y).push(m); } return by; });
  const cells = [];
  for (const cell of R.CELLS5) {
    if (cell.idea === "LAG-SHORT") {
      const b = lagCell(panel, dates, cell);
      const twice = lagCell(panel, dates, cell, 2);
      const placebo = lagPlacebo(panel, dates, cell, b);
      cells.push({
        cell, earlier: b.earlier, later: b.later, gap: b.gap, placebo,
        report: {
          dates: { earlier: b.obs.earlier.length, later: b.obs.later.length, from: b.obs.earlier[0]?.day ?? b.obs.later[0]?.day ?? null, to: b.obs.later.at(-1)?.day ?? null },
          anyStockShort: tidy(b.any), gapOverAny: tidy(b.gap), laterAtTwiceBorrow: tidy(twice.later),
          hitRate: r4(b.hit), left: b.left, meanLaggardsPerDate: r4(mean([...b.obs.earlier, ...b.obs.later].map((x) => x.syms.length))),
          byYear: R.byYear(b.obs.later.map((x) => x.day).concat(b.obs.earlier.map((x) => x.day)), b.obs.later.map((x) => x.net).concat(b.obs.earlier.map((x) => x.net))).map((y) => ({ ...y, mean: r6(y.mean) })),
          capacity: capacity(b.evs),
        },
        capacity: capacity(b.evs),
      });
    } else {
      const list = ent[cell.id];
      const o = eventObs(panel, cell, list);
      const twice = cell.side === "sell" ? eventObs(panel, cell, list, null, 2) : null;
      const Rn = W.rng(R.R5.placeboSeed + cell.h * 31 + cell.id.length);
      const only = list.filter(([, m]) => R.inSpan(master[m].slice(0, 7), cell.later));
      let reach = 0, paths = 0;
      if (o.later.t != null) for (let p = 0; p < R.R5.placeboPaths; p++) {
        const P = eventObs(panel, cell, only, (q, m) => { const a = years[q].get(master[m].slice(0, 4)); return a?.length ? a[Math.floor(Rn() * a.length)] : -1; });
        paths++;
        if (P.later.t == null) { paths--; continue; }
        if (P.later.t >= o.later.t) reach++;
      }
      const all = [...o.g.earlier.keys.map((k, i) => [k, o.g.earlier.means[i]]), ...o.g.later.keys.map((k, i) => [k, o.g.later.means[i]])];
      cells.push({
        cell, earlier: o.earlier, later: o.later, gap: null, placebo: paths ? reach / paths : null,
        report: {
          events: { earlier: o.parts.earlier.length, later: o.parts.later.length }, periods: { earlier: o.g.earlier.keys.length, later: o.g.later.keys.length, thinEarlier: o.g.earlier.thin, thinLater: o.g.later.thin, from: o.g.earlier.keys[0] ?? o.g.later.keys[0] ?? null, to: o.g.later.keys.at(-1) ?? null },
          left: o.left, laterGrossPerEvent: r6(mean(o.parts.later.map((x) => (cell.side === "sell" ? -x.gross : x.gross)))), laterCostPerEvent: r6(mean(o.parts.later.map((x) => x.cost))),
          laterAtTwiceBorrow: twice ? tidy(twice.later) : null,
          byYear: R.byYear(all.map((x) => x[0]), all.map((x) => x[1])).map((y) => ({ ...y, mean: r6(y.mean) })),
          capacity: capacity(o.evs),
        },
        capacity: capacity(o.evs),
      });
    }
    log(`${cell.id}: earlier ${JSON.stringify(tidy(cells.at(-1).earlier))} later ${JSON.stringify(tidy(cells.at(-1).later))}`);
  }
  const fam = R.wholeRegisterFamily(await m6Cells(), cells.map((c) => ({ label: c.cell.id, p: c.later.n >= c.cell.minLater && (c.later.mean ?? 0) > 0 ? c.later.p : 1 })));
  const res = {
    registerId: R.IDS5.family, entrySha256: hash, generatedAt: new Date().toISOString(), smoke: SMOKE,
    data: { exportVersions: rep.exportVersions, stocks: series.length, from: master[0], to: master.at(-1) },
    family: { m: fam.m, loneSurvivorBar: r6(fam.bar), cells: cells.length },
    spinRatios: ratios,
    cells: cells.map((c, i) => ({
      id: c.cell.id, idea: c.cell.idea, side: c.cell.side, h: c.cell.h, unit: c.cell.unit,
      earlier: tidy(c.earlier), later: tidy(c.later), gap: c.gap ? tidy(c.gap) : null,
      bhAdjusted: r6(fam.adjusted[i]), placeboShare: r4(c.placebo), ...c.report,
      ...R.verdict5({ cell: c.cell, earlier: c.earlier, later: c.later, gap: c.gap, bhAdjusted: fam.adjusted[i], placebo: c.placebo, medianDollarVolume: c.capacity.medianDollarVolume }),
    })),
  };
  res.survived = res.cells.filter((c) => c.verdict === "survives").map((c) => c.id);
  res.verdict = res.survived.length ? "passed in part" : "did not pass";
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/ratings5-edges.json`, `${JSON.stringify(res, null, 1)}\n`);
  log(JSON.stringify({ m: res.family.m, verdict: res.verdict, cells: res.cells.map((c) => [c.id, c.verdict, c.later.mean, c.later.t]) }));
  return res;
}

const [mode, a] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported: no command */ }
else if (mode === "edges") await edges(a ?? "ratings5-out");
else throw new Error("mode is edges");
