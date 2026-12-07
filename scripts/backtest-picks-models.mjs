// Scores the three entries registered 2026-12-07 for the Picks tab through the shared harness (src/lib/model-eval.ts):
//   2026-12-07-picks-engine-harness            the picks engine's BUY list at a 0.5% round trip, Newey-West t
//   2026-12-07-outlook-5d-harness              the Drivers ensemble's 5-session chance, probability + ranking
//   2026-12-07-combined-passed-signals-history squeeze-v2 parts + catalyst size rank + short-end fear, one logistic
// Writes src/lib/picks-models-results.ts. Reads only caches (no host); every loader and walk is the original test's,
// imported by export, never copied. One part at a time keeps memory down:
//
//   node --max-old-space-size=8192 --experimental-strip-types scripts/backtest-picks-models.mjs picks|outlook|combined
//
// Choices the entries left to the script, fixed before any outcome was computed:
// - Each entry's SHA-256 is written to data/cache/picks-models/register-hash-<id>.json at its first scoring run; a
//   later run with a different entry refuses to score.
// - Picks: a stock-month's "day" in the harness is its month; the ranking check uses every scored stock with both
//   closes (no $5 or sector rule: it checks the score, not the list).
// - Combined: VIX closes are dated by the exchange's own UTC offset (meta.gmtoffset); a ratio needs both closes on the
//   day. The fear flag of a row uses the ratio dated t; no ratio on t gives 0.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as E from "../src/lib/model-eval.ts";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const OUT = at("../src/lib/picks-models-results.ts");
const HASH_DIR = at("../data/cache/picks-models/");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
const IDS = { picks: "2026-12-07-picks-engine-harness", outlook: "2026-12-07-outlook-5d-harness", combined: "2026-12-07-combined-passed-signals-history" };

function guard(id) {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing`);
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(HASH_DIR, { recursive: true });
  const f = `${HASH_DIR}register-hash-${id}.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${id} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id, hash }));
  return hash;
}

// ------------------------------------------------------------------ rounding of harness reports for the file

const tOut = (t) => ({ n: t.n, mean: r6(t.mean), se: r6(t.se), t: r3(t.t), lag: t.lag, p: r6(t.p ?? E.pTwo(t.t)) });
const halfOut = (h) => ({ from: h.from, to: h.to, blocks: h.blocks, mean: r6(h.mean) });
const probOut = (p) => ({
  n: p.n,
  blocks: p.blocks,
  baseRate: r6(p.baseRate),
  brier: { model: r6(p.brier.model), comparator: r6(p.brier.comparator) },
  logLoss: { model: r6(p.logLoss.model), comparator: r6(p.logLoss.comparator) },
  gain: tOut(p.gain),
  early: halfOut(p.early),
  late: halfOut(p.late),
  calibration: { slope: r3(p.calibration.slope), intercept: r3(p.calibration.intercept) },
  buckets: p.buckets.map((b) => ({ lo: r6(b.lo), hi: r6(b.hi), n: b.n, meanP: r6(b.meanP), rate: r6(b.rate) })),
});
const rankOut = (r) => ({ days: r.days, picks: r.picks, cost: r.cost, excess: tOut(r.excess), hitRate: r6(r.hitRate), baseRate: r6(r.baseRate), pickMean: r6(r.pickMean), benchMean: r6(r.benchMean), early: halfOut(r.early), late: halfOut(r.late) });
const trialsOut = (n) => {
  const t = E.multipleTesting(n);
  return { tried: t.tried, tNeeded: r3(t.tNeeded), luckyBestT: r3(t.luckyBestT), words: t.words };
};
const pct = (x, d = 2) => (x == null ? "–" : `${(x * 100).toFixed(d)}%`);
const tt = (x) => (x == null ? "–" : x.toFixed(2));
const positive = (h) => h.mean != null && h.mean > 0;
const clears = (t, early, late) => t.mean != null && t.mean > 0 && t.t != null && t.t >= 2 && positive(early) && positive(late);

// ------------------------------------------------------------------ 1. the picks engine at 0.5%

