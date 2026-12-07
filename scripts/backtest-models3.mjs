// Scores the three entries registered 2026-12-07 for the model upgrade (brief models3), each ONCE:
//   2026-12-07-big-move-either-way-history  passed readings + a swing baseline, chance of a 25% move either way
//   2026-12-07-combined-regime-history      does the combined passed model's edge depend on VIX >= 20 / SPY < 200d
//   2026-12-07-picks-boosted-trees-holdout  the Picks list from small boosted trees, held-out 2021-12 on
// Writes src/lib/model-upgrade-results.ts. Reads only caches (no host). Loaders and walks of the original tests are
// imported by export; the two pieces that could not be imported (the combined model's feature build inside
// scripts/backtest-picks-models.mjs, and the picks walk with a pluggable score) are copied, and each copy is checked
// against the original's stored or live output before anything is scored (the script refuses on a mismatch).
//
//   node --max-old-space-size=6144 --experimental-strip-types scripts/backtest-models3.mjs moves|picks
//
// Choices the entries left to the script, fixed before any outcome was computed:
// - Each entry's SHA-256 is written to data/cache/models3/register-hash-<id>.json at its first scoring run; a later
//   run with a different entry refuses to score.
// - Big move: a row whose 20-session swing cannot be read (a zero or missing return) is left out of every model and
//   comparator alike, and the count is reported.
// - Regime: the stored combined figure has 6 decimals, so the reproduction check rounds the recomputed gain to 6
//   decimals before the 1e-9 comparison, and also requires the same row and month counts.
// - Picks: a stock-month's score from the trees uses that month's standardised readings exactly as the ridge does.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as E from "../src/lib/model-eval.ts";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const OUT = at("../src/lib/model-upgrade-results.ts");
const HASH_DIR = at("../data/cache/models3/");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
const IDS = { big: "2026-12-07-big-move-either-way-history", regime: "2026-12-07-combined-regime-history", boost: "2026-12-07-picks-boosted-trees-holdout" };
const T_BIG = 2.24;
const T_REGIME = 2.24;
const T_BOOST = 2.39;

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

const tOut = (t) => ({ n: t.n, mean: r6(t.mean), se: r6(t.se), t: r3(t.t), lag: t.lag, p: r6(t.p ?? E.pTwo(t.t)) });
const halfOut = (h) => ({ from: h.from, to: h.to, blocks: h.blocks, mean: r6(h.mean) });
const probOut = (p) => ({
  n: p.n,
  blocks: p.blocks,
  baseRate: r6(p.baseRate),
  brier: { model: r6(p.brier.model), comparator: r6(p.brier.comparator) },
  gain: tOut(p.gain),
  early: halfOut(p.early),
  late: halfOut(p.late),
  calibration: { slope: r3(p.calibration.slope), intercept: r3(p.calibration.intercept) },
  buckets: p.buckets.map((b) => ({ lo: r6(b.lo), hi: r6(b.hi), n: b.n, meanP: r6(b.meanP), rate: r6(b.rate) })),
});
const trialsOut = (n) => {
  const t = E.multipleTesting(n);
  return { tried: t.tried, tNeeded: r3(t.tNeeded), luckyBestT: r3(t.luckyBestT), words: t.words };
};
const pct = (x, d = 2) => (x == null ? "–" : `${(x * 100).toFixed(d)}%`);
const tt = (x) => (x == null ? "–" : x.toFixed(2));
const positive = (h) => h.mean != null && h.mean > 0;
const clearsAt = (bar) => (t, early, late) => t.mean != null && t.mean > 0 && t.t != null && t.t >= bar && positive(early) && positive(late);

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

/** Copied from scripts/backtest-picks-models.mjs fearDays (not exported there): VIX9D / VIX at its 90th percentile. */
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

/** The latest value dated on or before `day` from a sorted [day, value] list (binary search). */
function asOf(sorted, day) {
  let lo = 0;
  let hi = sorted.length - 1;
  let k = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (sorted[m][0] <= day) {
      k = m;
      lo = m + 1;
    } else hi = m - 1;
  }
  return k;
}

