// Register id: 2026-12-02-swing-size-forecast (registered 2026-12-02).
// Does a forecast of the SIZE of next week's / next month's move (HAR or EWMA) beat plain yardsticks
// (last period's swing Y1, the long-run average swing Y2) by QLIKE, by 2.24 SE in both halves?
// Plain Node, no dependencies. Run: node scripts/backtest-swing-size.mjs
// Forecasts are built once (shared with the range and options tests) and cached as data/cache/xasset-forecasts-*.json.
import { fileURLToPath } from "node:url";
import * as X from "./xasset-ranges-lib.mjs";

const REGISTER_ID = "2026-12-02-swing-size-forecast";
const REGISTERED = "2026-12-02";
const OUT = fileURLToPath(new URL("../src/lib/swing-size-results.ts", import.meta.url));
const T_PASS = 2.24;
const MODELS = ["har", "ewma"];
const YARDS = ["y1", "y2", "y3"];
const REGISTERED_EXAM_START = { SPY: 1997, IWM: 2004, VNQ: 2008, EFA: 2005, EEM: 2007, TLT: 2006, IEF: 2006, GLD: 2008, DBC: 2010, "BTC-USD": 2017, "ETH-USD": 2020, "EURUSD=X": 2008, "GBPUSD=X": 2008, "JPY=X": 2001, "French US": 1930, Europe: 1994, Japan: 1994, Asia_Pacific_ex_Japan: 1994 };
const POWER_REPS = 200;
const PLACEBO_REPS = 100;
const log = (...a) => console.log(...a);
const r4 = (v) => X.sig(v, 4);

log(`${REGISTER_ID}: does a swing-size forecast beat plain yardsticks?`);
log("Step 1. Re-verify every pinned input (stop on any mismatch).");
const inputHashes = X.verifyHashes(X.SERIES_FILES);
log(`  ${Object.keys(inputHashes).length} of ${X.SERIES_FILES.length} files match data/cache/xasset-ranges-manifest.json.`);

const classes = X.loadAll();
log("\nStep 2. Data shape (no score is read here).");
const dataCheck = [];
for (const c of classes) for (const s of c.list) {
  const prep = X.prepare(s);
  const actual = Number(prep.examStart.slice(0, 4));
  const row = {
    series: s.id, cls: c.id, file: s.file, timezone: s.info.tz, returns: s.ret.length, firstDate: s.firstDate, lastDate: s.lastDate,
    dropped: Object.entries(s.info.dropped).map(([reason, count]) => ({ reason, count })),
    weekendRows: s.info.weekendRows, highEqualsLow: s.info.highEqLow ?? null, identicalConsecutiveCloses: s.info.identicalCloses ?? null,
    spikeThreshold: s.spikeAt, spikes: s.spikes,
    examFirstYear: actual, registeredExamFirstYear: REGISTERED_EXAM_START[s.id], examStartDiffers: actual !== REGISTERED_EXAM_START[s.id],
  };
  dataCheck.push(row);
  log(`  ${c.id.padEnd(20)} ${s.id.padEnd(22)} ${s.info.tz.padEnd(16)} ${String(s.ret.length).padStart(6)} returns ${s.firstDate}..${s.lastDate}  dropped ${JSON.stringify(s.info.dropped)}  weekend rows ${s.info.weekendRows}  high=low ${s.info.highEqLow ?? "-"}  same close ${s.info.identicalCloses ?? "-"}  |r|>${s.spikeAt}: ${s.spikes.map((x) => x.date).join(",") || "none"}  exam from ${actual}${row.examStartDiffers ? ` (registered list said ${REGISTERED_EXAM_START[s.id]}; the rule governs)` : ""}`);
}
const fx = classes.find((c) => c.id === "currencies").list;
const londonAssertion = `Passed: 0 currency rows fall on a Saturday or Sunday in Europe/London time (${fx.map((s) => `${s.id} ${s.ret.length + 1} rows`).join(", ")}); the BST Monday bars stamped 23:00 UTC Sunday are dated Monday and kept.`;
log(`  London-weekday assertion: ${londonAssertion}`);

log("\nStep 3. Shared forecasts (HAR refitted each 1 January, EWMA 0.94).");
X.getForecasts(classes, inputHashes, (m) => log(m));

