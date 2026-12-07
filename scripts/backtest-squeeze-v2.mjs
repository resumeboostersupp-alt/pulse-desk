// The squeeze-v2 history test, registered 2026-12-07 in research/register.json as 2026-12-07-squeeze-v2-history.
// Writes src/lib/squeeze-v2-results.ts. Reads only the caches the v1 test read (scripts/backtest-squeeze.mjs, whose
// loaders and walk-forward helpers are imported so v1 is fitted by the very same code). Every definition is in the
// register entry and in src/lib/squeeze-v2.ts (imported, never copied).
//
//   node --max-old-space-size=8192 --experimental-strip-types scripts/backtest-squeeze-v2.mjs
//
// Choices the entry left to the script, fixed before any outcome was computed:
// - The report before S for days-to-cover change is the previous cached FINRA file (rows normalised as v1).
// - The 10-bin calibration table splits the out-of-sample predictions, sorted by p, into ten equal-count bins.
// - Top 20 per date is over predicted rows only; a date with fewer than 20 predicted rows is skipped for it.
// - The entry's SHA-256 is written to data/cache/squeeze/register-hash-v2.json at the first scoring run; a later run
//   with a different entry refuses to score.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { nextSession } from "../src/lib/nyse-calendar.ts";
import * as Q from "../src/lib/squeeze.ts";
import * as V from "../src/lib/squeeze-v2.ts";
import { CUTOFF, MIN_TRAIN_MONTHS, PUBLISH_LAG, addSessions, baseWalk, eligible, halves, loadCalendar, loadStocks, meanScore, monthlyGains, norm, walk } from "./backtest-squeeze.mjs";

