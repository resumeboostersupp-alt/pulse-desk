// Register id: 2026-12-02-fomc-week-swing (registered 2026-12-02, before any of its data was read).
// Do US Treasury funds (VUSTX, VFITX) swing more in weeks holding a SCHEDULED Fed rate announcement, by enough
// that multiplying the HAR weekly swing forecast by exp(b x D) beats HAR alone by QLIKE, at t >= 2 in both halves,
// with b > 0 in every refit after 2000?
// Plain Node, no dependencies. Run: node scripts/backtest-fomc-swing.mjs
//
// ORDER (visible below, and enforced by the code):
//   Step 1  read the Fed calendar pages (cached as data/cache/fomc-swing-*.htm; one reader, paced, never re-fetched)
//   Step 2  write the meeting-date list to data/cache/fomc-swing-dates.json and print its sha256   <- no price read yet
//   Step 3  power simulation on synthetic paths, the calendar-only week counts and the gates that need no price,
//           written to data/cache/fomc-swing-prereg.json with its sha256                            <- no price read yet
//   Step 4  only now are the price files opened (sha256-checked), and the exam is run.
//
// CODE REUSE (said plainly, as asked):
//   - HAR: forecastDaily() is COPIED faithfully from scripts/xasset-ranges-lib.mjs (the HAR path of
//     scripts/backtest-swing-size.mjs), with one change only: the yearly parameters are kept unrounded so the
//     same fit can be re-applied to earlier weeks when b is refitted. The issued forecasts are identical.
//   - Week grouping and the target (RV = sum of squared daily log returns over the next ISO week's rows, n >= 2,
//     RV > 0, F = n x per-session variance) are copied from prepare()/records() in the same library.
//   - QLIKE, Newey-West, the circular block bootstrap, mulberry32, quantile7 and the results writer are IMPORTED
//     from scripts/xasset-ranges-lib.mjs. The bond-fund return rule (ln close ratio; adjclose ratio on a
//     distribution of at least 1% of the previous close) is IMPORTED from scripts/xasset-comovement-lib.mjs
//     (loadYahoo mode "bond"), exactly as the comovement entries used it.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as X from "./xasset-ranges-lib.mjs";
import * as C from "./xasset-comovement-lib.mjs";

export const REGISTER_ID = "2026-12-02-fomc-week-swing";
const REGISTERED = "2026-12-02";
const CACHE = X.CACHE;
const OUT = fileURLToPath(new URL("../src/lib/fomc-swing-results.ts", import.meta.url));
const DATES_FILE = "fomc-swing-dates.json";
const PREREG_FILE = "fomc-swing-prereg.json";
const HOST = "https://www.federalreserve.gov";
const UA = "pulse-desk-research/1.0 (personal backtest; reads the public FOMC calendar once)";
const PACE_MS = 3000;
export const T_PASS = 2;
export const SHIFT_WEEKS = 3;
export const MIN_FOMC_WEEKS = 16;
const NW_LAG = 6, BLOCK = 26, DRAWS = 1000;
const POWER_REPS = 200, POWER_BUMP = 1.3;
const SAMPLE_FROM = "1994-02-01"; // decisions were not announced before February 1994
const RET_FROM = "1994-01-01"; // HAR expanding window starts in 1994
const PRICE_CUTOFF = "2026-12-01"; // rows dated on or after 2026-12-02 dropped
export const HALVES = [{ from: "1997-01-01", to: "2011-12-31" }, { from: "2012-01-01", to: "2026-11-30" }];
const SEED_SE = 20261202 + 70000; // + half index (not registered; fixed by this build)
const SEED_PLACEBO_SE = 20261202 + 70100;
const SEED_POWER = 20261202 + 71000; // + rep
const log = (...a) => console.log(...a);
const r4 = (v) => X.sig(v, 4);
const sha256Text = (t) => createHash("sha256").update(t).digest("hex");

// =====================================================================================
// Pure helpers (exported for scripts/fomc-swing.test.mjs)
// =====================================================================================
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MON3 = MONTHS.map((m) => m.slice(0, 3));
const pad = (n) => String(n).padStart(2, "0");
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
export const mondayOf = X.mondayOf;
export const addDays = X.addDays;

/** Kind of an FOMC calendar entry from its label. */
export function entryKind(label) {
  const l = label.toLowerCase();
  if (l.includes("cancel")) return "cancelled";
  if (l.includes("unscheduled") || l.includes("conference call") || /\bcall\b/.test(l) || l.includes("notation")) return "unscheduled";
  if (l.includes("meeting")) return "scheduled";
  return "unknown";
}

/**
 * Historical year page (fomchistoricalYYYY.htm): headings like "February 3-4 Meeting - 1994",
 * "April 30-May 1 Meeting - 2002", "March 15 (unscheduled) Meeting - 2020", "January 21 Conference Call - 2008".
 * The announcement date is the meeting's LAST day.
 */
export function parseHistoricalPage(html, year) {
  const out = [], unparsed = [];
  const re = /<h5[^>]*>([^<]*)<\/h5>/g;
  let m;
  while ((m = re.exec(html))) {
    const text = m[1].replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
    if (!/ - \d{4}$/.test(text)) continue;
    // "April/May 30-1 Meeting - 2013" and "Jan/Feb 31-1 Meeting - 2017" are rewritten as "April 30-May 1 ...".
    const slash = text.match(/^([A-Za-z]+)\/([A-Za-z]+)\s+(\d{1,2})\s*-\s*(\d{1,2})\s+(.*)$/);
    const norm = slash ? `${slash[1]} ${slash[3]}-${slash[2]} ${slash[4]} ${slash[5]}` : text;
    const mm = norm.match(/^([A-Za-z]+)\s+(\d{1,2})(?:\s*-\s*(?:([A-Za-z]+)\s+)?(\d{1,2}))?\s*(\([^)]*\))?\s*(.*?)\s+-\s+(\d{4})$/);
    if (!mm || Number(mm[7]) !== year) { unparsed.push(text); continue; }
    const monthIdx = (w) => { const l = w.toLowerCase(); const i = MONTHS.indexOf(l); return i >= 0 ? i : MON3.indexOf(l.slice(0, 3)); };
    const m1 = monthIdx(mm[1]);
    const m2 = mm[3] ? monthIdx(mm[3]) : m1;
    if (m1 < 0 || m2 < 0) { unparsed.push(text); continue; }
    const lastDay = Number(mm[4] ?? mm[2]);
    const kind = entryKind(`${mm[5] ?? ""} ${mm[6]}`);
    if (kind === "unknown") { unparsed.push(text); continue; }
    out.push({ label: text, kind, firstDate: ymd(year, m1 + 1, Number(mm[2])), date: ymd(year, m2 + 1, lastDay), source: `fomchistorical${year}.htm` });
  }
  return { entries: out, unparsed };
}

/**
 * Current calendars page (fomccalendars.htm): per year panel "2026 FOMC Meetings", then month cells
 * ("January", "Apr/May", "Jan/Feb") and date cells ("27-28", "17-18*", "30-1", "22 (notation vote)").
 * "*" marks a Summary of Economic Projections meeting (still scheduled).
 */
