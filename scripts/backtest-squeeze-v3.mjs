// Squeeze-v3's history test, registered 2026-12-08 in research/register.json as
// 2026-12-08-squeeze-v3-direction-history (before this script existed). Writes src/lib/squeeze-v3-results.ts.
// Reads only caches: the FINRA reports, daily bars and earnings calendar the v1/v2 tests read and the FINRA short-sale
// volume files the rebuilt test read (their loaders are imported, so rows are built by the very same code). Every
// definition is in the entry and in src/lib/squeeze-v3.ts (imported, never copied). Design: research/squeeze3-design.md.
//
//   node --max-old-space-size=8192 --experimental-strip-types scripts/backtest-squeeze-v3.mjs
//
// Choices the entry left to the script, fixed before any outcome was computed:
// - The base rate of month M is the share of SIGN 1 among the training BIG rows (DIRECTION) or of UP25_10 among all
//   training rows (UP CHANCE).
// - A month's Brier gain is the mean over that month's predicted rows; months with no predicted BIG row are skipped
//   for DIRECTION.
// - The bootstrap resamples prediction DATES with replacement (all BIG rows of a date move together).
// - The rebuilt likely group is refitted here with the rebuilt entry's own parts, label and walk-forward.
// - The entry's SHA-256 is written to data/cache/squeeze/register-hash-v3.json at the first scoring run; a later run
//   with a different entry refuses to score.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { nextSession, previousSession } from "../src/lib/nyse-calendar.ts";
import * as Q from "../src/lib/squeeze.ts";
import * as V from "../src/lib/squeeze-v2.ts";
import * as R from "../src/lib/squeeze-rebuilt.ts";
import * as T from "../src/lib/squeeze-v3.ts";
import { CUTOFF, PUBLISH_LAG, addSessions, eligible, loadCalendar, loadStocks, norm } from "./backtest-squeeze.mjs";
import { loadSv } from "./backtest-squeeze-rebuilt.mjs";