/** HAC (Newey-West, Bartlett) slope of g on a 0/1 regime, in date order. */
function regimeSlope(g, R, lag = 1) {
  const n = g.length;
  const on = [];
  const off = [];
  g.forEach((v, i) => (R[i] ? on : off).push(v));
  if (!on.length || !off.length) return { b: null, t: null, on: on.length, off: off.length, gainOn: null, gainOff: null };
  const mOn = on.reduce((s, x) => s + x, 0) / on.length;
  const mOff = off.reduce((s, x) => s + x, 0) / off.length;
  const b = mOn - mOff;
  const rBar = R.reduce((s, x) => s + x, 0) / n;
  const x = R.map((r) => r - rBar);
  const a = mOff;
  const u = g.map((v, i) => x[i] * (v - a - b * R[i]));
  const sxx = x.reduce((s, v) => s + v * v, 0);
  let S = 0;
  for (let i = 0; i < n; i++) S += u[i] * u[i];
  for (let k = 1; k <= lag; k++) {
    let c = 0;
    for (let i = k; i < n; i++) c += u[i] * u[i - k];
    S += 2 * (1 - k / (lag + 1)) * c;
  }
  const se = Math.sqrt((S * n) / (n - 2)) / sxx;
  return { b, t: se > 0 ? b / se : null, on: on.length, off: off.length, gainOn: mOn, gainOff: mOff };
}

// ------------------------------------------------------------------ 1 + 2. big move either way, and the regime check