async function scorePicks() {
  const hash = guard(IDS.picks);
  const P = await import("./backtest-picks-engine.mjs");
  const PE = await import("../src/lib/picks-engine.ts");
  const { panel, start, calendar } = await P.loadPanel();
  const prep = P.prepare(panel);
  const COST = 0.0025; // per unit of turnover (bought + sold): 0.5% a round trip
  const run = P.walk(panel, prep, { start, cost: COST });
  const cases = run.cases;
  const series = cases.map((c) => ({ key: c.month, v: c.buy - c.yard }));
  const t = E.neweyWest(series.map((x) => x.v), 2);
  const h = E.halves(series);
  const half = (xs) => ({ from: xs[0]?.key ?? null, to: xs.at(-1)?.key ?? null, blocks: xs.length, mean: xs.length ? xs.reduce((s, x) => s + x.v, 0) / xs.length : null });
  const early = half(h.early);
  const late = half(h.late);
  const av = E.neweyWest(cases.map((c) => c.yard - c.avoid), 2);
  log(`picks: ${cases.length} months, excess ${pct(t.mean)}/mo t ${tt(t.t)}; halves ${pct(early.mean)} ${pct(late.mean)}`);

  // The ranking check and calibration: every scored stock-month, the walk's own fit at each month-end.
  const rows = [];
  const scores = [];
  let acc = PE.emptyStats(PE.PICKS_RULE.readings);
  let added = 0;
  const L = calendar.length;
  for (let tIdx = start; tIdx + 1 < L; tIdx++) {
    while (added <= tIdx - 1) {
      const m = prep.months[added];
      if (m?.stats) acc = PE.addStats(acc, m.stats);
      added += 1;
    }
    const mo = prep.months[tIdx];
    if (!mo || acc.n < 1) continue;
    const fit = PE.solveRidge(acc, PE.PICKS_RULE.penalty);
    if (!fit) continue;
    const sc = PE.scoreRows(mo.z, mo.n, fit);
    for (let r = 0; r < mo.n; r++) {
      const si = mo.index[r];
      const a = panel.closes[si][tIdx];
      const b = panel.closes[si][tIdx + 1];
      if (!(a > 0 && b > 0)) continue;
      rows.push({ day: calendar[tIdx], symbol: panel.symbols[si], features: {}, exitDay: calendar[tIdx + 1], ret: b / a - 1 });
      scores.push(sc[r]);
    }
  }
  const ranking = E.evaluateRanking(rows, scores, { topK: 20, cost: 0.005, lag: 0 });
  // Calibration groups by within-month rank.
  const byMonth = new Map();
  rows.forEach((r, i) => {
    const a = byMonth.get(r.day) ?? [];
    a.push(i);
    byMonth.set(r.day, a);
  });
  const groups = Array.from({ length: 10 }, () => ({ n: 0, beat: 0, gap: 0 }));
  for (const ids of byMonth.values()) {
    const ranks = E.percentileRanks(ids.map((i) => scores[i]));
    const avg = ids.reduce((s, i) => s + rows[i].ret, 0) / ids.length;
    ids.forEach((i, q) => {
      const g = groups[Math.min(9, Math.floor((ranks[q] ?? 0.5) * 10))];
      g.n++;
      if (rows[i].ret > avg) g.beat++;
      g.gap += rows[i].ret - avg;
    });
  }
  const verdict = clears(t, early, late) ? "passed" : "did not pass";
  const why = [];
  if (!(t.mean > 0)) why.push(`the list trailed the average stock after the 0.5% round trip (${pct(t.mean)} a month)`);
  else if (!(t.t >= 2)) why.push(`its lead (${pct(t.mean)} a month) was ${tt(t.t)} standard errors, 2 needed`);
  if (!positive(early) || !positive(late)) why.push(`not ahead in both halves (${pct(early.mean)} then ${pct(late.mean)} a month)`);
  return {
    registerId: IDS.picks,
    status: "scored",
    generatedAt: new Date().toISOString(),
    entrySha256: hash,
    verdict,
    headline: `Picks engine at a 0.5% round-trip cost, ${cases.length} months (${cases[0]?.month} to ${cases.at(-1)?.month}): the 20-stock list was ${t.mean >= 0 ? "ahead of" : "behind"} the average stock by ${pct(Math.abs(t.mean))} a month (Newey-West t ${tt(t.t)}). Verdict: ${verdict}.`,
    why,
    cost: 0.005,
    months: cases.length,
    from: cases[0]?.month ?? null,
    to: cases.at(-1)?.month ?? null,
    excess: tOut({ ...t, p: E.pTwo(t.t) }),
    early: halfOut(early),
    late: halfOut(late),
    ahead: r6(cases.filter((c) => c.buy > c.yard).length / cases.length),
    avoid: { mean: r6(av.mean), t: r3(av.t) },
    ranking: rankOut(ranking),
    calibration: groups.map((g, k) => ({ group: k + 1, n: g.n, beat: r6(g.n ? g.beat / g.n : null), gap: r6(g.n ? g.gap / g.n : null) })),
    monthly: cases.map((c) => ({ month: c.month, list: r6(c.buy), average: r6(c.yard) })),
    trials: trialsOut(10),
  };
}

