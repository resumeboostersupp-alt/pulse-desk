// Shared code for the two corrected "hints" tests registered on 2026-12-02:
//   2026-12-02-xasset-swing-within-v2  (scripts/backtest-swing-within-v2.mjs)
//   2026-12-02-xasset-flip-recal-v2    (scripts/backtest-flip-recal-v2.mjs)
//
// Imports scripts/xasset-hints-lib.mjs unchanged (data rules, records, month tables, the registered gap and SE)
// and adds only what the corrected entries define, as laid out in research/void-tests-redesign-2026-12-02.md:
//   sessionsLeftDow   the 364-day day-of-week session rate, 182-day minimum, weekday fallback (no holiday branch)
//   shift engine      the studentized circular-shift reference (offsets 24..M-24 only; Q at floor/ceil positions)
//   long-memory nulls kind 'ar3' (three AR(1) parts + white noise, grid fit, 400-month burn-in) and
//                     kind 'fd' (fractional noise d = 0.35, 900 moving-average weights, unit variance)
//   imBlocks          the fixed-block (Ibragimov-Mueller) t, reported only
//   unit checks       run by each script before anything is scored
// Reads only cached files (through xasset-hints-lib.mjs). No network.
import * as X from "./xasset-hints-lib.mjs";

const { dayNum, mean, sdOf } = X;

// ---------------------------------------------------------------- sessions left (flip-recal-v2)
const dowOf = (n) => (((n + 4) % 7) + 7) % 7; // 0 Sunday .. 6 Saturday (1970-01-01 was a Thursday)
const isoOf = (n) => new Date(n * 86400000).toISOString().slice(0, 10);

/**
 * left(t) as registered in 2026-12-02-xasset-flip-recal-v2. dates: every valid session date of the series, ascending.
 * breakMonths: Set of month numbers (X.monthNum) that are reset breaks; their days are left out of both counts, as are
 * days before the series' first valid close. weekdayFallback(day): the registered weekday count, used when fewer than
 * 182 days remain in the 364-day window. Otherwise left(t) = sum of r_w(d) over every calendar day d after t's date
 * up to the last calendar day of t's month, with r_w = sessions on weekday w / days of weekday w in the window.
 */
export function sessionsLeftDow(dates, breakMonths, weekdayFallback) {
  const isSession = new Set(dates.map(dayNum));
  const first = dayNum(dates[0]);
  const cache = new Map();
  let fallbacks = 0;
  function monthInfo(ym) {
    let v = cache.get(ym);
    if (v) return v;
    const m0 = dayNum(`${ym}-01`);
    const [y, m] = ym.split("-").map(Number);
    const mEnd = dayNum(new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10));
    const days = new Array(7).fill(0);
    const ses = new Array(7).fill(0);
    let covered = 0;
    for (let d = m0 - 364; d < m0; d++) {
      if (d < first) continue;
      if (breakMonths.has(X.monthNum(isoOf(d)))) continue;
      covered++;
      days[dowOf(d)]++;
      if (isSession.has(d)) ses[dowOf(d)]++;
    }
    v = { ok: covered >= 182, rate: days.map((c, w) => (c ? ses[w] / c : 0)), mEnd, covered };
    cache.set(ym, v);
    return v;
  }
  const left = (day) => {
    const info = monthInfo(day.slice(0, 7));
    if (!info.ok) {
      fallbacks++;
      return weekdayFallback(day);
    }
    let s = 0;
    for (let d = dayNum(day) + 1; d <= info.mEnd; d++) s += info.rate[dowOf(d)];
    return s;
  };
  left.info = (day) => monthInfo(day.slice(0, 7));
  left.fallbacks = () => fallbacks;
  return left;
}