export function parseCalendarPage(html) {
  const out = [], unparsed = [];
  const yearRe = /(\d{4}) FOMC Meetings/g;
  const marks = [];
  let m;
  while ((m = yearRe.exec(html))) marks.push({ year: Number(m[1]), at: m.index });
  for (let k = 0; k < marks.length; k++) {
    const seg = html.slice(marks[k].at, k + 1 < marks.length ? marks[k + 1].at : html.length);
    const year = marks[k].year;
    const cellRe = /fomc-meeting__month[^>]*>\s*<strong>([^<]*)<\/strong>[\s\S]*?fomc-meeting__date[^>]*>([^<]*)</g;
    let c;
    while ((c = cellRe.exec(seg))) {
      const monthText = c[1].trim(), dateText = c[2].trim();
      const parts = monthText.split("/").map((s) => s.trim().toLowerCase());
      const mIdx = parts.map((p) => { const i = MONTHS.indexOf(p); return i >= 0 ? i : MON3.indexOf(p.slice(0, 3)); });
      const dm = dateText.match(/^(\d{1,2})(?:\s*-\s*(\d{1,2}))?\s*(\*)?\s*(\([^)]*\))?/);
      if (!dm || mIdx.some((i) => i < 0)) { unparsed.push(`${year} ${monthText} ${dateText}`); continue; }
      const first = Number(dm[1]), last = Number(dm[2] ?? dm[1]);
      const m1 = mIdx[0], m2 = mIdx.length > 1 ? mIdx[1] : mIdx[0];
      const kind = dm[4] ? entryKind(`${dm[4]}`) : "scheduled";
      if (kind === "unknown") { unparsed.push(`${year} ${monthText} ${dateText}`); continue; }
      out.push({ label: `${year} ${monthText} ${dateText}`, kind, firstDate: ymd(year, m1 + 1, first), date: ymd(year, m2 + 1, last), source: "fomccalendars.htm" });
    }
  }
  return { entries: out, unparsed };
}

/** Set of ISO-week Monday keys holding at least one of the given dates. */
export function weekKeysOf(dates) {
  return new Set(dates.map((d) => mondayOf(d)));
}
/** Dummy shifted k weeks later: week w is flagged when week w - k was flagged. */
export function shiftedKeys(keys, k) {
  return new Set([...keys].map((w) => addDays(w, 7 * k)));
}
/** b = mean ln(RV/HAR) over flagged weeks minus the same over unflagged weeks; null when fewer than minFlag flagged. */
export function bumpFrom(rows, minFlag = MIN_FOMC_WEEKS) {
  let s1 = 0, n1 = 0, s0 = 0, n0 = 0;
  for (const r of rows) {
    const l = Math.log(r.RV / r.H);
    if (r.D) { s1 += l; n1++; } else { s0 += l; n0++; }
  }
  if (n1 < minFlag || n0 < 1) return { b: null, nFlag: n1, nOther: n0 };
  return { b: s1 / n1 - s0 / n0, nFlag: n1, nOther: n0 };
}
/** Week loss gain of F over HAR: QLIKE(HAR) - QLIKE(F), with F = HAR x exp(b D). Zero in unflagged weeks. */
export function weekGain(RV, H, b, D) {
  const F = H * Math.exp(b * (D ? 1 : 0));
  return X.qlike(RV, H) - X.qlike(RV, F);
}
/** A target week (Monday key) belongs to a half when it starts on or after the half's first day and ends (Sunday) on or before its last day. */
export const inHalf = (key, hf) => key >= hf.from && addDays(key, 6) <= hf.to;
export const firstMondayOnOrAfter = (d) => (mondayOf(d) < d ? addDays(mondayOf(d), 7) : mondayOf(d));
/** mean, Newey-West (lag 6), circular block bootstrap (26 weeks, 1,000 draws), deciding SE = the larger, t. */
export function decide(x, seed) {
  const n = x.length;
  const mean = n ? x.reduce((a, b) => a + b, 0) / n : NaN;
  const nw = X.nwSE(x, NW_LAG);
  const boot = X.bootSE(x, BLOCK, DRAWS, seed);
  const se = Math.max(nw, boot);
  return { mean, seNeweyWest: nw, seBootstrap: boot, se, t: se > 0 ? mean / se : null, weeks: n };
}

// =====================================================================================
// HAR (copied from xasset-ranges-lib.mjs forecastDaily; parameters kept unrounded)
// =====================================================================================
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-300) return null;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}
/** Weekly HAR (H 5, W 5, M 22), refitted each 1 January on an expanding window, first fit after 750 returns. */
export function harDaily(ret, dates, yearEnds) {
  const { H, W, M } = X.consts(false, 0);
  const N = ret.length;
  const S = X.prefixSq(ret);
  const ms = (a, b) => (S[b + 1] - S[a]) / (b - a + 1);
  const x = (i) => [1, Math.abs(ret[i]), Math.sqrt(ms(i - W + 1, i)), Math.sqrt(ms(i - M + 1, i))];
  const XtX = Array.from({ length: 4 }, () => new Float64Array(4));
  const Xty = new Float64Array(4);
  let yy = 0, nTrain = 0, nextI = M;
  const params = new Map();
  const refits = [];
  for (const { Y, L } of yearEnds) {
    if (L + 1 < 750) continue;
    for (let i = nextI; i + H <= L; i++) {
      const xi = x(i);
      const y = Math.sqrt(ms(i + 1, i + H));
      for (let a = 0; a < 4; a++) { Xty[a] += xi[a] * y; for (let b = 0; b < 4; b++) XtX[a][b] += xi[a] * xi[b]; }
      yy += y * y; nTrain++;
      nextI = i + 1;
    }
    const b = solve(XtX.map((r) => [...r]), [...Xty]);
    if (!b) continue;
    let bXy = 0, bXXb = 0;
    for (let a = 0; a < 4; a++) { bXy += b[a] * Xty[a]; for (let c = 0; c < 4; c++) bXXb += b[a] * XtX[a][c] * b[c]; }
    const s2 = Math.max(0, (yy - 2 * bXy + bXXb) / (nTrain - 4));
    params.set(Y, { b, s2 });
    refits.push({ year: Y, fittedThrough: dates[L], nTrain, b: b.map((v) => X.sig(v, 6)), s2: X.sig(s2, 6) });
  }
  /** per-session variance at origin i under year Y's parameters (floored at 0.25 x the monthly term). */
  const vAt = (i, Y) => {
    const p = params.get(Y);
    if (!p || i < M) return NaN;
    const xi = x(i);
    let yhat = p.b[0] + p.b[1] * xi[1] + p.b[2] * xi[2] + p.b[3] * xi[3];
    if (yhat < 0.25 * xi[3]) yhat = 0.25 * xi[3];
    return yhat * yhat + p.s2;
  };
  const issued = new Float64Array(N).fill(NaN);
  for (let i = M; i < N; i++) issued[i] = vAt(i, Number(dates[i].slice(0, 4)));
  return { issued, vAt, params, refits };
}

/** Year-end index list (copied from prepare): L for year Y = last index dated on or before 31 Dec Y-1. */
export function yearEndsOf(dates) {
  const y0 = Number(dates[0].slice(0, 4)), y1 = Number(dates[dates.length - 1].slice(0, 4));
  const out = [];
  let k = -1;
  for (let Y = y0 + 1; Y <= y1 + 1; Y++) {
    const lim = `${Y - 1}-12-31`;
    while (k + 1 < dates.length && dates[k + 1] <= lim) k++;
    out.push({ Y, L: k });
  }
  return out;
}
/** ISO-week target records (copied from prepare/records): origin t = last row of the previous week. */
export function weekRecords(ret, dates) {
  const groups = [];
  for (let k = 0; k < dates.length; k++) {
    const key = mondayOf(dates[k]);
    const g = groups[groups.length - 1];
    if (g && g.key === key) g.end = k; else groups.push({ key, start: k, end: k });
  }
  const S = X.prefixSq(ret);
  const C2 = X.prefixSum(ret);
  const recs = [], skipped = { tooFewRows: 0, zeroRV: 0 };
  for (let p = 1; p < groups.length; p++) {
    const g = groups[p];
    const n = g.end - g.start + 1;
    if (n < 2) { skipped.tooFewRows++; continue; }
    const RV = S[g.end + 1] - S[g.start];
    if (!(RV > 0)) { skipped.zeroRV++; continue; }
    recs.push({ key: g.key, t: groups[p - 1].end, n, RV, R: C2[g.end + 1] - C2[g.start], firstDate: dates[g.start], lastDate: dates[g.end], originDate: dates[groups[p - 1].end] });
  }
  return { recs, skipped };
}

