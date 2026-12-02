// Register id: 2026-12-02-levels-fill-odds
// Question: does a resting order placed a stated number of forecast swings below the last close (a buy) or above it
// (a sell) trade within the next five trading days about as often as stated (25, 50 and 75 in 100), per asset class,
// in both halves, and in calm, middling and wild weeks alike, on data never used for this question?
// Order of work, as registered: verify every sha256 pin; print shapes, exclusions and the power gate from counts only;
// run the synthetic controls (P3 a, b, c) and fix their labels; only then read the real fills and score them;
// then the stale-swing (P1) and fixed-swing (P2) placebos and everything under mustAlsoReport.
// Writes src/lib/levels-fill-results.ts. No network. Re-runnable: same inputs, same output (apart from generatedAt).
// Shared code: scripts/levels-lib.mjs (also used by scripts/backtest-levels-wait.mjs).
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import * as L from "./levels-lib.mjs";

const SCRIPT = "backtest-levels-fill.mjs";
const OUT = L.ROOT + "src/lib/levels-fill-results.ts";
const P3_RUNS = 100, P3_PILOTS = 20;

// ======================= worker: synthetic controls P3 for one class =======================
function bisect(f, lo, hi, target, increasing, log) {
  const evals = [];
  const g = (x) => { const v = f(x); evals.push([x, v]); return v; };
  let flo = g(lo), fhi = g(hi);
  let expand = 0;
  while ((increasing ? fhi < target : fhi > target) && expand < 6) { lo = hi; flo = fhi; hi *= 2; fhi = g(hi); expand++; }
  let mid = lo, fm = flo;
  for (let it = 0; it < 30; it++) {
    mid = (lo + hi) / 2; fm = g(mid);
    if (Math.abs(fm - target) <= 0.005) break;
    if (increasing ? fm < target : fm > target) lo = mid; else hi = mid;
  }
  log(`      bisection: ${evals.length} evaluations, value ${mid.toPrecision(5)} gives ${(100 * fm).toFixed(2)} in 100 (target ${Math.round(100 * target)} +/- 0.5)`);
  return { value: mid, achieved: fm, within: Math.abs(fm - target) <= 0.005, evals };
}
function runP3(ci) {
  const lines = [];
  const log = (s) => lines.push(s);
  const R = L.loadReal(() => {}, ci);
  const c = R.classes[ci];
  L.prepareClass(c);
  const T = L.synthTemplate(c);
  const FS = L.buildFrame(T.list, "five", true);
  const base = 20261203 + 90000 + 1000 * ci;
  const sig = L.LONG_RUN_SWING[ci];
  const t0 = Date.now();
  // (b) lambda from 20 pilot runs (seed offset +500), shocks scaled in the exam years only
  let pil = [];
  for (let rep = 0; rep < P3_PILOTS; rep++) { const H = L.synthHistory(T, base + 500 + rep); pil.push({ H, SW: L.synthSwing(T, H) }); }
  const shareLam = (lam) => {
    let tot = 0;
    for (const { H, SW } of pil) { const re = L.synthReach(T, FS, H, SW, lam); const sc = L.scoreClass(FS, re.lb, re.hs, re.s, re.rg, ci, { light: true }); tot += L.fillShare(FS, sc, re.lb, re.hs, 0, 2); }
    return tot / pil.length;
  };
  log(`    (b) too-wide alternative: finding lambda so the 50-level buy fills 57 in 100 on the pilots`);
  const lam = bisect(shareLam, 1, 2, 0.57, true, log);
  pil = null;
  // (c) one-sided drift from the same pilots, regenerated with the drift (exam years only)
  const shareDrift = (kappa) => {
    let tot = 0, totS = 0;
    for (let rep = 0; rep < P3_PILOTS; rep++) {
      const H = L.synthHistory(T, base + 500 + rep, { drift: kappa * sig });
      const SW = L.synthSwing(T, H);
      const re = L.synthReach(T, FS, H, SW, 1);
      const sc = L.scoreClass(FS, re.lb, re.hs, re.s, re.rg, ci, { light: true });
      tot += L.fillShare(FS, sc, re.lb, re.hs, 0, 2); totS += L.fillShare(FS, sc, re.lb, re.hs, 1, 2);
    }
    shareDrift.lastSell = totS / P3_PILOTS;
    return tot / P3_PILOTS;
  };
  log(`    (c) one-sided alternative: finding a daily drift so the 50-level buy fills 43 in 100 on the pilots`);
  const dr = bisect(shareDrift, 0, 0.25, 0.43, false, log);
  shareDrift(dr.value);
  const sellAtDrift = shareDrift.lastSell;
  log(`      at that drift (${(100 * dr.value * sig).toFixed(4)}% a day) the 50-level sell fills ${(100 * sellAtDrift).toFixed(2)} in 100 on the pilots`);
  // 100 runs under (a) calibrated truth, (b) and (c)
  const passes = { a: 0, b: 0, c: 0 };
  const failWhy = { a: { halves: 0, equivalence: 0, terciles: 0 }, b: { halves: 0, equivalence: 0, terciles: 0 }, c: { halves: 0, equivalence: 0, terciles: 0 } };
  const dev50 = { a: [], b: [], c: [] };
  const seAll = [];
  const note = (k, sc) => {
    if (sc.pass) passes[k]++;
    if (!sc.checks.halvesOk) failWhy[k].halves++;
    if (!sc.checks.equivOk) failWhy[k].equivalence++;
    if (!sc.checks.tercOk) failWhy[k].terciles++;
    const cell = sc.cells.find((x) => x.side === 0 && x.pi === 2);
    dev50[k].push(cell.pooled.st.mean);
    if (k === "a") seAll.push(cell.pooled.st.se);
  };
  for (let rep = 0; rep < P3_RUNS; rep++) {
    const H = L.synthHistory(T, base + rep);
    const SW = L.synthSwing(T, H);
    let re = L.synthReach(T, FS, H, SW, 1);
    note("a", L.scoreClass(FS, re.lb, re.hs, re.s, re.rg, ci));
    re = L.synthReach(T, FS, H, SW, lam.value);
    note("b", L.scoreClass(FS, re.lb, re.hs, re.s, re.rg, ci));
    const Hc = L.synthHistory(T, base + rep, { drift: dr.value * sig });
    const SWc = L.synthSwing(T, Hc);
    re = L.synthReach(T, FS, Hc, SWc, 1);
    note("c", L.scoreClass(FS, re.lb, re.hs, re.s, re.rg, ci));
  }
  const med = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : null; };
  let label = null;
  if (passes.a < 80) label = "underpowered";
  else if (passes.b > 20 || passes.c > 20) label = "band too loose";
  return {
    ci, cls: c.id, seconds: Math.round((Date.now() - t0) / 1000), lines,
    lambda: lam.value, lambdaAchieved: lam.achieved, lambdaWithinTolerance: lam.within,
    driftPerDay: dr.value * sig, driftAchievedBuy: dr.achieved, driftSellAtDrift: sellAtDrift, driftWithinTolerance: dr.within,
    passesA: passes.a, passesB: passes.b, passesC: passes.c, failWhy,
    medianDev50Buy: { a: med(dev50.a), b: med(dev50.b), c: med(dev50.c) }, medianSe50Buy: med(seAll),
    label,
  };
}
if (!isMainThread) {
  parentPort.postMessage(runP3(workerData.ci));
} else {
  await main();
}