/** Unit checks for sessionsLeftDow: the weekday fallback against hand counts, and the rule on a synthetic Mon-Fri calendar. */
export function checkSessionsLeft(weekdaysLeft) {
  const hand = [["1960-01-04", 19], ["1969-12-01", 22], ["2007-01-04", 19], ["2026-11-27", 1], ["2026-02-02", 19]];
  const handOut = hand.map(([day, want]) => ({ day, want, got: weekdaysLeft(day) }));
  for (const h of handOut) if (h.got !== h.want) throw new Error(`Unit check: weekdays left from ${h.day} is ${h.got}, not ${h.want}. Stop.`);
  // A synthetic Mon-Fri calendar 2001-01-01..2004-12-31 with no holidays: r_w = 1 on weekdays, 0 at weekends, so the
  // day-of-week rule must equal the weekday count to the month's last weekday on every session from 2002 on.
  const dates = [];
  for (let d = dayNum("2001-01-01"); d <= dayNum("2004-12-31"); d++) if (dowOf(d) !== 0 && dowOf(d) !== 6) dates.push(isoOf(d));
  const left = sessionsLeftDow(dates, new Set(), weekdaysLeft);
  let compared = 0;
  let worst = 0;
  for (const day of dates) {
    if (day < "2002-01-01") continue;
    worst = Math.max(worst, Math.abs(left(day) - weekdaysLeft(day)));
    compared++;
  }
  if (worst > 1e-9) throw new Error(`Unit check: day-of-week rule differs from the weekday count on a Mon-Fri calendar by ${worst}. Stop.`);
  return { handCounts: handOut, monFriSessionsCompared: compared, monFriWorstDifference: worst, pass: true };
}

// ---------------------------------------------------------------- the studentized circular-shift engine (swing-within-v2)
/** Offsets that may enter a reference for a sample of M calendar months: 24..M-24 (never 0-23 or M-23..M-1). */
export const shiftOffsets = (M) => {
  const out = [];
  for (let s = 24; s <= M - 24; s++) out.push(s);
  return out;
};
/** Reference quantiles exactly as registered: sorted ascending, Q_hi at floor(0.975 (n-1)), Q_lo at ceil(0.025 (n-1)). */
export function refQuantiles(ts) {
  const v = ts.filter((t) => t != null && Number.isFinite(t)).sort((a, b) => a - b);
  const n = v.length;
  if (!n) return { n: 0, qLo: null, qHi: null };
  return { n, qLo: v[Math.ceil(0.025 * (n - 1))], qHi: v[Math.floor(0.975 * (n - 1))] };
}
export function decide(t, q) {
  return {
    clearUp: t != null && q.qHi != null && t >= 2 && t >= q.qHi,
    clearDown: t != null && q.qLo != null && t <= -2 && t <= q.qLo,
  };
}
/** Unit check: no reference built by shiftOffsets contains offsets 0-23 or M-23..M-1. */
export function checkShiftOffsets(Ms) {
  for (const M of Ms) {
    const off = shiftOffsets(M);
    if (off.some((s) => s < 24 || s > M - 24)) throw new Error(`Unit check: shift offsets for M = ${M} include a forbidden offset. Stop.`);
    if (off[0] !== 24 || off.at(-1) !== M - 24) throw new Error(`Unit check: shift offsets for M = ${M} do not run 24..M-24. Stop.`);
  }
  return { checked: Ms, pass: true };
}

/**
 * A sample for the within-series gap: base observations [{i, m, below}] (x supplied separately, aligned with base),
 * the month tables (for shifted labels), the calendar range [m0, m1], and an optional labelOk(i, mp) filter applied
 * to shifted label months (the strictly unseen arm drops a label from an excluded index-month).
 * shift(s): s = 0 is the real alignment (state at m-1 from base); s >= 24 gives each observation the state of index i
 * at m' = m0 + ((m - 1 - m0 + s) mod M). Returns a compiled structure; stat(sh, x) gives Dbar, SE and t exactly as
 * withinGap() in xasset-hints-lib.mjs.
 */