async function scoreMoves() {
  const hashBig = guard(IDS.big);
  const hashReg = guard(IDS.regime);
  const S1 = await import("./backtest-squeeze.mjs");
  const S2 = await import("./backtest-squeeze-v2.mjs");
  const CL = await import("./catalyst-size-lib.mjs");
  const Q = await import("../src/lib/squeeze.ts");
  const V = await import("../src/lib/squeeze-v2.ts");
  const CS = await import("../src/lib/catalyst-size.ts");
  const stored = (await import("../src/lib/picks-models-results.ts")).combinedHarness;
  const cacheDir = at("../data/cache/");
  const FINRA_DIR = `${cacheDir}explosive/finra/`;
  const reports = readdirSync(FINRA_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(FINRA_DIR + f, "utf8")));
  for (const r of reports) r.rows = Object.fromEntries(Object.entries(r.rows).map(([k, v]) => [S1.norm(k), v]));
  const { stocks } = S1.loadStocks();
  const calAll = S1.loadCalendar("2008-01-01");
  const cal = new Map([...calAll].filter(([d]) => d >= "2021-06-01"));
  const { obs } = S2.buildObs(stocks, reports, cal);
  obs.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.sym < b.sym ? -1 : 1));
  log(`moves: ${obs.length} stock-dates`);
  const K = Q.TARGETS.findIndex((t) => t.id === "UP25_10");
  const bySym = new Map(stocks.map((s) => [s.sym, s]));

  // ---- the combined model's features, copied from scripts/backtest-picks-models.mjs scoreCombined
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
  const fear = fearDays(cacheDir);
  const size = new Float64Array(obs.length).fill(Number.NaN);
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

  // ---- 2. the regime check: reproduce the combined model, then split its per-date edge by regime
  const xs13 = obs.map((o, j) => [...o.x, sizeRank[j], fearOf(o.day)]);
  const erU = obs.map((o) => ({ day: o.day, symbol: o.sym, features: {}, exitDay: o.exit[K], y: o.y[K] }));
  const ysU = erU.map((r) => r.y);
  const grouped = (xs, ys, name, last) => ({
    name,
    fit: (_rows, train) => {
      const mask = new Uint8Array(xs.length);
      for (const i of train) mask[i] = 1;
      const fit = V.fitLogisticMulti(V.groupRows(xs, ys, (i) => mask[i] === 1));
      if (last) last[name] = fit;
      return (_r, i) => V.predict(fit, xs[i]);
    },
  });
  const splitsU = E.walkForwardSplits(erU, { minTrainBlocks: 12 });
  const pComb = E.walkForward(erU, grouped(xs13, ysU, "combined"), splitsU);
  const pBaseU = E.walkForward(erU, E.baseRateModel(), splitsU);
  const repro = E.evaluateProbabilities(erU, pComb, pBaseU, { lag: 1 });
  const reproduced = {
    ok: repro.n === stored.vsBase?.n && repro.blocks === stored.vsBase?.blocks && stored.vsBase?.gain?.mean != null && Math.abs(r6(repro.gain.mean) - stored.vsBase.gain.mean) <= 1e-9,
    n: repro.n,
    mean: r6(repro.gain.mean),
    stored: stored.vsBase?.gain?.mean ?? null,
  };
  log(`regime: reproduction ${reproduced.ok ? "OK" : "FAILED"} (n ${repro.n} vs ${stored.vsBase?.n}, gain ${reproduced.mean} vs ${reproduced.stored})`);
  if (!reproduced.ok) throw new Error("the combined model was not reproduced; refusing to score the regime entry");
  const gBy = new Map();
  erU.forEach((r, j) => {
    if (!Number.isFinite(pComb[j]) || !Number.isFinite(pBaseU[j])) return;
    const g = E.brier(pBaseU[j], r.y) - E.brier(pComb[j], r.y);
    const c = gBy.get(r.day) ?? { s: 0, n: 0 };
    c.s += g;
    c.n++;
    gBy.set(r.day, c);
  });
  const pdays = [...gBy.keys()].sort();
  const g = pdays.map((d) => gBy.get(d).s / gBy.get(d).n);
  const vix = [...yahooCloses(`${cacheDir}xasset-yahoo-VIX.json`)].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const spyRaw = JSON.parse(readFileSync(`${cacheDir}below-line-swing-yahoo-SPY.json`, "utf8")).filter((x) => x[1] > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const flags = {
    vix20: pdays.map((d) => {
      const k = asOf(vix, d);
      if (k < 0) throw new Error(`no VIX close on or before ${d}`);
      return vix[k][1] >= 20 ? 1 : 0;
    }),
    spy200: pdays.map((d) => {
      const k = asOf(spyRaw, d);
      if (k < 199) throw new Error(`no 200 SPY closes before ${d}`);
      let s = 0;
      for (let q = k - 199; q <= k; q++) s += spyRaw[q][1];
      return spyRaw[k][1] < s / 200 ? 1 : 0;
    }),
  };
  const WORDS = { vix20: "when fear was high (VIX at 20 or more)", spy200: "when the market was falling (SPY below its 200-day average)" };
  const hN = Math.floor(pdays.length / 2);
  const shift = Math.floor(pdays.length / 2);
  const judge = (R) => {
    const all = regimeSlope(g, R);
    const e = regimeSlope(g.slice(0, hN), R.slice(0, hN));
    const l = regimeSlope(g.slice(hN), R.slice(hN));
    const few = all.on < 15 || all.off < 15 || e.on < 5 || e.off < 5 || l.on < 5 || l.off < 5;
    const depends = !few && all.t != null && Math.abs(all.t) >= T_REGIME && e.b != null && l.b != null && Math.sign(e.b) === Math.sign(all.b) && Math.sign(l.b) === Math.sign(all.b);
    return { all, e, l, few, depends };
  };
  const regimes = Object.keys(flags).map((id) => {
    const R = flags[id];
    const real = judge(R);
    const shifted = R.map((_, q) => R[(q + shift) % R.length]);
    const pl = judge(shifted);
    const verdict = real.few ? "too few to tell" : pl.depends ? "void" : real.depends ? "depends" : "no dependence";
    log(`regime ${id}: on ${real.all.on} off ${real.all.off}, b ${real.all.b?.toExponential(2)} t ${tt(real.all.t)}, halves ${real.e.b?.toExponential(1)} / ${real.l.b?.toExponential(1)}; placebo t ${tt(pl.all.t)} -> ${verdict}`);
    return { id, words: WORDS[id], datesOn: real.all.on, datesOff: real.all.off, gainOn: r6(real.all.gainOn), gainOff: r6(real.all.gainOff), b: r6(real.all.b), t: r3(real.all.t), earlyB: r6(real.e.b), lateB: r6(real.l.b), placeboT: r3(pl.all.t), verdict };
  });
  const dep = regimes.filter((x) => x.verdict === "depends").length;
  const regVerdict = dep === 2 ? "passed" : dep === 1 ? "passed in part" : regimes.every((x) => x.verdict === "too few to tell") ? "too few to tell" : regimes.every((x) => x.verdict === "void") ? "void" : "did not pass";
  const regime = {
    registerId: IDS.regime,
    status: "scored",
    generatedAt: new Date().toISOString(),
    entrySha256: hashReg,
    verdict: regVerdict,
    headline: `Combined passed-signals chance by market regime, ${pdays.length} predicted dates (${pdays[0]} to ${pdays.at(-1)}): ${regimes.map((x) => `${x.words}: edge ${x.gainOn?.toExponential(1) ?? "–"} vs ${x.gainOff?.toExponential(1) ?? "–"} otherwise (${x.datesOn} and ${x.datesOff} dates, t ${tt(x.t)}), ${x.verdict}`).join("; ")}. Verdict: ${regVerdict}.`,
    why: regimes.filter((x) => x.verdict !== "depends").map((x) => `${x.words}: ${x.verdict} (t ${tt(x.t)}, ${T_REGIME} needed; halves ${x.earlyB ?? "–"} / ${x.lateB ?? "–"})`),
    dates: pdays.length,
    reproduced,
    regimes,
    trials: trialsOut(2),
  };

  // ---- 1. big move either way
  const keep = [];
  const lvc = new Float64Array(obs.length).fill(Number.NaN);
  const cheapBrk = new Uint8Array(obs.length);
  const cheap = new Uint8Array(obs.length);
  const yBig = new Uint8Array(obs.length);
  const yUp = new Uint8Array(obs.length);
  const yDown = new Uint8Array(obs.length);
  const exit10 = new Array(obs.length);
  for (let j = 0; j < obs.length; j++) {
    const o = obs[j];
    const s = bySym.get(o.sym);
    const i = s.idx.get(o.day);
    const c = s.b.close;
    const v = s.b.volume;
    const sd = CL.volAt(c, i + 1);
    if (sd != null && sd > 0 && Number.isFinite(sd)) {
      lvc[j] = Math.round(Math.log(sd) * 4) / 4 + 3;
      keep.push(j);
    }
    cheap[j] = c[i] < 10 ? 1 : 0;
    if (c[i] >= 1 && c[i] < 10 && i >= 62) {
      let high = true;
      for (let q = i - 62; q < i; q++) if (c[q] > c[i]) high = false;
      let dv = 0;
      for (let q = i - 20; q <= i - 1; q++) dv += c[q] * v[q];
      if (high && c[i] * v[i] >= 3 * (dv / 20)) cheapBrk[j] = 1;
    }
    let up = 0;
    let down = 0;
    for (let q = i + 1; q <= i + 10; q++) {
      if (c[q] >= 1.25 * c[i]) up = 1;
      if (c[q] <= 0.75 * c[i]) down = 1;
    }
    yUp[j] = up;
    yDown[j] = down;
    yBig[j] = up || down ? 1 : 0;
    exit10[j] = s.b.days[i + 10];
  }
  const dropped = obs.length - keep.length;
  log(`big: ${keep.length} rows kept, ${dropped} without a swing reading`);
  // Sub-arrays over the kept rows.
  const ko = keep.map((j) => obs[j]);
  const base3 = keep.map((j) => [lvc[j], lvc[j] * lvc[j], cheap[j]]);
  const passed13 = keep.map((j) => [...obs[j].x, sizeRank[j], cheapBrk[j]]);
  const x16 = keep.map((_, q) => [...base3[q], ...passed13[q]]);
  const rnd = Q.mulberry32(20261213);
  const kByDay = new Map();
  ko.forEach((o, q) => {
    const a = kByDay.get(o.day);
    if (a) a.push(q);
    else kByDay.set(o.day, [q]);
  });
  const plPassed = passed13.map((x) => x);
  for (const d of [...kByDay.keys()].sort()) {
    const ids = kByDay.get(d);
    const vals = ids.map((q) => passed13[q]);
    for (let i = vals.length - 1; i > 0; i--) {
      const r = Math.floor(rnd() * (i + 1));
      [vals[i], vals[r]] = [vals[r], vals[i]];
    }
    ids.forEach((q, k) => (plPassed[q] = vals[k]));
  }
  const x16pl = keep.map((_, q) => [...base3[q], ...plPassed[q]]);
  const rowsFor = (y) => keep.map((j, q) => ({ day: ko[q].day, symbol: ko[q].sym, features: {}, exitDay: exit10[j], y: y[j] }));
  const erB = rowsFor(yBig);
  const splitsB = E.walkForwardSplits(erB, { minTrainBlocks: 12, embargoDays: 14 });
  log(`big: ${splitsB.length} predicted months (${splitsB[0]?.key} to ${splitsB.at(-1)?.key})`);
  const ysB = erB.map((r) => r.y);
  const last = {};
  const pM = E.walkForward(erB, grouped(x16, ysB, "model", last), splitsB);
  const pV = E.walkForward(erB, grouped(base3, ysB, "vol"), splitsB);
  const pB = E.walkForward(erB, E.baseRateModel(), splitsB);
  const pPl = E.walkForward(erB, grouped(x16pl, ysB, "placebo"), splitsB);
  const vsVol = E.evaluateProbabilities(erB, pM, pV, { lag: 1 });
  const vsBase = E.evaluateProbabilities(erB, pM, pB, { lag: 1 });
  const pl = E.evaluateProbabilities(erB, pPl, pV, { lag: 1 });
  const bigLabels = erB.reduce((s, r, q) => s + (Number.isFinite(pM[q]) && r.y === 1 ? 1 : 0), 0);
  const clears = clearsAt(T_BIG);
  const okVol = clears(vsVol.gain, vsVol.early, vsVol.late);
  const okBase = clears(vsBase.gain, vsBase.early, vsBase.late);
  const slope = vsBase.calibration.slope;
  const okSlope = slope != null && slope >= 0.8 && slope <= 1.25;
  const placeboPasses = clears(pl.gain, pl.early, pl.late);
  const bigVerdict = bigLabels < 1000 ? "too few to tell" : placeboPasses ? "void" : okVol && okBase && okSlope ? "passed" : "did not pass";
  const why = [];
  if (bigLabels < 1000) why.push(`only ${bigLabels} big moves among the predicted rows (1,000 needed)`);
  if (placeboPasses) why.push("the shuffled readings also beat the swing baseline, so the measure decided nothing");
  if (!okVol) why.push(`against recent swing and price alone: Brier gain ${vsVol.gain.mean?.toExponential(2) ?? "–"} a month (t ${tt(vsVol.gain.t)}, ${T_BIG} needed), halves ${vsVol.early.mean?.toExponential(1) ?? "–"} / ${vsVol.late.mean?.toExponential(1) ?? "–"}`);
  if (!okBase) why.push(`against the base rate: Brier gain ${vsBase.gain.mean?.toExponential(2) ?? "–"} (t ${tt(vsBase.gain.t)})`);
  if (!okSlope) why.push(`calibration slope ${r3(slope) ?? "–"} outside 0.8–1.25`);
  log(`big: ${bigVerdict}; vs vol t ${tt(vsVol.gain.t)}, vs base t ${tt(vsBase.gain.t)}, slope ${tt(slope)}, placebo t ${tt(pl.gain.t)}`);

  // Reported only: each side, fitted on its own label against the swing baseline.
  const side = (y, name) => {
    const er = rowsFor(y);
    const ys = er.map((r) => r.y);
    const sp = E.walkForwardSplits(er, { minTrainBlocks: 12, embargoDays: 14 });
    const a = E.walkForward(er, grouped(x16, ys, `${name}-model`), sp);
    const b = E.walkForward(er, grouped(base3, ys, `${name}-vol`), sp);
    const ev = E.evaluateProbabilities(er, a, b, { lag: 1 });
    return { rate: r6(ev.baseRate), gain: tOut(ev.gain) };
  };
  const sides = { up: side(yUp, "up"), down: side(yDown, "down") };
  log(`big: sides up t ${tt(sides.up.gain.t)}, down t ${tt(sides.down.gain.t)}`);
  // Reported only: the top tenth each date.
  const predBy = new Map();
  erB.forEach((r, q) => {
    if (!Number.isFinite(pM[q])) return;
    const a = predBy.get(r.day);
    if (a) a.push(q);
    else predBy.set(r.day, [q]);
  });
  let tdates = 0;
  const acc = { up: 0, down: 0, big: 0, allUp: 0, allDown: 0, allBig: 0 };
  for (const ids of predBy.values()) {
    const k = Math.floor(ids.length / 10);
    if (k < 1) continue;
    const top = [...ids].sort((a, b) => pM[b] - pM[a] || (erB[a].symbol < erB[b].symbol ? -1 : 1)).slice(0, k);
    tdates++;
    const share = (xs, y) => xs.reduce((s, q) => s + y[keep[q]], 0) / xs.length;
    acc.up += share(top, yUp);
    acc.down += share(top, yDown);
    acc.big += share(top, yBig);
    acc.allUp += share(ids, yUp);
    acc.allDown += share(ids, yDown);
    acc.allBig += share(ids, yBig);
  }
  const topTenth = { dates: tdates, ...Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, r6(tdates ? v / tdates : null)])) };
  const names = ["swing (log, centred)", "swing squared", "price under $10", ...V.PART_KEYS, "sizeRank", "under $10 breakout on volume"];
  const lf = last.model;
  const bigMove = {
    registerId: IDS.big,
    status: "scored",
    generatedAt: new Date().toISOString(),
    entrySha256: hashBig,
    verdict: bigVerdict,
    headline: `Chance of a 25% move either way within 10 sessions from passed readings, ${vsVol.n.toLocaleString("en-US")} predictions over ${vsVol.blocks} months (${splitsB[0]?.key} to ${splitsB.at(-1)?.key}): against recent swing and price alone the Brier gain was ${vsVol.gain.mean?.toExponential(2) ?? "–"} a month (t ${tt(vsVol.gain.t)}, ${T_BIG} needed); against the base rate ${vsBase.gain.mean?.toExponential(2) ?? "–"} (t ${tt(vsBase.gain.t)}); calibration slope ${tt(slope)}. Verdict: ${bigVerdict}.`,
    why,
    rows: keep.length,
    dropped,
    bigLabels,
    predictedFrom: splitsB[0]?.key ?? null,
    predictedTo: splitsB.at(-1)?.key ?? null,
    vsVol: probOut(vsVol),
    vsBase: probOut(vsBase),
    placebo: { gain: tOut(pl.gain), early: halfOut(pl.early), late: halfOut(pl.late), passes: placeboPasses },
    sides,
    topTenth,
    weights: lf ? { month: splitsB.at(-1)?.key ?? null, names, w: lf.w.map(r6), a: r6(lf.a) } : null,
    trials: trialsOut(2),
  };
  return { bigMove, regime };
}