// ======================= main =======================
async function main() {
  const t0 = Date.now();
  const log = (s = "") => console.log(s);
  const entry = L.readEntry(L.FILL_ID);
  log(`${L.FILL_ID} (registered ${entry.registered})`);
  log("Step 1. Re-verify every pinned file before reading any row.");
  const R = L.loadReal(log);
  const classes = R.classes;
  for (const c of R.caches) log(`  forecast cache ${c.file}: inputHashes equal the pins`);

  // ---------------- SHAPES (counts only) ----------------
  log("\nStep 2. Shapes, exclusions and the power gate (counts and dates only; no low, high or fill is read).");
  const prep = classes.map((c) => L.prepareClass(c));
  for (const c of classes) {
    const { F, sBase } = prep[c.index];
    log(`  ${c.label} [${c.id}] swing: ${c.swingModel}${c.swingLabel ? ` (label: ${c.swingLabel})` : ""}`);
    if (c.fxShares.length) for (const x of c.fxShares) log(`    ${x.series}: ${x.excluded} of ${x.examWindows} exam windows have a null or flat row (${(100 * x.share).toFixed(2)}%)${x.share > 0.1 ? " -> DROPPED" : ""}`);
    for (const d of c.dropped) log(`    DROPPED ${d.series}: ${d.reason}`);
    // scored-by-count: window ok, swing issued, eligible, year with a curve
    const curveOk = (Y) => (c.curveCounts[Y - F.y0]?.count ?? 0) >= 1000;
    c.shape = c.list.map((s, si) => {
      const o = { series: s.id, file: s.file, rows: s.n, firstRow: s.dates[0], lastRow: s.dates[s.n - 1], endDate: s.end, poolStart: s.poolStartDate, examStart: s.examStartDate,
        droppedRows: s.drop, badPrintRows: s.badRows, nullOrFlatRows: s.invRows, splits: s.events.splits, bigDividends: s.events.bigDividends, dividends: s.events.dividends,
        origins: 0, eventWindows: 0, badPrintWindows: 0, nullOrFlatWindows: 0, noSwing: 0, beforeExamStart: 0, noCurveYear: 0, scored: 0, firstScored: null, lastScored: null };
      for (let r = 0; r < F.N; r++) {
        if (F.si[r] !== si) continue;
        o.origins++;
        if (!(sBase[r] > 0)) { o.noSwing++; continue; }
        if (F.ev[r]) o.eventWindows++;
        if (F.bad[r]) o.badPrintWindows++;
        if (F.inv[r]) o.nullOrFlatWindows++;
        if (!F.windowOk[r]) continue;
        if (!F.elig[r]) { o.beforeExamStart++; continue; }
        if (!curveOk(F.year[r])) { o.noCurveYear++; continue; }
        o.scored++;
        const d = s.dates[F.t[r]];
        if (!o.firstScored) o.firstScored = d;
        o.lastScored = d;
      }
      return o;
    });
    const weekSet = new Set();
    for (let r = 0; r < F.N; r++) if (sBase[r] > 0 && F.windowOk[r] && F.elig[r] && curveOk(F.year[r])) weekSet.add(F.week[r]);
    const weeks = [...weekSet].sort((a, b) => a - b);
    c.nWeeks = weeks.length;
    c.splitWeekShape = weeks[Math.floor(weeks.length / 2)];
    c.powerGate = 2.45 * Math.sqrt(0.25 / Math.max(1, weeks.length)) <= 0.045;
    for (const o of c.shape) log(`    ${o.series.padEnd(9)} rows ${o.firstRow}..${o.lastRow} (end ${o.endDate}); pool from ${o.poolStart}; scored ${o.firstScored ?? "-"}..${o.lastScored ?? "-"} (${o.scored} origins); excluded windows: events ${o.eventWindows}, bad prints ${o.badPrintWindows}, null/flat ${o.nullOrFlatWindows}; no swing ${o.noSwing}; before exam start ${o.beforeExamStart}; no curve that year ${o.noCurveYear}`);
    log(`    first year with a curve ${c.firstScoredYear}; weeks with a scored origin ${c.nWeeks}; split week (first week of half two) ${weeks.length ? L.mondayOfWeek(c.splitWeekShape) : "-"}; power gate (N >= 742) ${c.powerGate ? "HOLDS" : "FAILS -> too few to tell"}`);
  }

  // ---------------- P3 synthetic controls ----------------
  log(`\nStep 3. Synthetic controls P3 (${P3_RUNS} runs per class under (a), (b) and (c); ${P3_PILOTS} pilots set lambda and the drift). Runs one worker per class.`);
  const self = fileURLToPath(import.meta.url);
  const p3 = await Promise.all(classes.map((c) => new Promise((res, rej) => {
    const w = new Worker(self, { workerData: { ci: c.index } });
    w.once("message", res); w.once("error", rej);
  })));
  for (const r of p3) {
    log(`  ${r.cls} (${r.seconds}s)`);
    for (const l of r.lines) log(l);
    log(`    pass (ii)-(iv): (a) calibrated ${r.passesA}/100, (b) too wide ${r.passesB}/100, (c) one-sided ${r.passesC}/100 -> ${r.label ? `pre-labelled '${r.label}'` : "no label"}`);
    log(`    failures in (a): halves ${r.failWhy.a.halves}, equivalence ${r.failWhy.a.equivalence}, terciles ${r.failWhy.a.terciles}; median 50-level buy deviation a ${(100 * r.medianDev50Buy.a).toFixed(2)}, b ${(100 * r.medianDev50Buy.b).toFixed(2)}, c ${(100 * r.medianDev50Buy.c).toFixed(2)} points; median SE (a) ${(100 * r.medianSe50Buy).toFixed(2)} points`);
    classes[r.ci].p3 = r;
  }

  // ---------------- EXAM ----------------
  log("\nStep 4. The exam: real fills, scored per class.");
  const pts = (x) => (x == null || !Number.isFinite(x) ? null : 100 * x);
  const stRow = (st) => ({ deviation: pts(st.mean), seNW6: pts(st.nw6), seNW52: pts(st.nw52), seBoot: pts(st.boot), se: pts(st.se), t: st.t, weeks: st.weeks });
  const seedOf = (ci, side, pi) => 20261203 + 70000 + 100 * ci + 10 * side + (pi === 1 ? 0 : pi === 2 ? 1 : pi === 3 ? 2 : pi === 0 ? 3 : 4);
  const sc = [], scStale = [], scFix = [];
  for (const c of classes) {
    const { F, sBase, regRec } = prep[c.index];
    L.attachReach(F);
    sc[c.index] = L.scoreClass(F, F.lb, F.hs, sBase, regRec, c.index, { full: true });
    if (sc[c.index].splitWeek !== c.splitWeekShape) throw new Error(`STOP: split week moved between the shape step and the exam for ${c.id}.`);
  }
  // P1 stale swing (756 rows earlier), P2 fixed swing (expanding mean r^2)
  for (const c of classes) {
    const { F, regRec } = prep[c.index];
    scStale[c.index] = L.scoreClass(F, F.lb, F.hs, L.swingOf(F, L.vStale), regRec, c.index);
    scFix[c.index] = L.scoreClass(F, F.lb, F.hs, L.swingOf(F, L.vExpanding), regRec, c.index);
  }
  const p1Sides = [0, 1].map((side) => {
    const cells = L.DECIDING.map((pi) => ({ side, pi, p: L.PROBS[pi], terciles: L.poolAcrossClasses(classes.map((c) => scStale[c.index].cells), side, pi) }));
    return L.tercilePass(cells, (cc) => 20261203 + 70000 + 10 * cc.side + (cc.pi - 1));
  });
  const VOID = p1Sides[0].ok && p1Sides[1].ok;
  log(`  P1 stale swing, check (iv) pooled over all seven classes: buy ${p1Sides[0].ok ? "PASSES" : "fails"}, sell ${p1Sides[1].ok ? "PASSES" : "fails"} -> ${VOID ? "VOID: this check cannot tell a stale swing from a fresh one" : "not void (the stale swing fails on at least one side, as it must)"}`);

  const resultsClasses = [];
  for (const c of classes) {
    const ci = c.index;
    const { F, sBase, regRec } = prep[ci];
    const S = sc[ci];
    const N = F.N;
    const curveOf = (r) => S.curves[F.year[r] - F.y0];
    // ---- verdict ----
    const examHolds = S.pass;
    let verdict;
    if (VOID) verdict = "decided nothing";
    else if (!S.powerGate) verdict = "too few to tell";
    else if (c.p3.label) verdict = "too few to tell";
    else verdict = examHolds ? "odds hold" : "odds do not hold";
    // ---- deciding cells ----
    const cells = [];
    for (const cell of S.cells) {
      const halves = [["first", cell.halves[0]], ["second", cell.halves[1]], ["pooled", cell.pooled]];
      for (const [name, h] of halves) {
        cells.push({ side: L.SIDES[cell.side], p: cell.p, half: name, origins: h.origins, stated: cell.p * h.origins, observed: h.fills, rate: h.origins ? h.fills / h.origins : null,
          ...stRow(h.st), smallestMissFlagged: pts(2.87 * h.st.se), deciding: L.DECIDING.includes(cell.pi) });
      }
    }
    const terciles = [];
    for (const cell of S.cells.filter((x) => L.DECIDING.includes(x.pi))) cell.terciles.forEach((t, g) => {
      const lim = cell.pi === 2 ? 0.08 : 0.1;
      terciles.push({ side: L.SIDES[cell.side], p: cell.p, tercile: L.TERCILES[g], origins: t.origins, rate: cell.p + t.st.mean, ...stRow(t.st),
        holds: t.st.weeks >= 2 && Math.abs(t.st.mean) <= lim && (t.st.t === null || Math.abs(t.st.t) <= 2.87) });
    });
    const equivalence = S.cells.filter((x) => L.DECIDING.includes(x.pi)).map((x) => ({ side: L.SIDES[x.side], p: x.p, low: pts(x.pooled.st.mean - 2.45 * x.pooled.st.se), high: pts(x.pooled.st.mean + 2.45 * x.pooled.st.se), inside: Math.abs(x.pooled.st.mean) + 2.45 * x.pooled.st.se <= 0.07 }));
    // ---- helpers for subsets ----
    const fillB = (r, pi, thr = S.thrB[pi * N + r], arr = F.lb) => (arr[r] < thr ? 1 : 0);
    const fillS = (r, pi, thr = S.thrS[pi * N + r]) => (F.hs[r] > thr ? 1 : 0);
    const subset = (sel, extra = {}) => {
      const rows = [];
      for (let side = 0; side < 2; side++) for (const pi of L.DECIDING) {
        const p = L.PROBS[pi];
        const st = L.cellOf(F, (r) => S.scored[r] && sel(r), (r) => (side === 0 ? fillB(r, pi) : fillS(r, pi)) - p, seedOf(ci, side, pi));
        rows.push({ side: L.SIDES[side], p, origins: st.origins, rate: st.origins ? p + st.simpleMean : null, ...stRow(st), ...extra });
      }
      return rows;
    };
    // ---- per series by half ----
    const perSeries = c.list.map((s, si) => {
      const row = { series: s.id, halves: [] };
      for (const [hn, inHalf] of [["first", (r) => F.week[r] < S.splitWeek], ["second", (r) => F.week[r] >= S.splitWeek], ["pooled", () => true]]) {
        let n = 0;
        const fb = [0, 0, 0, 0, 0], fs = [0, 0, 0, 0, 0];
        for (let r = 0; r < N; r++) {
          if (!S.scored[r] || F.si[r] !== si || !inHalf(r)) continue;
          n++;
          for (let pi = 0; pi < 5; pi++) { fb[pi] += fillB(r, pi); fs[pi] += fillS(r, pi); }
        }
        row.halves.push({ half: hn, origins: n, buy: fb.map((f) => (n ? f / n : null)), sell: fs.map((f) => (n ? f / n : null)) });
      }
      const pooled = row.halves[2];
      const d50 = [pooled.buy[2], pooled.sell[2]].map((x) => (x == null ? null : 100 * (x - 0.5)));
      row.deviation50 = { buy: d50[0], sell: d50[1] };
      row.displayGuardHolds = d50.every((d) => d != null && Math.abs(d) <= 10);
      return row;
    });
    // ---- variants ----
    const isLastOfWeek = (r) => { const s = F.list[F.si[r]], t = F.t[r]; return L.weekOf(s.day[t + 1]) !== F.week[r]; };
    const variants = {};
    variants.fridayOnly = subset(isLastOfWeek);
    variants.touch = []; variants.conservative = []; variants.noFinra5330 = [];
    const through = c.kind === "fx" ? 0.0002 : 0.0005;
    for (let side = 0; side < 2; side++) for (const pi of L.DECIDING) {
      const p = L.PROBS[pi], seed = seedOf(ci, side, pi);
      const touch = L.cellOf(F, (r) => S.scored[r], (r) => (side === 0 ? (F.lb[r] <= S.thrB[pi * N + r] ? 1 : 0) : (F.hs[r] >= S.thrS[pi * N + r] ? 1 : 0)) - p, seed);
      const cons = L.cellOf(F, (r) => S.scored[r], (r) => (side === 0 ? (F.lb[r] < S.thrB[pi * N + r] + Math.log(1 - through) ? 1 : 0) : (F.hs[r] > S.thrS[pi * N + r] + Math.log(1 + through) ? 1 : 0)) - p, seed);
      variants.touch.push({ side: L.SIDES[side], p, origins: touch.origins, rate: p + touch.simpleMean, ...stRow(touch) });
      variants.conservative.push({ side: L.SIDES[side], p, origins: cons.origins, rate: p + cons.simpleMean, ...stRow(cons) });
      if (side === 0) {
        const nf = L.cellOf(F, (r) => S.scored[r], (r) => (F.lbN[r] < S.thrB[pi * N + r] ? 1 : 0) - p, seed);
        variants.noFinra5330.push({ side: "buy", p, origins: nf.origins, rate: p + nf.simpleMean, ...stRow(nf) });
      }
    }
    // all windows: event windows included, same curve
    variants.allWindows = [];
    {
      const sel = (r) => F.allOk[r] && sBase[r] > 0 && F.elig[r] && curveOf(r)?.x;
      for (let side = 0; side < 2; side++) for (const pi of L.DECIDING) {
        const p = L.PROBS[pi];
        const st = L.cellOf(F, sel, (r) => { const cv = curveOf(r); return (side === 0 ? (F.lb[r] < Math.min(cv.x[pi], 0) * sBase[r] ? 1 : 0) : (F.hs[r] > Math.max(cv.y[pi], 0) * sBase[r] ? 1 : 0)) - p; }, seedOf(ci, side, pi));
        variants.allWindows.push({ side: L.SIDES[side], p, origins: st.origins, rate: p + st.simpleMean, ...stRow(st) });
      }
    }
    // calendar week: origin = last row of its ISO week, window = the next ISO week's sessions, same curve
    variants.calendarWeek = [];
    {
      const FC = L.buildFrame(c.list, "calweek");
      L.attachReach(FC);
      const sC = L.swingOf(FC, L.vBase);
      const cvC = (r) => S.curves[FC.year[r] - F.y0];
      const sel = (r) => FC.windowOk[r] && sC[r] > 0 && FC.elig[r] && cvC(r)?.x;
      for (let side = 0; side < 2; side++) for (const pi of L.DECIDING) {
        const p = L.PROBS[pi];
        const st = L.cellOf(FC, sel, (r) => { const cv = cvC(r); return (side === 0 ? (FC.lb[r] < Math.min(cv.x[pi], 0) * sC[r] ? 1 : 0) : (FC.hs[r] > Math.max(cv.y[pi], 0) * sC[r] ? 1 : 0)) - p; }, seedOf(ci, side, pi));
        variants.calendarWeek.push({ side: L.SIDES[side], p, origins: st.origins, rate: p + st.simpleMean, ...stRow(st) });
      }
    }
    // ---- gap fills at the open (buys) ----
    const gapFills = L.DECIDING.map((pi) => {
      let fills = 0, atOpen = 0, gain = 0;
      for (let r = 0; r < N; r++) {
        if (!S.scored[r] || !fillB(r, pi)) continue;
        const s = F.list[F.si[r]], t = F.t[r];
        const B = s.close[t] * Math.exp(S.thrB[pi * N + r]);
        const path = L.buyPath(s, t, 5, B, { staleGuard: false });
        if (!path) continue;
        fills++;
        if (path.atOpen) { atOpen++; gain += (path.level - path.price) / path.level; }
      }
      return { p: L.PROBS[pi], buyFills: fills, filledAtOpen: atOpen, shareAtOpen: fills ? atOpen / fills : null, meanGainOverLevelPct: atOpen ? (100 * gain) / atOpen : null };
    });
    // ---- crises and news weeks ----
    const inRange = (a, b) => { const da = L.dayNum(a), db = L.dayNum(b); return (r) => F.day[r] >= da && F.day[r] <= db; };
    const crises = [
      { window: "2008-09 to 2009-03", rows: subset(inRange("2008-09-01", "2009-03-31")) },
      { window: "2020-02 to 2020-04", rows: subset(inRange("2020-02-01", "2020-04-30")) },
    ];
    const news = new Uint8Array(N);
    for (let r = 0; r < N; r++) {
      const s = F.list[F.si[r]], t = F.t[r], d = Math.sqrt(s.v[t]);
      for (let j = 1; j <= 5; j++) if (Math.abs(s.ret[t + j]) > 4 * d) { news[r] = 1; break; }
    }
    const newsWeeks = { label: "chosen by the outcome; descriptive only", withBigMove: subset((r) => news[r] === 1), others: subset((r) => news[r] === 0) };
    // ---- curves, no-level reasons, clipped ----
    const curves = S.curves.filter((x) => x.x).map((x) => [x.Y, x.count, ...x.x, ...x.y]);
    // ---- placebos ----
    const ps = scStale[ci], pf = scFix[ci];
    const brief = (X) => ({ pass: X.pass, checks: X.checks, weeks: X.nWeeks, origins: X.nScored,
      cells: X.cells.map((x) => ({ side: L.SIDES[x.side], p: x.p, rate: x.p + x.pooled.st.mean, deviation: pts(x.pooled.st.mean), se: pts(x.pooled.st.se), t: x.pooled.st.t,
        terciles: x.terciles.map((t) => pts(t.st.mean)) })) });
    const staleTercPass = ps.checks.tercOk;
    const p2Holds = pf.pass;
    // ---- Brier: class curve vs P2 ----
    const brier = (X, sArr) => {
      const out = {};
      for (let side = 0; side < 2; side++) {
        let sum = 0, n = 0;
        for (let r = 0; r < N; r++) {
          if (!X.scored[r]) continue;
          for (const pi of L.DECIDING) { const p = L.PROBS[pi]; const f = side === 0 ? (F.lb[r] < X.thrB[pi * N + r] ? 1 : 0) : (F.hs[r] > X.thrS[pi * N + r] ? 1 : 0); sum += (f - p) ** 2; n++; }
        }
        out[L.SIDES[side]] = n ? sum / n : null;
      }
      return out;
    };
    // ---- sub-blocks ----
    const subBlocks = [];
    if (c.id === "single-stocks") {
      const DD = c.list.findIndex((s) => s.id === "DD"), HPQ = c.list.findIndex((s) => s.id === "HPQ");
      const d0 = L.dayNum("2017-09-01"), h0 = L.dayNum("2016-11-26");
      subBlocks.push({ block: "never read by any script (DD 2017-09 to 2026-10, HPQ 2016-11 to 2026-10)", rows: subset((r) => (F.si[r] === DD && F.day[r] >= d0) || (F.si[r] === HPQ && F.day[r] >= h0)) });
    }
    const shortSet = new Set([...L.LATER_STOCKS, "VNQ", "EFA", "EEM", "IEF", "DBC"]);
    if (c.list.some((s) => shortSet.has(s.id))) {
      const y23 = L.dayNum("2023-01-01");
      subBlocks.push({ block: `clean but short (2023-01 to 2026-10: ${c.list.filter((s) => shortSet.has(s.id)).map((s) => s.id).join(" ")})`, rows: subset((r) => shortSet.has(F.list[F.si[r]].id) && F.day[r] >= y23) });
    }
    // ---- REFERENCE: the unregistered entry.ts 'range' levels on the same origins ----
    const er = L.readEntryResults();
    let reference = null;
    if (er) {
      const k = er.classes.find((x) => x.kind === (c.kind === "fx" ? "fx" : "equity"));
      const rows = [];
      for (let side = 0; side < 2; side++) for (const odds of [0.25, 0.5, 0.75]) {
        const st = L.cellOf(F, (r) => S.scored[r] && L.entryRangeVol(F.list[F.si[r]], F.t[r]) > 0, (r) => {
          const s = F.list[F.si[r]], t = F.t[r];
          const vol = L.entryRangeVol(s, t), spread = vol * Math.sqrt(5);
          if (side === 0) { const dip = Math.min(0, k.grid[Math.round(odds * (k.grid.length - 1))]); return (F.lb[r] < dip * spread ? 1 : 0) - odds; }
          const rise = Math.max(0, k.riseGrid[Math.round((1 - odds) * (k.riseGrid.length - 1))]);
          return (F.hs[r] > rise * spread ? 1 : 0) - odds;
        }, seedOf(ci, side, odds === 0.25 ? 1 : odds === 0.5 ? 2 : 3));
        rows.push({ side: L.SIDES[side], p: odds, origins: st.origins, rate: odds + st.simpleMean, ...stRow(st) });
      }
      reference = { label: `REFERENCE, not deciding: the unregistered entry.ts 'range' levels (${k.kind} grid from entry-results.ts generated ${er.generatedAt}) on the same origins, with this test's fill rule`, rows };
    }
    // ---- swing range for the single-stock guard ----
    let swingRange = null;
    {
      const sw = [];
      for (let r = 0; r < N; r++) if (S.scored[r]) sw.push(sBase[r]);
      sw.sort((a, b) => a - b);
      swingRange = { weeklySwingP01Pct: 100 * L.quantile7(sw, 0.01), weeklySwingP50Pct: 100 * L.quantile7(sw, 0.5), weeklySwingP99Pct: 100 * L.quantile7(sw, 0.99) };
    }
    const scoredSeries = c.shape.filter((x) => x.scored > 0).map((x) => x.series);
    const firstScored = c.shape.map((x) => x.firstScored).filter(Boolean).sort()[0] ?? null;
    const lastScored = c.shape.map((x) => x.lastScored).filter(Boolean).sort().slice(-1)[0] ?? null;
    const pooled50 = (side) => { const x = S.cells.find((y) => y.side === side && y.pi === 2); return { rate: 0.5 + x.pooled.st.mean, terc: x.terciles.map((t) => 0.5 + t.st.mean) }; };
    const out = {
      id: c.id, label: c.label, series: c.list.map((s) => s.id), dropped: c.dropped, swingModel: c.swingModel, swingLabel: c.swingLabel,
      verdict, examAlone: examHolds ? "odds hold" : "odds do not hold",
      checks: { powerGate: S.powerGate, weeks: S.nWeeks, halvesOk: S.checks.halvesOk, equivalenceOk: S.checks.equivOk, tercilesOk: S.checks.tercOk, p3Label: c.p3.label },
      splitWeek: L.mondayOfWeek(S.splitWeek), firstScored, lastScored, fromYear: firstScored ? Number(firstScored.slice(0, 4)) : null, toYear: lastScored ? Number(lastScored.slice(0, 4)) : null,
      scoredOrigins: S.nScored, clippedLevels: { buy: S.clippedB, sell: S.clippedS }, originsWithNoCurveYear: S.noCurve,
      cells, equivalence, terciles, perSeries, variants, gapFills, crises, newsWeeks, curves, shape: c.shape, fxExclusion: c.fxShares,
      placebo: { staleSwing: { ...brief(ps), tercilesPass: staleTercPass }, fixedSwing: { ...brief(pf), holds: p2Holds } },
      brier: { classCurve: brier(S), fixedSwing: brier(pf) },
      subBlocks, reference, swingRange,
      p3: { lambda: c.p3.lambda, lambdaAchieved: c.p3.lambdaAchieved, driftPerDay: c.p3.driftPerDay, driftAchievedBuy: c.p3.driftAchievedBuy, driftSellAtDrift: c.p3.driftSellAtDrift,
        passesA: c.p3.passesA, passesB: c.p3.passesB, passesC: c.p3.passesC, failuresA: c.p3.failWhy.a, label: c.p3.label, medianSe50BuyPts: pts(c.p3.medianSe50Buy) },
      scaledWordingAllowed: !(p2Holds || staleTercPass),
      scoredSeries,
      buy50: pooled50(0), sell50: pooled50(1),
    };
    resultsClasses.push(out);
    const d = (side, pi) => { const x = S.cells.find((y) => y.side === side && y.pi === pi); return `${(100 * (x.p + x.pooled.st.mean)).toFixed(1)} (${x.halves.map((h) => (100 * (x.p + h.st.mean)).toFixed(1)).join("/")}; SE ${(100 * x.pooled.st.se).toFixed(2)})`; };
    log(`  ${c.label}: ${verdict.toUpperCase()}${verdict !== out.examAlone ? ` (the exam alone: ${out.examAlone})` : ""}; checks: power ${S.powerGate}, halves ${S.checks.halvesOk}, equivalence ${S.checks.equivOk}, terciles ${S.checks.tercOk}`);
    log(`    buy fills in 100 at 25/50/75: ${d(0, 1)}, ${d(0, 2)}, ${d(0, 3)}`);
    log(`    sell fills in 100 at 25/50/75: ${d(1, 1)}, ${d(1, 2)}, ${d(1, 3)}`);
    log(`    50-level by calm/middling/wild: buy ${out.buy50.terc.map((x) => (100 * x).toFixed(1)).join("/")}, sell ${out.sell50.terc.map((x) => (100 * x).toFixed(1)).join("/")}`);
    log(`    stale swing (P1): (iv) ${staleTercPass ? "passes" : "fails"}; fixed swing (P2): ${p2Holds ? "holds" : "does not hold"}; scaled-to-this-week wording ${out.scaledWordingAllowed ? "allowed" : "not allowed"}`);
  }

  // ---------------- headline, pass, site ----------------
  const notTooFew = resultsClasses.filter((x) => x.verdict !== "too few to tell" && x.verdict !== "decided nothing");
  const headline = !VOID && notTooFew.length > 0 && notTooFew.every((x) => x.verdict === "odds hold");
  const pass = headline;
  const holding = resultsClasses.filter((x) => x.verdict === "odds hold").map((x) => x.id);
  log(`\nHeadline 'odds hold across asset classes': ${headline ? "YES" : "NO"} (classes holding: ${holding.join(", ") || "none"}). Note: us-index-long and us-stock-funds cover the same market from 1997 to 2016.`);

  const cardVerdict = (v) => (v === "odds hold" ? "holds as stated" : v === "odds do not hold" ? "does not hold" : v);
  const r0 = (x) => (x == null ? null : Math.round(x));
  const site = {
    status: "run",
    registerId: L.FILL_ID,
    pass,
    void: VOID,
    note: "Odds are shown only for classes whose verdict is 'holds as stated'. traded = the share of scored origins whose level traded, pooled over both halves.",
    rows: resultsClasses.flatMap((x) => [0, 1].flatMap((side) => L.DECIDING.map((pi) => {
      const cell = x.cells.find((y) => y.side === L.SIDES[side] && y.p === L.PROBS[pi] && y.half === "pooled");
      return { kind: x.id, label: x.label, side: L.SIDES[side], odds: L.PROBS[pi], verdict: cardVerdict(x.verdict), traded: cell.rate, n: cell.origins, weeks: cell.weeks, fromYear: x.fromYear, toYear: x.toYear, symbolsScored: x.scoredSeries };
    }))),
    curves: resultsClasses.map((x) => {
      const last = x.curves[x.curves.length - 1];
      return { kind: x.id, year: last ? last[0] : null, values: last ? last[1] : null, fittedOn: "windows ending on or before 31 December of the year before, and on or before each series' end date",
        buy: last ? L.PROBS.map((p, k) => ({ odds: p, swings: last[2 + k] })) : [], sell: last ? L.PROBS.map((p, k) => ({ odds: p, swings: last[7 + k] })) : [],
        swingModel: x.swingModel, scaledWordingAllowed: x.scaledWordingAllowed };
    }),
    seriesGuard: resultsClasses.flatMap((x) => x.perSeries.map((s) => ({ kind: x.id, series: s.series, showOdds: x.verdict === "odds hold" && s.displayGuardHolds, deviation50Buy: s.deviation50.buy, deviation50Sell: s.deviation50.sell }))),
    singleStockGuard: { rule: "Odds only for US common stocks in the universe's top 200 by market cap whose weekly swing today lies between the 1st and 99th percentiles of the swings tested; otherwise 'odds untested for this stock'.",
      ...resultsClasses[0].swingRange },
    sentences: resultsClasses.map((x) => {
      const fn = x.verdict === "odds hold"
        ? `Tested on ${x.scoredSeries.join(", ")} (${x.fromYear}-${x.toYear}), on data never used to build it. Odds, not a forecast of direction. Assumes your broker lowers the order by any dividend on its ex-date. Weeks with a split or spin-off are not covered.${x.id === "single-stocks" ? " Tested on large US companies (2004 Dow members), 2005-2026." : ""}`
        : x.verdict === "odds do not hold"
          ? `We tested whether odds like these hold for ${x.label.toLowerCase()} on past data and they did not: levels said to fill 50 in 100 times filled ${r0(100 * x.buy50.rate)} in 100 (calm ${r0(100 * x.buy50.terc[0])}, middling ${r0(100 * x.buy50.terc[1])}, wild ${r0(100 * x.buy50.terc[2])}).`
          : x.verdict === "too few to tell" ? "Not enough clean history to test odds." : "The test's own check of its method failed, so nothing was decided.";
      const sellFail = x.verdict === "odds do not hold" ? `Sell levels said to fill 50 in 100 times filled ${r0(100 * x.sell50.rate)} in 100 (calm ${r0(100 * x.sell50.terc[0])}, middling ${r0(100 * x.sell50.terc[1])}, wild ${r0(100 * x.sell50.terc[2])}).` : null;
      return { kind: x.id, verdict: cardVerdict(x.verdict), line: fn, sellLine: sellFail };
    }),
    untested: "Crypto, futures and other currency pairs: distances only, 'odds untested for this market'.",
    retired: "The unregistered 'scored odds' (entry-results.ts) are retired in every class whatever the outcome.",
  };

  const data = {
    generatedAt: new Date().toISOString(),
    registerId: L.FILL_ID,
    registered: entry.registered,
    inputHashes: R.hashes,
    manifestCrossCheck: R.cross,
    forecastCaches: R.caches,
    pass,
    headline,
    headlineNote: "us-index-long (^GSPC 1983-2016) and us-stock-funds (SPY 1997-2016) cover the same market, so they are not independent classes.",
    void: VOID,
    passRule: "Per class: (i) power gate N_weeks >= 742; (ii) both halves, both sides, p = 0.25/0.50/0.75: |deviation/SE| <= 2.87; (iii) pooled deviation +/- 2.45 SE inside +/- 7 points; (iv) calm/middling/wild: |deviation| <= 8 (p = 0.50) or 10 points, |t| <= 2.87. SE = max(Newey-West lag 6, lag 52, 52-week block bootstrap). P3 labels 'underpowered' / 'band too loose' and a failed (i) read 'too few to tell'; P1 stale swing passing (iv) pooled on both sides voids every class.",
    units: "Rates are shares (0-1); deviations, SEs and smallest misses are points out of 100. perSeries buy/sell arrays follow probs. curves rows are [year, values, x10, x25, x50, x75, x90, y10, y25, y50, y75, y90] in forecast swings (x for buys, y for sells).",
    probs: L.PROBS,
    placebo: {
      p1StaleSwing: { void: VOID, buy: p1Sides[0], sell: p1Sides[1], rule: "Every swing replaced by the same model's issued swing 756 rows earlier, curve refitted; check (iv) pooled over all seven classes (each class counts once per week) must fail on at least one side." },
      p2FixedSwing: resultsClasses.map((x) => ({ kind: x.id, holds: x.placebo.fixedSwing.holds })),
      p3Synthetic: resultsClasses.map((x) => ({ kind: x.id, ...x.p3 })),
    },
    classes: resultsClasses.map((x) => { const { buy50, sell50, ...rest } = x; return rest; }),
    labels: {
      touchedBy: "backtest-volume.mjs (2026-11-30) read close, high, low and volume of AIG C GE IBM INTC MMM MO PFE T RTX VZ for 2016-11-30 to 2026-11-27 (a different question); backtest-trend.mjs read full-history closes of the 15 earlier-span Dow names, SPY, TLT, GLD and the FX majors; deep-break and cut-winners read the nine funds' closes; swing-size-forecast and range-calibration scored close-to-close swings and ranges on the funds and currencies. Labels, not exclusions. The two stock range tests (2026-12-02-stock-weekly-ranges, 2026-12-02-stock-fund-range-repair) pin the same stock files.",
      composition: "After 2016-11-25 us-stock-funds is VNQ alone, bond-funds IEF alone, commodity-funds DBC alone and single-stocks 13 names.",
      survivorship: "Single stocks are the 30 Dow members of 2004-04-08 with General Motors, old Alcoa and DuPont before 2017-09-01 missing; the sign of that bias on standardised fill odds is unknown; a pass speaks only for large US companies.",
    },
    statements: [
      "Odds are for a resting order that a broker lowers by the dividend on its ex-date (FINRA Rule 5330).",
      "Daily bars cannot see queue position, so an exact touch is not counted as a fill.",
      "Single stocks are 2004 Dow members with General Motors, old Alcoa and pre-2017 DuPont missing.",
      "A level is not a forecast of direction.",
      "Weeks with a split, spin-off or a dividend above 10% of the price are left out of the deciding figures; the 'all windows' variant puts them back, because the site cannot know next week's events.",
      "FX and ^GSPC opens are not used anywhere (unreliable or stale), so their fills are always at the level.",
    ],
    site,
  };
  const rounded = L.roundTree(data, 4);
  if (JSON.stringify(rounded).length > 290000) throw new Error("STOP: the results would exceed 300 KB.");
  const bytes = L.writeTs(OUT, SCRIPT, "LevelsFill", "levelsFill", rounded, `Results of register entry ${L.FILL_ID}. Rates are shares; deviations and standard errors are points out of 100. site holds exactly what the market card reads.`);
  log(`\nWrote ${OUT} (${(bytes / 1024).toFixed(1)} KB) in ${Math.round((Date.now() - t0) / 1000)}s.`);
}
