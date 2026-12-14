// Register 2026-12-14-m9-explosive4-earnings-short-ablation (written before this script): do the frozen explosive4
// stock model's earnings inputs (EARN: earnNext5, earnNext6to10, earnJust) and its short-selling inputs (SHORT:
// shortVolRise, shortVolMissing, dtcRank, siChange, siMissing) each add held-out skill beyond the other inputs?
// Re-runs the SAME row builder and walk-forward as the history test (scripts/backtest-explosive4.mjs, imported, never
// copied) for arm FULL (must reproduce the stored AUC and Brier, else VOID) and the two ablated arms, with the
// contraction ablation's per-date statistics (scripts/explosive-contraction.mjs dateStats, imported). Reads only the
// caches; no host is contacted. Runs in GitHub Actions only (scripts/models9-actions.sh):
//
//   node --max-old-space-size=12288 --experimental-strip-types scripts/backtest-m9-explosive4-ablation.mjs <out.json>
//
// Writes the result as JSON to <out.json>; the kept copy is src/lib/m9-explosive4-ablation-results.ts (by hand from
// the artifact, digits unchanged).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as E from "../src/lib/explosive4.ts";
import { explosive4Stocks } from "../src/lib/explosive4-results.ts";
import { armStats, firstMonthIdx, stockCut, stockRows, walk } from "./backtest-explosive4.mjs";
import { dateStats } from "./explosive-contraction.mjs";

export const ID = "2026-12-14-m9-explosive4-earnings-short-ablation";
export const SETS = {
  earn: ["earnNext5", "earnNext6to10", "earnJust"],
  short: ["shortVolRise", "shortVolMissing", "dtcRank", "siChange", "siMissing"],
};
const L = E.E4;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.PULSE_CACHE ?? at("../data/cache/");
const STATE = `${CACHE}m9-explosive4-ablation/`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** One-sided normal p for t (upper tail). */
export function pUpper(t) {
  if (!Number.isFinite(t)) return 1;
  // Abramowitz-Stegun 26.2.17
  const z = Math.abs(t);
  const k = 1 / (1 + 0.2316419 * z);
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const q = d * k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
  return t >= 0 ? q : 1 - q;
}

/** Benjamini-Hochberg adjusted p-values, in the input order. */
export function bhAdjust(ps) {
  const m = ps.length;
  const order = ps.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  const adj = new Array(m);
  let run = 1;
  for (let k = m - 1; k >= 0; k--) {
    run = Math.min(run, (order[k].p * m) / (k + 1));
    adj[order[k].i] = run;
  }
  return adj;
}

/** The registered verdict for one set (BH across the two sets is applied by the caller through pAdj). */
export function verdictOf(s, big, pAdj) {
  if (s.dates < 30 || big < 100) return "too few to tell";
  if (s.mean > 0 && s.t >= 2 && s.first > 0 && s.second > 0 && pAdj <= 0.1) return "helps";
  if (s.mean < 0 && s.t <= -2 && s.first < 0 && s.second < 0) return "hurts";
  return "no measurable help";
}