const ID = V.V2_HISTORY_ID;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const SQDIR = `${CACHE}squeeze/`;
const FINRA_DIR = `${CACHE}explosive/finra/`;
const OUT = at("../src/lib/squeeze-v2-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);

function guard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === ID);
  if (!e) throw new Error("the register entry is missing");
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(SQDIR, { recursive: true });
  const f = `${SQDIR}register-hash-v2.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${ID} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id: ID, hash }));
  return hash;
}

function buildObs(stocks, reports, cal) {
  const obs = [];
  let formations = 0;
  for (let ri = 0; ri < reports.length; ri++) {
    const rep = reports[ri];
    const before = ri > 0 ? reports[ri - 1].rows : null;
    const t = addSessions(rep.date, PUBLISH_LAG);
    if (t > CUTOFF) continue;
    const ranked = [];
    for (const s of stocks) {
      const i = s.idx.get(t);
      if (i == null || !eligible(s, i) || i + Q.MAX_H >= s.b.close.length) continue;
      const row = rep.rows[s.sym];
      const dtc = row ? row[3] : null;
      if (dtc == null || !(dtc >= 0) || dtc >= 999.99) continue;
      ranked.push({ s, i, row, dtc });
    }
    if (ranked.length < 100) continue;
    formations++;
    const ranks = Q.percentileRanks(ranked.map((x) => x.dtc));
    const next10 = [];
    let d = t;
    for (let k = 0; k < 10; k++) {
      d = nextSession(d);
      next10.push(d);
    }
    ranked.forEach((x, k) => {
      const { s, i, row } = x;
      const c = s.b.close;
      const v = s.b.volume;
      const catalyst = next10.some((dd) => cal.get(dd)?.has(s.sym) === true);
      // v1, exactly as scripts/backtest-squeeze.mjs builds it.
      const v1in = { siFloatRank: null, dtcRank: ranks[k], siRising: row[1] != null && row[0] > row[1], above20: Q.above20At(c, i) === true, rvol2: Q.rvol2Within5(v, i) === true, catalyst, up5: Q.up5At(c, i) === true, borrowHot: null, util80: null, optionsHot: null };
      const prevRow = before ? before[s.sym] : null;
      const prevDtc = prevRow && prevRow[3] != null && prevRow[3] >= 0 && prevRow[3] < 999.99 ? prevRow[3] : null;
      const sp = V.setupParts({ dtcRank: ranks[k], shares: row[0], previous: row[1], dtc: x.dtc, dtcBefore: prevDtc, priorRead: true, catalyst });
      const parts = {
        dtc: sp.dtc,
        siUp: sp.siUp ?? 0,
        siJump: sp.siJump ?? 0,
        dtcUp: sp.dtcUp ?? 0,
        catalyst: sp.catalyst ?? 0,
        above20: v1in.above20 ? 1 : 0,
        rvol2in5: v1in.rvol2 ? 1 : 0,
        up5: v1in.up5 ? 1 : 0,
        brk20: V.brk20At(c, v, i) === true ? 1 : 0,
        gap10: V.gap10At(s.b.open, c, i) === true ? 1 : 0,
        up3: V.up3At(c, i) === true ? 1 : 0,
      };
      const lab = Q.labelsFrom(c, i);
      obs.push({
        sym: s.sym,
        day: t,
        month: t.slice(0, 7),
        dtcRank: ranks[k],
        a: Q.setupScore(v1in),
        x: V.vectorOf(parts),
        badge: V.stageBadge(parts),
        y: Q.TARGETS.map((tg) => (lab[tg.id] ? 1 : 0)),
        exit: Q.TARGETS.map((tg) => s.b.days[i + tg.h]),
      });
    });
  }
  return { obs, formations };
}

function walkV2(obs, xs, k, months, firstPredIdx) {
  const pred = new Float64Array(obs.length).fill(NaN);
  let last = null;
  const ys = obs.map((o) => o.y[k]);
  for (let mi = firstPredIdx; mi < months.length; mi++) {
    const M = months[mi];
    const start = `${M}-01`;
    const groups = V.groupRows(xs, ys, (j) => obs[j].month < M && obs[j].exit[k] < start);
    const fit = V.fitLogisticMulti(groups);
    last = { month: M, a: fit.a, w: fit.w };
    for (let j = 0; j < obs.length; j++) if (obs[j].month === M) pred[j] = V.predict(fit, xs[j]);
  }
  return { pred, last };
}

function shuffleVectors(obs, xs, seed) {
  const rnd = Q.mulberry32(seed);
  const out = xs.slice();
  const byDay = new Map();
  obs.forEach((o, j) => {
    const a = byDay.get(o.day) ?? [];
    a.push(j);
    byDay.set(o.day, a);
  });
  for (const day of [...byDay.keys()].sort()) {
    const ids = byDay.get(day);
    const vals = ids.map((j) => xs[j]);
    for (let i = vals.length - 1; i > 0; i--) {
      const r = Math.floor(rnd() * (i + 1));
      [vals[i], vals[r]] = [vals[r], vals[i]];
    }
    ids.forEach((j, q) => (out[j] = vals[q]));
  }
  return out;
}

function top20(obs, k, pV2, pV1) {
  const byDay = new Map();
  for (let j = 0; j < obs.length; j++) {
    if (!Number.isFinite(pV2[j]) || !Number.isFinite(pV1[j])) continue;
    const a = byDay.get(obs[j].day) ?? [];
    a.push(j);
    byDay.set(obs[j].day, a);
  }
  const v2 = [];
  const v1 = [];
  const base = [];
  const rec2 = [];
  const rec1 = [];
  let beats = 0;
  let cmp = 0;
  for (const ids of byDay.values()) {
    if (ids.length < 20) continue;
    const hits = ids.reduce((s, j) => s + obs[j].y[k], 0);
    const t2 = [...ids].sort((a, b) => pV2[b] - pV2[a] || (obs[a].sym < obs[b].sym ? -1 : 1)).slice(0, 20);
    const t1 = [...ids].sort((a, b) => pV1[b] - pV1[a] || obs[b].dtcRank - obs[a].dtcRank || (obs[a].sym < obs[b].sym ? -1 : 1)).slice(0, 20);
    const h2 = t2.reduce((s, j) => s + obs[j].y[k], 0);
    const h1 = t1.reduce((s, j) => s + obs[j].y[k], 0);
    v2.push(h2 / 20);
    v1.push(h1 / 20);
    base.push(hits / ids.length);
    if (hits) {
      rec2.push(h2 / hits);
      rec1.push(h1 / hits);
    }
    if (h2 !== h1) {
      cmp++;
      if (h2 > h1) beats++;
    }
  }
  return { dates: v2.length, v2: r6(Q.meanOf(v2)), v1: r6(Q.meanOf(v1)), base: r6(Q.meanOf(base)), recallV2: r6(Q.meanOf(rec2)), recallV1: r6(Q.meanOf(rec1)), v2BeatsV1: r6(cmp ? beats / cmp : null) };
}

function calTable(ps, ys) {
  const idx = ps.map((p, i) => i).sort((a, b) => ps[a] - ps[b]);
  const out = [];
  for (let b = 0; b < 10; b++) {
    const lo = Math.floor((b * idx.length) / 10);
    const hi = Math.floor(((b + 1) * idx.length) / 10);
    const part = idx.slice(lo, hi);
    out.push({ bin: b + 1, n: part.length, meanP: r6(part.length ? part.reduce((s, i) => s + ps[i], 0) / part.length : null), rate: r6(part.length ? part.reduce((s, i) => s + ys[i], 0) / part.length : null) });
  }
  return out;
}

async function main() {
  const hash = guard();
  const reports = readdirSync(FINRA_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(FINRA_DIR + f, "utf8")));
  for (const r of reports) r.rows = Object.fromEntries(Object.entries(r.rows).map(([k, v]) => [norm(k), v]));
  log(`FINRA reports: ${reports.length}`);
  const { listed, stocks } = loadStocks();
  log(`stocks: ${stocks.length} of ${listed}`);
  const cal = loadCalendar("2021-06-01");
  const { obs, formations } = buildObs(stocks, reports, cal);
  obs.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.sym < b.sym ? -1 : 1));
  log(`stock-dates: ${obs.length} on ${formations} formations`);
  const months = [...new Set(obs.map((o) => o.month))].sort();
  let firstPredIdx = months.length;
  for (let mi = 0; mi < months.length; mi++) {
    const earlier = new Set(obs.filter((o) => o.month < months[mi] && o.exit[Q.TARGETS.length - 2] < `${months[mi]}-01`).map((o) => o.month));
    if (earlier.size >= MIN_TRAIN_MONTHS) {
      firstPredIdx = mi;
      break;
    }
  }
  log(`predicting ${months[firstPredIdx]} to ${months[months.length - 1]} (${months.length - firstPredIdx} months)`);
  const xsA = Float64Array.from(obs.map((o) => o.a));
  const xs = obs.map((o) => o.x);
  const pl = shuffleVectors(obs, xs, V.V2_SEED);
  const targets = [];
  for (let k = 0; k < Q.TARGETS.length; k++) {
    const tg = Q.TARGETS[k];
    const base = baseWalk(obs, k, months, firstPredIdx);
    const v1 = walk(obs, xsA, k, months, firstPredIdx).pred;
    const w = walkV2(obs, xs, k, months, firstPredIdx);
    const pw = walkV2(obs, pl, k, months, firstPredIdx).pred;
    const g1 = monthlyGains(obs, k, w.pred, v1);
    const gB = monthlyGains(obs, k, w.pred, base);
    const gP = monthlyGains(obs, k, pw, base);
    const t1 = Q.tStat(g1.map((x) => x.v));
    const tB = Q.tStat(gB.map((x) => x.v));
    const tP = Q.tStat(gP.map((x) => x.v));
    const h1 = halves(g1);
    const hB = halves(gB);
    const hP = halves(gP);
    const p1 = Q.pTwo(t1.t);
    const pB = Q.pTwo(tB.t);
    const ps = [];
    const ys = [];
    for (let j = 0; j < obs.length; j++) if (Number.isFinite(w.pred[j])) {
      ps.push(w.pred[j]);
      ys.push(obs[j].y[k]);
    }
    const calib = ps.length ? Q.calibration(ps, ys) : { slope: null, intercept: null };
    const placeboPasses = tP.mean != null && tP.mean > 0 && Q.pTwo(tP.t) != null && Q.pTwo(tP.t) < 0.05 && (hP.early.mean ?? 0) > 0 && (hP.late.mean ?? 0) > 0;
    targets.push({
      target: tg.id,
      predictions: ps.length,
      months: gB.length,
      baseRate: r6(ys.length ? ys.reduce((a, y) => a + y, 0) / ys.length : null),
      brier: { v2: r6(meanScore(obs, k, w.pred, Q.brier)), v1: r6(meanScore(obs, k, v1, Q.brier)), base: r6(meanScore(obs, k, base, Q.brier)) },
      logLoss: { v2: r6(meanScore(obs, k, w.pred, Q.logLoss)), v1: r6(meanScore(obs, k, v1, Q.logLoss)), base: r6(meanScore(obs, k, base, Q.logLoss)) },
      gainV1: { mean: t1.mean, t: r3(t1.t), p: r6(p1) },
      gainBase: { mean: tB.mean, t: r3(tB.t), p: r6(pB) },
      primaryP: p1 == null || pB == null ? null : r6(Math.max(p1, pB)),
      bhP: null,
      early: { from: hB.early.from, to: hB.early.to, months: hB.early.months, gainV1: h1.early.mean, gainBase: hB.early.mean },
      late: { from: hB.late.from, to: hB.late.to, months: hB.late.months, gainV1: h1.late.mean, gainBase: hB.late.mean },
      calibration: { slope: r3(calib.slope), intercept: r3(calib.intercept) },
      placebo: { gainBase: tP.mean, t: r3(tP.t), early: hP.early.mean, late: hP.late.mean, passes: placeboPasses },
      top20: top20(obs, k, w.pred, v1),
      calTable: calTable(ps, ys),
      lastFit: w.last ? { month: w.last.month, a: r6(w.last.a), w: w.last.w.map((x) => r6(x)) } : null,
      verdict: "did not pass",
      why: "",
    });
    log(`${tg.id}: gain vs v1 ${t1.mean?.toExponential(3)} (t ${t1.t?.toFixed(2)}), vs base ${tB.mean?.toExponential(3)} (t ${tB.t?.toFixed(2)}), slope ${calib.slope?.toFixed(3)}`);
  }
  const adj = Q.bh(targets.map((p) => p.primaryP));
  targets.forEach((p, i) => {
    p.bhP = r6(adj[i]);
    p.verdict = Q.pairVerdict({ gainBase: p.gainBase.mean, gainDtc: p.gainV1.mean, pBh: p.bhP, earlyBase: p.early.gainBase, earlyDtc: p.early.gainV1, lateBase: p.late.gainBase, lateDtc: p.late.gainV1, slope: p.calibration.slope, months: p.months, placeboPass: p.placebo.passes });
    const fails = [];
    if (!(p.gainV1.mean > 0)) fails.push(`no Brier gain over v1 (${p.gainV1.mean?.toExponential(2) ?? "–"})`);
    if (!(p.gainBase.mean > 0)) fails.push(`no Brier gain over the base rate (${p.gainBase.mean?.toExponential(2) ?? "–"})`);
    if (!(p.bhP != null && p.bhP < 0.05)) fails.push(`BH-adjusted p ${p.bhP ?? "–"}`);
    if (!((p.early.gainBase ?? 0) > 0 && (p.early.gainV1 ?? 0) > 0 && (p.late.gainBase ?? 0) > 0 && (p.late.gainV1 ?? 0) > 0)) fails.push("not positive in both halves against both comparators");
    if (!(p.calibration.slope != null && p.calibration.slope >= Q.SLOPE_RANGE[0] && p.calibration.slope <= Q.SLOPE_RANGE[1])) fails.push(`calibration slope ${p.calibration.slope ?? "–"} outside ${Q.SLOPE_RANGE[0]}–${Q.SLOPE_RANGE[1]}`);
    p.why = p.verdict === "passed" ? "Every part of the rule met." : p.verdict === "void" ? "The placebo (part vectors shuffled within each date) passed against the base rate." : p.verdict === "too few to tell" ? `Only ${p.months} predicted months (24 needed).` : fails.join("; ");
    p.gainV1.mean = r6(p.gainV1.mean);
    p.gainBase.mean = r6(p.gainBase.mean);
    p.early.gainV1 = r6(p.early.gainV1);
    p.early.gainBase = r6(p.early.gainBase);
    p.late.gainV1 = r6(p.late.gainV1);
    p.late.gainBase = r6(p.late.gainBase);
    p.placebo.gainBase = r6(p.placebo.gainBase);
    p.placebo.early = r6(p.placebo.early);
    p.placebo.late = r6(p.placebo.late);
  });
  const verdict = Q.fileVerdict(targets.map((p) => p.verdict));
  const badges = ["IGNITION", "SETUP", "NONE"].map((bd) => {
    const xsB = obs.filter((o) => o.badge === bd);
    return { badge: bd, n: xsB.length, rates: Q.TARGETS.map((_, k) => r6(xsB.length ? xsB.reduce((s, o) => s + o.y[k], 0) / xsB.length : null)) };
  });
  const T = (id) => targets.find((x) => x.target === id);
  const word = (p) => p.verdict.toUpperCase();
  const pc = (x) => (x == null ? "–" : `${(x * 100).toFixed(1)}%`);
  const answer = `Is v2 more accurate than v1? +10% within 5 sessions: ${word(T("UP10_5"))} (Brier gain over v1 ${T("UP10_5").gainV1.mean ?? "–"}, t ${T("UP10_5").gainV1.t ?? "–"}; over the base rate ${T("UP10_5").gainBase.mean ?? "–"}, t ${T("UP10_5").gainBase.t ?? "–"}; calibration slope ${T("UP10_5").calibration.slope ?? "–"}). +25% within 10 sessions: ${word(T("UP25_10"))} (gain over v1 ${T("UP25_10").gainV1.mean ?? "–"}, t ${T("UP25_10").gainV1.t ?? "–"}). Top 20 a date, +10%/5: v2 ${pc(T("UP10_5").top20.v2)}, v1 ${pc(T("UP10_5").top20.v1)}, all stocks ${pc(T("UP10_5").top20.base)}; recall v2 ${pc(T("UP10_5").top20.recallV2)} vs v1 ${pc(T("UP10_5").top20.recallV1)}.`;
  const headline = `Squeeze-v2 against v1, walk-forward on ${obs.length.toLocaleString("en-US")} stock-dates (${months[firstPredIdx]} to ${months[months.length - 1]} predicted): ${targets.filter((p) => p.verdict === "passed").length} of 4 targets passed. Verdict: ${verdict}.`;
  const out = {
    registerId: ID,
    status: "scored",
    generatedAt: new Date().toISOString(),
    entrySha256: hash,
    verdict,
    headline,
    answer,
    coverage: { stockDates: obs.length, distinct: new Set(obs.map((o) => o.sym)).size, from: obs[0]?.day ?? null, to: obs[obs.length - 1]?.day ?? null, predictedFrom: months[firstPredIdx] ?? null, predictedTo: months[months.length - 1] ?? null, formations },
    parts: V.PART_KEYS,
    targets,
    badges,
    missing: [
      "Reg SHO threshold lists, FINRA daily short-sale volume trend, LULD pauses and call-volume surges: no history read here, so shown live as context only (untested).",
      ...Object.values(Q.MISSING_WHY),
    ],
    caveats: [
      "Today's listings only (companies that failed or were bought in the five years are missing), which flatters long figures.",
      "Closes only: an intraday spike that closed lower does not count as reaching a move; the breakout line uses closes too.",
      "Earnings dates are as Nasdaq's calendar shows them on the day; a date moved at short notice is a small look-ahead.",
      "FINRA's publication time is not in the data; an 8-session lag after settlement is used, so ignition parts are read on that one session per report.",
      "Live, ignition parts are read every session; in history only on the usable date after each report.",
      "Five years at most: one market cycle.",
    ],
  };
  const header =
    "// Generated by scripts/backtest-squeeze-v2.mjs. Do not edit by hand.\n" +
    "// Register entry 2026-12-07-squeeze-v2-history: squeeze-v2 against squeeze-v1 and the base rate, walk-forward.\n" +
    "// Descriptive statistics of past moves. A probability is shown as a forecast only for a target that passed. Not advice.\n" +
    'import type { SqueezeV2History } from "./squeeze-v2.ts";\n\n';
  writeFileSync(OUT, `${header}export const squeezeV2History: SqueezeV2History = ${JSON.stringify(out, null, 1)};\n`);
  log(headline);
  log(answer);
  for (const p of targets) log(p.target, p.verdict, p.why, JSON.stringify(p.top20));
  for (const b of badges) log(b.badge, b.n, JSON.stringify(b.rates));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();

// Reused by scripts/backtest-picks-models.mjs (2026-12-07-combined-passed-signals-history): the very same rows.
export { buildObs };