// ------------------------------------------------------------------ 2. the 5-session outlook

async function scoreOutlook() {
  const hash = guard(IDS.outlook);
  const B = await import("./backtest-drivers.mjs");
  const D = await import("../src/lib/drivers.ts");
  const reports = readdirSync(B.FINRA_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(B.FINRA_DIR + f, "utf8")));
  for (const r of reports) r.rows = Object.fromEntries(Object.entries(r.rows).map(([k, v]) => [B.norm(k), v]));
  const { stocks } = B.loadStocks();
  const spy = B.spySeries(`${B.CACHE}below-line-swing-yahoo-SPY.json`);
  const funds = new Map();
  for (const etf of new Set(Object.values(D.SECTOR_FUND))) {
    const f = B.fundSeries(`${B.CACHE}entry-oc-yahoo-${etf}.json`);
    if (f) funds.set(etf, f);
  }
  const spyDays = spy.b.days.filter((d) => d >= B.FIRST_SAMPLE && d <= B.CUTOFF);
  const sampleDays = spyDays.filter((_, i) => i % B.STEP === 0);
  const cal = B.loadCalendar("2022-01-01");
  const occ = B.loadOcc(sampleDays);
  const { rows, X } = B.buildObs({ stocks, spy, funds, reports, cal, occ, sampleDays });
  log(`outlook: ${rows.length} stock-dates`);
  const months = [...new Set(rows.map((o) => o.month))].sort();
  const k30 = D.HORIZONS.indexOf(30);
  let firstPredIdx = months.length;
  for (let mi = 0; mi < months.length; mi++) {
    const earlier = new Set(rows.filter((o) => o.month < months[mi] && o.exit[k30] < `${months[mi]}-01`).map((o) => o.month));
    if (earlier.size >= B.MIN_TRAIN_MONTHS) {
      firstPredIdx = mi;
      break;
    }
  }
  const k = D.HORIZONS.indexOf(5);
  const W = D.FEATURE_IDS.length;
  const model = B.walk({ rows, X, k, h: 5, months, firstPredIdx, cols: [...Array(W).keys()], withQuantiles: false });
  const er = rows.map((o) => ({ day: o.day, symbol: o.sym, features: {}, exitDay: o.exit[k], ret: o.ret[k], y: o.y[k] }));
  const prob = E.evaluateProbabilities(er, model.pred, model.base, { lag: 1 });
  const rank = E.evaluateRanking(er, model.pred, { topK: 20, cost: 0.005, lag: 0 });
  const a = clears(prob.gain, prob.early, prob.late) && prob.calibration.slope != null && prob.calibration.slope >= 0.8 && prob.calibration.slope <= 1.25;
  const b = clears(rank.excess, rank.early, rank.late);
  const verdict = a && b ? "passed" : a || b ? "passed in part" : "did not pass";
  const why = [];
  if (!a) why.push(`chance: Brier gain over the base rate ${prob.gain.mean?.toExponential(2) ?? "–"} (t ${tt(prob.gain.t)}), halves ${prob.early.mean?.toExponential(1) ?? "–"} / ${prob.late.mean?.toExponential(1) ?? "–"}, calibration slope ${r3(prob.calibration.slope) ?? "–"} (0.8–1.25 needed)`);
  if (!b) why.push(`ranking: top 20 after a 0.5% round trip ${pct(rank.excess.mean)} against the day's average over 5 sessions (t ${tt(rank.excess.t)}), halves ${pct(rank.early.mean)} / ${pct(rank.late.mean)}`);
  log(`outlook: ${verdict}; ${why.join("; ")}`);
  return {
    registerId: IDS.outlook,
    status: "scored",
    generatedAt: new Date().toISOString(),
    entrySha256: hash,
    verdict,
    headline: `Drivers 5-session outlook through the harness, ${prob.n.toLocaleString("en-US")} predictions over ${prob.blocks} months: chance ${a ? "passed" : "no edge"} (Brier gain t ${tt(prob.gain.t)}, slope ${tt(prob.calibration.slope)}); top 20 after a 0.5% round trip ${pct(rank.excess.mean)} vs the day's average (t ${tt(rank.excess.t)}). Verdict: ${verdict}.`,
    why,
    h: 5,
    probability: probOut(prob),
    ranking: rankOut(rank),
    parts: { a, b },
    trials: trialsOut(4),
  };
}

