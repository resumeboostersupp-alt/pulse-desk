// sig2 (2026-12-23, signals audit round 2 of 20): the history test of register entry 2026-12-08-sig-12-finra-short-volume
// (family signals-2026-12-08), with the scoring choices of 2026-12-23-sig2-sig12-scoring-choices, both entered before
// this script read any outcome. Writes src/lib/sig2/sig12-results.ts.
//
//   node --max-old-space-size=8192 --experimental-strip-types scripts/backtest-sig12-shortvol.mjs
//
// Reads only caches already on this machine: FINRA's daily short-sale volume files (data/cache/squeeze-shortvol, one per
// session since 2021-05, fetched once by scripts/fetch-finra-shortvol-history.mjs) and the daily Yahoo bars the squeeze
// tests read (data/cache/cheap-stocks-yahoo-*.json through scripts/backtest-squeeze.mjs loadStocks, so the rows are
// built by the same code). No request is made. Every choice below is in the scoring-choices entry:
// - z on session t = (share_t - mean) / sd over the stock's own shares on the 60 FINRA sessions before t (50 needed,
//   sd > 0); share = short volume / total volume (total > 0).
// - Eligible on t: a bar on t, close of $1 or more, 20-session mean dollar volume of $5M or more, and bars on the next
//   six NYSE sessions with no gap. The $300M floor is not applied: the cache holds no point-in-time share counts.
// - Each eligible session t: deciles of z (at least 100 names); label = close(t+6) / close(t+1) - 1 (the file for t is
//   published after the close; entry at the t+1 close).
// - Inference: one formation a week (the first FINRA session of each ISO week), so the 5-session windows never overlap.
//   Net spread = mean(bottom decile) - mean(top decile) - 1.0% (0.5% round trip on each leg). Long-only: mean(bottom)
//   - same-date mean of every eligible name - 0.5%. t = mean / (sd / sqrt(n)) over the weeks of each half.
// - Halves by formation date: 2021-07-01..2023-09-30 and 2023-10-01..2025-11-30. Weeks after 2025-11 are not used.
// - Family primary p: the larger of the two halves' two-sided normal p (both must hold), as the family's other scripts.
// - Placebo: z shuffled across the eligible names within each formation date (mulberry32, seed 20261223 + path), 200
//   paths; VOID when more than 7% reach |t| > 2 in a half or more than 1% pass both halves.
// - Survivorship (the entry's kill): the bars are today's listings only and no delisted names can be joined, so the
//   result is "history, survivors only" and cannot pass, whatever it shows.
// - Deflated Sharpe (Bailey and Lopez de Prado 2014) of the weekly net spread, N = 500 (the whole-register count of
//   parts, m6-register-fdr m), the variance of the trial Sharpes taken as 1 / weeks.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { nextSession } from "../src/lib/nyse-calendar.ts";
import { loadStocks } from "./backtest-squeeze.mjs";

export const ID = "2026-12-08-sig-12-finra-short-volume";
export const CHOICES_ID = "2026-12-23-sig2-sig12-scoring-choices";
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const SV_DIR = at("../data/cache/squeeze-shortvol/");
const HASH_DIR = at("../data/cache/signals-family/");
const OUT = at("../src/lib/sig2/sig12-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
const mean = (xs) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
export const HISTORY_N = 60;
export const HISTORY_MIN = 50;
export const MIN_NAMES = 100;
export const DV_MIN = 5e6;
export const COST_LEG = 0.005;
export const HALVES = [["2021-07-01", "2023-09-30"], ["2023-10-01", "2025-11-30"]];
export const PLACEBO_PATHS = 200;
export const PLACEBO_SEED = 20261223;
export const DSR_N = 500;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function guard(ids) {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const out = {};
  for (const id of ids) {
    const e = reg.find((x) => x.id === id);
    if (!e) throw new Error(`register entry ${id} is missing`);
    const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
    mkdirSync(HASH_DIR, { recursive: true });
    const f = `${HASH_DIR}register-hash-${id}.json`;
    if (existsSync(f)) {
      const stored = JSON.parse(readFileSync(f, "utf8"));
      if (stored.hash !== hash) throw new Error(`register entry ${id} changed since the first run (${stored.at}); refusing to score`);
    } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id, hash }));
    out[id] = hash;
  }
  return out;
}

/** Mean, simple t and n of a series. */
export function tOf(xs) {
  const n = xs.length;
  const m = mean(xs);
  if (n < 3) return { n, mean: m, t: null };
  const v = xs.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1);
  return { n, mean: m, t: v > 0 ? m / Math.sqrt(v / n) : null };
}