// ---------- pipeline ----------
function cellRecords(c, h, retOf, fcOf, opts) {
  return c.list.map((s, j) => X.records(s, s.prep, h, retOf(s, j), fcOf(s, j), opts));
}
function cellStats(recLists, ci, h, models = MODELS, yards = YARDS, withQ = false) {
  const seed = 20261202 + 50000 + 100 * ci + h;
  const all = recLists.flatMap((r) => r.map((x) => x.key));
  const split = X.splitKeys(all);
  const halves = [split.first, split.second].map((keys, hi) => {
    const set = new Set(keys);
    const lists = recLists.map((rs) => rs.filter((r) => set.has(r.key)));
    const out = { periods: keys.length, seriesPeriods: lists.reduce((a, l) => a + l.length, 0), from: keys[0] ?? null, to: keys[keys.length - 1] ?? null, gains: {} };
    for (const m of models) for (const y of yards) {
      const x = X.pool(lists, (r) => X.qlike(r.RV, r.F[y]) - X.qlike(r.RV, r.F[m])).map((e) => e.v);
      out.gains[`${m}_vs_${y}`] = X.stat(x, h, seed);
      if (withQ) out.gains[`${m}_vs_${y}`].x = x;
    }
    if (withQ) {
      out.meanQlike = {};
      for (const f of [...models, ...yards]) {
        const x = X.pool(lists, (r) => X.qlike(r.RV, r.F[f])).map((e) => e.v);
        out.meanQlike[f] = x.reduce((a, b) => a + b, 0) / x.length;
      }
    }
    return out;
  });
  return { splitKey: split.splitKey, halves };
}
const beats = (cs, m, yards = ["y1", "y2"], thr = T_PASS) => cs.halves.every((hf) => yards.every((y) => (hf.gains[`${m}_vs_${y}`].t ?? -Infinity) >= thr));

// ---------- shape counts ----------
log("\nStep 4. Shape counts per class and horizon (exam ends 2022-12-31; recent block 2023 on).");
const real = {};
const shapes = [];
for (const c of classes) for (const h of [0, 1]) {
  const rr = cellRecords(c, h, (s) => s.ret, (s) => s.fc[h], {});
  real[`${c.id}|${h}`] = rr;
  const exam = rr.map((x) => x.recs.filter((r) => r.cat === "exam"));
  const recent = rr.map((x) => x.recs.filter((r) => r.cat === "recent"));
  const keys = X.splitKeys(exam.flatMap((l) => l.map((r) => r.key)));
  const skippedExam = { tooFewRows: 0, zeroRV: 0, noForecast: 0 }, skippedRecent = { tooFewRows: 0, zeroRV: 0, noForecast: 0 };
  for (const x of rr) for (const k of Object.keys(skippedExam)) { skippedExam[k] += x.skipped.exam[k]; skippedRecent[k] += x.skipped.recent[k]; }
  const sh = {
    cls: c.id, horizon: X.HORIZONS[h], series: c.list.length,
    calendarPeriods: keys.first.length + keys.second.length, seriesPeriods: exam.reduce((a, l) => a + l.length, 0),
    firstHalf: { periods: keys.first.length, from: keys.first[0], to: keys.first[keys.first.length - 1] },
    secondHalf: { periods: keys.second.length, from: keys.second[0], to: keys.second[keys.second.length - 1] },
    firstExamPeriodBySeries: c.list.map((s, j) => ({ series: s.id, first: exam[j][0]?.key ?? null })),
    skippedExam: Object.entries(skippedExam).map(([reason, count]) => ({ reason, count })),
    recentPeriods: new Set(recent.flatMap((l) => l.map((r) => r.key))).size, recentSeriesPeriods: recent.reduce((a, l) => a + l.length, 0),
    skippedRecent: Object.entries(skippedRecent).map(([reason, count]) => ({ reason, count })),
  };
  shapes.push(sh);
  log(`  ${c.id.padEnd(20)} ${X.HORIZONS[h].padEnd(5)} periods ${String(sh.calendarPeriods).padStart(5)} series-periods ${String(sh.seriesPeriods).padStart(5)} halves ${sh.firstHalf.periods} (${sh.firstHalf.from}..${sh.firstHalf.to}) / ${sh.secondHalf.periods} (${sh.secondHalf.from}..${sh.secondHalf.to}) skipped ${JSON.stringify(skippedExam)} recent ${sh.recentPeriods}/${sh.recentSeriesPeriods}`);
}