// ------------------------------------------------------------------ 3. the combined model of passed signals

function yahooCloses(file) {
  const j = JSON.parse(readFileSync(file, "utf8"));
  const r = j?.chart?.result?.[0];
  const off = (r?.meta?.gmtoffset ?? 0) * 1000;
  const close = r?.indicators?.quote?.[0]?.close ?? [];
  const out = new Map();
  (r?.timestamp ?? []).forEach((s, i) => {
    const c = close[i];
    if (c != null && Number.isFinite(c) && c > 0) out.set(new Date(s * 1000 + off).toISOString().slice(0, 10), c);
  });
  return out;
}

/** Fear flag per day: VIX9D / VIX at or above the 90th percentile of the previous 756 values (at least 252). */
function fearDays(cacheDir) {
  const a = yahooCloses(`${cacheDir}xasset-yahoo-VIX9D.json`);
  const b = yahooCloses(`${cacheDir}xasset-yahoo-VIX.json`);
  const days = [...a.keys()].filter((d) => b.has(d)).sort();
  const vals = days.map((d) => a.get(d) / b.get(d));
  const out = new Map();
  for (let i = 0; i < days.length; i++) {
    const lo = Math.max(0, i - 756);
    const n = i - lo;
    if (n < 252) continue;
    let below = 0;
    let eq = 0;
    for (let j = lo; j < i; j++) {
      if (vals[j] < vals[i]) below++;
      else if (vals[j] === vals[i]) eq++;
    }
    out.set(days[i], (below + eq / 2) / n >= 0.9 ? 1 : 0);
  }
  return out;
}