/**
 * The whole registered pipeline for one set of series (each { id, ret, dates }) and one flagged-week set.
 * Returns per-series weekly rows (HAR, b, F), b by year, and the decision per half.
 */
export function runPipeline(seriesList, flagged, seedBase) {
  const per = seriesList.map((s) => {
    const ye = yearEndsOf(s.dates);
    const har = harDaily(s.ret, s.dates, ye);
    const { recs, skipped } = weekRecords(s.ret, s.dates);
    const M = X.consts(false, 0).M;
    const usable = recs.filter((r) => r.firstDate >= SAMPLE_FROM && r.t >= M);
    for (const r of usable) r.D = flagged.has(r.key);
    // b refit each 1 January Y with year Y's HAR (fitted through Y-1), over weeks wholly on or before 31 Dec Y-1
    const bByYear = new Map();
    const bRows = [];
    for (const Y of har.params.keys()) {
      const lim = `${Y - 1}-12-31`;
      const rows = [];
      for (const r of usable) {
        if (r.lastDate > lim) break;
        const v = har.vAt(r.t, Y);
        if (v > 0) rows.push({ RV: r.RV, H: r.n * v, D: r.D });
      }
      const bf = bumpFrom(rows);
      bByYear.set(Y, bf.b);
      bRows.push({ year: Y, b: bf.b == null ? null : X.sig(bf.b, 5), fomcWeeks: bf.nFlag, otherWeeks: bf.nOther });
    }
    const scored = [];
    for (const r of usable) {
      if (!HALVES.some((hf) => inHalf(r.key, hf))) continue;
      const v = har.issued[r.t];
      const b = bByYear.get(Number(r.originDate.slice(0, 4)));
      if (!(v > 0) || b == null) continue;
      const H = r.n * v;
      scored.push({ ...r, H, b, F: H * Math.exp(b * (r.D ? 1 : 0)), gain: weekGain(r.RV, H, b, r.D) });
    }
    return { id: s.id, refits: har.refits, bRows, bByYear, scored, skipped, firstReturn: s.dates[0], lastReturn: s.dates[s.dates.length - 1] };
  });
  const pooled = X.pool(per.map((p) => p.scored), (r) => r.gain);
  const halves = HALVES.map((hf, hi) => {
    const x = pooled.filter((e) => inHalf(e.key, hf)).map((e) => e.v);
    const keys = pooled.filter((e) => inHalf(e.key, hf)).map((e) => e.key);
    const flaggedWeeks = keys.filter((k) => flagged.has(k)).length;
    return { half: hi + 1, from: keys[0] ?? null, to: keys[keys.length - 1] ?? null, flaggedWeeks, ...decide(x, seedBase + hi) };
  });
  const bAfter2000 = per.flatMap((p) => p.bRows.filter((r) => r.year > 2000).map((r) => ({ id: p.id, ...r })));
  const bPositiveAfter2000 = bAfter2000.length > 0 && bAfter2000.every((r) => r.b != null && r.b > 0);
  const tBoth = halves.every((h) => h.t != null && h.t >= T_PASS);
  return { per, halves, bPositiveAfter2000, tBoth, fires: tBoth && bPositiveAfter2000 };
}

// =====================================================================================
// Synthetic HAR-type paths for the power statement (no price is read)
// =====================================================================================
/** Weekdays Monday-Friday between two dates (holidays ignored: a stated simplification of the power check). */
export function weekdays(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) { const w = X.weekday(d); if (w >= 1 && w <= 5) out.push(d); }
  return out;
}
export function simulatePair(dates, flaggedDay, rnd, rho) {
  // HAR-type daily variance on squared returns: v = w + 0.05 r2(t-1) + 0.30 mean5 + 0.60 mean22 (persistence 0.95),
  // unit-variance t(5) shocks shared across the pair through a common chi-square (correlation rho), FOMC-week days x1.3.
  const N = dates.length, target = 1e-5, aD = 0.05, aW = 0.3, aM = 0.6, w = target * (1 - aD - aW - aM);
  const out = [new Float64Array(N), new Float64Array(N)];
  const r2 = [new Float64Array(N), new Float64Array(N)];
  const scale = Math.sqrt(3 / 5), c2 = Math.sqrt(1 - rho * rho);
  for (let k = 0; k < N; k++) {
    const z1 = X.normal(rnd), z2 = rho * z1 + c2 * X.normal(rnd);
    let chi = 0;
    for (let j = 0; j < 5; j++) { const g = X.normal(rnd); chi += g * g; }
    const div = Math.sqrt(chi / 5);
    const z = [z1, z2];
    for (let s = 0; s < 2; s++) {
      let v = target;
      if (k >= 22) {
        let m5 = 0, m22 = 0;
        for (let j = 1; j <= 22; j++) { m22 += r2[s][k - j]; if (j <= 5) m5 += r2[s][k - j]; }
        v = w + aD * r2[s][k - 1] + aW * (m5 / 5) + aM * (m22 / 22);
      }
      const bump = flaggedDay[k] ? POWER_BUMP : 1;
      const r = Math.sqrt(v * bump) * (z[s] / div) * scale;
      out[s][k] = r; r2[s][k] = r * r;
    }
  }
  return out;
}

// =====================================================================================
// Fetching (one reader, paced, cached, stop for good on 429 / 403 / a challenge)
// =====================================================================================
const network = { requests: 0, cached: 0, refused: [] };
async function getPage(path) {
  const file = `fomc-swing-${path.replace(/\.htm$/, "")}.htm`;
  if (existsSync(CACHE + file)) { network.cached++; return { file, html: readFileSync(CACHE + file, "utf8") }; }
  if (network.refused.length) return { file, html: null };
  if (network.requests > 0) await new Promise((r) => setTimeout(r, PACE_MS));
  network.requests++;
  let res;
  try { res = await fetch(`${HOST}/monetarypolicy/${path}`, { headers: { "User-Agent": UA, Accept: "text/html" } }); }
  catch (e) { network.refused.push(`${HOST} network error on ${path}: ${e.message}`); return { file, html: null }; }
  const body = await res.text();
  // Every normal federalreserve.gov page carries a passive "challenge-platform" script tag, so that word alone is not a
  // challenge; a real one is a 403/429/503 or an interstitial page ("Just a moment", "Attention Required", a captcha form).
  if (res.status === 429 || res.status === 403 || res.status === 503 || /<title>\s*(just a moment|attention required)|g-recaptcha|h-captcha|cf-turnstile|are you a robot/i.test(body)) {
    network.refused.push(`${HOST} answered ${res.status}${res.status === 200 ? " with a bot challenge" : ""} on ${path}; host not used again`);
    return { file, html: null };
  }
  if (!res.ok) { network.refused.push(`${HOST} answered ${res.status} on ${path}`); return { file, html: null }; }
  writeFileSync(CACHE + file, body);
  return { file, html: body };
}