/** Newey-West t (Bartlett weights) for overlapping horizons. */
export function nwT(xs, lag) {
  const n = xs.length;
  if (n < 3) return { n, mean: mean(xs), t: null };
  const m = mean(xs);
  const e = xs.map((x) => x - m);
  let v = e.reduce((a, x) => a + x * x, 0) / n;
  for (let l = 1; l <= Math.min(lag, n - 1); l++) {
    let c = 0;
    for (let k = l; k < n; k++) c += e[k] * e[k - l];
    v += 2 * (1 - l / (lag + 1)) * (c / n);
  }
  const se = v > 0 ? Math.sqrt(v / n) : null;
  return { n, mean: m, t: se ? m / se : null };
}

/** Two-sided normal p (Abramowitz-Stegun 26.2.17). */
export function pTwo(t) {
  if (t == null || !Number.isFinite(t)) return null;
  const z = Math.abs(t);
  const k = 1 / (1 + 0.2316419 * z);
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const q = d * k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
  return Math.min(1, 2 * q);
}
/** Standard normal CDF. */
const phi = (z) => (z >= 0 ? 1 - pTwo(z) / 2 : pTwo(z) / 2);
/** Inverse standard normal CDF (Acklam), 0 < p < 1. */
function invPhi(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - lo) return -invPhi(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
export { invPhi, phi };

/** Deflated Sharpe ratio of a weekly series, N trials, trial-Sharpe variance 1/T. */
export function deflatedSharpe(xs, N) {
  const T = xs.length;
  if (T < 10) return null;
  const m = mean(xs);
  const s = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (T - 1));
  if (!(s > 0)) return null;
  const sr = m / s;
  const sk = xs.reduce((a, x) => a + ((x - m) / s) ** 3, 0) / T;
  const ku = xs.reduce((a, x) => a + ((x - m) / s) ** 4, 0) / T;
  const g = 0.5772156649;
  const sr0 = Math.sqrt(1 / T) * ((1 - g) * invPhi(1 - 1 / N) + g * invPhi(1 - 1 / (N * Math.E)));
  const den = Math.sqrt(Math.max(1e-12, 1 - sk * sr + ((ku - 1) / 4) * sr * sr));
  const z = ((sr - sr0) * Math.sqrt(T - 1)) / den;
  return { sr: r6(sr), sr0: r6(sr0), dsr: r3(phi(z)), weeks: T };
}

/** ISO week key of a YYYY-MM-DD day. */
export function isoWeek(day) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3); // the Thursday of its week
  const y = d.getUTCFullYear();
  const w = 1 + Math.floor((d.getTime() - Date.UTC(y, 0, 1, 12)) / (7 * 86_400_000));
  return `${y}-W${String(w).padStart(2, "0")}`;
}

/**
 * z of every (stock, FINRA session) with enough own history. `svDays` sorted; `sv` day -> rows (sym -> [short, total]).
 * Returns sym -> Map(day -> z).
 */
export function zScores(syms, svDays, sv) {
  const out = new Map();
  for (const s of syms) {
    const share = svDays.map((d) => {
      const r = sv.get(d)?.[s];
      return r && r[1] > 0 && r[0] >= 0 ? r[0] / r[1] : null;
    });
    const z = new Map();
    for (let k = HISTORY_N; k < svDays.length; k++) {
      if (share[k] == null) continue;
      const h = share.slice(k - HISTORY_N, k).filter((x) => x != null);
      if (h.length < HISTORY_MIN) continue;
      const m = mean(h);
      const sd = Math.sqrt(h.reduce((a, x) => a + (x - m) ** 2, 0) / (h.length - 1));
      if (!(sd > 0)) continue;
      z.set(svDays[k], (share[k] - m) / sd);
    }
    out.set(s, z);
  }
  return out;
}

const sessionsAhead = (day, n) => {
  let d = day;
  for (let k = 0; k < n; k++) d = nextSession(d);
  return d;
};

/** One formation day's cross-section: names with z and labels at horizons 1, 5, 20 (entry t+1). */
export function crossSection(stocks, zs, t) {
  const want = [1, 5, 20].map((h) => sessionsAhead(t, 1 + h));
  const t1 = nextSession(t);
  const out = [];
  for (const s of stocks) {
    const z = zs.get(s.sym)?.get(t);
    const i = s.idx.get(t);
    if (i == null) continue;
    const c = s.b.close;
    if (!(c[i] >= 1) || !(s.dv20[i] >= DV_MIN)) continue;
    if (s.b.days[i + 1] !== t1) continue;
    const y = want.map((d, k) => {
      const j = i + 1 + [1, 5, 20][k];
      return s.b.days[j] === d && c[i + 1] > 0 && c[j] > 0 ? c[j] / c[i + 1] - 1 : null;
    });
    if (y[1] == null) continue;
    out.push({ sym: s.sym, z: z ?? null, close: c[i], y });
  }
  return out;
}