async function scoreCombined() {
  const hash = guard(IDS.combined);
  const S1 = await import("./backtest-squeeze.mjs");
  const S2 = await import("./backtest-squeeze-v2.mjs");
  const CL = await import("./catalyst-size-lib.mjs");
  const Q = await import("../src/lib/squeeze.ts");
  const V = await import("../src/lib/squeeze-v2.ts");
  const CS = await import("../src/lib/catalyst-size.ts");
  const cacheDir = at("../data/cache/");
  const FINRA_DIR = `${cacheDir}explosive/finra/`;
  const reports = readdirSync(FINRA_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(FINRA_DIR + f, "utf8")));
  for (const r of reports) r.rows = Object.fromEntries(Object.entries(r.rows).map(([k, v]) => [S1.norm(k), v]));
  const { stocks } = S1.loadStocks();
  const calAll = S1.loadCalendar("2008-01-01");
  const cal = new Map([...calAll].filter(([d]) => d >= "2021-06-01"));
  const { obs } = S2.buildObs(stocks, reports, cal);
  obs.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.sym < b.sym ? -1 : 1));
  log(`combined: ${obs.length} stock-dates`);
  const K = Q.TARGETS.findIndex((t) => t.id === "UP25_10");
  const bySym = new Map(stocks.map((s) => [s.sym, s]));

  // Catalyst size: every stock's past report events (repeats dropped), c_Y per year from all of them.
  const listings = new Map();
  for (const [d, set] of calAll) for (const sym of set) {
    const a = listings.get(sym);
    if (a) a.push(d);
    else listings.set(sym, [d]);
  }
  const events = new Map();
  const allEvents = [];
  for (const s of stocks) {
    const ls = listings.get(s.sym);
    if (!ls) continue;
    const { events: ev } = CL.stockEvents(s.sym, ls, { dates: s.b.days, close: s.b.close });
    events.set(s.sym, ev);
    allEvents.push(...ev);
  }
  const years = [...new Set(obs.map((o) => Number(o.day.slice(0, 4))))];
  const cY = CL.cByYear(allEvents, years);
  log(`combined: ${allEvents.length} report events; c_Y ${JSON.stringify(Object.fromEntries(Object.entries(cY).map(([y, c]) => [y, r3(c)])))}`);
  const fear = fearDays(cacheDir);

  // Features per row.
  const size = new Float64Array(obs.length).fill(Number.NaN);
  const listed = new Uint8Array(obs.length);
  const next10Of = new Map();
  for (let j = 0; j < obs.length; j++) {
    const o = obs[j];
    let next = next10Of.get(o.day);
    if (!next) {
      next = [];
      let d = o.day;
      for (let q = 0; q < 10; q++) {
        d = S1.addSessions(d, 1);
        next.push(d);
      }
      next10Of.set(o.day, next);
    }
    if (!next.some((d) => cal.get(d)?.has(o.sym) === true)) continue;
    listed[j] = 1;
    const s = bySym.get(o.sym);
    const i = s.idx.get(o.day);
    const V20 = CL.volAt(s.b.close, i + 1);
    const ev = (events.get(o.sym) ?? []).filter((e) => e.k + 1 <= i).map((e) => e.move);
    const { m8, m } = CS.typicalOf(ev);
    const c = cY[Number(o.day.slice(0, 4))];
    const sc = c == null ? null : CS.sizeScore(m8, m, V20, c);
    if (sc != null && Number.isFinite(sc)) size[j] = sc;
  }
  const byDay = new Map();
  obs.forEach((o, j) => {
    const a = byDay.get(o.day);
    if (a) a.push(j);
    else byDay.set(o.day, [j]);
  });
  const sizeRank = new Float64Array(obs.length);
  for (const ids of byDay.values()) {
    const has = ids.filter((j) => Number.isFinite(size[j]));
    const rk = E.percentileRanks(has.map((j) => size[j]));
    has.forEach((j, q) => (sizeRank[j] = Math.round((rk[q] ?? 0) * 10) / 10));
  }
  const fearOf = (day) => fear.get(day) ?? 0;
  const days = [...byDay.keys()].sort();
  const counts = { withListing: listed.reduce((s, x) => s + x, 0), withSize: [...size].filter(Number.isFinite).length, fearDates: days.filter((d) => fearOf(d) === 1).length, dates: days.length };
  log(`combined: ${JSON.stringify(counts)}`);

  const xs13 = obs.map((o, j) => [...o.x, sizeRank[j], fearOf(o.day)]);
  // Placebo: size ranks shuffled among each date's stocks; fear flags circularly shifted by half the dates.
  const rnd = Q.mulberry32(20261207);
  const plSize = new Float64Array(sizeRank);
  for (const d of days) {
    const ids = byDay.get(d);
    const vals = ids.map((j) => sizeRank[j]);
    for (let i = vals.length - 1; i > 0; i--) {
      const r = Math.floor(rnd() * (i + 1));
      [vals[i], vals[r]] = [vals[r], vals[i]];
    }
    ids.forEach((j, q) => (plSize[j] = vals[q]));
  }
  const shift = Math.floor(days.length / 2);
  const shiftedFear = new Map(days.map((d, q) => [d, fearOf(days[(q + shift) % days.length])]));
  const xsPl = obs.map((o, j) => [...o.x, plSize[j], shiftedFear.get(o.day)]);

  const er = obs.map((o) => {
    const s = bySym.get(o.sym);
    const i = s.idx.get(o.day);
    return { day: o.day, symbol: o.sym, features: {}, exitDay: o.exit[K], y: o.y[K], ret: s.b.close[i + 10] / s.b.close[i] - 1 };
  });
  const splits = E.walkForwardSplits(er, { minTrainBlocks: 12 });
  log(`combined: ${splits.length} predicted months (${splits[0]?.key} to ${splits.at(-1)?.key})`);
  const ys = er.map((r) => r.y);
  const grouped = (xs, name) => ({
    name,
    fit: (_rows, train) => {
      const mask = new Uint8Array(xs.length);
      for (const i of train) mask[i] = 1;
      const fit = V.fitLogisticMulti(V.groupRows(xs, ys, (i) => mask[i] === 1));
      lastFit[name] = fit;
      return (_r, i) => V.predict(fit, xs[i]);
    },
  });
  const lastFit = {};
  const pComb = E.walkForward(er, grouped(xs13, "combined"), splits);
  const pV2 = E.walkForward(er, grouped(obs.map((o) => o.x), "v2"), splits);
  const pBase = E.walkForward(er, E.baseRateModel(), splits);
  const pPl = E.walkForward(er, grouped(xsPl, "placebo"), splits);
  const vsV2 = E.evaluateProbabilities(er, pComb, pV2, { lag: 1 });
  const vsBase = E.evaluateProbabilities(er, pComb, pBase, { lag: 1 });
  const pl = E.evaluateProbabilities(er, pPl, pV2, { lag: 1 });
  const placeboPasses = clears(pl.gain, pl.early, pl.late);
  const slope = vsBase.calibration.slope;
  const okV2 = clears(vsV2.gain, vsV2.early, vsV2.late);
  const okBase = clears(vsBase.gain, vsBase.early, vsBase.late);
  const okSlope = slope != null && slope >= 0.8 && slope <= 1.25;
  const verdict = placeboPasses ? "void" : okV2 && okBase && okSlope ? "passed" : "did not pass";
  const why = [];
  if (placeboPasses) why.push("the shuffled inputs also beat squeeze-v2 alone, so the measure decided nothing");
  if (!okV2) why.push(`against squeeze-v2 alone: Brier gain ${vsV2.gain.mean?.toExponential(2) ?? "–"} a month (t ${tt(vsV2.gain.t)}), halves ${vsV2.early.mean?.toExponential(1) ?? "–"} / ${vsV2.late.mean?.toExponential(1) ?? "–"}`);
  if (!okBase) why.push(`against the base rate: Brier gain ${vsBase.gain.mean?.toExponential(2) ?? "–"} (t ${tt(vsBase.gain.t)})`);
  if (!okSlope) why.push(`calibration slope ${r3(slope) ?? "–"} outside 0.8–1.25`);
  // Top 20 per date, reported only.
  const rank = E.evaluateRanking(er, pComb, { topK: 20, cost: 0.005, lag: 1 });
  let pdates = 0;
  let prec = 0;
  let base = 0;
  const predBy = new Map();
  er.forEach((r, j) => {
    if (!Number.isFinite(pComb[j])) return;
    const a = predBy.get(r.day);
    if (a) a.push(j);
    else predBy.set(r.day, [j]);
  });
  for (const ids of predBy.values()) {
    if (ids.length < 20) continue;
    const top = [...ids].sort((a, b) => pComb[b] - pComb[a] || (er[a].symbol < er[b].symbol ? -1 : 1)).slice(0, 20);
    pdates++;
    prec += top.reduce((s, j) => s + er[j].y, 0) / 20;
    base += ids.reduce((s, j) => s + er[j].y, 0) / ids.length;
  }
  log(`combined: ${verdict}; ${why.join("; ")}`);
  const names = [...V.PART_KEYS, "sizeRank", "fear"];
  const lf = lastFit.combined;
  return {
    registerId: IDS.combined,
    status: "scored",
    generatedAt: new Date().toISOString(),
    entrySha256: hash,
    verdict,
    headline: `Combined passed signals (squeeze-v2 parts + catalyst size rank + short-end fear) for +25% within 10 sessions, ${vsV2.n.toLocaleString("en-US")} predictions over ${vsV2.blocks} months: against squeeze-v2 alone the Brier gain was ${vsV2.gain.mean?.toExponential(2) ?? "–"} a month (t ${tt(vsV2.gain.t)}); calibration slope ${tt(slope)}. Verdict: ${verdict}.`,
    why,
    rows: obs.length,
    inputs: names,
    predictedFrom: splits[0]?.key ?? null,
    predictedTo: splits.at(-1)?.key ?? null,
    vsV2: probOut(vsV2),
    vsBase: probOut(vsBase),
    placebo: { gain: tOut(pl.gain), early: halfOut(pl.early), late: halfOut(pl.late), passes: placeboPasses },
    top20: { dates: pdates, precision: r6(pdates ? prec / pdates : null), base: r6(pdates ? base / pdates : null), ranking: rankOut(rank) },
    weights: lf ? { month: splits.at(-1)?.key ?? null, names, w: lf.w.map(r6), a: r6(lf.a) } : null,
    counts,
    trials: trialsOut(1),
  };
}