export function makeSample(base, tables, m0, m1, labelOk = null) {
  const M = m1 - m0 + 1;
  const nIdx = Math.max(...base.map((o) => o.i), 0) + 1;
  const monthOf = Int32Array.from(base.map((o) => o.m - m0));
  function shift(s) {
    const idx = [];
    const code = [];
    for (let k = 0; k < base.length; k++) {
      const o = base[k];
      let st;
      if (s === 0) st = o.below;
      else {
        const mp = m0 + ((((o.m - 1 - m0 + s) % M) + M) % M);
        st = tables[o.i].state.get(mp);
        if (st === undefined) continue;
        if (labelOk && !labelOk(o.i, mp)) continue;
      }
      idx.push(k);
      code.push(o.i * 2 + st);
    }
    const count = new Float64Array(nIdx * 2);
    for (const c of code) count[c]++;
    const enters = new Uint8Array(nIdx);
    let K = 0;
    for (let i = 0; i < nIdx; i++) if (count[2 * i] >= 12 && count[2 * i + 1] >= 12) { enters[i] = 1; K++; }
    return { s, idx: Int32Array.from(idx), code: Int32Array.from(code), count, enters, K };
  }
  const sums = new Float64Array(nIdx * 2);
  const c = new Float64Array(M);
  /** withinGap() on a compiled shift. noGap: return the SE only (the gap is not formed). */
  function stat(sh, x, noGap = false) {
    if (!sh.K) return null;
    sums.fill(0);
    for (let k = 0; k < sh.idx.length; k++) sums[sh.code[k]] += x[sh.idx[k]];
    const meanOf = (g) => sums[g] / sh.count[g];
    c.fill(0);
    for (let k = 0; k < sh.idx.length; k++) {
      const g = sh.code[k];
      const i = g >> 1;
      if (!sh.enters[i]) continue;
      const v = (x[sh.idx[k]] - meanOf(g)) / sh.count[g] / sh.K;
      c[monthOf[sh.idx[k]]] += g & 1 ? v : -v;
    }
    const gam = new Float64Array(25);
    for (let l = 0; l <= 24; l++) {
      let g = 0;
      for (let m = l; m < M; m++) g += c[m] * c[m - l];
      gam[l] = g;
    }
    const V = (L) => {
      let v = gam[0];
      for (let l = 1; l <= L; l++) v += 2 * (1 - l / (L + 1)) * gam[l];
      return v;
    };
    const se12 = Math.sqrt(Math.max(0, V(12)));
    const se24 = Math.sqrt(Math.max(0, V(24)));
    const se = Math.max(se12, se24);
    if (noGap) return { K: sh.K, se, se12, se24 };
    let Dbar = 0;
    for (let i = 0; i < nIdx; i++) if (sh.enters[i]) Dbar += meanOf(2 * i + 1) - meanOf(2 * i);
    Dbar /= sh.K;
    return { K: sh.K, Dbar, se, se12, se24, t: se > 0 ? Dbar / se : null, t12: se12 > 0 ? Dbar / se12 : null, t24: se24 > 0 ? Dbar / se24 : null };
  }
  const offsets = shiftOffsets(M);
  let compiled = null;
  return {
    M,
    m0,
    m1,
    base,
    offsets,
    shift,
    stat,
    /** Precompile every reference shift (for the synthetic nulls, where the same label structure is scored many times). */
    compile() {
      if (!compiled) compiled = offsets.map((s) => shift(s));
      return compiled;
    },
    /** t for every reference shift (compiled if available), with Dbar; s = 0 is never included. */
    refStats(x) {
      const list = compiled ?? offsets.map((s) => shift(s));
      return list.map((sh) => ({ s: sh.s, ...(stat(sh, x) ?? { K: 0, Dbar: null, se: null, t: null }) }));
    },
  };
}