/** Deciles over the names with a z: bottom (lowest z) and top, and the same-date mean of every eligible name. */
export function decileSpread(rows, k = 1, zOf = (r) => r.z) {
  const withZ = rows.filter((r) => zOf(r) != null && r.y[k] != null);
  if (withZ.length < MIN_NAMES) return null;
  const sorted = [...withZ].sort((a, b) => zOf(a) - zOf(b) || (a.sym < b.sym ? -1 : 1));
  const q = Math.floor(sorted.length / 10);
  const bottom = sorted.slice(0, q);
  const top = sorted.slice(sorted.length - q);
  const all = rows.filter((r) => r.y[k] != null);
  const mb = mean(bottom.map((r) => r.y[k]));
  const mt = mean(top.map((r) => r.y[k]));
  const mu = mean(all.map((r) => r.y[k]));
  return { n: withZ.length, gross: mb - mt, net: mb - mt - 2 * COST_LEG, longOnly: mb - mu - COST_LEG, bottom, top };
}

const inHalf = (d, [a, b]) => d >= a && d <= b;

function main() {
  const hashes = guard([ID, CHOICES_ID]);
  log("loading bars");
  const { stocks, listed } = loadStocks();
  log(`${stocks.length} of ${listed} stocks`);
  const files = readdirSync(SV_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  const sv = new Map();
  for (const f of files) {
    const j = JSON.parse(readFileSync(SV_DIR + f, "utf8"));
    if (j.rows) sv.set(j.day, j.rows);
  }
  const svDays = [...sv.keys()].sort();
  log(`${svDays.length} FINRA sessions ${svDays[0]}..${svDays[svDays.length - 1]}`);
  const zs = zScores(stocks.map((s) => s.sym), svDays, sv);
  // Formation days: the first FINRA session of each ISO week, inside the halves.
  const seen = new Set();
  const weekly = [];
  for (const d of svDays) {
    if (d < HALVES[0][0] || d > HALVES[1][1]) continue;
    const w = isoWeek(d);
    if (seen.has(w)) continue;
    seen.add(w);
    weekly.push(d);
  }
  const sections = new Map();
  for (const d of weekly) sections.set(d, crossSection(stocks, zs, d));
  const series = (k, f = (x) => x.net, zOf) => weekly.map((d) => ({ d, x: decileSpread(sections.get(d), k, zOf) })).filter((r) => r.x).map((r) => ({ d: r.d, v: f(r.x) }));
  const net5 = series(1);
  const half = (s, h) => s.filter((r) => inHalf(r.d, HALVES[h])).map((r) => r.v);
  const halves = [0, 1].map((h) => {
    const x = tOf(half(net5, h));
    return { from: HALVES[h][0], to: HALVES[h][1], weeks: x.n, mean: r6(x.mean), t: r3(x.t), p: r6(pTwo(x.t)) };
  });
  const whole = tOf(net5.map((r) => r.v));
  const gross5 = tOf(series(1, (x) => x.gross).map((r) => r.v));
  const longOnly = [0, 1].map((h) => {
    const x = tOf(half(series(1, (x) => x.longOnly), h));
    return { weeks: x.n, mean: r6(x.mean), t: r3(x.t) };
  });
  const h1 = nwT(series(0).map((r) => r.v), 0);
  const h20 = nwT(series(2).map((r) => r.v), 3);
  // By price band (close on t): bottom minus top among the decile names in the band, net.
  const bands = [["under $5", 0, 5], ["$5 to $20", 5, 20], ["$20 or more", 20, Infinity]].map(([label, lo, hi]) => {
    const xs = [];
    for (const d of weekly) {
      const x = decileSpread(sections.get(d), 1);
      if (!x) continue;
      const b = x.bottom.filter((r) => r.close >= lo && r.close < hi).map((r) => r.y[1]);
      const t = x.top.filter((r) => r.close >= lo && r.close < hi).map((r) => r.y[1]);
      if (b.length >= 3 && t.length >= 3) xs.push(mean(b) - mean(t) - 2 * COST_LEG);
    }
    const r = tOf(xs);
    return { band: label, weeks: r.n, mean: r6(r.mean), t: r3(r.t) };
  });
  // Placebo: z shuffled within date.
  log("placebo");
  let reach = [0, 0];
  let passBoth = 0;
  for (let p = 0; p < PLACEBO_PATHS; p++) {
    const rnd = mulberry32(PLACEBO_SEED + p);
    const xs = [];
    for (const d of weekly) {
      const rows = sections.get(d).filter((r) => r.z != null);
      const zz = rows.map((r) => r.z);
      for (let i = zz.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [zz[i], zz[j]] = [zz[j], zz[i]];
      }
      const m = new Map(rows.map((r, i) => [r.sym, zz[i]]));
      const x = decileSpread(sections.get(d), 1, (r) => (r.z == null ? null : m.get(r.sym)));
      if (x) xs.push({ d, v: x.net });
    }
    const ts = [0, 1].map((h) => tOf(xs.filter((r) => inHalf(r.d, HALVES[h])).map((r) => r.v)));
    ts.forEach((x, h) => { if (x.t != null && Math.abs(x.t) > 2) reach[h]++; });
    if (ts.every((x) => x.mean > 0 && x.t != null && x.t >= 2)) passBoth++;
  }
  const voidPlacebo = reach.some((n) => n / PLACEBO_PATHS > 0.07) || passBoth / PLACEBO_PATHS > 0.01;
  const barMet = halves.every((h) => h.mean > 0 && h.t != null && h.t >= 2);
  const primaryP = r6(Math.max(...halves.map((h) => h.p ?? 1)));
  // Survivors only: the entry's kill clause says the result cannot pass, so a met bar is "did not pass" with its reason.
  const verdict = voidPlacebo ? "void" : "did not pass";
  const pct = (x) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`);
  const headline = `FINRA short-volume share (bottom tenth of each stock's own 60-session z minus the top tenth, 5 sessions, after 1.0% for both legs): ${voidPlacebo ? "VOID" : barMet ? "met its bar on survivors only, which cannot pass" : "NO EDGE"}.`;
  const answer = `Net spread ${pct(halves[0].mean)} a week in ${halves[0].from.slice(0, 7)}..${halves[0].to.slice(0, 7)} (t ${halves[0].t}) and ${pct(halves[1].mean)} in ${halves[1].from.slice(0, 7)}..${halves[1].to.slice(0, 7)} (t ${halves[1].t}); before costs ${pct(gross5.mean)} (t ${r3(gross5.t)}) over ${gross5.n} weeks.`;
  const why = voidPlacebo ? "The placebo reached the void line." : barMet ? "Both halves met the bar, but the bars are today's listings only (no delisted names), which the entry's kill clause says cannot pass." : "The net spread is not above 0 with t of 2 or more in both halves.";
  const out = {
    registerId: ID, choicesId: CHOICES_ID, status: "scored", generatedAt: new Date().toISOString(), entrySha256: hashes[ID], choicesSha256: hashes[CHOICES_ID],
    verdict, headline, answer, why, primaryP, barMet, survivorsOnly: true,
    data: { stocksRead: stocks.length, listed, finraSessions: svDays.length, firstFinra: svDays[0], lastFinra: svDays[svDays.length - 1], formations: weekly.length, formationsScored: net5.length, medianNames: (() => { const n = weekly.map((d) => decileSpread(sections.get(d), 1)?.n).filter((x) => x != null).sort((a, b) => a - b); return n[n.length >> 1] ?? null; })() },
    halves, whole: { weeks: whole.n, mean: r6(whole.mean), t: r3(whole.t), p: r6(pTwo(whole.t)) }, grossWhole: { mean: r6(gross5.mean), t: r3(gross5.t) },
    longOnlyBottom: longOnly, horizon1: { weeks: h1.n, mean: r6(h1.mean), t: r3(h1.t) }, horizon20: { weeks: h20.n, mean: r6(h20.mean), t: r3(h20.t), lag: 3 },
    bands, placebo: { paths: PLACEBO_PATHS, reachEarly: reach[0], reachLate: reach[1], passBoth, void: voidPlacebo },
    deflatedSharpe: deflatedSharpe(net5.map((r) => r.v), DSR_N),
    wholeRegister: { m: DSR_N + 1, word: primaryP > 0.05 ? "cannot survive the whole-register correction (p above 0.05)" : "needs the whole-register correction re-run" },
    notReported: ["FINRA OTC weekly ATS share: not in the cache, and not fetched (no new request)."],
    caveats: ["Today's listings only: names that delisted since 2021 are missing, so the result is survivors only.", "The $300M floor is not applied (no point-in-time share counts in the cache).", "Yahoo's daily closes are split-adjusted, not dividend-adjusted; over 5 sessions the difference is small."],
  };
  mkdirSync(at("../src/lib/sig2/"), { recursive: true });
  writeFileSync(OUT, `// Generated by scripts/backtest-sig12-shortvol.mjs. Do not edit by hand.\n// Register entries ${ID} and ${CHOICES_ID}. Descriptive statistics of past returns; not a pick, not advice.\n\nexport const sig12Results = ${JSON.stringify(out, null, 1)};\n`);
  log(headline);
  log(answer);
  log(why, "placebo", JSON.stringify(out.placebo));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