// ------------------------------------------------------------------ the file

const EMPTY = (id) => ({ registerId: id, status: "not yet run", generatedAt: null, entrySha256: null, verdict: null, headline: "Registered; not scored yet.", why: [] });

async function main() {
  const part = process.argv[2];
  if (!["picks", "outlook", "combined"].includes(part)) throw new Error("usage: backtest-picks-models.mjs picks|outlook|combined");
  let current = null;
  if (existsSync(OUT)) {
    try {
      current = (await import(`${new URL("../src/lib/picks-models-results.ts", import.meta.url).href}?t=${Date.now()}`)).picksModelsResults;
    } catch {
      current = null;
    }
  }
  const out = {
    picks: current?.picks ?? { ...EMPTY(IDS.picks), cost: 0.005, months: 0, from: null, to: null, excess: null, early: null, late: null, ahead: null, avoid: null, ranking: null, calibration: [], monthly: [], trials: null },
    outlook: current?.outlook ?? { ...EMPTY(IDS.outlook), h: 5, probability: null, ranking: null, parts: null, trials: null },
    combined: current?.combined ?? { ...EMPTY(IDS.combined), rows: 0, inputs: [], predictedFrom: null, predictedTo: null, vsV2: null, vsBase: null, placebo: null, top20: null, weights: null, counts: null, trials: null },
  };
  if (part === "picks") out.picks = await scorePicks();
  if (part === "outlook") out.outlook = await scoreOutlook();
  if (part === "combined") out.combined = await scoreCombined();
  const header =
    "// Generated by scripts/backtest-picks-models.mjs. Do not edit by hand.\n" +
    "// Register entries 2026-12-07-picks-engine-harness, 2026-12-07-outlook-5d-harness and\n" +
    "// 2026-12-07-combined-passed-signals-history, scored through src/lib/model-eval.ts. History only. Not advice.\n" +
    'import type { CombinedHarness, OutlookHarness, PicksHarness, PicksModelsResults } from "./picks-models.ts";\n\n';
  writeFileSync(
    OUT,
    `${header}export const picksEngineHarness: PicksHarness = ${JSON.stringify(out.picks, null, 1)};\n\n` +
      `export const outlookHarness: OutlookHarness = ${JSON.stringify(out.outlook, null, 1)};\n\n` +
      `export const combinedHarness: CombinedHarness = ${JSON.stringify(out.combined, null, 1)};\n\n` +
      "export const picksModelsResults: PicksModelsResults = { picks: picksEngineHarness, outlook: outlookHarness, combined: combinedHarness };\n",
  );
  log(out[part].headline);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