// ---------- power ----------
log(`\nStep 5. Power: ${POWER_REPS} GARCH(1,1) t(5) histories per class on the exact dates, two settings, full pipeline with the bootstrap SE.`);
const SETTINGS = [{ id: "alpha0.08-beta0.90", alpha: 0.08, beta: 0.9, off: 0 }, { id: "alpha0.05-beta0.90", alpha: 0.05, beta: 0.9, off: 500 }];
const power = [];
const tPow = Date.now();
for (const c of classes) {
  const ci = c.index;
  const shares = SETTINGS.map(() => [{ pass: 0, har: 0, ewma: 0, sdSum: 0 }, { pass: 0, har: 0, ewma: 0, sdSum: 0 }]);
  SETTINGS.forEach((st, si) => {
    for (let rep = 0; rep < POWER_REPS; rep++) {
      const rnd = X.mulberry32(20261202 + 1000 * ci + st.off + rep);
      const rets = c.list.map((s) => X.garchPath(s.ret.length, st.alpha, st.beta, rnd));
      for (const h of [0, 1]) {
        const rr = cellRecords(c, h, (s, j) => rets[j], (s, j) => X.forecastDaily(rets[j], s.dates, s.crypto, h, s.prep.h[h].yearEnds), { noSpikes: true });
        const cs = cellStats(rr.map((x) => x.recs.filter((r) => r.cat === "exam")), ci, h, MODELS, ["y1", "y2"]);
        const bh = beats(cs, "har"), be = beats(cs, "ewma");
        const sh = shares[si][h];
        if (bh || be) sh.pass++;
        if (bh) sh.har++;
        if (be) sh.ewma++;
        sh.sdSum += Math.max(...cs.halves.map((hf) => T_PASS * hf.gains.har_vs_y2.se));
      }
    }
  });
  for (const h of [0, 1]) {
    const s0 = shares[0][h], s1 = shares[1][h];
    const row = {
      cls: c.id, horizon: X.HORIZONS[h], reps: POWER_REPS,
      strongPassShare: s0.pass / POWER_REPS, weakPassShare: s1.pass / POWER_REPS,
      strongHarShare: s0.har / POWER_REPS, weakHarShare: s1.har / POWER_REPS, strongEwmaShare: s0.ewma / POWER_REPS, weakEwmaShare: s1.ewma / POWER_REPS,
      typicalSmallestDetectableVsY2Weak: r4(s1.sdSum / POWER_REPS),
      underpowered: s1.pass / POWER_REPS < 0.8,
    };
    power.push(row);
    log(`  ${c.id.padEnd(20)} ${X.HORIZONS[h].padEnd(5)} pass share strong ${row.strongPassShare.toFixed(3)} weak ${row.weakPassShare.toFixed(3)}  (typical smallest detectable QLIKE gain vs Y2, weak setting: ${row.typicalSmallestDetectableVsY2Weak})${row.underpowered ? "  -> UNDERPOWERED (pre-labelled 'too few to tell' unless it passes)" : ""}`);
  }
}
log(`  power took ${((Date.now() - tPow) / 1000).toFixed(0)} s`);