// ------------------------------------------------------------------ 3. the Picks list from boosted trees

async function scoreBoost() {
  const hash = guard(IDS.boost);
  const P = await import("./backtest-picks-engine.mjs");
  const PE = await import("../src/lib/picks-engine.ts");
  const MB = await import("../src/lib/model-boost.ts");
  const { panel, calendar } = await P.loadPanel();
  const prep = P.prepare(panel);
  const COST = 0.0025;
  const start = calendar.indexOf("2021-12");
  if (start < 0) throw new Error("2021-12 is not in the calendar");
  const K = PE.PICKS_RULE.readings;
  const L = calendar.length;
  const { closes, sectors, symbols, floor } = panel;
  const symIndex = panel.symIndex;

  /** A copy of backtest-picks-engine.mjs walk() with the score supplied by scoreAt(t, mo). */
  function walkWith(scoreAt) {
    let buy = [];
    let avoid = [];
    const cases = [];
    for (let t = start; t <= L - 1; t++) {
      const mo = prep.months[t];
      if (!mo) continue;
      const scores = scoreAt(t, mo);
      if (!scores) continue;
      const cands = new Array(mo.n);
      for (let r = 0; r < mo.n; r++) {
        const si = mo.index[r];
        const p = floor[si][t];
        cands[r] = { symbol: symbols[si], sector: sectors[si], score: scores[r], price: p != null && Number.isFinite(p) ? p : null };
      }
      PE.sortScored(cands);
      const month = calendar[t];
      const b = PE.stepList(buy, cands, month, "buy", COST);
      const a = PE.stepList(avoid, cands, month, "avoid", 0);
      if (t + 1 >= L) break;
      const ret = (sym) => {
        const cl = closes[symIndex.get(sym)];
        const p = cl[t];
        const q = cl[t + 1];
        return p != null && q != null && p > 0 && q > 0 ? q / p - 1 : null;
      };
      const mb = PE.drift(b.holdings, ret);
      const ma = PE.drift(a.holdings, ret);
      cases.push({ month: calendar[t + 1], t, buy: mb.gross - b.cost, avoid: ma.gross, yard: prep.yard[t] });
      buy = mb.holdings;
      avoid = ma.holdings;
    }
    return cases;
  }

  // Ridge, the engine unchanged, and the self-check of the copy.
  const ridgeRun = P.walk(panel, prep, { start, cost: COST });
  const ridgeAcc = [];
  {
    let acc = PE.emptyStats(K);
    for (let m = 0; m < L; m++) {
      ridgeAcc.push(acc);
      if (prep.months[m]?.stats) acc = PE.addStats(acc, prep.months[m].stats);
    }
  }
  const ridgeCopy = walkWith((t, mo) => {
    const acc = ridgeAcc[t];
    if (acc.n < 1) return null;
    return PE.scoreRows(mo.z, mo.n, PE.solveRidge(acc, PE.PICKS_RULE.penalty));
  });
  let maxDiff = 0;
  if (ridgeCopy.length !== ridgeRun.cases.length) throw new Error(`self-check: ${ridgeCopy.length} months against ${ridgeRun.cases.length}`);
  ridgeCopy.forEach((c, k) => (maxDiff = Math.max(maxDiff, Math.abs(c.buy - ridgeRun.cases[k].buy), Math.abs(c.avoid - ridgeRun.cases[k].avoid))));
  log(`boost: self-check ${ridgeCopy.length} months, max difference ${maxDiff}`);
  if (!(maxDiff <= 1e-12)) throw new Error("self-check failed: the copied walk does not reproduce the engine's walk; refusing to score");

  // Training rows by month, binned once; the placebo's y shuffled within each month (seed 20261211).
  const prnd = MB.mulberry32(20261211);
  const monthRows = [];
  for (let m = 0; m < L; m++) {
    const r = prep.months[m]?.rows;
    if (!r) {
      monthRows.push(null);
      continue;
    }
    const yp = Float64Array.from(r.y);
    for (let i = yp.length - 1; i > 0; i--) {
      const q = Math.floor(prnd() * (i + 1));
      [yp[i], yp[q]] = [yp[q], yp[i]];
    }
    monthRows.push({ X: MB.binRows(r.z, r.n, K), y: r.y, yp, n: r.n });
  }
  const fitAt = (t, shuffled, fitNo) => {
    let n = 0;
    for (let m = 0; m <= t - 2; m++) if (monthRows[m]) n += monthRows[m].n;
    const X = new Uint8Array(n * K);
    const y = new Float64Array(n);
    let o = 0;
    for (let m = 0; m <= t - 2; m++) {
      const r = monthRows[m];
      if (!r) continue;
      X.set(r.X, o * K);
      y.set(shuffled ? r.yp : r.y, o);
      o += r.n;
    }
    const t0 = Date.now();
    const model = MB.fitBoost(X, y, n, K, 20261210 + fitNo);
    log(`boost: fit ${shuffled ? "placebo " : ""}${calendar[t]} on ${n} rows in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    return { model, rows: n };
  };
  const boostScorer = (shuffled, fitsOut) => {
    let cur = null;
    let fitNo = 0;
    return (t, mo) => {
      if ((t - start) % 12 === 0 || !cur) {
        const f = fitAt(t, shuffled, fitNo++);
        cur = f.model;
        if (fitsOut) fitsOut.push({ month: calendar[t], rows: f.rows, splits: MB.splitCounts(f.model) });
      }
      return MB.predictBoost(cur, MB.binRows(mo.z, mo.n, K), mo.n);
    };
  };
  const fits = [];
  const scoreCache = new Map();
  const realScorer = boostScorer(false, fits);
  const boostCases = walkWith((t, mo) => {
    const s = realScorer(t, mo);
    scoreCache.set(t, s);
    return s;
  });
  const momCases = walkWith((_t, mo) => {
    const s = new Float64Array(mo.n);
    for (let r = 0; r < mo.n; r++) s[r] = mo.z[r * K];
    return s;
  });
  const plCases = walkWith(boostScorer(true, null));
  const ridgeCases = ridgeRun.cases;
  const stats = (cases) => {
    const xs = cases.map((c) => ({ key: c.month, v: c.buy - c.yard }));
    const t = E.neweyWest(xs.map((x) => x.v), 2);
    const h = E.halves(xs);
    const m = (a) => (a.length ? a.reduce((s, x) => s + x.v, 0) / a.length : null);
    return { mean: r6(t.mean), t: r3(t.t), early: r6(m(h.early)), late: r6(m(h.late)), _t: t, _e: m(h.early), _l: m(h.late) };
  };
  const sB = stats(boostCases);
  const sR = stats(ridgeCases);
  const sM = stats(momCases);
  const sP = stats(plCases);
  const pass = (s) => s._t.mean != null && s._t.mean > 0 && s._t.t != null && s._t.t >= T_BOOST && s._e > 0 && s._l > 0;
  const paired = (a, b) => {
    const t = E.neweyWest(a.map((c, k) => c.buy - b[k].buy), 2);
    return { mean: r6(t.mean), t: r3(t.t) };
  };
  if (momCases.length !== boostCases.length || ridgeCases.length !== boostCases.length) throw new Error("the three lists cover different months");
  const vsRidge = paired(boostCases, ridgeCases);
  const vsMom = paired(boostCases, momCases);
  const okA = pass(sB);
  const okB = sB._t.mean > sR._t.mean && sB._t.mean > sM._t.mean;
  const plPasses = pass(sP);
  const verdict = plPasses ? "void" : okA && okB ? "passed" : "did not pass";
  const why = [];
  if (plPasses) why.push("the trees fitted to shuffled outcomes also passed, so the measure decided nothing");
  if (!okA) why.push(`the boosted list was ${pct(sB._t.mean)} a month against the average stock after the 0.5% round trip (t ${tt(sB._t.t)}, ${T_BOOST} needed; halves ${pct(sB._e)} / ${pct(sB._l)})`);
  if (!okB) why.push(`it did not beat both the current list (${pct(sR._t.mean)}) and plain momentum (${pct(sM._t.mean)})`);
  const av = E.neweyWest(boostCases.map((c) => c.yard - c.avoid), 2);
  // Ten within-month score groups of the trees, every stock with both closes.
  const groups = Array.from({ length: 10 }, () => ({ n: 0, beat: 0, gap: 0 }));
  for (const [t, sc] of scoreCache) {
    const mo = prep.months[t];
    if (t + 1 >= L) continue;
    const ids = [];
    const rets = [];
    for (let r = 0; r < mo.n; r++) {
      const cl = closes[mo.index[r]];
      const a = cl[t];
      const b = cl[t + 1];
      if (a != null && b != null && a > 0 && b > 0) {
        ids.push(r);
        rets.push(b / a - 1);
      }
    }
    if (!ids.length) continue;
    const avg = rets.reduce((s, x) => s + x, 0) / rets.length;
    const ranks = E.percentileRanks(ids.map((r) => sc[r]));
    ids.forEach((_, q) => {
      const gr = groups[Math.min(9, Math.floor((ranks[q] ?? 0.5) * 10))];
      gr.n++;
      if (rets[q] > avg) gr.beat++;
      gr.gap += rets[q] - avg;
    });
  }
  log(`boost: ${verdict}; boost ${pct(sB._t.mean)} t ${tt(sB._t.t)}, ridge ${pct(sR._t.mean)}, mom ${pct(sM._t.mean)}, placebo t ${tt(sP._t.t)}`);
  const strip = (s) => ({ mean: s.mean, t: s.t, early: s.early, late: s.late });
  return {
    registerId: IDS.boost,
    status: "scored",
    generatedAt: new Date().toISOString(),
    entrySha256: hash,
    verdict,
    headline: `Picks list from small boosted trees, held out ${boostCases[0]?.month} to ${boostCases.at(-1)?.month} (${boostCases.length} months) after a 0.5% round trip: ${pct(sB._t.mean)} a month against the average stock (Newey-West t ${tt(sB._t.t)}, ${T_BOOST} needed), against ${pct(sR._t.mean)} for the current ridge list and ${pct(sM._t.mean)} for plain momentum. Verdict: ${verdict}.`,
    why,
    months: boostCases.length,
    from: boostCases[0]?.month ?? null,
    to: boostCases.at(-1)?.month ?? null,
    cost: 0.005,
    boost: strip(sB),
    ridge: strip(sR),
    mom: strip(sM),
    placebo: { ...strip(sP), passes: plPasses },
    vsRidge,
    vsMom,
    avoid: { mean: r6(av.mean), t: r3(av.t) },
    selfCheck: { maxDiff, months: ridgeCopy.length },
    fits,
    groups: groups.map((x, k) => ({ group: k + 1, n: x.n, beat: r6(x.n ? x.beat / x.n : null), gap: r6(x.n ? x.gap / x.n : null) })),
    monthly: boostCases.map((c, k) => ({ month: c.month, boost: r6(c.buy), ridge: r6(ridgeCases[k].buy), mom: r6(momCases[k].buy), average: r6(c.yard) })),
    trials: trialsOut(3),
  };
}

// ------------------------------------------------------------------ the file

const EMPTY = (id) => ({ registerId: id, status: "not yet run", generatedAt: null, entrySha256: null, verdict: null, headline: "Registered; not scored yet.", why: [] });

async function main() {
  const part = process.argv[2];
  if (!["moves", "picks"].includes(part)) throw new Error("usage: backtest-models3.mjs moves|picks");
  let current = null;
  if (existsSync(OUT)) {
    try {
      current = (await import(`${new URL("../src/lib/model-upgrade-results.ts", import.meta.url).href}?t=${Date.now()}`)).upgradeResults;
    } catch {
      current = null;
    }
  }
  const out = {
    bigMove: current?.bigMove ?? { ...EMPTY(IDS.big), rows: 0, dropped: 0, bigLabels: 0, predictedFrom: null, predictedTo: null, vsVol: null, vsBase: null, placebo: null, sides: null, topTenth: null, weights: null, trials: null },
    boost: current?.boost ?? { ...EMPTY(IDS.boost), months: 0, from: null, to: null, cost: 0.005, boost: null, ridge: null, mom: null, placebo: null, vsRidge: null, vsMom: null, avoid: null, selfCheck: null, fits: [], groups: [], monthly: [], trials: null },
    regime: current?.regime ?? { ...EMPTY(IDS.regime), dates: 0, reproduced: null, regimes: [], trials: null },
  };
  if (part === "moves") Object.assign(out, await scoreMoves());
  if (part === "picks") out.boost = await scoreBoost();
  const header =
    "// Generated by scripts/backtest-models3.mjs. Do not edit by hand.\n" +
    "// Register entries 2026-12-07-big-move-either-way-history, 2026-12-07-combined-regime-history and\n" +
    "// 2026-12-07-picks-boosted-trees-holdout, scored once through src/lib/model-eval.ts. History only. Not advice.\n" +
    'import type { BigMoveRun, BoostRun, RegimeRun, UpgradeResults } from "./model-upgrade.ts";\n\n';
  writeFileSync(
    OUT,
    `${header}export const bigMoveResults: BigMoveRun = ${JSON.stringify(out.bigMove, null, 1)};\n\n` +
      `export const boostResults: BoostRun = ${JSON.stringify(out.boost, null, 1)};\n\n` +
      `export const regimeResults: RegimeRun = ${JSON.stringify(out.regime, null, 1)};\n\n` +
      "export const upgradeResults: UpgradeResults = { bigMove: bigMoveResults, boost: boostResults, regime: regimeResults };\n",
  );
  if (part === "moves") log(out.bigMove.headline, "\n", out.regime.headline);
  else log(out.boost.headline);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