function guard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === ID);
  if (!e) throw new Error(`register entry ${ID} is missing`);
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(STATE, { recursive: true });
  const f = `${STATE}register-hash.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${ID} changed since the first run (${stored.at}); refusing`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id: ID, hash }));
  return hash;
}

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error("usage: backtest-m9-explosive4-ablation.mjs <out.json>");
  const hash = guard();
  const { rows, formations } = stockRows();
  rows.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.sym < b.sym ? -1 : 1));
  log(`stock-dates ${rows.length} on ${formations} formations`);
  const months = [...new Set(rows.map((r) => r.month))].sort();
  const idx1 = firstMonthIdx(rows, months, stockCut, L.minTrainMonths);
  const ys = rows.map((r) => r.y);
  const opts = { weightOf: (j) => (rows[j].y === 1 ? 1 : rows[j].keep ? 3 : 0), isoMin: L.isoMinRows };
  const full = walk(rows, rows.map((r) => r.x), ys, months, idx1, stockCut, opts);
  log("full walked");
  const arms = {};
  for (const [name, list] of Object.entries(SETS)) {
    const drop = new Set(list.map((f) => E.STOCK_FEATURES.indexOf(f)));
    if ([...drop].some((k) => k < 0)) throw new Error(`an input of set ${name} is not in STOCK_FEATURES`);
    arms[name] = { drop, kept: E.STOCK_FEATURES.filter((_, k) => !drop.has(k)), w: walk(rows, rows.map((r) => r.x.filter((_, k) => !drop.has(k))), ys, months, idx1, stockCut, opts) };
    log(`${name} walked`);
  }

  const earnIdx = SETS.earn.map((f) => E.STOCK_FEATURES.indexOf(f));
  const judge = [];
  for (let j = 0; j < rows.length; j++) {
    const r = rows[j];
    if (r.month >= L.judgeFromStocks && fin(full.cal[j]) && fin(arms.earn.w.cal[j]) && fin(arms.short.w.cal[j])) {
      judge.push({ day: r.day, y: r.y, full: full.cal[j], earn: arms.earn.w.cal[j], short: arms.short.w.cal[j], earnOn: earnIdx.some((k) => r.x[k] === 1) });
    }
  }
  const big = judge.filter((r) => r.y === 1).length;
  const stored = explosive4Stocks.groups.find((g) => g.group === "stocks")?.primary ?? null;
  const af = armStats(judge.map((r) => ({ p: r.full, y: r.y, day: r.day })));
  const near = (a, b) => fin(a) && fin(b) && Math.abs(a - b) < 0.0005;
  const reproduces = !!stored && near(af.auc, stored.arms.model.auc) && near(af.brier, stored.arms.model.brier);
  log(`reproduces: ${reproduces} (AUC ${af.auc} vs ${stored?.arms.model.auc}; Brier ${af.brier} vs ${stored?.arms.model.brier})`);

  const byDay = new Map();
  for (const r of judge) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
  const days = [...byDay.keys()].sort();
  const stats = {};
  for (const name of Object.keys(SETS)) {
    const diffs = days.map((day) => ({ day, v: mean(byDay.get(day).map((r) => (r[name] - r.y) ** 2 - (r.full - r.y) ** 2)) }));
    stats[name] = dateStats(diffs);
  }
  const names = Object.keys(SETS);
  const ps = names.map((n) => pUpper(stats[n].t));
  const adj = bhAdjust(ps);
  const earnRows = judge.filter((r) => r.earnOn);
  const result = {
    registerId: ID, generatedAt: new Date().toISOString(), entrySha256: hash, reproduces,
    judged: { rows: judge.length, dates: days.length, big },
    full: { auc: af.auc, brier: af.brier, top10Rate: af.top10Rate ?? null },
    earningsRows: { rows: earnRows.length, bigRate: earnRows.length ? r6(earnRows.filter((r) => r.y === 1).length / earnRows.length) : null, meanFull: r6(mean(earnRows.map((r) => r.full))), meanNoEarn: r6(mean(earnRows.map((r) => r.earn))) },
    sets: Object.fromEntries(names.map((n, k) => {
      const a = armStats(judge.map((r) => ({ p: r[n], y: r.y, day: r.day })));
      const s = stats[n];
      return [n, {
        dropped: SETS[n], kept: arms[n].kept,
        verdict: reproduces ? verdictOf(s, big, adj[k]) : "void",
        ablated: { auc: a.auc, brier: a.brier, top10Rate: a.top10Rate ?? null },
        brierGain: { mean: r6(s.mean), t: r6(s.t), firstHalf: r6(s.first), secondHalf: r6(s.second), datesPositive: s.positive, dates: s.dates },
        p: r6(ps[k]), pAdj: r6(adj[k]),
        lastFit: arms[n].w.last ? { month: arms[n].w.last.month, a: r6(arms[n].w.last.fit?.a), w: (arms[n].w.last.fit?.w ?? []).map(r6) } : null,
      }];
    })),
  };
  writeFileSync(out, JSON.stringify(result, null, 2) + "\n");
  log(`wrote ${out}`);
  log(JSON.stringify({ reproduces, judged: result.judged, full: result.full, earn: result.sets.earn.verdict, short: result.sets.short.verdict, earnGain: result.sets.earn.brierGain, shortGain: result.sets.short.brierGain }, null, 1));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