// =====================================================================================
// Range coverage helpers (report only; copied from backtest-range-calibration.mjs zValues/quantTable)
// =====================================================================================
const PROBS = [0.025, 0.1, 0.25, 0.75, 0.9, 0.975];
function quantTable(zList, years, minZ) {
  const all = [...zList].sort((a, b) => (a.end < b.end ? -1 : a.end > b.end ? 1 : 0));
  const out = new Map();
  let k = 0;
  const vals = [];
  for (const Y of [...years].sort((a, b) => a - b)) {
    const lim = `${Y - 1}-12-31`;
    while (k < all.length && all[k].end <= lim) vals.push(all[k++].z);
    if (vals.length < minZ) { out.set(Y, null); continue; }
    const sorted = Float64Array.from(vals).sort();
    out.set(Y, PROBS.map((p) => X.quantile7(sorted, p)));
  }
  return out;
}
function zValues(ret, dates, v, H, from, mult = () => 1) {
  const C2 = X.prefixSum(ret);
  const out = [];
  for (let i = from; i + H < ret.length; i++) {
    const vi = v[i] * mult(i);
    if (!(vi > 0)) continue;
    out.push({ end: dates[i + H], z: (C2[i + H + 1] - C2[i + 1]) / Math.sqrt(H * vi) });
  }
  return out;
}
function coverageSplit(rows) {
  const f = (list) => ({ weeks: list.length, held80: list.length ? r4(list.filter((r) => r.inside).length / list.length) : null });
  return { fomcWeeks: f(rows.filter((r) => r.D)), otherWeeks: f(rows.filter((r) => !r.D)), allWeeks: f(rows) };
}

