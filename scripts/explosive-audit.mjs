// Register 2026-12-13-explosive4-audit-and-volatility-rescore (written before this script): a descriptive audit of the
// frozen explosive4 stock history test and a re-score of its held-out predictions inside tenths of recent volatility.
// Reads only caches (no host is contacted). Re-runs the SAME row builder and walk-forward as the history test
// (scripts/backtest-explosive4.mjs, imported: never copied), checks the re-run reproduces the stored AUC and Brier to
// 3 decimals, and writes src/lib/explosive-audit-results.ts. Nothing new is fitted beyond what that test fits.
//
//   nice -n 10 node --max-old-space-size=8192 --experimental-strip-types scripts/explosive-audit.mjs
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as E from "../src/lib/explosive4.ts";
import { splitLikeMove } from "../src/lib/day-listing.ts";
import { explosive4Stocks } from "../src/lib/explosive4-results.ts";
import { CUTOFF, loadStocks } from "./backtest-squeeze.mjs";
import { aucSorted, armStats, firstMonthIdx, stockCut, stockRows, walk } from "./backtest-explosive4.mjs";

const ID = "2026-12-13-explosive4-audit-and-volatility-rescore";
const L = E.E4;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.PULSE_CACHE ?? at("../data/cache/");
const STATE = `${CACHE}explosive-audit/`;
const OUT = at("../src/lib/explosive-audit-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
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

const auc = (rows) => aucSorted(rows.slice().sort((a, b) => a.p - b.p));

async function main() {
  const hash = guard();
  // ---------------------------------------------------------------- the same rows and walk as the history test
  const { rows, formations } = stockRows();
  rows.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.sym < b.sym ? -1 : 1));
  log(`stock-dates ${rows.length} on ${formations} formations`);
  const months = [...new Set(rows.map((r) => r.month))].sort();
  const idx1 = firstMonthIdx(rows, months, stockCut, L.minTrainMonths);
  const ys = rows.map((r) => r.y);
  const opts = { weightOf: (j) => (rows[j].y === 1 ? 1 : rows[j].keep ? 3 : 0), isoMin: L.isoMinRows };
  const m = walk(rows, rows.map((r) => r.x), ys, months, idx1, stockCut, opts);
  log("model walked");
  const v = walk(rows, rows.map((r) => r.xv), ys, months, idx1, stockCut, opts);
  log("volatility arm walked");

  // ---------------------------------------------------------------- closes for the audit and the relative label
  const { listed, stocks } = loadStocks();
  const bySym = new Map(stocks.map((s) => [s.sym, s]));
  log(`stocks loaded ${stocks.length} of ${listed}`);

  const judge = [];
  let splitFeat = 0;
  let splitLabel = 0;
  let splitLabelBig = 0;
  let big = 0;
  let earn = 0;
  for (let j = 0; j < rows.length; j++) {
    const r = rows[j];
    const s = bySym.get(r.sym);
    const i = s?.idx.get(r.day);
    if (r.y === 1) big++;
    // x[...] earnings inputs: any non-zero earnings-ahead/since part counts as "uses an earnings date".
    const feats = E.STOCK_FEATURES;
    if (feats.some((f, k) => /earn/i.test(f) && r.x[k] !== 0)) earn++;
    let relY = null;
    let sd20 = null;
    if (s && i != null) {
      const c = s.b.close;
      let inFeat = false;
      for (let k = Math.max(1, i - 139); k <= i; k++) if (splitLikeMove(c[k] / c[k - 1] - 1)) { inFeat = true; break; }
      let inLab = false;
      for (let k = i + 1; k <= Math.min(c.length - 1, i + L.stockH); k++) if (splitLikeMove(c[k] / c[k - 1] - 1)) { inLab = true; break; }
      if (inFeat) splitFeat++;
      if (inLab) {
        splitLabel++;
        if (r.y === 1) splitLabelBig++;
      }
      sd20 = Math.exp(r.xv[0]);
      let mx = 0;
      for (let k = i + 1; k <= i + L.stockH && k < c.length; k++) mx = Math.max(mx, Math.abs(Math.log(c[k] / c[i])));
      relY = i + L.stockH < c.length ? (mx >= 2 * sd20 * Math.sqrt(L.stockH) ? 1 : 0) : null;
    }
    if (r.month >= L.judgeFromStocks && fin(m.cal[j]) && fin(v.cal[j])) judge.push({ day: r.day, y: r.y, relY, sd: sd20 ?? Math.exp(r.xv[0]), model: m.cal[j], vol: v.cal[j] });
  }
  log(`judged rows ${judge.length}`);

  // ---------------------------------------------------------------- reproduces the stored result?
  const stored = explosive4Stocks.groups.find((g) => g.group === "stocks")?.primary ?? null;
  const am = armStats(judge.map((r) => ({ p: r.model, y: r.y, day: r.day })));
  const av = armStats(judge.map((r) => ({ p: r.vol, y: r.y, day: r.day })));
  const near = (a, b) => fin(a) && fin(b) && Math.abs(a - b) < 0.0005;
  const reproduces = !!stored && near(am.auc, stored.arms.model.auc) && near(am.brier, stored.arms.model.brier) && near(av.auc, stored.arms.vol.auc) && near(av.brier, stored.arms.vol.brier);
  log(`reproduces: ${reproduces} (model AUC ${am.auc} vs ${stored?.arms.model.auc}; Brier ${am.brier} vs ${stored?.arms.model.brier}; vol AUC ${av.auc} vs ${stored?.arms.vol.auc})`);

  // ---------------------------------------------------------------- (a) AUC inside tenths of recent swings
  const bySd = judge.slice().sort((a, b) => a.sd - b.sd);
  const tenths = [];
  for (let t = 0; t < 10; t++) {
    const part = bySd.slice(Math.floor((t * bySd.length) / 10), Math.floor(((t + 1) * bySd.length) / 10));
    tenths.push({
      tenth: t + 1, rows: part.length, big: part.filter((r) => r.y === 1).length,
      sdLo: r4(part[0]?.sd), sdHi: r4(part[part.length - 1]?.sd),
      model: r4(auc(part.map((r) => ({ p: r.model, y: r.y })))), vol: r4(auc(part.map((r) => ({ p: r.vol, y: r.y })))),
    });
  }
  const wmean = (k) => {
    let s = 0;
    let n = 0;
    for (const t of tenths) if (fin(t[k])) {
      s += t[k] * t.rows;
      n += t.rows;
    }
    return n ? r4(s / n) : null;
  };
  const within = { model: wmean("model"), vol: wmean("vol") };

  // ---------------------------------------------------------------- (b) the relative label
  const rel = judge.filter((r) => r.relY != null);
  const relative = { rows: rel.length, hits: rel.filter((r) => r.relY === 1).length, model: r4(auc(rel.map((r) => ({ p: r.model, y: r.relY })))), vol: r4(auc(rel.map((r) => ({ p: r.vol, y: r.relY })))) };

  // ---------------------------------------------------------------- (c) top 10 and top 50 per date
  const byDay = new Map();
  for (const r of judge) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
  const topRate = (k, arm) => {
    const xs = [];
    for (const [, rs] of byDay) {
      if (rs.length < k) continue;
      xs.push(mean(rs.slice().sort((a, b) => b[arm] - a[arm]).slice(0, k).map((r) => r.y)));
    }
    return { dates: xs.length, rate: r4(mean(xs)) };
  };
  const top = { model10: topRate(10, "model"), vol10: topRate(10, "vol"), model50: topRate(50, "model"), vol50: topRate(50, "vol"), all: r4(mean(judge.map((r) => r.y))) };
  const shared10 = (() => {
    const xs = [];
    for (const [, rs] of byDay) {
      if (rs.length < 10) continue;
      const a = new Set(rs.slice().sort((x, y) => y.model - x.model).slice(0, 10).map((r) => r));
      xs.push(rs.slice().sort((x, y) => y.vol - x.vol).slice(0, 10).filter((r) => a.has(r)).length);
    }
    return r4(mean(xs));
  })();

  // ---------------------------------------------------------------- survivorship
  const endEarly = stocks.filter((s) => s.b.days[s.b.days.length - 1] < (() => { const d = new Date(Date.parse(`${CUTOFF}T00:00:00Z`) - 21 * 86400_000); return d.toISOString().slice(0, 10); })()).length;

  const wording = within.model == null ? null : within.model < 0.6 ? "most of the chance is how volatile the stock already is" : within.model < 0.7 ? "some of it is timing beyond volatility" : "a good part of it is timing beyond volatility";
  const result = {
    registerId: ID, generatedAt: new Date().toISOString(), entrySha256: hash, reproduces,
    rerun: { rows: rows.length, formations, judged: judge.length, model: { auc: am.auc, brier: am.brier }, vol: { auc: av.auc, brier: av.brier }, stored: stored ? { model: { auc: stored.arms.model.auc, brier: stored.arms.model.brier }, vol: { auc: stored.arms.vol.auc, brier: stored.arms.vol.brier } } : null },
    audit: {
      rows: rows.length, big,
      splitLikeInFeatureWindow: splitFeat, splitLikeInLabelWindow: splitLabel, bigWithSplitLikeInLabelWindow: splitLabelBig,
      rowsUsingEarningsDate: earn, earningsKnownWhen: "not stamped: the cached calendar was downloaded after the fact and carries no 'known since' date",
      symbolsInCache: listed, symbolsWithBars: stocks.length, symbolsEndingEarly: endEarly,
      survivorship: "Today's listings only: companies delisted before the cache was built are absent and cannot be counted from this data.",
    },
    rescore: { tenths, within, relative, top, shared10, wording: reproduces ? wording : null },
  };
  writeFileSync(OUT, `// Generated by scripts/explosive-audit.mjs (register ${ID}). Do not edit by hand.\nexport const explosiveAudit = ${JSON.stringify(result, null, 2)} as const;\n`);
  log(`wrote ${OUT}`);
  log(JSON.stringify({ reproduces, within, relative, top, shared10, audit: result.audit }, null, 1));
}

await main();
