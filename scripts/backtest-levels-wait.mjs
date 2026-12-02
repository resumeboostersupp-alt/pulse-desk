// Register id: 2026-12-02-levels-wait-or-now
// Question: for someone who has already decided to buy (or sell), does resting an order at the 25, 50 or 75-in-100
// level of 2026-12-02-levels-fill-odds, and buying (selling) at the fifth session's close if it never trades, leave them
// better or worse off than buying (selling) at the next open, after stated costs, judged in total-return terms at the
// fifth session's close? Decided per asset class and side, in both halves.
// Order of work, as registered: verify every sha256 pin; print shapes, dropped decisions and the smallest effect each
// half can detect (from the synthetic run) before any G is read; run the driftless synthetic control (P1, 200 runs per
// class) that can void a class; then the exam on real data, the shifted-levels (P2) and drift-benchmark (P3) figures,
// and everything under mustAlsoReport.
// Levels, curves, rows, exclusions and halves are built by scripts/levels-lib.mjs exactly as for levels-fill-odds.
// Writes src/lib/levels-wait-results.ts. No network. Re-runnable.
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import * as L from "./levels-lib.mjs";

const SCRIPT = "backtest-levels-wait.mjs";
const OUT = L.ROOT + "src/lib/levels-wait-results.ts";
const FILL_OUT = L.ROOT + "src/lib/levels-fill-results.ts";
const P1_RUNS = 200;
const WAIT_CLASSES = [0, 1, 2, 3, 4, 5]; // us-index-long (^GSPC) is not tradable and its opens are stale: not used
const costOf = (kind) => (kind === "fx" ? 0.0001 : 0.0005);

// ======================= worker: driftless synthetic control P1 for one class =======================
function runP1(ci) {
  const R = L.loadReal(() => {}, ci);
  const c = R.classes[ci];
  L.prepareClass(c);
  const T = L.synthTemplate(c);
  const FS = L.buildFrame(T.list, "five", true);
  const base = 20261203 + 90000 + 1000 * ci;
  const t0 = Date.now();
  let runsWithCall = 0;
  const callsPerCell = Array(6).fill(0);
  const seHalf = Array.from({ length: 6 }, () => [[], []]);
  const meanG = Array.from({ length: 6 }, () => []);
  for (let rep = 0; rep < P1_RUNS; rep++) {
    const H = L.synthHistory(T, base + rep);
    const SW = L.synthSwing(T, H);
    const re = L.synthReach(T, FS, H, SW, 1);
    const sc = L.scoreClass(FS, re.lb, re.hs, re.s, re.rg, ci, { light: true });
    const cells = L.synthWaitCells(T, FS, H, sc, ci);
    let any = false;
    cells.forEach((x, k) => {
      const v = L.waitVerdict(x.pooled, x.halves);
      if (v !== "no clear difference") { any = true; callsPerCell[k]++; }
      seHalf[k][0].push(x.halves[0].se); seHalf[k][1].push(x.halves[1].se);
      meanG[k].push(x.pooled.mean);
    });
    if (any) runsWithCall++;
  }
  const med = (a) => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  return {
    ci, cls: c.id, seconds: Math.round((Date.now() - t0) / 1000), runs: P1_RUNS, runsWithCall, void: runsWithCall >= 10,
    cells: [0, 1].flatMap((side) => L.DECIDING.map((pi, j) => {
      const k = side * 3 + j;
      return { side: L.SIDES[side], p: L.PROBS[pi], runsCalled: callsPerCell[k], averageMeanGPct: 100 * avg(meanG[k]), medianSeHalfPct: [100 * med(seHalf[k][0]), 100 * med(seHalf[k][1])], smallestDetectablePerHalfPct: [200 * med(seHalf[k][0]), 200 * med(seHalf[k][1])] };
    })),
  };
}
if (!isMainThread) {
  parentPort.postMessage(runP1(workerData.ci));
} else {
  await main();
}