// =====================================================================================
// Main
// =====================================================================================
async function main() {
  const departures = [
    "The b refit at 1 January Y re-applies year Y's HAR fit (made only on rows up to 31 Dec Y-1) to every earlier week back to February 1994, because the entry's 'first scored year 1997' with 'at least 16 earlier FOMC weeks' is only possible that way (forecasts actually issued start in 1997). The reading that uses only issued forecasts (b first available in 1999) is reported alongside and decides nothing.",
    "b is fitted per fund (each fund has its own HAR), and 'b > 0 in every refit after 2000' is required of BOTH funds' b in every refit dated 2001 to 2026 (the harder reading).",
    "A target week belongs to a half only if it starts on or after the half's first day and ends (Sunday) on or before its last day. So the week of 26 December 2011 (ending 1 January 2012) and the incomplete week of 30 November 2026 are not scored.",
    "The cancelled 17-18 March 2020 meeting is NOT flagged: no announcement fell in that week (the 15 March 2020 decision came from an unscheduled meeting). This is the literal reading; flagging it could only have helped F in a very wild week.",
    "Seeds for the bootstrap (mulberry32(20261202 + 70000 + half); placebo + 70100) and for the power worlds (+ 71000 + world) were not registered; they were fixed by this build before any price was read.",
    "The power check uses Monday-Friday weekdays as trading days (holidays ignored) and HAR-type synthetic parameters chosen without any price: daily variance = w + 0.05 x yesterday's r^2 + 0.30 x 5-day mean + 0.60 x 22-day mean, t(5) shocks, cross-fund shock correlation 0.85 (about 1.1-1.2 effective series), FOMC-week days at 1.3x variance.",
    "Price rows dated on or after 2026-12-02 are dropped (cutoff 2026-12-01), as in the swing-size entry; the comovement loader's own default cutoff (2026-11-27) is not used.",
    "The 2003 page lists both 15 September and 16 September as meetings; they fall in the same ISO week, so the dummy is the same either way (2003 counts 9).",
    "Weekly target rules copied from swing-size: weeks with fewer than 2 rows or zero realised variance are skipped and counted.",
    // Added by the review (2026-12-02); none of these changes the verdict.
    "(Review) 'Every refit after 2000' is read as refits dated 1 January 2001 to 1 January 2027. The 1 January 2027 refit (fitted on rows to 1 December 2026) has not happened yet and decides no scored week, but it is kept in the check (harder). The refit dated 1 January 2000 is not in the check; it was above zero for both funds (0.022 and 0.0066), so the harder reading that includes it gives the same answer.",
    "(Review) The placebo moves all 264 flagged weeks 3 weeks later, so the total count is the same, but the split across halves becomes 119 and 119 (real: 120 and 118). No moved week lands on a real meeting week.",
    "(Review) The power worlds were badly set up: in them HAR forecast far too high (mean RV/HAR about 0.68 and 0.46 in world 0), while on the real funds it is close to level (1.09 and 0.90). In such worlds a bump makes the forecast worse even when the effect is real, which is why the rule fired in 0 of 200. The pre-label 'likely too few to tell' was set by the registered rule before prices and stands, but the 0% figure should not be quoted as this design's power. A check added after the prices were read (plantedEffectCheck; decides nothing) plants a known bump in the real series instead.",
  ];

  // ---------- Step 1: calendar pages ----------
  log(`${REGISTER_ID}: do Treasury funds swing more in scheduled Fed-announcement weeks, beyond what recent swing predicts?`);
  log("\nStep 1. Fed calendar pages (one reader, 3 s apart, cached as data/cache/fomc-swing-*.htm; never re-fetched).");
  const pages = [];
  const index = await getPage("fomc_historical_year.htm");
  pages.push(index);
  const entries = [], unparsed = [], missingYears = [];
  for (let y = 1994; y <= 2020; y++) {
    const pg = await getPage(`fomchistorical${y}.htm`);
    pages.push(pg);
    if (!pg.html) { missingYears.push(y); continue; }
    const p = parseHistoricalPage(pg.html, y);
    entries.push(...p.entries);
    unparsed.push(...p.unparsed.map((t) => `${y}: ${t}`));
  }
  const cal = await getPage("fomccalendars.htm");
  pages.push(cal);
  if (cal.html) {
    const p = parseCalendarPage(cal.html);
    entries.push(...p.entries.filter((e) => Number(e.date.slice(0, 4)) >= 2021 && Number(e.date.slice(0, 4)) <= 2026));
    unparsed.push(...p.unparsed);
  } else for (let y = 2021; y <= 2026; y++) missingYears.push(y);
  log(`  pages read: ${pages.filter((p) => p.html).length} (${network.cached} from cache, ${network.requests} fetched)${network.refused.length ? `; REFUSED: ${network.refused.join("; ")}` : ""}`);

  // ---------- Step 2: date list, written and hashed BEFORE any price is read ----------
  entries.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const scheduled = entries.filter((e) => e.kind === "scheduled" && e.date >= SAMPLE_FROM);
  const unscheduled = entries.filter((e) => e.kind === "unscheduled" && e.date >= SAMPLE_FROM);
  const cancelled = entries.filter((e) => e.kind === "cancelled");
  const perYear = {};
  for (let y = 1994; y <= 2026; y++) perYear[y] = scheduled.filter((e) => e.date.startsWith(String(y))).length;
  const dateList = {
    registerId: REGISTER_ID,
    note: "Scheduled FOMC announcement dates (the meeting's last day) from federalreserve.gov, written before any price was read. Unscheduled meetings, conference calls and notation votes are listed separately and are NOT in the dummy.",
    sources: pages.filter((p) => p.html).map((p) => ({ file: p.file, sha256: sha256Text(p.html) })),
    scheduled: scheduled.map((e) => ({ date: e.date, label: e.label })),
    unscheduled: unscheduled.map((e) => ({ date: e.date, label: e.label })),
    cancelled: cancelled.map((e) => ({ date: e.date, label: e.label })),
    scheduledPerYear: perYear,
    unparsedHeadings: unparsed,
    missingYears,
  };
  const dateText = JSON.stringify(dateList, null, 1);
  writeFileSync(CACHE + DATES_FILE, dateText);
  const datesSha = sha256Text(dateText);
  log(`\nStep 2. Date list written BEFORE any price is read: data/cache/${DATES_FILE} sha256 ${datesSha}`);
  log(`  scheduled announcements ${scheduled.length} (${scheduled[0]?.date}..${scheduled[scheduled.length - 1]?.date}); unscheduled meetings/calls/votes ${unscheduled.length}; cancelled ${cancelled.length}; unparsed headings ${unparsed.length}`);
  log(`  per year: ${Object.entries(perYear).map(([y, n]) => `${y}:${n}`).join(" ")}`);

  // ---------- Step 3: calendar-only gates, week counts and power, BEFORE any price is read ----------
  log("\nStep 3. Gates that need no price, calendar week counts and the power simulation (no price read).");
  const fomcWeeks = weekKeysOf(scheduled.map((e) => e.date));
  const unschedWeeks = weekKeysOf(unscheduled.map((e) => e.date));
  const calWeeks = HALVES.map((hf) => {
    let all = 0, fomc = 0, uns = 0;
    for (let w = firstMondayOnOrAfter(hf.from); inHalf(w, hf); w = addDays(w, 7)) { all++; if (fomcWeeks.has(w)) fomc++; if (unschedWeeks.has(w)) uns++; }
    return { from: hf.from, to: hf.to, calendarWeeks: all, fomcWeeks: fomc, weeksWithUnscheduledItem: uns };
  });
  const gateCalendar = {
    id: "calendar",
    rule: "Both Fed sources answered; every year 1994-2026 has 7 to 9 scheduled announcements after 1 February 1994 (1994 counts from February); no heading left unparsed.",
    holds: missingYears.length === 0 && unparsed.length === 0 && Object.entries(perYear).every(([y, n]) => n >= 7 && n <= 9),
    detail: `missing years ${missingYears.join(",") || "none"}; unparsed ${unparsed.length}; per-year range ${Math.min(...Object.values(perYear))}-${Math.max(...Object.values(perYear))}`,
  };
  log(`  gate 'calendar': ${gateCalendar.holds ? "holds" : "FAILS"} (${gateCalendar.detail})`);
  log(`  calendar weeks per half (registered expectation about 120 FOMC weeks per half): ${calWeeks.map((c, i) => `half ${i + 1}: ${c.fomcWeeks} FOMC weeks of ${c.calendarWeeks}, ${c.weeksWithUnscheduledItem} with an unscheduled meeting/call`).join("; ")}`);

  let prereg = null;
  if (existsSync(CACHE + PREREG_FILE)) {
    try { const j = JSON.parse(readFileSync(CACHE + PREREG_FILE, "utf8")); if (j.datesSha256 === datesSha && j.power?.reps === POWER_REPS) prereg = j; } catch { prereg = null; }
  }
  if (prereg) log(`  power loaded from data/cache/${PREREG_FILE} (written before prices on an earlier run; same date-list hash).`);
  else {
    const t0 = Date.now();
    const days = weekdays("1994-01-03", PRICE_CUTOFF);
    const flaggedDay = Uint8Array.from(days, (d) => (fomcWeeks.has(mondayOf(d)) ? 1 : 0));
    let fires = 0, tBoth = 0, bPos = 0;
    const tHalf = [[], []];
    for (let rep = 0; rep < POWER_REPS; rep++) {
      const rnd = X.mulberry32(SEED_POWER + rep);
      const [a, b] = simulatePair(days, flaggedDay, rnd, 0.85);
      const res = runPipeline([{ id: "sim1", ret: a, dates: days }, { id: "sim2", ret: b, dates: days }], fomcWeeks, SEED_SE);
      if (res.fires) fires++;
      if (res.tBoth) tBoth++;
      if (res.bPositiveAfter2000) bPos++;
      res.halves.forEach((h, i) => tHalf[i].push(h.t));
    }
    const med = (l) => { const s = [...l].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
    const share = fires / POWER_REPS;
    prereg = {
      registerId: REGISTER_ID, writtenBeforeAnyPrice: true, datesFile: DATES_FILE, datesSha256: datesSha, calendarWeeksPerHalf: calWeeks, gateCalendar,
      power: {
        reps: POWER_REPS, bump: POWER_BUMP, share, shareTBothHalves: tBoth / POWER_REPS, shareBPositiveAfter2000: bPos / POWER_REPS,
        medianT: tHalf.map((l) => r4(med(l))), likelyTooFewToTell: share < 0.5,
        design: "200 synthetic worlds of two HAR-type daily series on Monday-Friday dates 1994-01-03 to 2026-12-01; FOMC-week days at 1.3x variance; the full registered pipeline (HAR refit yearly, b refit yearly, QLIKE gain, larger of Newey-West lag 6 and 26-week block bootstrap with 1,000 draws, both halves, b > 0 after 2000).",
        seconds: Math.round((Date.now() - t0) / 1000),
      },
    };
    const txt = JSON.stringify(prereg, null, 1);
    writeFileSync(CACHE + PREREG_FILE, txt);
    log(`  power written BEFORE any price: data/cache/${PREREG_FILE} sha256 ${sha256Text(txt)} (${prereg.power.seconds} s)`);
  }
  const power = prereg.power;
  log(`  power: the rule fires in ${(100 * power.share).toFixed(1)}% of ${POWER_REPS} worlds with FOMC-week variance 1.3x (t >= 2 both halves ${(100 * power.shareTBothHalves).toFixed(1)}%, b > 0 after 2000 ${(100 * power.shareBPositiveAfter2000).toFixed(1)}%; median t ${power.medianT.join(" / ")})${power.likelyTooFewToTell ? " -> pre-labelled 'likely too few to tell'" : ""}`);
  const preregSha = sha256Text(readFileSync(CACHE + PREREG_FILE, "utf8"));

  if (!gateCalendar.holds || network.refused.length) {
    // carry out what can be carried out: without a complete date list the dummy cannot be built.
    log("\nThe calendar gate failed: the dummy cannot be built as registered. The entry is VOID; no price is read.");
    writeResults({ verdict: "VOID", reason: "calendar gate failed", gateCalendar, network, dateList, departures, power, datesSha, preregSha });
    return;
  }

  // ---------- Step 4: prices (only now) ----------
  log("\nStep 4. Prices opened only now (sha256 checked against the comovement-record provenance and the ranges manifest).");
  const reg = JSON.parse(readFileSync(X.ROOT + "research/register.json", "utf8"));
  const entry = reg.entries.find((e) => e.id === REGISTER_ID);
  const prov = reg.entries.find((e) => e.id === "2026-12-02-xasset-comovement-record").provenance;
  const priceHashes = {};
  const loadBond = (sym) => {
    const file = `xasset-yahoo-${sym}.json`;
    const buf = C.readPinned(file, prov[file], priceHashes);
    const manifests = C.manifestCheck(file, priceHashes[file]);
    const y = C.loadYahoo(buf, sym, { mode: "bond", cutoff: PRICE_CUTOFF });
    const dates = [], ret = [];
    for (let k = 1; k < y.dates.length; k++) {
      if (y.dates[k] < RET_FROM) continue;
      dates.push(y.dates[k]); ret.push(y.lv[k] - y.lv[k - 1]);
    }
    return { id: sym, dates, ret: Float64Array.from(ret), info: { drops: y.drops, distributions: y.bondInfo, firstRow: y.dates[0], manifests } };
  };
  const exam = ["VUSTX", "VFITX"].map(loadBond);
  const gatePrices = { id: "prices", rule: "VUSTX and VFITX match their pinned sha256 (comovement-record provenance); each has at least 750 returns before 1997 so the first HAR fit is 1 January 1997.", holds: true, detail: "" };
  for (const s of exam) {
    const pre1997 = s.dates.filter((d) => d < "1997-01-01").length;
    gatePrices.detail += `${s.id}: first row ${s.info.firstRow}, returns from ${s.dates[0]} to ${s.dates[s.dates.length - 1]} (${s.ret.length}), ${pre1997} before 1997, distributions ${s.info.distributions.distributions} (${s.info.distributions.atLeast1pct} at >= 1%), dropped ${JSON.stringify(s.info.drops)}. `;
    if (pre1997 < 750) gatePrices.holds = false;
    log(`  ${s.id}: sha256 ${priceHashes[`xasset-yahoo-${s.id}.json`].slice(0, 16)}... ok; ${s.ret.length} returns ${s.dates[0]}..${s.dates[s.dates.length - 1]}; ${pre1997} before 1997; drops ${JSON.stringify(s.info.drops)}; distributions ${s.info.distributions.distributions} (adjclose used on ${s.info.distributions.atLeast1pct})`);
  }
  log(`  gate 'prices': ${gatePrices.holds ? "holds" : "FAILS"}`);

  // ---------- Step 5: the exam ----------
  log("\nStep 5. Exam: F = HAR x exp(b x D) against HAR alone, QLIKE, both halves.");
  const real = runPipeline(exam, fomcWeeks, SEED_SE);
  const gateFirstB = { id: "first-b", rule: "Both funds have an issued HAR forecast and a b (16+ earlier FOMC weeks) from the first week of 1997.", holds: real.per.every((p) => p.bByYear.get(1997) != null && p.refits[0]?.year === 1997), detail: real.per.map((p) => `${p.id}: first HAR refit ${p.refits[0]?.year}, b(1997) ${p.bByYear.get(1997) == null ? "none" : X.sig(p.bByYear.get(1997), 4)} from ${p.bRows.find((r) => r.year === 1997)?.fomcWeeks ?? 0} FOMC weeks`).join("; ") };
  log(`  gate 'first-b': ${gateFirstB.holds ? "holds" : "FAILS"} (${gateFirstB.detail})`);
  for (const p of real.per) log(`  ${p.id} b by year: ${p.bRows.map((r) => `${r.year} ${r.b}`).join(", ")}`);
  for (const h of real.halves) log(`  half ${h.half} (${h.from}..${h.to}, ${h.weeks} weeks, ${h.flaggedWeeks} FOMC): mean gain ${r4(h.mean)}, SE Newey-West ${r4(h.seNeweyWest)}, bootstrap ${r4(h.seBootstrap)}, t ${X.round(h.t, 3)}`);
  log(`  b > 0 in every refit after 2000 (both funds): ${real.bPositiveAfter2000}`);

  // placebo
  const placeboKeys = shiftedKeys(fomcWeeks, SHIFT_WEEKS);
  const plac = runPipeline(exam, placeboKeys, SEED_PLACEBO_SE);
  log(`  placebo (dummy 3 weeks later): ${plac.halves.map((h) => `half ${h.half} t ${X.round(h.t, 3)} (${h.flaggedWeeks} flagged)`).join("; ")}; b > 0 after 2000 ${plac.bPositiveAfter2000} -> ${plac.fires ? "PASSES the rule: entry VOID" : "does not pass, as it must not"}`);

  // Review check (added after the prices were read; decides nothing): plant a known Fed-week bump in the real series by
  // scaling returns on every day of a scheduled-announcement week by sqrt(k), and run the same pipeline and the same
  // placebo. Shows whether the test can see a real effect and whether the placebo stays quiet when one is there.
  const plantedEffectCheck = (() => {
    const plantRet = (s, k) => ({ id: s.id, dates: s.dates, ret: Float64Array.from(s.ret, (r, i) => (fomcWeeks.has(mondayOf(s.dates[i])) ? r * Math.sqrt(k) : r)) });
    const rows = [1.3, 1.6, 2].map((k) => {
      const ex = exam.map((s) => plantRet(s, k));
      const a = runPipeline(ex, fomcWeeks, SEED_SE), p = runPipeline(ex, placeboKeys, SEED_PLACEBO_SE);
      return { extraVarianceInFedWeeks: k, t: a.halves.map((h) => X.round(h.t, 3)), bPositiveAfter2000: a.bPositiveAfter2000, ruleFires: a.fires, placeboT: p.halves.map((h) => X.round(h.t, 3)), placeboFires: p.fires };
    });
    const levelOf = (per) => per.map((p) => ({ series: p.id, meanRvOverHar: r4(p.scored.reduce((s, r) => s + r.RV / r.H, 0) / p.scored.length) }));
    const days = weekdays("1994-01-03", PRICE_CUTOFF);
    const fd = Uint8Array.from(days, (d) => (fomcWeeks.has(mondayOf(d)) ? 1 : 0));
    const [a, b] = simulatePair(days, fd, X.mulberry32(SEED_POWER), 0.85);
    const sim = runPipeline([{ id: "power world 0, series 1", ret: a, dates: days }, { id: "power world 0, series 2", ret: b, dates: days }], fomcWeeks, SEED_SE);
    return {
      note: "Added by the review after the prices were read; decides nothing. Returns on every day of a scheduled Fed-announcement week were multiplied by the square root of k (so that week's swing is k times larger, on top of whatever is really there) and the same pipeline and placebo were run. Also compares how level HAR is on the real funds and in the first power world.",
      rows,
      harLevel: { realFunds: levelOf(real.per), powerWorld0: levelOf(sim.per) },
    };
  })();
  log(`  review check, planted bump on the real funds (decides nothing): ${plantedEffectCheck.rows.map((r) => `k ${r.extraVarianceInFedWeeks}: t ${r.t.join("/")} fires ${r.ruleFires}, placebo fires ${r.placeboFires}`).join("; ")}`);
  log(`  HAR level (mean RV/HAR): real ${plantedEffectCheck.harLevel.realFunds.map((x) => x.meanRvOverHar).join(", ")}; power world 0 ${plantedEffectCheck.harLevel.powerWorld0.map((x) => x.meanRvOverHar).join(", ")}`);

  // issued-only reading (report only)
  const issuedOnly = (() => {
    const per = exam.map((s, j) => {
      const pp = real.per[j];
      const rows = pp.scored;
      const byYear = new Map();
      for (const Y of new Set(rows.map((r) => Number(r.originDate.slice(0, 4))))) {
        const earlier = rows.filter((r) => r.lastDate <= `${Y - 1}-12-31`).map((r) => ({ RV: r.RV, H: r.H, D: r.D }));
        byYear.set(Y, bumpFrom(earlier).b);
      }
      return rows.map((r) => { const b = byYear.get(Number(r.originDate.slice(0, 4))); return { key: r.key, gain: b == null ? 0 : weekGain(r.RV, r.H, b, r.D) }; });
    });
    const pooled = X.pool(per, (r) => r.gain);
    return HALVES.map((hf, hi) => { const d = decide(pooled.filter((e) => inHalf(e.key, hf)).map((e) => e.v), SEED_SE + hi); return { half: hi + 1, mean: r4(d.mean), se: r4(d.se), t: X.round(d.t, 3) }; });
  })();
  log(`  issued-forecasts-only reading of b (report only): ${issuedOnly.map((h) => `half ${h.half} t ${h.t}`).join("; ")}`);

  // descriptive: how much bigger are FOMC weeks relative to HAR?
  const ratio = (rows, D) => { const l = rows.filter((r) => r.D === D).map((r) => Math.log(r.RV / r.H)); return { weeks: l.length, meanLogRatio: r4(l.reduce((a, b) => a + b, 0) / l.length) }; };
  const describe = real.per.map((p) => ({ fund: p.id, fomc: ratio(p.scored, true), other: ratio(p.scored, false) }));

  // unscheduled weeks
  const scoredKeys = new Set(real.per.flatMap((p) => p.scored.map((r) => r.key)));
  const unschedCount = HALVES.map((hf, i) => {
    const ks = [...scoredKeys].filter((k) => inHalf(k, hf));
    return { half: i + 1, scoredWeeks: ks.length, weeksWithUnscheduledItem: ks.filter((k) => unschedWeeks.has(k)).length, ofWhichAlsoScheduled: ks.filter((k) => unschedWeeks.has(k) && fomcWeeks.has(k)).length };
  });
  log(`  scored weeks holding an unscheduled meeting, call or notation vote: ${unschedCount.map((u) => `half ${u.half} ${u.weeksWithUnscheduledItem} of ${u.scoredWeeks} (${u.ofWhichAlsoScheduled} also had a scheduled one)`).join("; ")}`);

  // ---------- Step 6: range coverage (report only) ----------
  log("\nStep 6. 80-in-100 weekly range coverage in FOMC and other weeks (report only; adoption needs a range-calibration re-check).");
  // (a) the existing calibrated bond-fund range: TLT and IEF, HAR from the shared cache, class-pooled z quantiles
  const bondHashes = X.verifyHashes(["xasset-yahoo-TLT.json", "xasset-yahoo-IEF.json"]);
  const bondCls = { ...X.CLASSES.find((c) => c.id === "bond-funds"), index: 2 };
  bondCls.list = bondCls.series.map((id) => X.loadSeries(id, bondCls));
  const bondClass = [bondCls];
  X.getForecasts(bondClass, bondHashes, () => {});
  const existing = (() => {
    const c = bondClass[0];
    const years = new Set([2026]);
    const base = c.list.map((s) => X.records(s, s.prep, 0, s.ret, s.fc[0], {}));
    for (const b of base) for (const r of b.recs) years.add(Number(r.originDate.slice(0, 4)));
    const zl = c.list.flatMap((s) => zValues(s.ret, s.dates, s.fc[0].har, 5, 22));
    const table = quantTable(zl, years, 1000);
    const rows = [];
    base.forEach((b, j) => { const s = c.list[j]; for (const r of b.recs) { const q = table.get(Number(r.originDate.slice(0, 4))); if (!q) continue; const sd = Math.sqrt(r.n * s.fc[0].har[r.t]); rows.push({ D: fomcWeeks.has(r.key), inside: r.R >= q[1] * sd && r.R <= q[4] * sd }); } });
    return { label: "Existing calibrated bond-fund weekly range (TLT and IEF, HAR, class-pooled quantiles), every week it covered from its exam start to 2026-11-29", ...coverageSplit(rows) };
  })();
  // (b) the same method on VUSTX/VFITX, with HAR and rebuilt on F
  const rebuilt = (() => {
    const out = {};
    for (const model of ["har", "f"]) {
      const zl = [], rowsBy = [];
      real.per.forEach((p, j) => {
        const s = exam[j];
        const har = harDaily(s.ret, s.dates, yearEndsOf(s.dates));
        const H = 5;
        const mult = (i) => {
          if (model === "har") return 1;
          const b = p.bByYear.get(Number(s.dates[i].slice(0, 4)));
          if (b == null) return NaN;
          let D = false;
          for (const e of scheduled) if (e.date > s.dates[i] && e.date <= s.dates[Math.min(i + H, s.dates.length - 1)]) { D = true; break; }
          return Math.exp(b * (D ? 1 : 0));
        };
        zl.push(...zValues(s.ret, s.dates, har.issued, H, 22, mult));
        rowsBy.push(p.scored);
      });
      const years = new Set(rowsBy.flat().map((r) => Number(r.originDate.slice(0, 4))));
      const table = quantTable(zl, years, 1000);
      const rows = [];
      for (const r of rowsBy.flat()) { const q = table.get(Number(r.originDate.slice(0, 4))); if (!q) continue; const sd = Math.sqrt(model === "har" ? r.H : r.F); rows.push({ D: r.D, inside: r.R >= q[1] * sd && r.R <= q[4] * sd }); }
      out[model] = { label: model === "har" ? "Same range method on VUSTX and VFITX with HAR (their own pooled quantiles), scored weeks 1997-2026" : "Range rebuilt on F = HAR x exp(b x D) (own pooled quantiles), scored weeks 1997-2026", ...coverageSplit(rows) };
    }
    return out;
  })();
  for (const r of [existing, rebuilt.har, rebuilt.f]) log(`  ${r.label}: FOMC weeks held ${r.fomcWeeks.held80} (${r.fomcWeeks.weeks}), other weeks ${r.otherWeeks.held80} (${r.otherWeeks.weeks})`);

  // ---------- Step 7: labelled report arms (seen series) ----------
  log("\nStep 7. Report arms on series already SEEN by the swing-size study (decide nothing): TLT/IEF pair, SPY.");
  const armHashes = X.verifyHashes(["xasset-yahoo-TLT.json", "xasset-yahoo-IEF.json", "xasset-yahoo-SPY.json"]);
  const fundCls = { id: "arm", kind: "fund" };
  const armSeries = (sym) => { const s = X.loadSeries(sym, fundCls); const keep = s.dates.map((d, k) => (d >= RET_FROM ? k : -1)).filter((k) => k >= 0); return { id: sym, dates: keep.map((k) => s.dates[k]), ret: Float64Array.from(keep.map((k) => s.ret[k])) }; };
  const arms = [];
  for (const [label, syms, seedOff] of [["TLT and IEF (seen in swing-size; adjusted close)", ["TLT", "IEF"], 200], ["SPY (seen in swing-size; adjusted close)", ["SPY"], 300]]) {
    const res = runPipeline(syms.map(armSeries), fomcWeeks, SEED_SE + seedOff);
    const row = { label, series: syms, wouldPassRule: res.fires, bPositiveAfter2000: res.bPositiveAfter2000, halves: res.halves.map((h) => ({ half: h.half, from: h.from, to: h.to, weeks: h.weeks, fomcWeeks: h.flaggedWeeks, meanGain: r4(h.mean), seNeweyWest: r4(h.seNeweyWest), seBootstrap: r4(h.seBootstrap), t: X.round(h.t, 3) })), bByYear: res.per.map((p) => ({ series: p.id, rows: p.bRows })) };
    arms.push(row);
    log(`  ${label}: ${row.halves.map((h) => `half ${h.half} t ${h.t} (${h.weeks} weeks)`).join("; ")}; b > 0 after 2000 ${row.bPositiveAfter2000}; would pass: ${row.wouldPassRule}`);
  }

  // ---------- verdict ----------
  const gates = [gateCalendar, gatePrices, gateFirstB];
  const gatesHold = gates.every((g) => g.holds);
  const placeboVoid = plac.fires;
  let verdict, verdictWords;
  if (!gatesHold) { verdict = "VOID"; verdictWords = `VOID: gate(s) failed (${gates.filter((g) => !g.holds).map((g) => g.id).join(", ")}).`; }
  else if (placeboVoid) { verdict = "VOID"; verdictWords = "VOID: the 3-weeks-later placebo also passed the rule."; }
  else if (real.fires) { verdict = "PASS"; verdictWords = `PASS: t ${real.halves.map((h) => X.round(h.t, 2)).join(" and ")} (both >= 2), b > 0 in every refit after 2000 for both funds; placebo did not pass.`; }
  else {
    verdict = "FAIL";
    const why = [];
    real.halves.forEach((h) => { if (!(h.t >= T_PASS)) why.push(`half ${h.half} t ${X.round(h.t, 2)} < 2`); });
    if (!real.bPositiveAfter2000) why.push(`b <= 0 in ${real.per.flatMap((p) => p.bRows.filter((r) => r.year > 2000 && !(r.b > 0)).map((r) => `${p.id} ${r.year}`)).join(", ")}`);
    verdictWords = `FAIL: ${why.join("; ")}.${power.likelyTooFewToTell ? " Pre-labelled 'likely too few to tell' (power below 0.5)." : ""} Placebo did not pass.`;
  }
  log(`\nVERDICT: ${verdictWords}`);
  const headline = verdict === "PASS"
    ? "For the two Vanguard Treasury funds, weeks with a scheduled Fed rate announcement did swing more than recent swing alone suggested, and adding that bump improved the weekly swing forecast in both halves of 1997-2026."
    : verdict === "VOID"
      ? "This test of whether Fed-meeting weeks swing more for Treasury funds could not give a usable answer, so nothing on the site changes."
      : "For two Treasury funds, adding a bump for weeks with a scheduled Fed rate announcement did not improve the weekly swing forecast in either half of 1997-2026; those weeks ran only slightly bigger than forecast, and not in every year.";
  const siteChange = verdict === "PASS"
    ? "No range change yet: the site may say Fed-announcement weeks tend to swing more for Treasury funds, but the weekly range stays as it is until a range-calibration re-check of the F-based range is registered and passed."
    : verdict === "VOID"
      ? "Nothing changes; record the entry as VOID with its reason."
      : `Keep one weekly range for bond funds regardless of the Fed calendar, and show the line: 'Fed-meeting weeks were not measurably bigger for these funds once recent swing is known.'${power.likelyTooFewToTell ? " Beside it, say plainly that this check was labelled 'likely too few to tell' before the data were read, so it is not proof that Fed weeks are no bigger: when a 30% bigger swing in Fed weeks was planted in the real funds' data afterwards, the test still did not reach its bar (a doubling did)." : ""} No other announcement-week bump may be registered and judged on VUSTX/VFITX 1997-2026.`;

  writeResults({
    verdict, verdictWords, headline, siteChange, passRule: entry.passRule, kill: entry.kill,
    gates, network, datesSha, preregSha, dateList, departures, power, calWeeks,
    real, plac, plantedEffectCheck, issuedOnly, describe, unschedCount, existing, rebuilt, arms, priceHashes, armHashes, exam,
  });
}

function writeResults(o) {
  const half = (h) => ({ half: h.half, from: h.from, to: h.to, weeks: h.weeks, fomcWeeks: h.flaggedWeeks, meanGain: r4(h.mean), seNeweyWest: r4(h.seNeweyWest), seBootstrap: r4(h.seBootstrap), se: r4(h.se), t: X.round(h.t, 3), passesTwo: h.t != null && h.t >= T_PASS });
  const data = {
    generatedAt: new Date().toISOString(),
    registerId: REGISTER_ID,
    registered: REGISTERED,
    verdict: o.verdict,
    verdictInWords: o.verdictWords ?? `VOID: ${o.reason}`,
    headline: o.headline ?? "This test of whether Fed-meeting weeks swing more for Treasury funds could not give a usable answer, so nothing on the site changes.",
    siteChange: o.siteChange ?? "Nothing changes; record the entry as VOID with its reason.",
    passRule: o.passRule ?? "F beats HAR at t >= 2 in BOTH halves, with b > 0 in every refit after 2000.",
    glossary: [
      "Swing: how much a fund's value moved in a week, measured as the sum of squared daily log returns (realised variance).",
      "HAR: the site's passed forecast of next week's swing, built from the last day's, week's and month's swings and refitted each 1 January.",
      "b: the bump for weeks holding a scheduled Fed rate announcement; F = HAR x exp(b) in those weeks and HAR otherwise.",
      "QLIKE: a standard score for swing forecasts (lower is better); gain = HAR's score minus F's score, so positive means F was better.",
      "t: the average gain divided by its standard error (the larger of two ways of allowing for weeks that bunch together); 2 or more is the registered bar.",
    ],
    order: {
      datesFile: `data/cache/${DATES_FILE}`, datesSha256: o.datesSha,
      preregFile: `data/cache/${PREREG_FILE}`, preregSha256: o.preregSha,
      statement: "The meeting-date list, the calendar-only gate, the per-half week counts and the power simulation were written to disk with these hashes before any price file was opened.",
    },
    gates: (o.gates ?? [o.gateCalendar]).map((g) => ({ id: g.id, rule: g.rule, holds: g.holds, detail: g.detail })),
    hostsRefused: o.network.refused,
    network: { host: HOST, userAgent: UA, paceMs: PACE_MS, fetched: o.network.requests, fromCache: o.network.cached },
    calendar: {
      scheduled: o.dateList.scheduled.length, unscheduled: o.dateList.unscheduled.length, cancelled: o.dateList.cancelled.map((c) => c.label),
      scheduledPerYear: Object.entries(o.dateList.scheduledPerYear).map(([year, count]) => ({ year: Number(year), count })),
      calendarWeeksPerHalf: o.calWeeks ?? null,
    },
    power: { ...o.power, statement: `Before any price was read: the rule fired in ${(100 * o.power.share).toFixed(1)}% of ${o.power.reps} synthetic worlds where Fed-week variance is 1.3x normal${o.power.likelyTooFewToTell ? ", below 0.5, so the entry was pre-labelled 'likely too few to tell'" : ", so a real 1.3x effect would usually have been found"}.` },
    departures: o.departures,
  };
  if (o.real) {
    Object.assign(data, {
      exam: {
        funds: o.exam.map((s) => ({ fund: s.id, returns: s.ret.length, from: s.dates[0], to: s.dates[s.dates.length - 1], firstPriceRow: s.info.firstRow, droppedRows: Object.entries(s.info.drops).map(([reason, count]) => ({ reason, count })), distributions: s.info.distributions.distributions, distributionsUsingAdjclose: s.info.distributions.atLeast1pct, manifestsChecked: s.info.manifests })),
        inputHashes: Object.entries(o.priceHashes).map(([file, sha256]) => ({ file, sha256 })),
        halves: o.real.halves.map(half),
        bPositiveAfter2000: o.real.bPositiveAfter2000,
        weeksSkipped: o.real.per.map((p) => ({ fund: p.id, tooFewRows: p.skipped.tooFewRows, zeroSwing: p.skipped.zeroRV, scored: p.scored.length })),
        meanLogSwingOverHar: o.describe,
      },
      mustAlsoReport: {
        bByYear: o.real.per.map((p) => ({ fund: p.id, rows: p.bRows })),
        harRefits: o.real.per.map((p) => ({ fund: p.id, columns: ["year", "fittedThrough", "nTrain", "b0", "b1_daily", "b2_weekly", "b3_monthly", "s2"], rows: p.refits.map((r) => [r.year, r.fittedThrough, r.nTrain, ...r.b, r.s2]) })),
        rangeCoverage80: { note: "Report only; adopting an F-based range needs a range-calibration re-check.", existingBondFundRange: o.existing, vustxVfitxHar: o.rebuilt.har, vustxVfitxRebuiltOnF: o.rebuilt.f },
        seenArms: o.arms,
        weeksWithUnscheduledAction: { note: "Weeks holding an unscheduled meeting, conference call or notation vote (not in the dummy; not every call changed rates).", rows: o.unschedCount },
        issuedForecastsOnlyReading: { note: "b refitted only from weeks with forecasts actually issued (first b in 1999; F = HAR before). Report only.", halves: o.issuedOnly },
      },
      placebo: { rule: "Dummy moved 3 weeks later (same count of flagged weeks, wrong weeks). If it passes the rule, the entry is VOID.", passes: o.plac.fires, bPositiveAfter2000: o.plac.bPositiveAfter2000, halves: o.plac.halves.map(half), bByYear: o.plac.per.map((p) => ({ fund: p.id, rows: p.bRows })) },
      plantedEffectCheck: o.plantedEffectCheck,
      kill: o.kill,
    });
  }
  const bytes = X.writeTs(OUT, "backtest-fomc-swing.mjs", "FomcSwing", "fomcSwing", data, "Results of register entry 2026-12-02-fomc-week-swing: does a bump for scheduled Fed-announcement weeks improve the weekly swing forecast for two Vanguard Treasury funds? gain = HAR QLIKE minus F QLIKE (positive = the bump helped).");
  log(`\nWrote src/lib/fomc-swing-results.ts (${(bytes / 1024).toFixed(0)} KB).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
