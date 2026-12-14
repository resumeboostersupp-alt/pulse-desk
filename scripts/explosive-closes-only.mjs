// Register 2026-12-14-explosive-closes-only (written before this script; the family's try 2 of 3): fit a closes-only
// version of the explosive4 stock size model once on history, with the family's two controls, and freeze its last
// month's fit for the forward record. Reads only caches (no host is contacted). Re-uses the SAME row builder and
// walk-forward as the history test (scripts/backtest-explosive4.mjs, imported: never copied). The history figures it
// writes are descriptive: ground rule 2 says they are never this version's test (the forward record is).
//
//   PULSE_CACHE=<repo>/data/cache/ nice -n 10 node --max-old-space-size=8192 --experimental-strip-types scripts/explosive-closes-only.mjs
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as E from "../src/lib/explosive4.ts";
import * as Q from "../src/lib/squeeze.ts";
import { explosive4Stocks } from "../src/lib/explosive4-results.ts";
import { universe } from "../src/lib/universe-data.ts";
import { CLOSES_FEATURES, CLOSES_ID, CLOSES_SEED } from "../src/lib/explosive-closes.ts";
import { armStats, firstMonthIdx, frozenOf, shuffleWithinDate, stockCut, stockRows, walk } from "./backtest-explosive4.mjs";
import { dateStats } from "./explosive-contraction.mjs";

const L = E.E4;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.PULSE_CACHE ?? at("../data/cache/");
const STATE = `${CACHE}explosive-closes-only/`;
const OUT = at("../src/lib/explosive-closes-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function guard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === CLOSES_ID);
  if (!e) throw new Error(`register entry ${CLOSES_ID} is missing`);
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(STATE, { recursive: true });
  const f = `${STATE}register-hash.json`;
  // The fit is run once (the entry's kill rule): a second run refuses, whatever the first one found.
  if (existsSync(f)) throw new Error(`the closes-only fit already ran (${JSON.parse(readFileSync(f, "utf8")).at}); the entry allows one run`);
  writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id: CLOSES_ID, hash }));
  return hash;
}

/** The family's unsigned bar (ground rule 3) on per-date values. */
const meetsBar = (s) => s.dates >= 2 && s.mean > 0 && s.t >= 2 && s.first > 0 && s.second > 0;

function perDate(judge, f) {
  const byDay = new Map();
  for (const r of judge) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
  return [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, rs]) => ({ day, v: mean(rs.map(f)) }));
}

const statOut = (s) => ({ dates: s.dates, mean: r6(s.mean), t: r6(s.t), firstHalf: r6(s.first), secondHalf: r6(s.second), datesPositive: s.positive });