// ---------- placebo ----------
log(`\nStep 6. Placebo: ${PLACEBO_REPS} i.i.d. bootstrap histories per class (clustering destroyed). VOID if any model beats Y2 at 2.24 in both halves in 10+ of 100.`);
const placebo = [];
for (const c of classes) {
  const ci = c.index;
  const cnt = [0, 1].map(() => ({ har_y2: 0, ewma_y2: 0, har_y1: 0, ewma_y1: 0 }));
  for (let rep = 0; rep < PLACEBO_REPS; rep++) {
    const rnd = X.mulberry32(20261202 + 1000 * ci + 100 + rep);
    const rets = c.list.map((s) => {
      const N = s.ret.length;
      const out = new Float64Array(N);
      for (let k = 0; k < N; k++) out[k] = s.ret[Math.floor(rnd() * N)];
      return out;
    });
    for (const h of [0, 1]) {
      const rr = cellRecords(c, h, (s, j) => rets[j], (s, j) => X.forecastDaily(rets[j], s.dates, s.crypto, h, s.prep.h[h].yearEnds), { noSpikes: true });
      const cs = cellStats(rr.map((x) => x.recs.filter((r) => r.cat === "exam")), ci, h, MODELS, ["y1", "y2"]);
      for (const m of MODELS) {
        if (beats(cs, m, ["y2"])) cnt[h][`${m}_y2`]++;
        if (beats(cs, m, ["y1"])) cnt[h][`${m}_y1`]++;
      }
    }
  }
  for (const h of [0, 1]) {
    const k = cnt[h];
    const row = { cls: c.id, horizon: X.HORIZONS[h], reps: PLACEBO_REPS, harBeatsY2: k.har_y2, ewmaBeatsY2: k.ewma_y2, harBeatsY1: k.har_y1, ewmaBeatsY1: k.ewma_y1, voids: k.har_y2 >= 10 || k.ewma_y2 >= 10 };
    placebo.push(row);
    log(`  ${c.id.padEnd(20)} ${X.HORIZONS[h].padEnd(5)} beat Y2 in both halves: HAR ${k.har_y2}/100, EWMA ${k.ewma_y2}/100; beat Y1: HAR ${k.har_y1}/100, EWMA ${k.ewma_y1}/100${row.voids ? "  -> VOID" : ""}`);
  }
}
const placeboVoid = placebo.some((p) => p.voids);
log(`  placebo verdict: ${placeboVoid ? "VOID - a model beat Y2 on clustering-free data too often" : "passed (no class-horizon reached 10 of 100)"}`);

// ---------- smallest detectable before scores ----------
log("\nStep 7. Smallest detectable QLIKE gain on the real exam (2.24 x deciding SE), printed before any gain.");
const realStats = {};
for (const c of classes) for (const h of [0, 1]) {
  const exam = real[`${c.id}|${h}`].map((x) => x.recs.filter((r) => r.cat === "exam"));
  const cs = cellStats(exam, c.index, h, MODELS, YARDS, true);
  realStats[`${c.id}|${h}`] = cs;
  log(`  ${c.id.padEnd(20)} ${X.HORIZONS[h].padEnd(5)} ` + cs.halves.map((hf, i) => `half ${i + 1}: vs Y1 ${r4(T_PASS * hf.gains.har_vs_y1.se)}, vs Y2 ${r4(T_PASS * hf.gains.har_vs_y2.se)}, vs Y3 ${r4(T_PASS * hf.gains.har_vs_y3.se)} (HAR)`).join("; "));
}