/** Effective number of independent shifts: n / (1 + 2 x sum of lag autocorrelations of Dbar_s, summed while >= 0.05). */
export function effectiveShifts(dbars) {
  const v = dbars.filter((d) => d != null);
  const n = v.length;
  if (n < 3) return { n, sumRho: null, lagsUsed: 0, effective: null };
  const m = mean(v);
  const g0 = v.reduce((a, b) => a + (b - m) ** 2, 0);
  let sum = 0;
  let lags = 0;
  for (let l = 1; l < n; l++) {
    let g = 0;
    for (let k = l; k < n; k++) g += (v[k] - m) * (v[k - l] - m);
    const r = g / g0;
    if (r < 0.05) break;
    sum += r;
    lags = l;
  }
  return { n, sumRho: sum, lagsUsed: lags, effective: n / (1 + 2 * sum) };
}

// ---------------------------------------------------------------- fixed blocks (reported only)
const T975 = { 1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228, 11: 2.201 };
/** Ibragimov-Mueller fixed-block t: q equal calendar blocks; index gaps need >= 6 below and >= 6 above in a block. */
export function imBlocks(obs, x, m0, m1, q) {
  const M = m1 - m0 + 1;
  const ests = [];
  for (let b = 0; b < q; b++) {
    const a0 = m0 + Math.floor((b * M) / q);
    const a1 = m0 + Math.floor(((b + 1) * M) / q) - 1;
    const per = new Map();
    obs.forEach((o, k) => {
      if (o.m < a0 || o.m > a1) return;
      let p = per.get(o.i);
      if (!p) per.set(o.i, (p = { B: [], A: [] }));
      (o.below ? p.B : p.A).push(x[k]);
    });
    const ds = [];
    for (const p of per.values()) if (p.B.length >= 6 && p.A.length >= 6) ds.push(mean(p.B) - mean(p.A));
    if (ds.length) ests.push(mean(ds));
  }
  if (ests.length < 3) return { blocks: q, blocksWithEstimate: ests.length, mean: null, t: null, df: null, critical: null, clearUp: false, clearDown: false };
  const t = mean(ests) / (sdOf(ests) / Math.sqrt(ests.length));
  const df = ests.length - 1;
  const crit = T975[df] ?? null;
  return { blocks: q, blocksWithEstimate: ests.length, mean: mean(ests), t, df, critical: crit, clearUp: crit != null && t >= crit, clearDown: crit != null && t <= -crit };
}