async function main() {
  const hash = guard();
  const { rows, formations } = stockRows();
  rows.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.sym < b.sym ? -1 : 1));
  log(`stock-dates ${rows.length} on ${formations} formations`);
  const months = [...new Set(rows.map((r) => r.month))].sort();
  const idx1 = firstMonthIdx(rows, months, stockCut, L.minTrainMonths);
  const ys = rows.map((r) => r.y);
  const opts = { weightOf: (j) => (rows[j].y === 1 ? 1 : rows[j].keep ? 3 : 0), isoMin: L.isoMinRows };
  const cols = CLOSES_FEATURES.map((f) => E.STOCK_FEATURES.indexOf(f));
  if (cols.some((k) => k < 0)) throw new Error("a closes-only input is not in STOCK_FEATURES");
  const xc = rows.map((r) => Float64Array.from(cols.map((k) => r.x[k])));
  const rnd = Q.mulberry32(CLOSES_SEED);
  const xp = xc.map((x) => Float64Array.from([...x, rnd()]));
  const xs = shuffleWithinDate(rows, xc, CLOSES_SEED);

  const full = walk(rows, rows.map((r) => r.x), ys, months, idx1, stockCut, opts);
  log("full walked");
  const closes = walk(rows, xc, ys, months, idx1, stockCut, opts);
  log("closes-only walked");
  const vol = walk(rows, rows.map((r) => r.xv), ys, months, idx1, stockCut, opts);
  log("swings-alone walked");
  const placebo = walk(rows, xp, ys, months, idx1, stockCut, opts);
  log("placebo walked");
  const shuffled = walk(rows, xs, ys, months, idx1, stockCut, opts);
  log("shuffled walked");

  const inUniverse = new Set(universe.markets.map((m) => m.s));
  const judge = [];
  for (let j = 0; j < rows.length; j++) {
    const r = rows[j];
    if (r.month < L.judgeFromStocks) continue;
    const v = [full.cal[j], closes.cal[j], vol.cal[j], placebo.cal[j], shuffled.cal[j], closes.base[j], shuffled.base[j]];
    if (!v.every(fin)) continue;
    judge.push({ day: r.day, y: r.y, sym: r.sym, full: v[0], closes: v[1], vol: v[2], placebo: v[3], shuffled: v[4], base: v[5], sbase: v[6], uni: inUniverse.has(r.sym) });
  }
  const big = judge.filter((r) => r.y === 1).length;
  const stored = explosive4Stocks.groups.find((g) => g.group === "stocks")?.primary ?? null;
  const arm = (rs, k) => armStats(rs.map((r) => ({ p: r[k], y: r.y, day: r.day })));
  const af = arm(judge, "full");
  const near = (a, b) => fin(a) && fin(b) && Math.abs(a - b) < 0.0005;
  const reproduces = !!stored && near(af.auc, stored.arms.model.auc) && near(af.brier, stored.arms.model.brier);
  log(`reproduces: ${reproduces} (AUC ${af.auc} vs ${stored?.arms.model.auc}; Brier ${af.brier} vs ${stored?.arms.model.brier})`);

  const sq = (p, y) => (p - y) ** 2;
  const placeboStat = dateStats(perDate(judge, (r) => sq(r.closes, r.y) - sq(r.placebo, r.y)));
  const shuffledStat = dateStats(perDate(judge, (r) => sq(r.sbase, r.y) - sq(r.shuffled, r.y)));
  const closesGain = dateStats(perDate(judge, (r) => sq(r.base, r.y) - sq(r.closes, r.y)));
  const placeboVoids = meetsBar(placeboStat);
  const shuffledVoids = meetsBar(shuffledStat);
  const status = !reproduces ? "void: the full model did not reproduce" : placeboVoids || shuffledVoids ? "void: a control met the bar" : "fitted";
  const ok = status === "fitted";
  const uni = judge.filter((r) => r.uni);
  const result = {
    registerId: CLOSES_ID,
    generatedAt: new Date().toISOString(),
    entrySha256: hash,
    status,
    reproduces,
    features: CLOSES_FEATURES,
    history: {
      note: "Fit on history, not this version's test (ground rule 2). Descriptive.",
      judgedFrom: L.judgeFromStocks,
      rows: judge.length,
      dates: closesGain.dates,
      big,
      closes: arm(judge, "closes"),
      full: af,
      swingsAlone: arm(judge, "vol"),
      closesGainOverBase: statOut(closesGain),
      scannedUniverse: { rows: uni.length, big: uni.filter((r) => r.y === 1).length, closes: arm(uni, "closes"), full: arm(uni, "full"), swingsAlone: arm(uni, "vol") },
    },
    controls: {
      placebo: { ...statOut(placeboStat), meetsBar: placeboVoids, auc: arm(judge, "placebo").auc },
      shuffled: { ...statOut(shuffledStat), meetsBar: shuffledVoids, auc: arm(judge, "shuffled").auc },
    },
    frozen: ok ? frozenOf(closes.last, CLOSES_FEATURES) : null,
  };
  writeFileSync(OUT, `// Generated by scripts/explosive-closes-only.mjs (register ${CLOSES_ID}). Do not edit by hand.\nexport const explosiveClosesOnly = ${JSON.stringify(result, null, 2)} as const;\n`);
  log(`wrote ${OUT}`);
  log(JSON.stringify({ status, reproduces, history: { rows: judge.length, big, closes: result.history.closes, full: af, vol: result.history.swingsAlone, gain: result.history.closesGainOverBase }, controls: result.controls }, null, 1));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