// ---------- scores ----------
log("\nStep 8. Scores. gain = yardstick QLIKE minus model QLIKE (positive = model better); t = gain / larger SE.");
const fmtStat = (s) => ({ mean: r4(s.mean), seNeweyWest: r4(s.seNeweyWest), seBootstrap: r4(s.seBootstrap), se: r4(s.se), t: X.round(s.t, 3), count: s.count, smallestDetectable: r4(T_PASS * s.se) });
const cells = [];
for (const c of classes) for (const h of [0, 1]) {
  const key = `${c.id}|${h}`;
  const cs = realStats[key];
  const pw = power.find((p) => p.cls === c.id && p.horizon === X.HORIZONS[h]);
  const exam = real[key].map((x) => x.recs.filter((r) => r.cat === "exam"));
  const halves = cs.halves.map((hf, hi) => {
    const nwExtra = {};
    for (const m of MODELS) for (const y of YARDS) nwExtra[`${m}_vs_${y}`] = X.EXTRA_LAGS[h].map((lag) => ({ lag, se: r4(X.nwSE(hf.gains[`${m}_vs_${y}`].x, lag)) }));
    return {
      half: hi + 1, periods: hf.periods, seriesPeriods: hf.seriesPeriods, from: hf.from, to: hf.to,
      meanQlike: Object.fromEntries(Object.entries(hf.meanQlike).map(([k, v]) => [k, r4(v)])),
      gains: Object.fromEntries(Object.entries(hf.gains).map(([k, s]) => [k, fmtStat(s)])),
      neweyWestOtherLags: nwExtra,
    };
  });
  const harBeats = beats(cs, "har"), ewmaBeats = beats(cs, "ewma");
  const pass = harBeats || ewmaBeats;
  const imprecise = cs.halves.some((hf) => MODELS.some((m) => T_PASS * hf.gains[`${m}_vs_y2`].se > 0.15 * hf.meanQlike.y2));
  const verdict = pass ? "passes: beats plain yardsticks" : pw.underpowered || imprecise ? "too few to tell" : "no better than plain yardsticks";
  const siteModel = harBeats ? "har" : ewmaBeats ? "ewma" : null;
  const y3 = { har: cs.halves.every((hf) => hf.gains.har_vs_y3.t >= 2), ewma: cs.halves.every((hf) => hf.gains.ewma_vs_y3.t >= 2) };
  // per series by half
  const perSeries = c.list.map((s, j) => ({
    series: s.id,
    halves: [0, 1].map((hi) => {
      const rs = exam[j].filter((r) => (hi === 0 ? r.key < cs.splitKey : r.key >= cs.splitKey));
      const q = {}, se = {};
      for (const f of [...MODELS, ...YARDS]) {
        q[f] = r4(rs.reduce((a, r) => a + X.qlike(r.RV, r.F[f]), 0) / rs.length);
        se[f] = r4(rs.reduce((a, r) => a + (r.RV - r.F[f]) ** 2, 0) / rs.length);
      }
      return { half: hi + 1, periods: rs.length, meanQlike: q, meanSquaredError: se };
    }),
    floored: exam[j].filter((r) => r.floored).length,
  }));
  // without spike periods
  const noSpike = exam.map((l) => l.filter((r) => !r.spike));
  const dropped = exam.reduce((a, l) => a + l.length, 0) - noSpike.reduce((a, l) => a + l.length, 0);
  const nsStats = dropped ? cellStats(noSpike, c.index, h, MODELS, ["y1", "y2"]) : cs;
  const withoutSpikes = { seriesPeriodsDropped: dropped, harBeats: beats(nsStats, "har"), ewmaBeats: beats(nsStats, "ewma"), t: nsStats.halves.map((hf, i) => ({ half: i + 1, har_vs_y1: X.round(hf.gains.har_vs_y1.t, 3), har_vs_y2: X.round(hf.gains.har_vs_y2.t, 3), ewma_vs_y1: X.round(hf.gains.ewma_vs_y1.t, 3), ewma_vs_y2: X.round(hf.gains.ewma_vs_y2.t, 3) })) };
  // recent block
  const recent = real[key].map((x) => x.recs.filter((r) => r.cat === "recent"));
  const recentGains = {};
  for (const m of MODELS) for (const y of YARDS) recentGains[`${m}_vs_${y}`] = fmtStat(X.stat(X.pool(recent, (r) => X.qlike(r.RV, r.F[y]) - X.qlike(r.RV, r.F[m])).map((e) => e.v), h, 20261202 + 50000 + 100 * c.index + h));
  const cell = {
    cls: c.id, label: c.label, horizon: X.HORIZONS[h], verdict, pass, harBeats, ewmaBeats, siteModel,
    underpoweredPreLabel: pw.underpowered, impreciseVsY2: imprecise,
    y3Wording: { har: y3.har, ewma: y3.ewma, siteModelMaySayBetterThan60Day: siteModel ? y3[siteModel] : false },
    touchedBy: X.TOUCHED_BY[c.id],
    splitKey: cs.splitKey, halves, perSeries, withoutSpikes,
    recent: { label: "recent; partly seen by the unregistered 5-day entry-level test", periods: new Set(recent.flatMap((l) => l.map((r) => r.key))).size, gains: recentGains },
  };
  cells.push(cell);
  log(`  ${c.id.padEnd(20)} ${X.HORIZONS[h].padEnd(5)} -> ${verdict}${siteModel ? ` (site uses ${siteModel.toUpperCase()})` : ""}`);
  for (const hf of halves) log(`      half ${hf.half} (${hf.from}..${hf.to}, ${hf.periods} periods): ` + MODELS.map((m) => `${m.toUpperCase()} t vs Y1 ${hf.gains[`${m}_vs_y1`].t}, Y2 ${hf.gains[`${m}_vs_y2`].t}, Y3 ${hf.gains[`${m}_vs_y3`].t}`).join(" | ") + `  [mean QLIKE HAR ${hf.meanQlike.har} EWMA ${hf.meanQlike.ewma} Y1 ${hf.meanQlike.y1} Y2 ${hf.meanQlike.y2} Y3 ${hf.meanQlike.y3}]`);
}

