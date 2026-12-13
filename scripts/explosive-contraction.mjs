// Register 2026-12-13-explosive4-contraction-ablation (written before this script): does the frozen explosive4 stock
// model's range-contraction input set (atrRatio, bbPct, nr7) add held-out skill beyond its other 17 inputs?
// Reads only caches (no host is contacted). Re-runs the SAME row builder and walk-forward as the history test
// (scripts/backtest-explosive4.mjs, imported: never copied) for arm FULL (must reproduce the stored AUC and Brier)
// and arm ABLATED (the three inputs removed), and writes src/lib/explosive-contraction-results.ts.
//
//   nice -n 10 node --max-old-space-size=8192 --experimental-strip-types scripts/explosive-contraction.mjs
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as E from "../src/lib/explosive4.ts";
import { explosive4Stocks } from "../src/lib/explosive4-results.ts";
import { armStats, firstMonthIdx, stockCut, stockRows, walk } from "./backtest-explosive4.mjs";

const ID = "2026-12-13-explosive4-contraction-ablation";
const DROP = ["atrRatio", "bbPct", "nr7"];
const L = E.E4;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.PULSE_CACHE ?? at("../data/cache/");
const STATE = `${CACHE}explosive-contraction/`;
const OUT = at("../src/lib/explosive-contraction-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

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

/** Mean, cluster t (one value per date) and halves in time order of per-date differences. */
export function dateStats(diffs) {
  const xs = diffs.map((d) => d.v);
  const n = xs.length;
  const m = mean(xs);
  const sd = n > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1)) : NaN;
  const t = n > 1 && sd > 0 ? m / (sd / Math.sqrt(n)) : NaN;
  const h = Math.floor(n / 2);
  return { dates: n, mean: m, t, first: mean(xs.slice(0, h)), second: mean(xs.slice(h)), positive: xs.filter((x) => x > 0).length };
}

/** The registered verdict. */
export function verdictOf(s, big) {
  if (s.dates < 30 || big < 100) return "too few to tell";
  if (s.mean > 0 && s.t >= 2 && s.first > 0 && s.second > 0) return "helps";
  if (s.mean < 0 && s.t <= -2 && s.first < 0 && s.second < 0) return "hurts";
  return "no measurable help";
}

async function main() {
  const hash = guard();
  const { rows, formations } = stockRows();
  rows.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.sym < b.sym ? -1 : 1));
  log(`stock-dates ${rows.length} on ${formations} formations`);
  const months = [...new Set(rows.map((r) => r.month))].sort();
  const idx1 = firstMonthIdx(rows, months, stockCut, L.minTrainMonths);
  const ys = rows.map((r) => r.y);
  const opts = { weightOf: (j) => (rows[j].y === 1 ? 1 : rows[j].keep ? 3 : 0), isoMin: L.isoMinRows };
  const drop = new Set(DROP.map((f) => E.STOCK_FEATURES.indexOf(f)));
  if ([...drop].some((k) => k < 0)) throw new Error("an input to drop is not in STOCK_FEATURES");
  const kept = E.STOCK_FEATURES.filter((_, k) => !drop.has(k));
  const full = walk(rows, rows.map((r) => r.x), ys, months, idx1, stockCut, opts);
  log("full walked");
  const abl = walk(rows, rows.map((r) => r.x.filter((_, k) => !drop.has(k))), ys, months, idx1, stockCut, opts);
  log("ablated walked");

  const judge = [];
  for (let j = 0; j < rows.length; j++) {
    const r = rows[j];
    if (r.month >= L.judgeFromStocks && fin(full.cal[j]) && fin(abl.cal[j])) judge.push({ day: r.day, y: r.y, full: full.cal[j], abl: abl.cal[j] });
  }
  const big = judge.filter((r) => r.y === 1).length;
  const stored = explosive4Stocks.groups.find((g) => g.group === "stocks")?.primary ?? null;
  const af = armStats(judge.map((r) => ({ p: r.full, y: r.y, day: r.day })));
  const aa = armStats(judge.map((r) => ({ p: r.abl, y: r.y, day: r.day })));
  const near = (a, b) => fin(a) && fin(b) && Math.abs(a - b) < 0.0005;
  const reproduces = !!stored && near(af.auc, stored.arms.model.auc) && near(af.brier, stored.arms.model.brier);
  log(`reproduces: ${reproduces} (AUC ${af.auc} vs ${stored?.arms.model.auc}; Brier ${af.brier} vs ${stored?.arms.model.brier})`);

  const byDay = new Map();
  for (const r of judge) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
  const diffs = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, rs]) => ({
    day,
    v: mean(rs.map((r) => (r.abl - r.y) ** 2 - (r.full - r.y) ** 2)),
  }));
  const s = dateStats(diffs);
  const verdict = reproduces ? verdictOf(s, big) : "void";
  const result = {
    registerId: ID, generatedAt: new Date().toISOString(), entrySha256: hash, reproduces, verdict,
    dropped: DROP, kept,
    judged: { rows: judge.length, dates: s.dates, big },
    full: { auc: af.auc, brier: af.brier, top10Rate: af.top10Rate ?? null },
    ablated: { auc: aa.auc, brier: aa.brier, top10Rate: aa.top10Rate ?? null },
    brierGain: { mean: r6(s.mean), t: r6(s.t), firstHalf: r6(s.first), secondHalf: r6(s.second), datesPositive: s.positive },
    ablatedLastFit: abl.last ? { month: abl.last.month, a: r6(abl.last.fit?.a), w: (abl.last.fit?.w ?? []).map(r6) } : null,
  };
  writeFileSync(OUT, `// Generated by scripts/explosive-contraction.mjs (register ${ID}). Do not edit by hand.\nexport const explosiveContraction = ${JSON.stringify(result, null, 2)} as const;\n`);
  log(`wrote ${OUT}`);
  log(JSON.stringify({ reproduces, verdict, judged: result.judged, full: result.full, ablated: result.ablated, brierGain: result.brierGain }, null, 1));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