const ID = T.V3_HISTORY_ID;
const L = T.V3_LINES;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const SQDIR = `${CACHE}squeeze/`;
const FINRA_DIR = `${CACHE}explosive/finra/`;
const OUT = at("../src/lib/squeeze-v3-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
const pc = (x, d = 1) => (x == null ? "–" : `${(x * 100).toFixed(d)}%`);

function guard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === ID);
  if (!e) throw new Error("the register entry is missing");
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(SQDIR, { recursive: true });
  const f = `${SQDIR}register-hash-v3.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${ID} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id: ID, hash }));
  return hash;
}

const prevDays = (t, n) => {
  const out = [];
  let d = t;
  for (let k = 0; k < n; k++) {
    d = previousSession(d);
    out.push(d);
  }
  return out;
};

// v2's dtc appears once in the union; the UP CHANCE vector is v2's eleven parts then v3's parts not in v2.
const V3_ONLY = T.V3_PARTS.filter((k) => !V.PART_KEYS.includes(k));

function buildObs(stocks, reports, sv, cal) {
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
      if (i == null || !eligible(s, i) || i + L.h >= s.b.close.length) continue;
      const row = rep.rows[s.sym];
      const dtc = row ? row[3] : null;
      if (dtc == null || !(dtc >= 0) || dtc >= 999.99) continue;
      ranked.push({ s, i, row, dtc });
    }
    if (ranked.length < 100) continue;
    formations++;
    const ranks = Q.percentileRanks(ranked.map((x) => x.dtc));
    const store = R.storeOf(prevDays(t, V.SV_DAYS).map((d) => ({ day: d, rows: sv.get(d) ?? null })).filter((d) => sv.has(d.day)));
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
      const lab = T.signAt(c, i);
      if (!lab) return;
      const catalyst = next10.some((dd) => cal.get(dd)?.has(s.sym) === true);
      const prevRow = before ? before[s.sym] : null;
      const prevDtc = prevRow && prevRow[3] != null && prevRow[3] >= 0 && prevRow[3] < 999.99 ? prevRow[3] : null;
      // v2, exactly as scripts/backtest-squeeze-v2.mjs builds it.
      const sp = V.setupParts({ dtcRank: ranks[k], shares: row[0], previous: row[1], dtc: x.dtc, dtcBefore: prevDtc, priorRead: true, catalyst });
      const brk20 = V.brk20At(c, v, i) === true;
      const gap10 = V.gap10At(s.b.open, c, i) === true;
      const up3 = V.up3At(c, i) === true;
      const rvol = Q.rvol2Within5(v, i) === true;
      const p2 = { dtc: sp.dtc, siUp: sp.siUp ?? 0, siJump: sp.siJump ?? 0, dtcUp: sp.dtcUp ?? 0, catalyst: sp.catalyst ?? 0, above20: Q.above20At(c, i) === true ? 1 : 0, rvol2in5: rvol ? 1 : 0, up5: Q.up5At(c, i) === true ? 1 : 0, brk20: brk20 ? 1 : 0, gap10: gap10 ? 1 : 0, up3: up3 ? 1 : 0 };
      const trend = V.shortVolTrend(s.sym, store);
      const { parts: p3 } = T.v3Parts({ dtcRank: ranks[k], shares: row[0], previous: row[1], dtc: x.dtc, dtcBefore: prevDtc, sv: trend, closes: c.slice(Math.max(0, i - 25), i + 1), brk20, gap10, up3, rvol2in5: rvol, catalyst });
      const { parts: pr } = R.rebuiltParts({ dtcRank: ranks[k], sv: trend, brk20, rvol2in5: rvol });
      if (!p3 || !pr) return;
      const upNet = R.upNetAt(c, i);
      if (upNet == null) return;
      const x2 = V.vectorOf(p2);
      const x3 = T.v3Vector(p3);
      obs.push({
        sym: s.sym,
        day: t,
        month: t.slice(0, 7),
        x2,
        x3,
        xu: [...x2, ...V3_ONLY.map((key) => p3[key])],
        xr: R.rVector(pr),
        up: lab.up,
        down: lab.down,
        sign: lab.sign,
        upNet,
        exit: s.b.days[i + L.h],
      });
    });
  }
  return { obs, formations };
}

/**
 * Walk-forward on the rows `use` (indices into obs): per month M, fit on used rows of earlier months whose window ended
 * before M. Rows with identical vectors are grouped ONCE (the same groups squeeze-v2's groupRows makes, so the fit is
 * the same), and each month only re-counts them: the machine is shared and per-month string keys for 326,000 rows
 * thrashed it.
 */
function walk(obs, use, xs, ys, months, firstIdx) {
  const pred = new Float64Array(obs.length).fill(Number.NaN);
  const base = new Float64Array(obs.length).fill(Number.NaN);
  const gid = new Int32Array(obs.length).fill(-1);
  const gx = [];
  {
    const keyOf = new Map();
    for (const j of use) {
      const key = xs[j].join(",");
      let g = keyOf.get(key);
      if (g === undefined) {
        g = gx.length;
        keyOf.set(key, g);
        gx.push(Array.from(xs[j]));
      }
      gid[j] = g;
    }
  }
  const monthOf = obs.map((o) => o.month);
  const exitOf = obs.map((o) => o.exit);
  let last = null;
  const fits = new Map();
  const n = new Float64Array(gx.length);
  const y = new Float64Array(gx.length);
  for (let mi = firstIdx; mi < months.length; mi++) {
    const M = months[mi];
    const start = `${M}-01`;
    n.fill(0);
    y.fill(0);
    for (const j of use) if (monthOf[j] < M && exitOf[j] < start) {
      n[gid[j]]++;
      y[gid[j]] += ys[j];
    }
    const groups = [];
    for (let g = 0; g < gx.length; g++) if (n[g] > 0) groups.push({ x: gx[g], n: n[g], y: y[g] });
    const fit = V.fitLogisticMulti(groups);
    let N = 0;
    let Y = 0;
    for (let g = 0; g < gx.length; g++) {
      N += n[g];
      Y += y[g];
    }
    const br = N ? Y / N : Number.NaN;
    last = { month: M, a: fit.a, w: fit.w, base: br };
    fits.set(M, fit);
    for (const j of use) if (monthOf[j] === M) {
      pred[j] = V.predict(fit, xs[j]);
      base[j] = br;
    }
  }
  return { pred, base, last, fits };
}

function nwT(xs) {
  const n = xs.length;
  if (n < 3) return { mean: n ? Q.meanOf(xs) : null, t: null };
  const m = xs.reduce((a, x) => a + x, 0) / n;
  const se = Q.nwSe(xs, L.nwLags);
  return { mean: m, t: se ? m / se : null };
}

/** Monthly mean of (Brier ref - Brier arm) over rows `use` with both predicted. */
function monthly(obs, use, ys, arm, ref) {
  const by = new Map();
  for (const j of use) {
    if (!Number.isFinite(arm[j]) || !Number.isFinite(ref[j])) continue;
    const g = Q.brier(ref[j], ys[j]) - Q.brier(arm[j], ys[j]);
    const a = by.get(obs[j].month) ?? { s: 0, n: 0 };
    a.s += g;
    a.n++;
    by.set(obs[j].month, a);
  }
  return [...by.keys()].sort().map((m) => ({ month: m, v: by.get(m).s / by.get(m).n }));
}

/** AUC (Mann-Whitney, ties half) with optional per-row weights. */
function aucOf(rows, w) {
  const sorted = rows.slice().sort((a, b) => a.p - b.p);
  let negW = 0;
  let sum = 0;
  let pos = 0;
  let neg = 0;
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    let tp = 0;
    let tn = 0;
    while (j < sorted.length && sorted[j].p === sorted[i].p) {
      const wt = w ? w(sorted[j]) : 1;
      if (sorted[j].y) tp += wt;
      else tn += wt;
      j++;
    }
    sum += tp * (negW + tn / 2);
    negW += tn;
    pos += tp;
    neg += tn;
    i = j;
  }
  return pos > 0 && neg > 0 ? sum / (pos * neg) : null;
}

function bootAuc(rows, seed, draws) {
  const days = [...new Set(rows.map((r) => r.day))].sort();
  const rnd = Q.mulberry32(seed);
  const out = [];
  for (let b = 0; b < draws; b++) {
    const cnt = new Map();
    for (let k = 0; k < days.length; k++) {
      const d = days[Math.floor(rnd() * days.length)];
      cnt.set(d, (cnt.get(d) ?? 0) + 1);
    }
    const a = aucOf(rows, (r) => cnt.get(r.day) ?? 0);
    if (a != null) out.push(a);
  }
  out.sort((a, b) => a - b);
  const q = (p) => (out.length ? out[Math.min(out.length - 1, Math.max(0, Math.floor(p * out.length)))] : null);
  return { lo: q(0.025), hi: q(0.975) };
}

function halvesOf(series) {
  const h = Math.floor(series.length / 2);
  return [series.slice(0, h), series.slice(h)];
}

function shuffleWithinDate(obs, use, xs, seed) {
  const rnd = Q.mulberry32(seed);
  const out = xs.slice();
  const byDay = new Map();
  for (const j of use) byDay.set(obs[j].day, [...(byDay.get(obs[j].day) ?? []), j]);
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

/** The DIRECTION figures for one prediction vector (v3 or placebo) on the BIG rows. */
function direction(obs, big, ys, pred, base, v2dir, months, withBoot) {
  const rows = big.filter((j) => Number.isFinite(pred[j])).map((j) => ({ j, p: pred[j], y: ys[j], day: obs[j].day, month: obs[j].month }));
  const gB = monthly(obs, big, ys, pred, base);
  const gV = v2dir ? monthly(obs, big, ys, pred, v2dir) : [];
  const tB = nwT(gB.map((x) => x.v));
  const tV = nwT(gV.map((x) => x.v));
  const predMonths = gB.map((x) => x.month);
  const [e, l] = halvesOf(predMonths);
  const half = (ms) => {
    const set = new Set(ms);
    const rr = rows.filter((r) => set.has(r.month));
    return {
      from: ms[0] ?? null,
      to: ms[ms.length - 1] ?? null,
      months: ms.length,
      big: rr.length,
      auc: r3(aucOf(rr)),
      gainBase: r6(Q.meanOf(gB.filter((x) => set.has(x.month)).map((x) => x.v))),
      gainV2: r6(Q.meanOf(gV.filter((x) => set.has(x.month)).map((x) => x.v))),
    };
  };
  const auc = aucOf(rows);
  const boot = withBoot ? bootAuc(rows, T.V3_SEED, L.boot) : { lo: null, hi: null };
  return { rows, auc, boot, gB, gV, tB, tV, early: half(e), late: half(l), months: predMonths.length };
}

async function main() {
  const hash = guard();
  const reports = readdirSync(FINRA_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(FINRA_DIR + f, "utf8")));
  for (const r of reports) r.rows = Object.fromEntries(Object.entries(r.rows).map(([k, v]) => [norm(k), v]));
  const { byDay: sv, files } = loadSv();
  const cal = loadCalendar("2021-06-01");
  log(`FINRA reports ${reports.length}; short-volume files ${files}; calendar days ${cal.size}`);
  const { listed, stocks } = loadStocks();
  log(`stocks ${stocks.length} of ${listed}`);
  const { obs, formations } = buildObs(stocks, reports, sv, cal);
  // Memory (the machine is shared): the bars, files and calendar are not needed once the rows are built.
  stocks.length = 0;
  reports.length = 0;
  sv.clear();
  cal.clear();
  obs.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.sym < b.sym ? -1 : 1));
  const all = obs.map((_, j) => j);
  const big = all.filter((j) => obs[j].sign != null);
  log(`stock-dates ${obs.length} on ${formations} formations; BIG ${big.length}`);
  const months = [...new Set(obs.map((o) => o.month))].sort();
  let firstIdx = months.length;
  for (let mi = 0; mi < months.length; mi++) {
    const earlier = new Set(obs.filter((o) => o.month < months[mi] && o.exit < `${months[mi]}-01`).map((o) => o.month));
    if (earlier.size >= L.minTrainMonths) {
      firstIdx = mi;
      break;
    }
  }
  const signY = obs.map((o) => (o.sign == null ? 0 : o.sign));
  const upY = obs.map((o) => o.up);

  // (1) DIRECTION
  const x3 = obs.map((o) => o.x3);
  const x2 = obs.map((o) => o.x2);
  const w3 = walk(obs, big, x3, signY, months, firstIdx);
  const w2d = walk(obs, big, x2, signY, months, firstIdx);
  log("direction fitted");
  const D = direction(obs, big, signY, w3.pred, w3.base, w2d.pred, months, true);
  const D2 = { auc: aucOf(big.filter((j) => Number.isFinite(w2d.pred[j])).map((j) => ({ p: w2d.pred[j], y: signY[j] }))) };
  // v2's registered UP25_10 chance used as a direction score (v2's own walk-forward on UP25_10, all rows).
  const w2u = walk(obs, all, x2, upY, months, firstIdx);
  const aucV2Up = aucOf(big.filter((j) => Number.isFinite(w2u.pred[j])).map((j) => ({ p: w2u.pred[j], y: signY[j] })));
  log("v2 up fitted");
  const predBig = D.rows.map((r) => r.j);
  const mean = (f) => (predBig.length ? predBig.reduce((s, j) => s + f(j), 0) / predBig.length : null);
  const brier = { v3: mean((j) => Q.brier(w3.pred[j], signY[j])), base: mean((j) => Q.brier(w3.base[j], signY[j])), v2dir: mean((j) => Q.brier(w2d.pred[j], signY[j])) };
  const logLoss = { v3: mean((j) => Q.logLoss(w3.pred[j], signY[j])), base: mean((j) => Q.logLoss(w3.base[j], signY[j])), v2dir: mean((j) => Q.logLoss(w2d.pred[j], signY[j])) };
  const dirFails = [];
  if (!(D.boot.lo != null && D.boot.lo > 0.5)) dirFails.push(`AUC ${r3(D.auc)} (95% ${r3(D.boot.lo)} to ${r3(D.boot.hi)}) does not clear 0.5`);
  if (!(D.tB.mean > 0 && D.tB.t != null && D.tB.t >= L.passT)) dirFails.push(`Brier gain over the base rate ${r6(D.tB.mean)} (t ${r3(D.tB.t)}; needs above 0 with t >= 2)`);
  for (const [nm, h] of [["early", D.early], ["late", D.late]]) if (!(h.gainBase != null && h.gainBase > 0)) dirFails.push(`${nm} half: no Brier gain over the base rate (${h.gainBase})`);
  if (!(D.tV.mean > 0 && D.tV.t != null && D.tV.t >= L.passT)) dirFails.push(`Brier gain over v2's parts ${r6(D.tV.mean)} (t ${r3(D.tV.t)}; needs above 0 with t >= 2)`);
  const dirPass = dirFails.length === 0;

  // (2) UP CHANCE
  const xu = obs.map((o) => o.xu);
  const wu = walk(obs, all, xu, upY, months, firstIdx);
  log("up chance fitted");
  const gU2 = monthly(obs, all, upY, wu.pred, w2u.pred);
  const gUB = monthly(obs, all, upY, wu.pred, wu.base);
  const tU2 = nwT(gU2.map((x) => x.v));
  const tUB = nwT(gUB.map((x) => x.v));
  const [ue, ul] = halvesOf(gU2);
  const uEarly = Q.meanOf(ue.map((x) => x.v));
  const uLate = Q.meanOf(ul.map((x) => x.v));
  const upFails = [];
  if (!(tU2.mean > 0 && tU2.t != null && tU2.t >= L.passT)) upFails.push(`Brier gain over v2 ${r6(tU2.mean)} (t ${r3(tU2.t)}; needs above 0 with t >= 2)`);
  if (!(uEarly > 0 && uLate > 0)) upFails.push(`halves ${r6(uEarly)} / ${r6(uLate)} (both must be above 0)`);
  if (!(tUB.mean > 0)) upFails.push(`no gain over the base rate (${r6(tUB.mean)})`);
  const upPass = upFails.length === 0;

  // PLACEBO (DIRECTION (a)-(b))
  const px = shuffleWithinDate(obs, big, x3, T.V3_SEED);
  const pw = walk(obs, big, px, signY, months, firstIdx);
  const P = direction(obs, big, signY, pw.pred, pw.base, null, months, true);
  const placeboPasses = P.boot.lo != null && P.boot.lo > 0.5 && P.tB.mean > 0 && P.tB.t != null && P.tB.t >= L.passT && P.early.gainBase > 0 && P.late.gainBase > 0;
  log("placebo done");

  // The rebuilt likely group, split by v3's lean.
  const wr = walk(obs, all, obs.map((o) => o.xr), obs.map((o) => o.upNet), months, firstIdx);
  const likely = all.filter((j) => Number.isFinite(wr.pred[j]) && wr.pred[j] >= R.R_LINES.likelyX * wr.base[j]);
  // Apply each month's DIRECTION fit (the same fit as above) to every likely row of that month, BIG or not.
  const w3all = new Float64Array(obs.length).fill(Number.NaN);
  for (const j of likely) {
    const fit = w3.fits.get(obs[j].month);
    if (fit) w3all[j] = V.predict(fit, x3[j]);
  }
  const split = (f) => {
    const ids = likely.filter((j) => Number.isFinite(w3all[j]) && f(w3all[j]));
    return { n: ids.length, up: r6(ids.length ? ids.reduce((s, j) => s + obs[j].up, 0) / ids.length : null), down: r6(ids.length ? ids.reduce((s, j) => s + obs[j].down, 0) / ids.length : null) };
  };
  const likelyGroup = { leanUp: split((p) => p >= 0.5), leanDown: split((p) => p < 0.5) };

  // Calibration table of v3's P(SIGN), ten equal-count bins.
  const cal10 = [];
  {
    const rs = D.rows.slice().sort((a, b) => a.p - b.p);
    for (let b = 0; b < 10; b++) {
      const part = rs.slice(Math.floor((b * rs.length) / 10), Math.floor(((b + 1) * rs.length) / 10));
      cal10.push({ bin: b + 1, n: part.length, meanP: r6(Q.meanOf(part.map((r) => r.p))), rate: r6(Q.meanOf(part.map((r) => r.y))) });
    }
  }

  const bigPredicted = D.rows.length;
  const upShare = bigPredicted ? D.rows.filter((r) => r.y === 1).length / bigPredicted : null;
  let verdict;
  if (placeboPasses) verdict = "void";
  else if (bigPredicted < L.minBig || D.months < L.minMonths) verdict = "too few to tell";
  else verdict = dirPass && upPass ? "passed" : dirPass || upPass ? "passed in part" : "did not pass";
  const dirWhy = dirPass ? "Every DIRECTION line met." : dirFails.join("; ");
  const upWhy = upPass ? "Every UP CHANCE line met." : upFails.join("; ");
  const headline = `Squeeze-v3, walk-forward on ${obs.length.toLocaleString("en-US")} stock-dates (${months[firstIdx] ?? "–"} to ${months[months.length - 1] ?? "–"} predicted; ${bigPredicted.toLocaleString("en-US")} moved 25% either way): ${verdict.toUpperCase()}.`;
  const answer =
    `Which way, among stocks that moved 25% within 10 sessions: v3 AUC ${r3(D.auc)} (95% ${r3(D.boot.lo)} to ${r3(D.boot.hi)}; 0.5 is a coin), squeeze-v2's parts refitted ${r3(D2.auc)}, v2's own +25% chance ${r3(aucV2Up)}. ` +
    `${pc(upShare)} of the big moves were up. Direction ${dirPass ? "PASSED" : "DID NOT PASS"}; +25% chance against v2 ${upPass ? "PASSED" : "DID NOT PASS"} (Brier gain ${r6(tU2.mean)}, t ${r3(tU2.t)}).`;
  const out = {
    registerId: ID,
    status: "scored",
    generatedAt: new Date().toISOString(),
    entrySha256: hash,
    verdict,
    headline,
    answer,
    coverage: { stockDates: obs.length, distinct: new Set(obs.map((o) => o.sym)).size, formations, from: obs[0]?.day ?? null, to: obs[obs.length - 1]?.day ?? null, predictedFrom: months[firstIdx] ?? null, predictedTo: months[months.length - 1] ?? null, big: big.length, bigPredicted, upShare: r6(upShare) },
    direction: {
      pass: dirPass,
      auc: { v3: r3(D.auc), lo: r3(D.boot.lo), hi: r3(D.boot.hi), v2dir: r3(D2.auc), v2up: r3(aucV2Up) },
      brier: { v3: r6(brier.v3), base: r6(brier.base), v2dir: r6(brier.v2dir) },
      logLoss: { v3: r6(logLoss.v3), base: r6(logLoss.base), v2dir: r6(logLoss.v2dir) },
      gainBase: { mean: r6(D.tB.mean), t: r3(D.tB.t) },
      gainV2: { mean: r6(D.tV.mean), t: r3(D.tV.t) },
      early: D.early,
      late: D.late,
      calTable: cal10,
      why: dirWhy,
    },
    upChance: { pass: upPass, gainV2: { mean: r6(tU2.mean), t: r3(tU2.t) }, gainBase: { mean: r6(tUB.mean), t: r3(tUB.t) }, early: r6(uEarly), late: r6(uLate), why: upWhy },
    likelyGroup,
    placebo: { auc: r3(P.auc), aucLo: r3(P.boot.lo), gainBase: { mean: r6(P.tB.mean), t: r3(P.tB.t) }, early: P.early.gainBase, late: P.late.gainBase, passes: placeboPasses },
    fit: w3.last ? { month: w3.last.month, a: r6(w3.last.a), w: w3.last.w.map((x) => r6(x)), base: r6(w3.last.base) } : null,
    // The +25% chance's own last fit (the arm that passed). Run 1 saved only the DIRECTION fit above; the owed re-run
    // (u10explode plan item 21, 2026-12-13) adds this one. Same walk, inputs and months: nothing about the test changes.
    upFit: wu.last ? { month: wu.last.month, a: r6(wu.last.a), w: wu.last.w.map((x) => r6(x)), base: r6(wu.last.base) } : null,
    caveats: [
      "Today's listings only: companies that failed or were bought are missing, so falls are understated.",
      "Closes only: an intraday spike that closed lower does not count.",
      "One usable date per FINRA report (8 sessions after settlement); live, the score is read every session on the newest report.",
      "Not in the score (no history here): Reg SHO threshold lists, fails to deliver, options, halts, float, dilution filings, insider buying.",
      "Five years at most: one market cycle.",
    ],
  };
  const header =
    "// Generated by scripts/backtest-squeeze-v3.mjs. Do not edit by hand.\n" +
    `// Register entry ${ID}: which way a stock that moves 25% within 10 sessions goes (squeeze-v3), walk-forward.\n` +
    "// Descriptive statistics of past moves. A lean is shown as a forecast only if DIRECTION passed. Not advice.\n" +
    'import type { V3History } from "./squeeze-v3.ts";\n\n';
  writeFileSync(OUT, `${header}export const squeezeV3History: V3History = ${JSON.stringify(out, null, 1)};\n`);
  log(headline);
  log(answer);
  log("direction:", dirWhy);
  log("up chance:", upWhy);
  log("placebo", JSON.stringify(out.placebo));
  log("likely group", JSON.stringify(likelyGroup));
  log("fit", JSON.stringify(out.fit));
  log("upFit", JSON.stringify(out.upFit));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