// ---------------------------------------------------------------- long-memory synthetic nulls (swing-within-v2 P3)
export const ACF_LAGS = [1, 2, 3, 6, 9, 12, 18, 24, 36, 48];
/** Swing-only statistics of the real month tables (never paired with the states): per-index mean and SD, pooled ACF, rho. */
export function swingStats(tables) {
  const mu = tables.map((tb) => mean([...tb.x.values()]));
  const sd = tables.map((tb) => sdOf([...tb.x.values()]));
  const acf = (lag) => {
    let sxy = 0;
    let sxx = 0;
    let syy = 0;
    tables.forEach((tb, i) => {
      for (const [m, x] of tb.x) {
        const x2 = tb.x.get(m + lag);
        if (x2 === undefined) continue;
        sxy += (x - mu[i]) * (x2 - mu[i]);
        sxx += (x - mu[i]) ** 2;
        syy += (x2 - mu[i]) ** 2;
      }
    });
    return sxy / Math.sqrt(sxx * syy);
  };
  const target = ACF_LAGS.map(acf);
  let cs = 0;
  let cn = 0;
  for (let a = 0; a < tables.length; a++)
    for (let b = a + 1; b < tables.length; b++) {
      let sxy = 0;
      let sxx = 0;
      let syy = 0;
      let n = 0;
      for (const [m, x] of tables[a].x) {
        const y = tables[b].x.get(m);
        if (y === undefined) continue;
        sxy += (x - mu[a]) * (y - mu[b]);
        sxx += (x - mu[a]) ** 2;
        syy += (y - mu[b]) ** 2;
        n++;
      }
      if (n > 60) {
        cs += sxy / Math.sqrt(sxx * syy);
        cn++;
      }
    }
  return { mu, sd, target, rho: cs / cn, pairs: cn };
}
/** Least-squares fit of acf(l) = sum w_j phi_j^l (w >= 0, sum w <= 1; the rest white noise), phis on 0.300..0.995 step 0.005. */
export function fitArMix(target) {
  const PH = Array.from({ length: 140 }, (_, k) => (300 + 5 * k) / 1000);
  const det3 = (M) => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  let best = null;
  for (const p1 of PH.filter((p) => p < 0.8))
    for (const p2 of PH.filter((p) => p >= 0.8 && p < 0.96))
      for (const p3 of PH.filter((p) => p >= 0.96)) {
        const A = ACF_LAGS.map((l) => [p1 ** l, p2 ** l, p3 ** l]);
        const ata = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
        const atb = [0, 0, 0];
        A.forEach((r, k) => {
          for (let i = 0; i < 3; i++) {
            atb[i] += r[i] * target[k];
            for (let j = 0; j < 3; j++) ata[i][j] += r[i] * r[j];
          }
        });
        const D = det3(ata);
        if (Math.abs(D) < 1e-14) continue;
        const w = [0, 1, 2].map((cIdx) => det3(ata.map((row, i) => row.map((v, j) => (j === cIdx ? atb[i] : v)))) / D);
        if (w.some((v) => v < 0) || w[0] + w[1] + w[2] > 1) continue;
        const err = A.reduce((s, r, k) => s + (r[0] * w[0] + r[1] * w[1] + r[2] * w[2] - target[k]) ** 2, 0);
        if (!best || err < best.err) best = { err, phi: [p1, p2, p3], w };
      }
  best.white = 1 - best.w.reduce((a, b) => a + b, 0);
  best.fitted = ACF_LAGS.map((l) => best.w.reduce((s, w, j) => s + w * best.phi[j] ** l, 0));
  return best;
}
export const gaussOf = (r) => Math.sqrt(-2 * Math.log(Math.max(r(), 1e-300))) * Math.cos(2 * Math.PI * r());
/**
 * A unit-variance long-memory series generator over NM months (index 0 = first burn-in month); only months from
 * `keepFrom` on are returned filled (the draws are the same either way). kind 'ar3': three AR(1) parts plus white
 * noise with the fitted weights, started at zero (the burn-in covers the start). kind 'fd': fractional noise,
 * psi_0 = 1, psi_k = psi_(k-1) (k - 1 + d) / k for k < 900, rescaled so the sum of squares is 1.
 */
export function longMemoryNull(kind, { fit = null, d = 0.35, NM, keepFrom = 0 }) {
  if (kind === "ar3") {
    const sw = fit.w.map(Math.sqrt);
    const sq = fit.phi.map((p) => Math.sqrt(1 - p * p));
    const wn = Math.sqrt(Math.max(0, fit.white));
    return (r) => {
      const out = new Float64Array(NM);
      const comps = [0, 0, 0];
      for (let t = 0; t < NM; t++) {
        let v = wn * gaussOf(r);
        for (let j = 0; j < 3; j++) {
          comps[j] = fit.phi[j] * comps[j] + sq[j] * gaussOf(r);
          v += sw[j] * comps[j];
        }
        out[t] = v;
      }
      return out;
    };
  }
  if (kind === "fd") {
    const a = [1];
    for (let k = 1; k < 900; k++) a.push((a[k - 1] * (k - 1 + d)) / k);
    const norm = Math.sqrt(a.reduce((x, y) => x + y * y, 0));
    const psi = Float64Array.from(a.map((x) => x / norm));
    const L = psi.length;
    return (r) => {
      const w = new Float64Array(NM + L);
      for (let k = 0; k < w.length; k++) w[k] = gaussOf(r);
      const out = new Float64Array(NM);
      for (let t = keepFrom; t < NM; t++) {
        let v = 0;
        const top = t + L - 1;
        for (let k = 0; k < L; k++) v += psi[k] * w[top - k];
        out[t] = v;
      }
      return out;
    };
  }
  throw new Error(`Unknown null kind ${kind}.`);
}