// ======================= main =======================
async function main() {
  const t0 = Date.now();
  const log = (s = "") => console.log(s);
  const entry = L.readEntry(L.WAIT_ID);
  log(`${L.WAIT_ID} (registered ${entry.registered})`);
  log("Step 1. Re-verify every pinned file before reading any row.");
  const R = L.loadReal(log);
  const classes = WAIT_CLASSES.map((ci) => R.classes[ci]);
  for (const c of R.caches) log(`  forecast cache ${c.file}: inputHashes equal the pins`);

  // ---------------- SHAPES ----------------
  log("\nStep 2. Shapes: decisions, dropped decisions and halves (dates, counts and opening prints only; no G is computed).");
  const prep = [];
  for (const c of classes) {
    const P = L.prepareClass(c);
    prep[c.index] = P;
    const { F, sBase } = P;
    const curveOk = (Y) => (c.curveCounts[Y - F.y0]?.count ?? 0) >= 1000;
    const weekSet = new Set();
    const cand = new Uint8Array(F.N);
    for (let r = 0; r < F.N; r++) if (sBase[r] > 0 && F.windowOk[r] && F.elig[r] && curveOk(F.year[r])) { cand[r] = 1; weekSet.add(F.week[r]); }
    const weeks = [...weekSet].sort((a, b) => a - b);
    c.splitWeekShape = weeks[Math.floor(weeks.length / 2)];
    c.cand = cand;
    log(`  ${c.label} [${c.id}]: ${weeks.length} weeks with a decision; split week ${L.mondayOfWeek(c.splitWeekShape)}; one-way cost ${(100 * costOf(c.kind)).toFixed(2)}% (also 0 and ${(200 * costOf(c.kind)).toFixed(2)}%)`);
    if (c.dropped.length) for (const d of c.dropped) log(`    DROPPED ${d.series}: ${d.reason}`);
    c.dropShape = c.list.map((s, si) => {
      const o = { series: s.id, decisions: [0, 0], dropped: [0, 0], nullOpen: 0, openOutsideRange: 0, staleOpen: 0, first: null, last: null };
      for (let r = 0; r < F.N; r++) {
        if (F.si[r] !== si || !cand[r]) continue;
        const h = F.week[r] < c.splitWeekShape ? 0 : 1;
        o.decisions[h]++;
        const why = L.nowDropReason(s, F.t[r]);
        if (why) { o.dropped[h]++; o[why]++; }
        const d = s.dates[F.t[r]];
        if (!o.first) o.first = d;
        o.last = d;
      }
      return o;
    });
    for (const o of c.dropShape) log(`    ${o.series.padEnd(9)} decisions ${o.first ?? "-"}..${o.last ?? "-"}: ${o.decisions[0]} + ${o.decisions[1]} (halves); dropped before G: ${o.dropped[0]} + ${o.dropped[1]} (null open ${o.nullOpen}, open outside the day's range ${o.openOutsideRange}, stale open = previous close ${o.staleOpen})`);
  }

  // ---------------- P1 synthetic ----------------
  log(`\nStep 3. P1 driftless synthetic control (${P1_RUNS} runs per class, cost 0, Brownian-bridge extremes, gaps kept). Runs one worker per class.`);
  const self = fileURLToPath(import.meta.url);
  const p1 = await Promise.all(classes.map((c) => new Promise((res, rej) => {
    const w = new Worker(self, { workerData: { ci: c.index } });
    w.once("message", res); w.once("error", rej);
  })));
  for (const r of p1) {
    const c = R.classes[r.ci];
    c.p1 = r;
    log(`  ${r.cls} (${r.seconds}s): runs with any direction call ${r.runsWithCall}/${r.runs} -> ${r.void ? "VOID (10 or more)" : "not void"}`);
    for (const x of r.cells) log(`    ${x.side} ${x.p}: called in ${x.runsCalled} runs; average G ${x.averageMeanGPct.toFixed(4)}%; smallest effect detectable per half (2 x SE) about ${x.smallestDetectablePerHalfPct.map((v) => v.toFixed(3)).join("% / ")}%`);
  }

  // ---------------- EXAM ----------------
  log("\nStep 4. The exam: G on real data.");
  const fill = L.readTsData(FILL_OUT);
  const pct = (x) => (x == null || !Number.isFinite(x) ? null : 100 * x);
  const stRow = (st) => ({ meanPct: pct(st.mean), seNW6Pct: pct(st.nw6), seNW52Pct: pct(st.nw52), seBootPct: pct(st.boot), sePct: pct(st.se), t: st.t, weeks: st.weeks, ci95Pct: [pct(st.mean - 1.96 * st.se), pct(st.mean + 1.96 * st.se)] });
  const seedOf = (ci, side, pi) => 20261203 + 80000 + 100 * ci + 10 * side + (pi - 1);
  const er = L.readEntryResults();
  const resultsClasses = [];
  for (const c of classes) {
    const ci = c.index;
    const { F, sBase, regRec } = prep[ci];
    L.attachReach(F);
    const S = L.scoreClass(F, F.lb, F.hs, sBase, regRec, ci);
    if (S.splitWeek !== c.splitWeekShape) throw new Error(`STOP: split week moved for ${c.id}.`);
    const N = F.N, cost = costOf(c.kind);
    const curveOf = (Fx, r) => S.curves[Fx.year[r] - F.y0];
    const levelPrice = (s, t, side, thr) => s.close[t] * Math.exp(thr);
    // one decision table per (side, p): G0, filled, at open, extra, j, dropped
    const dec = [];
    for (let side = 0; side < 2; side++) for (const pi of L.DECIDING) {
      const g0 = new Float64Array(N).fill(NaN), filled = new Uint8Array(N), atOpen = new Uint8Array(N), extra = new Float64Array(N).fill(NaN), jj = new Int8Array(N), use = new Uint8Array(N);
      let dropped = 0;
      for (let r = 0; r < N; r++) {
        if (!S.scored[r]) continue;
        const s = F.list[F.si[r]], t = F.t[r];
        if (L.nowDropReason(s, t)) { dropped++; continue; }
        const thr = side === 0 ? S.thrB[pi * N + r] : S.thrS[pi * N + r];
        const w = L.waitG(s, t, 5, side, levelPrice(s, t, side, thr));
        use[r] = 1; g0[r] = w.g0; filled[r] = w.filled ? 1 : 0; atOpen[r] = w.atOpen ? 1 : 0; extra[r] = w.extra ?? NaN; jj[r] = w.j;
      }
      dec.push({ side, pi, p: L.PROBS[pi], g0, filled, atOpen, extra, jj, use, dropped });
    }
    const G = (d, r, cc) => L.gAtCost(d.g0[r], d.filled[r] === 1, d.side, cc);
    const cellsOut = [];
    const verdicts = {};
    for (const d of dec) {
      const seed = seedOf(ci, d.side, d.pi);
      const atCost = [0, cost, 2 * cost].map((cc) => {
        const pooled = L.cellOf(F, (r) => d.use[r] === 1, (r) => G(d, r, cc), seed);
        const h1 = L.cellOf(F, (r) => d.use[r] === 1 && F.week[r] < S.splitWeek, (r) => G(d, r, cc), seed);
        const h2 = L.cellOf(F, (r) => d.use[r] === 1 && F.week[r] >= S.splitWeek, (r) => G(d, r, cc), seed);
        return { costPct: 100 * cc, verdict: L.waitVerdict(pooled, [h1, h2]), pooled, halves: [h1, h2] };
      });
      const main = atCost[1];
      // descriptive pieces at the stated cost
      let nF = 0, nU = 0, sF = 0, sU = 0, nOpen = 0, sExtra = 0, unfilledPaidMore = 0, n = 0;
      for (let r = 0; r < N; r++) {
        if (d.use[r] !== 1) continue;
        n++;
        const g = G(d, r, cost);
        if (d.filled[r]) { nF++; sF += g; if (d.atOpen[r]) { nOpen++; sExtra += d.extra[r]; } } else { nU++; sU += g; if (g < 0) unfilledPaidMore++; }
      }
      const dropped = { first: 0, second: 0 };
      for (let r = 0; r < N; r++) if (S.scored[r] && !d.use[r]) dropped[F.week[r] < S.splitWeek ? "first" : "second"]++;
      const halvesOut = main.halves.map((h, k) => ({ half: k ? "second" : "first", decisions: h.origins, ...stRow(h) }));
      const v0 = atCost[0].verdict, v2 = atCost[2].verdict;
      verdicts[`${d.side}-${d.pi}`] = { main: main.verdict, v0, v2, mean: main.pooled.mean, se: main.pooled.se, ci: [main.pooled.mean - 1.96 * main.pooled.se, main.pooled.mean + 1.96 * main.pooled.se],
        smallest: Math.max(...main.halves.map((h) => 2 * h.se)), unfilledPaidMoreShare: n ? unfilledPaidMore / n : null };
      cellsOut.push({
        side: L.SIDES[d.side], p: d.p, verdict: c.p1.void ? "decided nothing" : main.verdict,
        verdictAtCost: atCost.map((x) => ({ costPct: x.costPct, verdict: x.verdict, ...stRow(x.pooled), halves: x.halves.map((h) => ({ meanPct: pct(h.mean), sePct: pct(h.se), t: h.t })) })),
        pooled: { decisions: main.pooled.origins, ...stRow(main.pooled) }, halves: halvesOut,
        fillShare: n ? nF / n : null, meanGFilledPct: nF ? pct(sF / nF) : null, meanGNotFilledPct: nU ? pct(sU / nU) : null,
        fillsAtOpenShare: nF ? nOpen / nF : null, extraGainAtOpenPct: nOpen ? pct(sExtra / nOpen) : null,
        unfilledAndPaidMorePer100: n ? (100 * unfilledPaidMore) / n : null,
        droppedDecisions: dropped,
      });
    }
    // ---- variants at the stated cost ----
    const variantRows = (Fx, sel, sArr, opts = {}) => {
      const rows = [];
      for (let side = 0; side < 2; side++) for (const pi of L.DECIDING) {
        if (opts.buyOnly && side === 1) continue;
        const st = L.cellOf(Fx, (r) => sel(r) && !L.nowDropReason(Fx.list[Fx.si[r]], Fx.t[r]), (r) => {
          const s = Fx.list[Fx.si[r]], t = Fx.t[r], cv = curveOf(Fx, r);
          const thr = side === 0 ? Math.min(cv.x[pi], 0) * sArr[r] : Math.max(cv.y[pi], 0) * sArr[r];
          const w = L.waitG(s, t, Fx.L[r], side, levelPrice(s, t, side, thr), opts.path || {});
          return L.gAtCost(w.g0, w.filled, side, cost);
        }, seedOf(ci, side, pi));
        rows.push({ side: L.SIDES[side], p: L.PROBS[pi], decisions: st.origins, meanPct: pct(st.mean), sePct: pct(st.se), t: st.t });
      }
      return rows;
    };
    const isLastOfWeek = (r) => { const s = F.list[F.si[r]], t = F.t[r]; return L.weekOf(s.day[t + 1]) !== F.week[r]; };
    const variants = {
      noFinra5330: variantRows(F, (r) => S.scored[r] === 1, sBase, { buyOnly: true, path: { finra: false } }),
      conservativeFill: variantRows(F, (r) => S.scored[r] === 1, sBase, { path: { through: c.kind === "fx" ? 0.0002 : 0.0005 } }),
      fridayOnly: variantRows(F, (r) => S.scored[r] === 1 && isLastOfWeek(r), sBase),
      allWindows: variantRows(F, (r) => F.allOk[r] && sBase[r] > 0 && F.elig[r] && !!curveOf(F, r)?.x, sBase),
    };
    {
      const FC = L.buildFrame(c.list, "calweek");
      const sC = L.swingOf(FC, L.vBase);
      variants.calendarWeek = variantRows(FC, (r) => FC.windowOk[r] && sC[r] > 0 && FC.elig[r] && !!curveOf(FC, r)?.x, sC);
    }
    // ---- per series by half (simple means at the stated cost) ----
    const perSeries = c.list.map((s, si) => ({
      series: s.id,
      cells: dec.map((d) => {
        const m = [0, 0], n = [0, 0];
        for (let r = 0; r < N; r++) if (d.use[r] && F.si[r] === si) { const h = F.week[r] < S.splitWeek ? 0 : 1; m[h] += G(d, r, cost); n[h]++; }
        return { side: L.SIDES[d.side], p: d.p, decisions: n, meanPct: [n[0] ? pct(m[0] / n[0]) : null, n[1] ? pct(m[1] / n[1]) : null] };
      }),
    }));
    // ---- terciles, crises, sub-blocks ----
    const subset = (sel) => dec.map((d) => { const st = L.cellOf(F, (r) => d.use[r] === 1 && sel(r), (r) => G(d, r, cost), seedOf(ci, d.side, d.pi)); return { side: L.SIDES[d.side], p: d.p, decisions: st.origins, meanPct: pct(st.mean), sePct: pct(st.se), t: st.t }; });
    const terciles = [0, 1, 2].map((g) => ({ tercile: L.TERCILES[g], rows: subset((r) => regRec[r] === g) }));
    const inRange = (a, b) => { const da = L.dayNum(a), db = L.dayNum(b); return (r) => F.day[r] >= da && F.day[r] <= db; };
    const crises = [{ window: "2008-09 to 2009-03", rows: subset(inRange("2008-09-01", "2009-03-31")) }, { window: "2020-02 to 2020-04", rows: subset(inRange("2020-02-01", "2020-04-30")) }];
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
    // ---- P2 shifted levels (previous week's swing), P3 drift benchmark ----
    const sPrev = L.swingOf(F, L.vPrevWeek);
    const p2 = variantRows(F, (r) => S.scored[r] === 1 && sPrev[r] > 0, sPrev);
    const muOf = (s) => { if (!s._mu) { const a = new Float64Array(s.n).fill(NaN); let sum = 0; for (let i = 1; i < s.n; i++) { sum += s.ret[i]; a[i] = sum / i; } s._mu = a; } return s._mu; };
    const p3 = dec.map((d) => {
      const st = L.cellOf(F, (r) => d.use[r] === 1, (r) => { const s = F.list[F.si[r]]; const mu = muOf(s)[F.t[r]]; return (d.side === 0 ? -1 : 1) * mu * d.jj[r]; }, seedOf(ci, d.side, d.pi));
      return { side: L.SIDES[d.side], p: d.p, benchmarkPct: pct(st.mean) };
    });
    // ---- verdict words per side at the 50 level ----
    const fillClass = fill?.classes?.find((x) => x.id === c.id);
    const cardWord = (v) => (v === "waiting cost" ? "costs" : v === "waiting saved" ? "saves" : v);
    const sentence = (side) => {
      if (c.p1.void) return null;
      const v = verdicts[`${side}-2`];
      const x = Math.abs(100 * v.mean).toFixed(2);
      const buy = side === 0;
      const lowHigh = buy ? "lower" : "higher", who = buy ? "buyers" : "sellers", decided = buy ? "buy" : "sell";
      let text;
      if (v.main === "waiting cost") text = `Waiting for a ${lowHigh} price has cost ${who} about ${x}% on average on past data, because when the order misses the price has usually moved away. If you have decided to ${decided}, a ${lowHigh} order is not a free improvement.`;
      else if (v.main === "waiting saved") text = `On past data, waiting for a ${lowHigh} price saved ${who} about ${x}% on average after costs (in ${Math.round(100 * v.unfilledPaidMoreShare)} in 100 weeks the order did not trade and the ${buy ? "buyer paid more" : "seller received less"}).`;
      else {
        const y = Math.max(Math.abs(100 * v.ci[0]), Math.abs(100 * v.ci[1]));
        text = y < 0.1 ? `Waiting for a ${lowHigh} price came out about the same on average (within about ${y.toFixed(2)}%).` : `Waiting for a ${lowHigh} price made no clear difference on average (within about ${y.toFixed(2)}%).`;
      }
      if (v.v0 !== v.v2) text += ` With no trading cost the test says '${v.v0}'; at double the cost, '${v.v2}'.`;
      const p2row = p2.find((q) => q.side === L.SIDES[side] && q.p === 0.5);
      if (v.main !== "no clear difference" && p2row && Math.sign(p2row.meanPct) !== Math.sign(v.mean)) text += " This depends on the exact level.";
      const bench = p3.find((q) => q.side === L.SIDES[side] && q.p === 0.5).benchmarkPct;
      if (v.main === "waiting cost" && Math.abs(100 * v.mean - bench) <= 1.96 * 100 * v.se) text += " That is mostly the market's usual rise while you wait.";
      return text;
    };
    const fragile = [0, 1].map((side) => L.DECIDING.map((pi) => {
      const v = verdicts[`${side}-${pi}`];
      const q = p2.find((x) => x.side === L.SIDES[side] && x.p === L.PROBS[pi]);
      return { side: L.SIDES[side], p: L.PROBS[pi], fragile: v.main !== "no clear difference" && q != null && Math.sign(q.meanPct) !== Math.sign(v.mean) };
    })).flat();
    const fromYear = Math.min(...c.dropShape.filter((o) => o.first).map((o) => Number(o.first.slice(0, 4))));
    const toYear = Math.max(...c.dropShape.filter((o) => o.last).map((o) => Number(o.last.slice(0, 4))));
    const site = [0, 1].flatMap((side) => L.DECIDING.map((pi) => {
      const v = verdicts[`${side}-${pi}`];
      return { kind: c.id, label: c.label, side: L.SIDES[side], odds: L.PROBS[pi], verdict: c.p1.void ? "decided nothing" : cardWord(v.main), mean: pct(v.mean), se: pct(v.se), smallestDetectable: pct(v.smallest), fromYear, toYear, siteSentence: pi === 2 ? sentence(side) : null };
    }));
    const out = {
      id: c.id, label: c.label, series: c.list.map((s) => s.id), dropped: c.dropped, oneWayCostPct: 100 * cost, splitWeek: L.mondayOfWeek(S.splitWeek), fromYear, toYear,
      void: c.p1.void, fillOddsVerdict: fillClass ? fillClass.verdict : null,
      cells: cellsOut, variants, perSeries, terciles, crises, subBlocks,
      placebo: { p1: { runs: c.p1.runs, runsWithCall: c.p1.runsWithCall, void: c.p1.void, cells: c.p1.cells }, p2ShiftedLevels: { rows: p2, fragile }, p3DriftBenchmark: p3 },
      shape: c.dropShape,
      site,
    };
    resultsClasses.push(out);
    log(`  ${c.label}${c.p1.void ? " (VOID by P1: no verdict)" : ""}`);
    for (const x of cellsOut) log(`    ${x.side} at ${x.p}: ${x.verdict.toUpperCase()}; mean G ${x.pooled.meanPct.toFixed(3)}% (SE ${x.pooled.sePct.toFixed(3)}, t ${x.pooled.t?.toFixed(2)}); halves ${x.halves.map((h) => `${h.meanPct.toFixed(3)} (t ${h.t?.toFixed(2)})`).join(" / ")}; filled ${(100 * x.fillShare).toFixed(1)}%; at cost 0 / double: ${x.verdictAtCost[0].verdict} / ${x.verdictAtCost[2].verdict}`);
    for (const side of [0, 1]) { const s = site.find((q) => q.side === L.SIDES[side] && q.odds === 0.5); if (s.siteSentence) log(`    card (${s.side}): ${s.siteSentence}`); }
  }

  // ---------------- unregistered figures, side by side ----------------
  const reference = er ? {
    label: `REFERENCE, not deciding: the unregistered entry-results.ts 'improvement' (positive = waiting got a better price; no costs, no co-movement in the SE, method chosen on the same 2023-2026 data), generated ${er.generatedAt}`,
    rows: er.classes.map((k) => ({ kind: k.kind, from: k.from, to: k.to, rows: k.rows.map((r) => ({ side: "buy", p: r.odds, meanPct: 100 * r.improvement, sePct: 100 * r.improvementSe })) })),
  } : null;
  const anyVoid = resultsClasses.some((x) => x.void);
  const anyCall = resultsClasses.some((x) => !x.void && x.cells.some((y) => y.verdict === "waiting cost" || y.verdict === "waiting saved"));
  const pass = !anyVoid;
  log(`\nP1 voids: ${resultsClasses.filter((x) => x.void).map((x) => x.id).join(", ") || "none"}; any direction called on real data: ${anyCall ? "yes" : "no"}.`);

  const data = {
    generatedAt: new Date().toISOString(),
    registerId: L.WAIT_ID,
    registered: entry.registered,
    inputHashes: R.hashes,
    manifestCrossCheck: R.cross,
    forecastCaches: R.caches,
    pass,
    passMeaning: "true when no class is voided by the driftless synthetic check (P1), so every class has a verdict; the verdicts themselves are per class, side and level.",
    anyDirectionCalled: anyCall,
    passRule: "Per class, side and p: 'waiting cost' if mean G < 0 with t <= -2 in both halves and pooled t <= -2.64; 'waiting saved' mirrored; otherwise 'no clear difference' with its pooled 95% interval. SE = max(Newey-West lag 6, lag 52, 52-week block bootstrap). Site sentence from the p = 0.50 cell at the stated cost. A class voided by P1 has no verdict.",
    units: "G and its SEs in percent of the price; positive G means waiting left the person better off. Costs one-way: 0.05% stocks and funds, 0.01% currencies (also 0 and double).",
    fillOddsVoid: fill ? fill.void : null,
    classes: resultsClasses.map((x) => { const { site, ...rest } = x; return rest; }),
    reference,
    statements: [
      "Taxes are ignored.",
      "Costs are stated assumptions, not measured spreads.",
      "Adverse selection (the order fills when the price is falling and misses when it is rising) is inside G.",
      "'Better off' means the price paid or received in total-return terms by the end of the same five days, not a forecast of direction.",
      "NOW is the next open; a decision whose next open is missing, outside that day's range or equal to the last close is dropped from both arms and counted. Currencies trade around the clock, so NOW is the last close there.",
      "^GSPC is not used: it is not tradable and its opens are stale.",
    ],
    labels: {
      touchedBy: "Same files and labels as 2026-12-02-levels-fill-odds; the unregistered entry work said waiting to buy costs about 0.3% on stocks (2023-2026, data used to pick the method).",
      composition: "After 2016-11-25 us-stock-funds is VNQ alone, bond-funds IEF alone, commodity-funds DBC alone and single-stocks 13 names.",
    },
    site: {
      status: "run",
      registerId: L.WAIT_ID,
      note: "The wait sentence sits beside the levels, never above them. If siteSentence is set, print it verbatim and nothing else from the row.",
      rows: resultsClasses.flatMap((x) => x.site),
      withdrawn: "The earlier wording that waiting costs about 0.3% (entry-results.ts) is withdrawn.",
    },
  };
  const rounded = L.roundTree(data, 4);
  if (JSON.stringify(rounded).length > 290000) throw new Error("STOP: the results would exceed 300 KB.");
  const bytes = L.writeTs(OUT, SCRIPT, "LevelsWait", "levelsWait", rounded, `Results of register entry ${L.WAIT_ID}. G in percent of the price; positive means waiting left the person better off. site holds exactly what the market card reads.`);
  log(`\nWrote ${OUT} (${(bytes / 1024).toFixed(1)} KB) in ${Math.round((Date.now() - t0) / 1000)}s.`);
}