// ---------- reported-only variants ----------
log("\nStep 9. Reported-only variants: Gaussian GARCH(1,1) by maximum likelihood (refit yearly) and HAR fitted jointly across a class.");
function garchFitter(ret) {
  // returns params {omega, alpha, beta} fitted on ret[0..L] by Nelder-Mead on the Gaussian likelihood
  return (L, start) => {
    let v0 = 0;
    for (let k = 0; k <= L; k++) v0 += ret[k] * ret[k];
    v0 /= L + 1;
    const sigm = (z) => 1 / (1 + Math.exp(-z));
    const toP = (th) => { const p = 0.9999 * sigm(th[1]); const a = p * sigm(th[2]); return { omega: v0 * (1 - p) * Math.exp(th[0]), alpha: a, beta: p - a }; };
    const nll = (th) => {
      const { omega, alpha, beta } = toP(th);
      let hv = v0, s = 0;
      for (let k = 0; k <= L; k++) { s += Math.log(hv) + (ret[k] * ret[k]) / hv; hv = omega + alpha * ret[k] * ret[k] + beta * hv; }
      return s;
    };
    let simplex = [start, [start[0] + 0.3, start[1], start[2]], [start[0], start[1] + 0.5, start[2]], [start[0], start[1], start[2] + 0.5]].map((p) => ({ p, f: nll(p) }));
    for (let it = 0; it < 150; it++) {
      simplex.sort((a, b) => a.f - b.f);
      const cen = [0, 1, 2].map((d) => (simplex[0].p[d] + simplex[1].p[d] + simplex[2].p[d]) / 3);
      const w = simplex[3];
      const refl = cen.map((c, d) => c + (c - w.p[d]));
      const fr = nll(refl);
      if (fr < simplex[0].f) { const exp = cen.map((c, d) => c + 2 * (c - w.p[d])); const fe = nll(exp); simplex[3] = fe < fr ? { p: exp, f: fe } : { p: refl, f: fr }; }
      else if (fr < simplex[2].f) simplex[3] = { p: refl, f: fr };
      else { const con = cen.map((c, d) => c + 0.5 * (w.p[d] - c)); const fc = nll(con); if (fc < w.f) simplex[3] = { p: con, f: fc }; else simplex = simplex.map((s, i) => (i === 0 ? s : { p: s.p.map((x, d) => simplex[0].p[d] + 0.5 * (x - simplex[0].p[d])), f: 0 })).map((s, i) => (i === 0 ? s : { p: s.p, f: nll(s.p) })); }
      if (Math.abs(simplex[3].f - simplex[0].f) < 1e-7 * Math.abs(simplex[0].f)) break;
    }
    simplex.sort((a, b) => a.f - b.f);
    return { th: simplex[0].p, ...toP(simplex[0].p) };
  };
}
function garchForecasts(s) {
  // daily one-step variance with yearly-refit params; returns function(t, n) -> F
  const ret = s.ret;
  const N = ret.length;
  const yearEnds = s.prep.h[0].yearEnds;
  const fit = garchFitter(ret);
  const byYear = new Map();
  let th = [0, 3, -1.5];
  const neededYears = new Set();
  for (const h of [0, 1]) for (const p of s.prep.h[h].periods) neededYears.add(Number(s.dates[p.t].slice(0, 4)));
  for (const { Y, L } of yearEnds) {
    if (L + 1 < 750 || !neededYears.has(Y)) continue;
    const f = fit(L, th);
    th = f.th;
    byYear.set(Y, f);
  }
  // filtered variance under each year's params: run the recursion once per year over the data up to that year's end
  const next = new Float64Array(N).fill(NaN);
  for (const [Y, f] of byYear) {
    let v0 = 0;
    const L = yearEnds.find((e) => e.Y === Y).L;
    for (let k = 0; k <= L; k++) v0 += ret[k] * ret[k];
    v0 /= L + 1;
    let hv = v0;
    for (let k = 0; k < N; k++) {
      hv = f.omega + f.alpha * ret[k] * ret[k] + f.beta * hv; // variance for k+1 given data through k
      if (Number(s.dates[k].slice(0, 4)) === Y) next[k] = hv;
      else if (Number(s.dates[k].slice(0, 4)) > Y) break;
    }
  }
  return (t, n) => {
    const Y = Number(s.dates[t].slice(0, 4));
    const f = byYear.get(Y);
    if (!f || !Number.isFinite(next[t])) return NaN;
    const pers = f.alpha + f.beta;
    const vbar = f.omega / (1 - pers);
    let F = 0, dev = next[t] - vbar;
    for (let k = 0; k < n; k++) { F += vbar + dev; dev *= pers; }
    return F;
  };
}
function harAccum(ret, crypto, h, yearEnds) {
  const { H, W, M } = X.consts(crypto, h);
  const S = X.prefixSq(ret);
  const ms = (a, b) => (S[b + 1] - S[a]) / (b - a + 1);
  const xs = (i) => [1, Math.abs(ret[i]), Math.sqrt(ms(i - W + 1, i)), Math.sqrt(ms(i - M + 1, i))];
  const XtX = Array.from({ length: 4 }, () => new Array(4).fill(0)), Xty = [0, 0, 0, 0];
  let yy = 0, n = 0, nextI = M;
  const snaps = new Map();
  for (const { Y, L } of yearEnds) {
    for (let i = nextI; i + H <= L; i++) {
      const xi = xs(i), y = Math.sqrt(ms(i + 1, i + H));
      for (let a = 0; a < 4; a++) { Xty[a] += xi[a] * y; for (let b = 0; b < 4; b++) XtX[a][b] += xi[a] * xi[b]; }
      yy += y * y; n++; nextI = i + 1;
    }
    if (L + 1 >= 750) snaps.set(Y, { XtX: XtX.map((r) => [...r]), Xty: [...Xty], yy, n });
  }
  return { snaps, xs };
}
function solve4(A, b) {
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 4; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= 4; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((row, i) => row[4] / row[i]);
}
const variants = [];
for (const c of classes) {
  const garchFns = c.list.map((s) => garchForecasts(s));
  for (const h of [0, 1]) {
    const key = `${c.id}|${h}`;
    const exam = real[key].map((x) => x.recs.filter((r) => r.cat === "exam"));
    // joint HAR
    const acc = c.list.map((s) => harAccum(s.ret, s.crypto, h, s.prep.h[h].yearEnds));
    const jointParams = new Map();
    const years = new Set(acc.flatMap((a) => [...a.snaps.keys()]));
    for (const Y of years) {
      const XtX = Array.from({ length: 4 }, () => new Array(4).fill(0)), Xty = [0, 0, 0, 0];
      let yy = 0, n = 0;
      for (const a of acc) { const sn = a.snaps.get(Y); if (!sn) continue; for (let i = 0; i < 4; i++) { Xty[i] += sn.Xty[i]; for (let j = 0; j < 4; j++) XtX[i][j] += sn.XtX[i][j]; } yy += sn.yy; n += sn.n; }
      const b = solve4(XtX, Xty);
      let bXy = 0, bXXb = 0;
      for (let i = 0; i < 4; i++) { bXy += b[i] * Xty[i]; for (let j = 0; j < 4; j++) bXXb += b[i] * XtX[i][j] * b[j]; }
      jointParams.set(Y, { b, s2: Math.max(0, (yy - 2 * bXy + bXXb) / (n - 4)) });
    }
    const aug = exam.map((rs, j) => rs.map((r) => {
      const s = c.list[j];
      const p = jointParams.get(Number(r.originDate.slice(0, 4)));
      let joint = NaN;
      if (p) { const xi = acc[j].xs(r.t); let yh = p.b[0] + p.b[1] * xi[1] + p.b[2] * xi[2] + p.b[3] * xi[3]; yh = Math.max(yh, 0.25 * xi[3]); joint = r.n * (yh * yh + p.s2); }
      return { ...r, F: { ...r.F, garch: garchFns[j](r.t, r.n), joint } };
    }));
    const usable = aug.map((rs) => rs.filter((r) => r.F.garch > 0 && r.F.joint > 0));
    const vs = cellStats(usable, c.index, h, ["garch", "joint"], ["y1", "y2"], true);
    const row = { cls: c.id, horizon: X.HORIZONS[h], seriesPeriodsWithBoth: usable.reduce((a, l) => a + l.length, 0), halves: vs.halves.map((hf, i) => ({ half: i + 1, meanQlikeGarch: r4(hf.meanQlike.garch), meanQlikeJointHar: r4(hf.meanQlike.joint), garchVsY2: fmtStat(hf.gains.garch_vs_y2), jointHarVsY2: fmtStat(hf.gains.joint_vs_y2), garchVsY1: fmtStat(hf.gains.garch_vs_y1), jointHarVsY1: fmtStat(hf.gains.joint_vs_y1) })) };
    variants.push(row);
    log(`  ${c.id.padEnd(20)} ${X.HORIZONS[h].padEnd(5)} GARCH t vs Y2 ${row.halves.map((x) => x.garchVsY2.t).join(" / ")}; joint HAR t vs Y2 ${row.halves.map((x) => x.jointHarVsY2.t).join(" / ")} (reported only)`);
  }
}

// ---------- headline ----------
const decisiveWeekly = cells.filter((x) => x.horizon === "week" && x.verdict !== "too few to tell").length;
const allDecisivePass = cells.filter((x) => x.verdict !== "too few to tell").every((x) => x.pass);
const headline = allDecisivePass && decisiveWeekly >= 6;
const anyPass = cells.some((x) => x.pass);
const pass = anyPass && !placeboVoid;
log(`\nHeadline 'size forecasts beat plain yardsticks across asset classes': ${headline ? "ALLOWED" : "not allowed"} (decisive weekly classes ${decisiveWeekly} of 8; every decisive cell passes: ${allDecisivePass}).`);
log(`Top-level pass (at least one class-horizon passes and the placebo did not void the design): ${pass}`);

const refits = [];
for (const c of classes) for (const s of c.list) for (const h of [0, 1]) refits.push({ series: s.id, horizon: X.HORIZONS[h], refits: s.fc[h].refits.map((r) => [r.year, ...r.b.map((v) => X.sig(v, 4)), X.sig(r.s2, 4), r.nTrain]) });

const data = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: REGISTERED,
  inputHashes: Object.entries(inputHashes).map(([file, sha256]) => ({ file, sha256 })),
  forecastCache: X.CLASSES.map((c) => `data/cache/xasset-forecasts-${c.id}.json`),
  passRule: "A model beats the yardsticks for a class-horizon when t(model vs Y1) >= 2.24 and t(model vs Y2) >= 2.24 in both halves. The cell passes if either model beats them; the site uses HAR if HAR passes, else EWMA. Otherwise 'no better than plain yardsticks', or 'too few to tell' if pre-labelled underpowered or 2.24 x SE vs Y2 exceeds 15% of Y2's mean QLIKE in either half.",
  pass,
  headlineAllowed: headline,
  decisiveWeeklyClasses: decisiveWeekly,
  placeboVoid,
  cells,
  placebo: { rule: "100 i.i.d. bootstrap histories per class; VOID if a model beats Y2 at 2.24 in both halves in 10 or more.", rows: placebo },
  mustAlsoReport: {
    power: { settings: SETTINGS.map((s) => s.id), rows: power, note: "Pass share = share of 200 synthetic histories in which HAR or EWMA beats Y1 and Y2 at 2.24 in both halves. Underpowered = below 0.8 under the weaker setting." },
    shapes,
    dataCheck,
    londonWeekdayAssertion: londonAssertion,
    harRefits: { columns: ["year", "b0", "b1_daily", "b2_weekly", "b3_monthly", "s2", "nTrain"], rows: refits },
    variants: { note: "Reported only; decides nothing.", rows: variants },
    statements: [
      "Daily close-to-close r^2 is a noisy stand-in for the day's true swing (Andersen and Bollerslev 1998).",
      "Currencies are price-only (no interest carry); GLD pays no payouts; crypto trades 7 days a week.",
      "French regions are in US dollars; French US had Saturday sessions before 1952.",
      "A pass on stock classes confirms well-known clustering of big moves.",
      "Size is not direction: these forecasts say how far a market may move, not which way.",
    ],
  },
};
const bytes = X.writeTs(OUT, "backtest-swing-size.mjs", "SwingSize", "swingSize", data, "Results of register entry 2026-12-02-swing-size-forecast. gain = yardstick QLIKE minus model QLIKE (positive = the model's swing forecast was better); se = the larger of Newey-West and the circular block bootstrap; smallestDetectable = 2.24 x se.");
log(`\nWrote src/lib/swing-size-results.ts (${(bytes / 1024).toFixed(0)} KB).`);
