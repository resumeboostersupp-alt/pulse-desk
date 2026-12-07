// Register entry 2026-12-02-bet-price-range: a 24-hour range for a Kalshi bet's traded price.
//
// Run with `node scripts/backtest-bet-range.mjs` from the repo root. Re-runnable: every heavy step is
// cached under data/cache/bet-range-* and is not rebuilt (or re-fetched) when its cache exists.
// `--no-network` skips the Polymarket repeat if its downloads are not already cached.
//
// NO OUTCOME IS READ. The Kalshi `result` column and every Polymarket resolution field (outcomePrices,
// closedTime, umaResolutionStatus, winner) are never requested or kept. The archive is read through the
// frozen scripts/atlas/archive-io.mjs reader, which refuses result columns by name. Inputs are trade
// prices, sizes, sides and times, market tickers, titles and schedule fields (open and created times).
// close_time is never read: the entry says "scheduled anchor from the frozen anchors.mjs, never close_time",
// so kalshiAnchor() is called without it.
//
// Order of work (each step writes its file and sha256 into data/cache/bet-range-manifest.json before the
// next step starts; a later step refuses to run when an earlier file no longer matches):
//   1. markets: anchors and categories for every Kalshi market (frozen anchors.mjs, no close_time).
//   2. hourly: ONE streaming pass over the 72,134,741-row trade archive into an hourly per-market table
//      (data/cache/bet-range-hourly.bin). Gate: the row count must equal drop-counts.json.
//   3. units: every (market, New York day) snapshot at 16:00 New York, eligibility decided from what was
//      known at the snapshot (fills in the prior 24 h, price, the schedule) and the EWMA swing. Written and
//      hashed with the power COUNTS (units, events, days per exam half) BEFORE any target price is read.
//   4. fit: the DISCOVER targets (markets created before 2024-01-01, targets before 2024-01-01) give the
//      pooled quantiles of standardised logit moves (model) and the Y1 cell quantiles. Written and hashed.
//   5. power: the minimum detectable pinball difference from the discover-period Y1 loss variance,
//      written and hashed BEFORE any exam target is read.
//   6. exam: targets for 2024-01-01 .. 2025-11-25, scores, two-way clustered SEs, coverage, the placebo,
//      the 7-day arm.
//   7. Polymarket repeat (sign only, printed prices): gamma-api listings and clob prices-history, paced,
//      one reader per host, stop for good on 429/403/challenge.
//   8. writes src/lib/bet-range-results.ts.
import { readdirSync, existsSync, readFileSync, writeFileSync, renameSync, openSync, readSync, writeSync, closeSync, mkdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { REPO, KALSHI as KDIR, readRows, ms, nyDate, nyWall, HOUR, DAY, rng } from "./atlas/archive-io.mjs";
import { classifyKalshiSeries, atlasCategory } from "./atlas/kalshi-classify.mjs";
import { kalshiAnchor, kalshiSeriesTable } from "./atlas/anchors.mjs";

export const REGISTER_ID = "2026-12-02-bet-price-range";
const CACHE = REPO + "data/cache/";
const P = {
  manifest: CACHE + "bet-range-manifest.json",
  markets: CACHE + "bet-range-markets.json",
  hourly: CACHE + "bet-range-hourly.bin",
  hourlyInfo: CACHE + "bet-range-hourly.json",
  units: CACHE + "bet-range-units.bin",
  unitsInfo: CACHE + "bet-range-units.json",
  fit: CACHE + "bet-range-fit.json",
  power: CACHE + "bet-range-power.json",
  polyDir: CACHE + "bet-range-poly/",
};
const OUT_TS = REPO + "src/lib/bet-range-results.ts";

// ============================================================================ registered constants
export const LAMBDA = 0.94;
export const LEVELS = [0.025, 0.1, 0.25, 0.75, 0.9, 0.975];
/** Ranges: [lower index, upper index] into LEVELS for the 50, 80 and 95 in 100 ranges. */
export const RANGES = { 50: [2, 3], 80: [1, 4], 95: [0, 5] };
export const SNAPSHOT_MINUTE = 16 * 60; // 16:00 New York
export const MIN_FILLS_PER_SIDE = 5;
export const MIN_EWMA_CHANGES = 24;
export const PRICE_LO = 3, PRICE_HI = 97;
export const SETTLE_LO = 2, SETTLE_HI = 98;
export const T_BAR = 2;
export const EXAM = { h1: ["2024-01-01", "2024-12-31"], h2: ["2025-01-01", "2025-11-25"] };
export const DISCOVER_BEFORE = "2024-01-01";
export const PLACEBO_SEEDS = 200, PLACEBO_MAX_SHARE = 0.1;
export const COVERAGE_TOL = 3, COVERAGE_TOL_SETTLED = 6;
export const MIN_Y1_CELL = 100; // discover units needed in a Y1 cell before it falls back to its price band
export const ARM7_MIN = { events: 40, weeks: 40 };
const EXPECTED_TRADES = 72134741;
const HORIZONS = { d1: 24, d7: 168 };

// ============================================================================ pure arithmetic (tested)
export const logit = (cents) => Math.log(cents / (100 - cents));
export const invlogitCents = (x) => 100 / (1 + Math.exp(-x));
/** Price band 0..9 (ten 10-cent bands; 90-100 is band 9). */
export const priceBand = (c) => Math.min(9, Math.max(0, Math.floor(c / 10)));
/** Time-left band from hours to the scheduled anchor: 0 = under 2 days, 1 = 2-7 days, 2 = 7-30 days, 3 = over 30 days. */
export const timeBand = (h) => (h < 48 ? 0 : h < 168 ? 1 : h < 720 ? 2 : 3);
export const PRICE_BAND_LABELS = Array.from({ length: 10 }, (_, i) => `${i * 10}-${i * 10 + 10} cents`);
export const TIME_BAND_LABELS = ["under 2 days", "2 to 7 days", "7 to 30 days", "over 30 days"];
/** Pinball (quantile) loss of quantile q at level a for outcome y. */
export const pinball = (y, q, a) => (y - q) * (a - (y < q ? 1 : 0));
/** Mean pinball loss over LEVELS for quantiles qs (same order as LEVELS). */
export function meanPinball(y, qs) { let s = 0; for (let k = 0; k < LEVELS.length; k++) s += pinball(y, qs[k], LEVELS[k]); return s / LEVELS.length; }
/** Empirical quantile, type 7 (linear between order statistics) of an ascending-sorted array. */
export function quantile7(sorted, a) {
  const n = sorted.length; if (!n) return NaN;
  const h = (n - 1) * a, lo = Math.floor(h), hi = Math.min(n - 1, lo + 1);
  return sorted[lo] + (h - lo) * (sorted[hi] - sorted[lo]);
}
/** Inverse standard normal (Acklam). */
export function normInv(p) {
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
const Z_LEVELS = LEVELS.map(normInv);
/** Y0, nothing fitted: price-space normal, SD = sqrt(p(1-p) x horizon / time-to-anchor), clipped to [0, 100] cents. */
export function y0Quantiles(pCents, horizonH, timeLeftH) {
  const p = pCents / 100, sd = Math.sqrt((p * (1 - p) * horizonH) / timeLeftH);
  return Z_LEVELS.map((z) => 100 * Math.min(1, Math.max(0, p + z * sd)));
}
/** Model: price quantiles from the current price, the 24 h (or 7 d) logit swing s and the pooled z quantiles. */
export function modelQuantiles(pCents, s, zq) { const x = logit(pCents); return zq.map((z) => invlogitCents(x + z * s)); }
/** Y1: current price plus the cell's discover-period quantiles of the price change, clipped to [0, 100]. */
export function y1Quantiles(pCents, dq) { return dq.map((d) => Math.min(100, Math.max(0, pCents + d))); }
/**
 * EWMA of per-hour logit variance along a series of two-sided hourly points.
 * x_k = (logit p_k - logit p_{k-1})^2 / (hours between the two points). The first MIN_EWMA_CHANGES values
 * are averaged to seed it; each later value updates v = lambda v + (1 - lambda) x. Returns, for each
 * point k, the EWMA after the k-th change (NaN while fewer than MIN_EWMA_CHANGES changes exist).
 */
export function ewmaPath(endHours, cents, lambda = LAMBDA, minChanges = MIN_EWMA_CHANGES) {
  const n = endHours.length, out = new Float64Array(n).fill(NaN);
  let v = NaN, seed = 0;
  for (let k = 1; k < n; k++) {
    const x = (logit(cents[k]) - logit(cents[k - 1])) ** 2 / (endHours[k] - endHours[k - 1]);
    if (k <= minChanges) { seed += x; if (k === minChanges) v = seed / minChanges; }
    else v = lambda * v + (1 - lambda) * x;
    out[k] = v;
  }
  return out;
}
/**
 * Two-way clustered standard error of a weighted mean (Cameron, Gelbach and Miller 2011): the sum of the
 * one-way variances by A and by B minus the variance clustered on their intersection (here each row is
 * one A x B cell, so the intersection is the row). Each part carries G/(G-1). Falls back to the larger
 * one-way variance if the sum is not positive.
 */
export function twoWayMean(x, w, a, b) {
  const n = x.length; let W = 0, S = 0;
  for (let i = 0; i < n; i++) { W += w[i]; S += w[i] * x[i]; }
  const mean = S / W;
  const A = new Map(), B = new Map(); let vi = 0;
  for (let i = 0; i < n; i++) {
    const psi = (w[i] * (x[i] - mean)) / W;
    A.set(a[i], (A.get(a[i]) ?? 0) + psi); B.set(b[i], (B.get(b[i]) ?? 0) + psi); vi += psi * psi;
  }
  const part = (m) => { let s = 0; for (const v of m.values()) s += v * v; const g = m.size; return g > 1 ? (s * g) / (g - 1) : NaN; };
  const vA = part(A), vB = part(B), vI = n > 1 ? (vi * n) / (n - 1) : NaN;
  let v = vA + vB - vI; if (!(v > 0)) v = Math.max(vA, vB);
  const se = Math.sqrt(v);
  return { mean, se, t: mean / se, n, clustersA: A.size, clustersB: B.size };
}
/**
 * Target at T = t + horizon from an hourly table (hours ascending; each hour [h, h+1) closes at h+1).
 * If any fill in [t, T) traded at 2 or below or 98 or above, or the market's last fill is before T, the
 * unit is 'settled-in-window' and the target is the last traded price in an hour closing at or before T.
 * Otherwise the target is the last two-sided hourly price (mean of the yes-taker and no-taker averages)
 * closing at or before T.
 */
export function targetAt(H, tMs, TMs, lastFillMs) {
  const t = tMs / HOUR, T = TMs / HOUR;
  let settled = lastFillMs < TMs, lastAny = -1, lastTwo = -1;
  for (let i = 0; i < H.n && H.hour[i] < T; i++) {
    lastAny = i;
    if (H.yN[i] > 0 && H.nN[i] > 0) lastTwo = i;
    if (H.hour[i] >= t && (H.mn[i] <= SETTLE_LO || H.mx[i] >= SETTLE_HI)) settled = true;
  }
  if (settled) return lastAny < 0 ? null : { y: H.last[lastAny], settled: true };
  return lastTwo < 0 ? null : { y: (H.yP[lastTwo] + H.nP[lastTwo]) / 2, settled: false };
}

// ============================================================================ small helpers
const log = (...a) => console.log(...a);
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const dayNum = (d) => Math.round(Date.parse(d + "T00:00:00Z") / DAY);
const dayStr = (n) => new Date(n * DAY).toISOString().slice(0, 10);
function isoWeekKey(n) { const d = new Date(n * DAY); const dow = (d.getUTCDay() + 6) % 7; const th = new Date((n - dow + 3) * DAY); const y = th.getUTCFullYear(); const w1 = Date.UTC(y, 0, 4); return `${y}-W${String(1 + Math.round(((th - w1) / DAY - 3 + ((new Date(w1).getUTCDay() + 6) % 7)) / 7)).padStart(2, "0")}`; }
function manifest() { return existsSync(P.manifest) ? JSON.parse(readFileSync(P.manifest, "utf8")) : { note: "Steps in the order they were written. Each sha256 was taken when the step finished, before the next step read anything.", steps: [] }; }
function record(step, files, extra = {}) {
  const m = manifest(); m.steps = m.steps.filter((s) => s.step !== step);
  m.steps.push({ step, writtenAt: new Date().toISOString(), files: files.map((f) => ({ file: f.replace(REPO, ""), sha256: sha(f) })), ...extra });
  writeFileSync(P.manifest, JSON.stringify(m, null, 1));
}
function checkStep(step) {
  const s = manifest().steps.find((x) => x.step === step); if (!s) return false;
  for (const f of s.files) { const p = REPO + f.file; if (!existsSync(p) || sha(p) !== f.sha256) { console.error(`STOP: ${f.file} no longer matches the sha256 recorded for step '${step}'.`); process.exit(2); } }
  return true;
}
const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
const byNum = (a, b) => +a.split("_")[1] - +b.split("_")[1];

// ============================================================================ 1. markets
async function stepMarkets() {
  if (existsSync(P.markets) && checkStep("markets")) return JSON.parse(readFileSync(P.markets, "utf8"));
  log("step 1: anchors and categories (frozen anchors.mjs, called without close_time)");
  const files = readdirSync(KDIR + "markets/").filter((f) => f.endsWith(".parquet")).sort();
  const seriesTab = kalshiSeriesTable();
  const M = { ticker: [], event: [], cat: [], anchor: [], created: [] }, drops = {}, catCache = new Map();
  let total = 0;
  for (const f of files) {
    for (const [tk, ev, title, ot, ct, vol] of await readRows(KDIR + "markets/" + f, ["ticker", "event_ticker", "title", "open_time", "created_time", "volume"])) {
      total++;
      if (!(Number(vol) > 0)) { bump(drops, "no volume (never traded)"); continue; } // the atlas ticker map: covers every trade
      const series = String(ev ?? "").split("-")[0];
      let cat = catCache.get(series);
      if (cat === undefined) { cat = atlasCategory(classifyKalshiSeries(series, seriesTab[series]?.title0 ?? title)); catCache.set(series, cat); }
      const a = kalshiAnchor({ ticker: tk, event_ticker: ev, title, open_time: ms(ot) });
      if (a.drop) { bump(drops, a.drop); continue; }
      M.ticker.push(tk); M.event.push(ev); M.cat.push(cat); M.anchor.push(a.anchor); M.created.push(ms(ct));
    }
  }
  const out = { note: "Kalshi markets with a scheduled anchor from the frozen anchors.mjs (close_time never passed). No result column is read.", total, anchored: M.ticker.length, drops, ...M };
  writeFileSync(P.markets, JSON.stringify(out));
  record("markets", [P.markets]);
  log(`  ${total} markets, ${M.ticker.length} anchored`);
  return out;
}

// ============================================================================ 2. hourly table
// Block per market: int32 market index, int32 hours, float64 first fill ms, float64 last fill ms, int32 fills,
// then per hour (28 bytes): int32 hour, uint16 yes-taker fills, uint16 no-taker fills, float32 yes-taker
// contracts, float32 yes-taker average yes price, float32 no-taker contracts, float32 no-taker average yes
// price (the yes-implied price of a no-taker fill), uint8 last yes price, uint8 lowest, uint8 highest, pad.
const HDR = 28, REC = 28;
async function stepHourly(MK) {
  if (existsSync(P.hourly) && existsSync(P.hourlyInfo) && checkStep("hourly")) return JSON.parse(readFileSync(P.hourlyInfo, "utf8"));
  log("step 2: one streaming pass over the Kalshi trade archive into an hourly table");
  const idx = new Map(MK.ticker.map((t, i) => [t, i]));
  const files = readdirSync(KDIR + "trades/").filter((f) => f.endsWith(".parquet")).sort(byNum);
  const fd = openSync(P.hourly + ".part", "w");
  let wbuf = Buffer.alloc(1 << 24), wpos = 0, bytes = 0;
  const flushW = () => { if (wpos) { writeSync(fd, wbuf, 0, wpos); bytes += wpos; wpos = 0; } };
  const need = (k) => { if (wpos + k > wbuf.length) { flushW(); if (k > wbuf.length) wbuf = Buffer.alloc(k * 2); } };
  const C = { trades: 0, tradesOnUnanchored: 0, tradesOtherSide: 0, priceOutside1to99: 0, marketsWritten: 0, hoursWritten: 0, runsSplit: 0, runsNotSorted: 0, firstTradeMs: Infinity, lastTradeMs: -Infinity };
  const done = new Set();
  let cap = 1 << 16, rt = new Float64Array(cap), rc = new Uint8Array(cap), rw = new Float64Array(cap), rs = new Uint8Array(cap), rn = 0, cur = null;
  const grow = () => {
    cap *= 2;
    const a = new Float64Array(cap); a.set(rt); rt = a;
    const b = new Uint8Array(cap); b.set(rc); rc = b;
    const c = new Float64Array(cap); c.set(rw); rw = c;
    const d = new Uint8Array(cap); d.set(rs); rs = d;
  };
  const flush = () => {
    if (cur == null || rn === 0) return;
    if (done.has(cur)) C.runsSplit++;
    done.add(cur);
    const mi = idx.get(cur);
    if (mi === undefined) { C.tradesOnUnanchored += rn; return; }
    const ord = Array.from({ length: rn }, (_, j) => rn - 1 - j); // runs are stored newest first
    let sorted = true; for (let j = 1; j < rn; j++) if (rt[ord[j]] < rt[ord[j - 1]]) { sorted = false; break; }
    if (!sorted) { C.runsNotSorted++; ord.sort((x, y) => rt[x] - rt[y] || y - x); }
    const recs = []; let h = null, r = null;
    for (const j of ord) {
      const hr = Math.floor(rt[j] / HOUR);
      if (hr !== h) { h = hr; r = { hour: hr, yN: 0, nN: 0, yW: 0, yPW: 0, nW: 0, nPW: 0, last: 0, mn: 100, mx: 0 }; recs.push(r); }
      const c = rc[j], w = rw[j];
      if (rs[j] === 1) { r.yN++; r.yW += w; r.yPW += w * c; } else if (rs[j] === 2) { r.nN++; r.nW += w; r.nPW += w * c; }
      r.last = c; if (c < r.mn) r.mn = c; if (c > r.mx) r.mx = c;
    }
    need(HDR + recs.length * REC);
    wbuf.writeInt32LE(mi, wpos); wbuf.writeInt32LE(recs.length, wpos + 4); wbuf.writeDoubleLE(rt[ord[0]], wpos + 8); wbuf.writeDoubleLE(rt[ord[rn - 1]], wpos + 16); wbuf.writeInt32LE(rn, wpos + 24); wpos += HDR;
    for (const x of recs) {
      wbuf.writeInt32LE(x.hour, wpos); wbuf.writeUInt16LE(Math.min(65535, x.yN), wpos + 4); wbuf.writeUInt16LE(Math.min(65535, x.nN), wpos + 6);
      wbuf.writeFloatLE(x.yW, wpos + 8); wbuf.writeFloatLE(x.yW > 0 ? x.yPW / x.yW : 0, wpos + 12); wbuf.writeFloatLE(x.nW, wpos + 16); wbuf.writeFloatLE(x.nW > 0 ? x.nPW / x.nW : 0, wpos + 20);
      wbuf.writeUInt8(x.last, wpos + 24); wbuf.writeUInt8(x.mn, wpos + 25); wbuf.writeUInt8(x.mx, wpos + 26); wbuf.writeUInt8(0, wpos + 27); wpos += REC;
    }
    C.marketsWritten++; C.hoursWritten += recs.length;
  };
  const t0 = Date.now(); let nf = 0;
  for (const f of files) {
    for (const [tk, cnt, yp, side, ct] of await readRows(KDIR + "trades/" + f, ["ticker", "count", "yes_price", "taker_side", "created_time"])) {
      C.trades++;
      if (tk !== cur) { flush(); cur = tk; rn = 0; }
      const t = ms(ct), c = Number(yp);
      if (t < C.firstTradeMs) C.firstTradeMs = t; if (t > C.lastTradeMs) C.lastTradeMs = t;
      if (!(c >= 1 && c <= 99)) { C.priceOutside1to99++; continue; }
      if (side !== "yes" && side !== "no") C.tradesOtherSide++;
      if (rn === cap) grow();
      rt[rn] = t; rc[rn] = c; rw[rn] = Number(cnt); rs[rn] = side === "yes" ? 1 : side === "no" ? 2 : 0; rn++;
    }
    if (++nf % 500 === 0) log(`  ${nf}/${files.length} files, ${C.trades} trades, ${((Date.now() - t0) / 1000).toFixed(0)} s, rss ${(process.memoryUsage().rss / 1e6) | 0} MB`);
  }
  flush(); flushW(); closeSync(fd);
  renameSync(P.hourly + ".part", P.hourly);
  const info = { ...C, bytes, gate: { expectedTrades: EXPECTED_TRADES, rowsMatch: C.trades === EXPECTED_TRADES, runsSplit: C.runsSplit }, firstTrade: new Date(C.firstTradeMs).toISOString(), lastTrade: new Date(C.lastTradeMs).toISOString() };
  writeFileSync(P.hourlyInfo, JSON.stringify(info, null, 1));
  record("hourly", [P.hourly, P.hourlyInfo]);
  log(`  done: ${JSON.stringify(info)}`);
  return info;
}

/** Stream the hourly table one market block at a time. */
function* hourlyBlocks() {
  const fd = openSync(P.hourly, "r"), size = statSync(P.hourly).size;
  let buf = Buffer.alloc(1 << 25), have = 0, pos = 0, fileAt = 0;
  const fill = (k) => {
    if (have - pos >= k) return true;
    buf.copy(buf, 0, pos, have); have -= pos; pos = 0;
    if (k > buf.length) { const nb = Buffer.alloc(k * 2); buf.copy(nb, 0, 0, have); buf = nb; }
    while (have < k && fileAt < size) { const r = readSync(fd, buf, have, buf.length - have, fileAt); fileAt += r; have += r; if (!r) break; }
    return have - pos >= k;
  };
  try {
    while (fill(HDR)) {
      const mi = buf.readInt32LE(pos), n = buf.readInt32LE(pos + 4), first = buf.readDoubleLE(pos + 8), last = buf.readDoubleLE(pos + 16), fills = buf.readInt32LE(pos + 24);
      pos += HDR;
      if (!fill(n * REC)) throw new Error("truncated hourly table");
      const H = { mi, n, first, lastFill: last, fills, hour: new Int32Array(n), yN: new Uint16Array(n), nN: new Uint16Array(n), yW: new Float32Array(n), yP: new Float32Array(n), nW: new Float32Array(n), nP: new Float32Array(n), last: new Uint8Array(n), mn: new Uint8Array(n), mx: new Uint8Array(n) };
      for (let i = 0; i < n; i++, pos += REC) {
        H.hour[i] = buf.readInt32LE(pos); H.yN[i] = buf.readUInt16LE(pos + 4); H.nN[i] = buf.readUInt16LE(pos + 6);
        H.yW[i] = buf.readFloatLE(pos + 8); H.yP[i] = buf.readFloatLE(pos + 12); H.nW[i] = buf.readFloatLE(pos + 16); H.nP[i] = buf.readFloatLE(pos + 20);
        H.last[i] = buf[pos + 24]; H.mn[i] = buf[pos + 25]; H.mx[i] = buf[pos + 26];
      }
      yield H;
    }
  } finally { closeSync(fd); }
}

// ============================================================================ 3. units (no target is read)
// Period codes: 0 = discover, 1 = exam half 1, 2 = exam half 2, 255 = none.
const U_FIELDS = [["mi", Int32Array], ["day", Int32Array], ["p0", Float32Array], ["v", Float64Array], ["tl", Float32Array], ["per1", Uint8Array], ["per7", Uint8Array]];
function periodOf(created, tMs, TMs, day) {
  const disc = nyWall(DISCOVER_BEFORE, 0);
  if (created < disc && TMs <= disc) return 0;
  const d = dayStr(day);
  if (d >= EXAM.h1[0] && d <= EXAM.h1[1]) return 1;
  if (d >= EXAM.h2[0] && d <= EXAM.h2[1]) return 2;
  return 255;
}
function stepUnits(MK, HI) {
  if (existsSync(P.units) && existsSync(P.unitsInfo) && checkStep("units")) return loadUnits();
  log("step 3: snapshot units at 16:00 New York (eligibility from data known at the snapshot; no target read)");
  const archiveLast = HI.lastTradeMs;
  const cols = Object.fromEntries(U_FIELDS.map(([k]) => [k, []]));
  const drops = {}, drop7 = {}, oneSided = { reached: { 0: 0, 1: 0, 2: 0, all: 0 }, skipped: { 0: 0, 1: 0, 2: 0, all: 0 } };
  let zeroSwing = 0;
  for (const H of hourlyBlocks()) {
    const mi = H.mi, anchor = MK.anchor[mi], created = MK.created[mi];
    // two-sided hourly points
    const ptEnd = [], ptP = [];
    for (let i = 0; i < H.n; i++) if (H.yN[i] > 0 && H.nN[i] > 0) { ptEnd.push(H.hour[i] + 1); ptP.push((H.yP[i] + H.nP[i]) / 2); }
    const ew = ewmaPath(ptEnd, ptP);
    const cy = new Int32Array(H.n + 1), cn = new Int32Array(H.n + 1);
    for (let i = 0; i < H.n; i++) { cy[i + 1] = cy[i] + H.yN[i]; cn[i + 1] = cn[i] + H.nN[i]; }
    const lbH = (x) => { let lo = 0, hi = H.n; while (lo < hi) { const m = (lo + hi) >> 1; if (H.hour[m] < x) lo = m + 1; else hi = m; } return lo; };
    const lbP = (x) => { let lo = 0, hi = ptEnd.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ptEnd[m] <= x) lo = m + 1; else hi = m; } return lo; }; // count of points with end <= x
    const d0 = dayNum(nyDate(H.first)), d1 = dayNum(nyDate(H.lastFill)) + 1;
    for (let day = d0; day <= d1; day++) {
      const t = nyWall(dayStr(day), SNAPSHOT_MINUTE), th = t / HOUR;
      const i0 = lbH(th - 24), i1 = lbH(th); // hours in [t-24h, t)
      if (i1 === i0) continue; // no fill in the prior 24 h: not a candidate day
      const why = (() => {
        if (!(anchor - t > 25 * HOUR)) return "scheduled anchor 25 h away or less";
        if (cy[i1] - cy[i0] < MIN_FILLS_PER_SIDE || cn[i1] - cn[i0] < MIN_FILLS_PER_SIDE) return "fewer than 5 fills on a side in the prior 24 h";
        return null;
      })();
      if (why) { bump(drops, why); continue; }
      const per1Pre = periodOf(created, t, t + 24 * HOUR, day);
      oneSided.reached.all++; if (per1Pre !== 255) oneSided.reached[per1Pre]++;
      const j = i1 - 1; // last hour with any fill closing at or before t
      if (!(H.yN[j] > 0 && H.nN[j] > 0)) { bump(drops, "last traded hour one-sided (skipped)"); oneSided.skipped.all++; if (per1Pre !== 255) oneSided.skipped[per1Pre]++; continue; }
      const p0 = (H.yP[j] + H.nP[j]) / 2;
      if (!(p0 >= PRICE_LO && p0 <= PRICE_HI)) { bump(drops, "price outside 3-97 cents"); continue; }
      const np = lbP(th);
      if (np - 1 < MIN_EWMA_CHANGES) { bump(drops, "fewer than 24 hourly changes"); continue; }
      const v = ew[np - 1];
      if (t + 24 * HOUR > archiveLast) { bump(drops, "target time after the archive's last trade"); continue; }
      const per1 = per1Pre;
      if (per1 === 255) { bump(drops, "outside the discover and exam periods"); continue; }
      bump(drops, "ELIGIBLE " + ["discover", "exam half 1", "exam half 2"][per1]);
      if (!(v > 0)) zeroSwing++;
      let per7 = 255;
      if (!(anchor - t > (7 * 24 + 1) * HOUR)) bump(drop7, "scheduled anchor 7 d + 1 h away or less");
      else if (t + 7 * DAY > archiveLast) bump(drop7, "target time after the archive's last trade");
      else { per7 = periodOf(created, t, t + 7 * DAY, day); bump(drop7, per7 === 255 ? "outside the periods (7 d target crosses 2024-01-01)" : "ELIGIBLE " + ["discover", "exam half 1", "exam half 2"][per7]); }
      cols.mi.push(mi); cols.day.push(day); cols.p0.push(p0); cols.v.push(v); cols.tl.push((anchor - t) / HOUR); cols.per1.push(per1); cols.per7.push(per7);
    }
  }
  const n = cols.mi.length;
  const fd = openSync(P.units, "w");
  for (const [k, T] of U_FIELDS) { const a = T.from(cols[k]); writeSync(fd, Buffer.from(a.buffer, a.byteOffset, a.byteLength)); }
  closeSync(fd);
  // power COUNTS from snapshot eligibility alone (before any target is read)
  const counts = {};
  for (const [hz, perKey] of [["d1", "per1"], ["d7", "per7"]]) {
    for (const per of [0, 1, 2]) {
      const ev = new Set(), days = new Set(); let u = 0;
      for (let i = 0; i < n; i++) if (cols[perKey][i] === per) { u++; ev.add(MK.event[cols.mi[i]]); days.add(cols.day[i]); }
      counts[`${hz}:${["discover", "h1", "h2"][per]}`] = { units: u, events: ev.size, days: days.size };
    }
  }
  // 7-day arm: categories with at least 40 events and 40 weeks in each half (from eligibility alone)
  const arm7 = {};
  for (let i = 0; i < n; i++) {
    const per = cols.per7[i]; if (per !== 1 && per !== 2) continue;
    const c = MK.cat[cols.mi[i]]; const o = (arm7[c] ??= { 1: { ev: new Set(), wk: new Set(), units: 0 }, 2: { ev: new Set(), wk: new Set(), units: 0 } });
    o[per].ev.add(MK.event[cols.mi[i]]); o[per].wk.add(isoWeekKey(cols.day[i])); o[per].units++;
  }
  const arm7Cats = Object.fromEntries(Object.entries(arm7).map(([c, o]) => [c, { h1: { units: o[1].units, events: o[1].ev.size, weeks: o[1].wk.size }, h2: { units: o[2].units, events: o[2].ev.size, weeks: o[2].wk.size }, powered: [1, 2].every((h) => o[h].ev.size >= ARM7_MIN.events && o[h].wk.size >= ARM7_MIN.weeks) }]));
  const info = {
    note: "Written before any target price was read. Eligibility uses only fills before the snapshot, the snapshot price, the scheduled anchor and the archive's last trade time.",
    units: n, archiveLastTrade: new Date(archiveLast).toISOString(), drops, drops7: drop7, oneSided, zeroSwingUnits: zeroSwing, counts, arm7Cats,
  };
  writeFileSync(P.unitsInfo, JSON.stringify(info, null, 1));
  record("units", [P.units, P.unitsInfo]);
  log("  units:", n, JSON.stringify(counts));
  return loadUnits();
}
function loadUnits() {
  const info = JSON.parse(readFileSync(P.unitsInfo, "utf8")), n = info.units, buf = readFileSync(P.units);
  const U = { n, info }; let off = 0;
  for (const [k, T] of U_FIELDS) { const bytes = n * T.BYTES_PER_ELEMENT; U[k] = new T(buf.buffer.slice(buf.byteOffset + off, buf.byteOffset + off + bytes)); off += bytes; }
  return U;
}

/** Targets for the selected units (one pass over the hourly table). Returns Float32 y and Uint8 settled (255 = no target). */
function readTargets(U, select, horizonH) {
  const y = new Float32Array(U.n).fill(NaN), st = new Uint8Array(U.n).fill(255);
  const byM = new Map();
  for (let i = 0; i < U.n; i++) if (select(i)) { const m = U.mi[i]; if (!byM.has(m)) byM.set(m, []); byM.get(m).push(i); }
  for (const H of hourlyBlocks()) {
    const list = byM.get(H.mi); if (!list) continue;
    for (const i of list) {
      const t = nyWall(dayStr(U.day[i]), SNAPSHOT_MINUTE), r = targetAt(H, t, t + horizonH * HOUR, H.lastFill);
      if (r) { y[i] = r.y; st[i] = r.settled ? 1 : 0; }
    }
  }
  return { y, st };
}

// ============================================================================ 4. discover fit
function fitFrom(U, sel, y, horizonH) {
  const z = [], cell = Array.from({ length: 40 }, () => []), band = Array.from({ length: 10 }, () => []), all = [];
  let tiny = 0;
  for (let i = 0; i < U.n; i++) {
    if (!sel(i) || !Number.isFinite(y[i])) continue;
    const s = Math.sqrt(U.v[i] * horizonH);
    if (!(s > 1e-9)) { tiny++; continue; }
    z.push((logit(y[i]) - logit(U.p0[i])) / s);
    const d = y[i] - U.p0[i], pb = priceBand(U.p0[i]), tb = timeBand(U.tl[i]);
    cell[pb * 4 + tb].push(d); band[pb].push(d); all.push(d);
  }
  const qs = (a) => { const s = Float64Array.from(a).sort(); return LEVELS.map((l) => quantile7(s, l)); };
  const zq = qs(z), allQ = qs(all);
  const y1 = cell.map((c, k) => {
    const pb = Math.floor(k / 4);
    if (c.length >= MIN_Y1_CELL) return { n: c.length, from: "cell", q: qs(c) };
    if (band[pb].length >= MIN_Y1_CELL) return { n: c.length, from: "price band (cell under 100)", q: qs(band[pb]) };
    return { n: c.length, from: "all discover units (cell and band under 100)", q: allQ };
  });
  // Literal Y1: the cell's own quantiles whenever the cell has any discover unit; an empty cell takes its price band, then all.
  const y1lit = cell.map((c, k) => {
    const pb = Math.floor(k / 4);
    if (c.length >= 1) return { n: c.length, from: "cell", q: qs(c) };
    if (band[pb].length >= 1) return { n: 0, from: "price band (empty cell)", q: qs(band[pb]) };
    return { n: 0, from: "all discover units (empty cell and band)", q: allQ };
  });
  const rq = (arr) => arr.map((c) => ({ ...c, q: c.q.map((x) => r4(x)) }));
  return { units: z.length, zeroSwingDropped: tiny, zq: zq.map((x) => r4(x)), y1: rq(y1), y1lit: rq(y1lit) };
}

// ============================================================================ scoring
/** Coverage bits: model 50/80/95 = bits 0-2, Y1 50/80/95 = bits 3-5, Y0 50/80/95 = bits 6-8. */
export function coverBits(y, qs, shift) {
  let b = 0; const L = [50, 80, 95];
  for (let k = 0; k < 3; k++) { const [lo, hi] = RANGES[L[k]]; if (y >= qs[lo] && y <= qs[hi]) b |= 1 << (shift + k); }
  return b;
}
function scoreSet(U, sel, y, fit, horizonH) {
  const idx = [], LM = new Float64Array(U.n), L0 = new Float64Array(U.n), L1 = new Float64Array(U.n), L1b = new Float64Array(U.n), BITS = new Uint16Array(U.n);
  for (let i = 0; i < U.n; i++) {
    if (!sel(i) || !Number.isFinite(y[i])) continue;
    const p0 = U.p0[i], s = Math.sqrt(U.v[i] * horizonH);
    const qm = modelQuantiles(p0, s, fit.zq), q0 = y0Quantiles(p0, horizonH, U.tl[i]), q1 = y1Quantiles(p0, fit.y1[priceBand(p0) * 4 + timeBand(U.tl[i])].q);
    const q1b = y1Quantiles(p0, fit.y1lit[priceBand(p0) * 4 + timeBand(U.tl[i])].q);
    idx.push(i); LM[i] = meanPinball(y[i], qm); L0[i] = meanPinball(y[i], q0); L1[i] = meanPinball(y[i], q1); L1b[i] = meanPinball(y[i], q1b);
    BITS[i] = coverBits(y[i], qm, 0) | coverBits(y[i], q1, 3) | coverBits(y[i], q0, 6);
  }
  return { idx, LM, L0, L1, L1b, BITS };
}
/** Event-day groups for a set of unit indices; weights for 'each event weighted equally' within a half. */
function groupsOf(U, MK, idxs, halfOf) {
  const key = new Map(), G = { ev: [], day: [], half: [], n: [], members: [] };
  for (const i of idxs) {
    const k = MK.event[U.mi[i]] + "|" + U.day[i];
    let g = key.get(k);
    if (g === undefined) { g = G.ev.length; key.set(k, g); G.ev.push(MK.event[U.mi[i]]); G.day.push(U.day[i]); G.half.push(halfOf(i)); G.n.push(0); G.members.push([]); }
    G.n[g]++; G.members[g].push(i);
  }
  const daysOfEv = new Map();
  for (let g = 0; g < G.ev.length; g++) { const k = G.half[g] + "|" + G.ev[g]; daysOfEv.set(k, (daysOfEv.get(k) ?? 0) + 1); }
  G.wEvent = G.ev.map((e, g) => 1 / daysOfEv.get(G.half[g] + "|" + e));
  return G;
}
/** Mean and two-way SE (event, New York date) of a per-unit value, units averaged within event-day first, per half and weighting. */
function halfStats(G, valOfUnit, halves) {
  const out = {};
  for (const h of halves) {
    const x = [], wE = [], w1 = [], a = [], b = [];
    for (let g = 0; g < G.ev.length; g++) {
      if (G.half[g] !== h) continue;
      let s = 0; for (const i of G.members[g]) s += valOfUnit(i); x.push(s / G.n[g]); wE.push(G.wEvent[g]); w1.push(1); a.push(G.ev[g]); b.push(G.day[g]);
    }
    if (!x.length) { out[h] = null; continue; }
    out[h] = { eachEventEqual: twoWayMean(x, wE, a, b), eachEventDayEqual: twoWayMean(x, w1, a, b) };
  }
  return out;
}
const tStat = (o) => ({ mean: r4(o.mean), se: r4(o.se), t: r2(o.t), eventDays: o.n, events: o.clustersA, days: o.clustersB });

// ============================================================================ 7. Polymarket repeat (printed prices, sign only)
const UA = "pulse-desk-research/1.0 (price-range backtest; no personal data)";
const HOSTS = { gamma: { base: "https://gamma-api.polymarket.com", gapMs: 1500, last: 0 }, clob: { base: "https://clob.polymarket.com", gapMs: 1500, last: 0 } };
const POLY_SAMPLE = 600, POLY_HISTORY_DAYS = 28, POLY_CHUNK_DAYS = 14, POLY_FIRST_END = "2026-01-26", POLY_MIN_VOLUME = 10000, POLY_MIN_LIFE_DAYS = 3;
const KEEP_FIELDS = ["id", "conditionId", "slug", "question", "startDate", "endDate", "createdAt", "outcomes", "clobTokenIds", "volumeNum"];
function stoppedHosts() { const f = P.polyDir + "stopped-hosts.json"; return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {}; }
async function politeGet(hostKey, path) {
  const stopped = stoppedHosts();
  if (stopped[hostKey]) throw Object.assign(new Error(`host ${hostKey} stopped earlier: ${stopped[hostKey].why}`), { stopped: true });
  const h = HOSTS[hostKey], wait = h.last + h.gapMs - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  h.last = Date.now();
  let res;
  try { res = await fetch(h.base + path, { headers: { "user-agent": UA, accept: "application/json" } }); }
  catch (e) { h.last = Date.now(); throw e; }
  h.last = Date.now();
  const text = await res.text();
  const challenge = /<html|cf-chl|captcha|challenge-platform/i.test(text.slice(0, 2000)) && !/^\s*[[{]/.test(text);
  if (res.status === 429 || res.status === 403 || challenge) {
    const s = stoppedHosts(); s[hostKey] = { at: new Date().toISOString(), status: res.status, why: res.status === 429 ? "429 too many requests" : res.status === 403 ? "403 refused" : "bot challenge page", path };
    writeFileSync(P.polyDir + "stopped-hosts.json", JSON.stringify(s, null, 1));
    throw Object.assign(new Error(`host ${hostKey} refused (${s[hostKey].why}); stopped for good`), { stopped: true });
  }
  return { status: res.status, text };
}
async function polyListing(allowNet) {
  mkdirSync(P.polyDir, { recursive: true });
  const listFile = P.polyDir + "listing.json";
  if (existsSync(listFile)) { const L = JSON.parse(readFileSync(listFile, "utf8")); if (L.complete) return L; }
  const L = existsSync(listFile) ? JSON.parse(readFileSync(listFile, "utf8")) : { complete: false, days: {}, markets: {}, truncatedDays: [], refused: null };
  if (!allowNet) return L;
  const lastDay = nyDate(Date.now() - DAY);
  for (let d = dayNum(POLY_FIRST_END); dayStr(d) <= lastDay; d++) {
    const ds = dayStr(d); if (L.days[ds] != null) continue;
    let off = 0, got = 0;
    for (;;) {
      const q = `/markets?closed=true&end_date_min=${ds}T00:00:00Z&end_date_max=${dayStr(d + 1)}T00:00:00Z&start_date_max=${dayStr(d - POLY_MIN_LIFE_DAYS)}T00:00:00Z&volume_num_min=${POLY_MIN_VOLUME}&limit=100&offset=${off}`;
      let r;
      try { r = await politeGet("gamma", q); } catch (e) { if (e.stopped) { L.refused = e.message; writeFileSync(listFile, JSON.stringify(L)); return L; } throw e; }
      if (r.status === 422) { L.truncatedDays.push(ds); break; }
      if (r.status !== 200) throw new Error(`gamma ${r.status} on ${q}: ${r.text.slice(0, 200)}`);
      const arr = JSON.parse(r.text);
      for (const m of arr) { // keep only non-outcome fields; outcomePrices and resolution fields are dropped unread
        const k = {}; for (const f of KEEP_FIELDS) k[f] = m[f];
        k.eventId = Array.isArray(m.events) && m.events[0] ? String(m.events[0].id) : null;
        L.markets[String(m.id)] = k;
      }
      got += arr.length; off += 100;
      if (arr.length < 100) break;
    }
    L.days[ds] = got;
    if (d % 10 === 0) { writeFileSync(listFile, JSON.stringify(L)); log(`  gamma listing through ${ds}: ${Object.keys(L.markets).length} markets`); }
  }
  L.complete = true; writeFileSync(listFile, JSON.stringify(L));
  return L;
}
function polyUniverse(L) {
  const f = P.polyDir + "universe.json";
  if (existsSync(f)) return JSON.parse(readFileSync(f, "utf8"));
  const rows = [];
  for (const m of Object.values(L.markets)) {
    let outs = [], toks = []; try { outs = JSON.parse(m.outcomes || "[]"); toks = JSON.parse(m.clobTokenIds || "[]"); } catch { /* ignored */ }
    const end = Date.parse(m.endDate), start = Date.parse(m.startDate);
    if (outs.length !== 2 || toks.length !== 2 || !Number.isFinite(end) || !Number.isFinite(start)) continue;
    if (end - start < POLY_MIN_LIFE_DAYS * DAY || nyDate(end) < POLY_FIRST_END) continue;
    rows.push({ id: m.id, conditionId: m.conditionId, eventId: m.eventId ?? m.id, slug: m.slug, token: String(toks[0]), outcome0: outs[0], start, end, rank: createHash("sha256").update(String(m.conditionId)).digest("hex") });
  }
  rows.sort((a, b) => (a.rank < b.rank ? -1 : 1));
  const U = { note: `Fixed before any price was read: closed two-outcome markets ending ${POLY_FIRST_END} onward with listed volume >= ${POLY_MIN_VOLUME} and a scheduled life of >= ${POLY_MIN_LIFE_DAYS} days; the ${POLY_SAMPLE} with the smallest sha256(conditionId).`, eligible: rows.length, sample: rows.slice(0, POLY_SAMPLE) };
  writeFileSync(f, JSON.stringify(U));
  return U;
}
async function polyHistory(U, allowNet) {
  const out = {}; let refused = null, fetched = 0;
  for (const m of U.sample) {
    const f = P.polyDir + `hist-${m.conditionId.slice(2, 18)}.json`;
    if (existsSync(f)) { out[m.id] = JSON.parse(readFileSync(f, "utf8")); continue; }
    if (!allowNet || refused) continue;
    const endS = Math.floor(Math.min(m.end, Date.now()) / 1000), startS = Math.max(Math.floor(m.start / 1000), endS - POLY_HISTORY_DAYS * 86400);
    const pts = []; let bad = null;
    for (let a = startS; a < endS; a += POLY_CHUNK_DAYS * 86400) {
      const b = Math.min(endS, a + POLY_CHUNK_DAYS * 86400);
      let r;
      try { r = await politeGet("clob", `/prices-history?market=${m.token}&startTs=${a}&endTs=${b}&fidelity=60`); } catch (e) { if (e.stopped) { refused = e.message; break; } throw e; }
      if (r.status !== 200) { bad = `${r.status} ${r.text.slice(0, 120)}`; break; }
      for (const p of JSON.parse(r.text).history ?? []) pts.push([p.t, p.p]);
    }
    if (refused) break;
    const uniq = [...new Map(pts.map((p) => [p[0], p])).values()].sort((x, y) => x[0] - y[0]);
    const rec = { id: m.id, from: startS, to: endS, error: bad, points: uniq };
    writeFileSync(f, JSON.stringify(rec)); out[m.id] = rec; fetched++;
    if (fetched % 50 === 0) log(`  clob histories: ${Object.keys(out).length}/${U.sample.length}`);
  }
  return { hist: out, refused };
}
function polyScore(U, hist, fit) {
  const units = [], drops = {};
  const clipC = (p) => Math.min(99, Math.max(1, 100 * p));
  for (const m of U.sample) {
    const h = hist[m.id]; if (!h || !h.points.length) { bump(drops, "no printed history"); continue; }
    const pt = h.points.map((p) => p[0] * 1000), pc = h.points.map((p) => 100 * p[1]);
    const endH = pt.map((t) => t / HOUR), ew = ewmaPath(endH, pc.map(clipC));
    const lb = (x) => { let lo = 0, hi = pt.length; while (lo < hi) { const k = (lo + hi) >> 1; if (pt[k] <= x) lo = k + 1; else hi = k; } return lo; };
    const lastPt = pt[pt.length - 1], fetchEnd = h.to * 1000;
    for (let day = dayNum(nyDate(pt[0])); day <= dayNum(nyDate(lastPt)); day++) {
      const t = nyWall(dayStr(day), SNAPSHOT_MINUTE), T = t + 24 * HOUR;
      const k = lb(t); if (k === 0) continue;
      if (!(m.end - t > 25 * HOUR)) { bump(drops, "scheduled end 25 h away or less"); continue; }
      if (k - lb(t - 24 * HOUR) < MIN_FILLS_PER_SIDE) { bump(drops, "fewer than 5 printed points in the prior 24 h"); continue; }
      const p0 = pc[k - 1];
      if (!(p0 >= PRICE_LO && p0 <= PRICE_HI)) { bump(drops, "price outside 3-97 cents"); continue; }
      if (k - 1 < MIN_EWMA_CHANGES) { bump(drops, "fewer than 24 hourly changes"); continue; }
      if (T > fetchEnd && T > lastPt) { bump(drops, "target after the downloaded window"); continue; }
      const kT = lb(T);
      let settled = lastPt < T;
      for (let j = k; j < kT; j++) if (pc[j] <= SETTLE_LO || pc[j] >= SETTLE_HI) settled = true;
      const y = pc[kT - 1];
      const v = ew[k - 1], s = Math.sqrt(v * 24), tl = (m.end - t) / HOUR;
      const qm = modelQuantiles(p0, s, fit.zq), q1 = y1Quantiles(p0, fit.y1[priceBand(p0) * 4 + timeBand(tl)].q);
      units.push({ ev: m.eventId, day, d: meanPinball(y, qm) - meanPinball(y, q1), settled, cov80: y >= qm[1] && y <= qm[4] ? 1 : 0 });
      bump(drops, "ELIGIBLE");
    }
  }
  if (!units.length) return { units: 0, drops };
  const G = new Map();
  for (const u of units) { const k = u.ev + "|" + u.day; const g = G.get(k) ?? { ev: u.ev, day: u.day, s: 0, n: 0 }; g.s += u.d; g.n++; G.set(k, g); }
  const gs = [...G.values()], dpe = new Map(); for (const g of gs) dpe.set(g.ev, (dpe.get(g.ev) ?? 0) + 1);
  const st = twoWayMean(gs.map((g) => g.s / g.n), gs.map((g) => 1 / dpe.get(g.ev)), gs.map((g) => g.ev), gs.map((g) => g.day));
  return { units: units.length, events: new Set(units.map((u) => u.ev)).size, days: new Set(units.map((u) => u.day)).size, settledInWindow: units.filter((u) => u.settled).length, drops,
    modelMinusY1: { mean: r4(st.mean), se: r4(st.se), t: r2(st.t) }, sign: st.mean < 0 ? "negative (the model's range scored better than Y1)" : st.mean > 0 ? "positive (Y1 scored better than the model)" : "zero",
    coverage80: r4(units.reduce((a, u) => a + u.cov80, 0) / units.length) };
}

// ============================================================================ main
async function main() {
  const NO_NET = process.argv.includes("--no-network");
  const UNTIL = process.argv.includes("--until") ? process.argv[process.argv.indexOf("--until") + 1] : null; // stop after: hourly | units | fit | power
  if (process.argv.includes("--poly-download-only")) {
    // Downloads only (listing, universe, printed-price histories); no price is scored.
    const L = await polyListing(true);
    log("listing:", L.complete ? "complete" : "incomplete", Object.keys(L.markets).length, "markets; refused:", L.refused ?? "none");
    if (!L.complete) return;
    const PU = polyUniverse(L);
    log("universe:", PU.eligible, "eligible,", PU.sample.length, "sampled");
    const { hist, refused } = await polyHistory(PU, true);
    log("histories:", Object.keys(hist).length, "refused:", refused ?? "none");
    return;
  }
  const register = JSON.parse(readFileSync(REPO + "research/register.json", "utf8"));
  const entry = (register.entries ?? register).find((e) => e && e.id === REGISTER_ID);
  if (!entry) { console.error("register entry not found"); process.exit(2); }
  log(`# ${REGISTER_ID}\n${entry.claim}\n`);
  const departures = [
    "close_time is never passed to the frozen kalshiAnchor(), as the entry says ('never close_time'). Its F2 rule for economics releases therefore falls back to the ticker date and series clock, or the title date.",
    "'At least 5 same-side fills in the prior 24 h' is read as at least 5 yes-taker fills AND at least 5 no-taker fills in [t - 24 h, t) (the stricter reading).",
    "'The unit uses their mean when both exist in the hour, else it is skipped': the current price is the last hour with any fill closing at or before 16:00; if that hour has fills on only one side the unit is skipped and counted.",
    "'At least 24 hourly points' is read as at least 24 hourly CHANGES (25 two-sided hourly prices) before the snapshot (the stricter reading).",
    "The EWMA runs on two-sided hourly prices only; a change across a gap of g hours enters as (logit change)^2 / g, so the EWMA is a per-hour variance; it is seeded with the mean of the first 24 values and scaled to 24 h (or 168 h) by multiplying by the hours.",
    "Hours are clock hours [h, h+1); 16:00 New York is always on a clock hour, so 'at or before t + 24 h' means hours closing at or before t + 24 h.",
    "'Traded at 2 or below or 98 or above before t + 24 h' counts fills in [t, t + 24 h) only; 'stopped trading' means the market's last fill in the archive is before t + 24 h. The target is then the last fill price in an hour closing at or before t + 24 h.",
    "DISCOVER units: market created before 2024-01-01 AND target time before 2024-01-01 00:00 New York, so no discover target lies in the exam period. Exam units are placed by the New York date of the snapshot.",
    "Units whose target time is after the archive's last trade are dropped and counted (otherwise they would look like 'stopped trading').",
    "Discover quantiles (pooled z and Y1 cells) are plain unit-level empirical quantiles (type 7). The entry sets no minimum cell size and the discover period is thin (426 units, 69 events), so Y1 is built two ways and the model must beat BOTH: 'pooled' (a cell with fewer than 100 discover units uses its price band, then all units) and 'literal' (each cell's own units whenever it has any; only an empty cell falls back). Decided after seeing the discover counts and before any exam target was read.",
    "Y1 quantiles are clipped to [0, 100] cents like Y0 (clipping can only lower Y1's loss, so this is the harder reading for the model).",
    "'Each event weighted equally' is ambiguous between equal weight per event (each event-day weighted 1 / that event's days in the half) and equal weight per event-day. Both are computed, and every 'beats' needs t >= 2 under BOTH; coverage must hold both unit by unit and event-weighted.",
    "Placebo: a seed counts as 'beating Y1' if it does so under EITHER weighting against EITHER Y1 version (the harder reading for the entry).",
    "The power statement's unit, event and day counts were written before any target was read; the minimum detectable difference needs Y1's loss variance, which exists only after the discover targets are read, so it is computed from the discover period and written before any EXAM target is read.",
    "Minimum detectable difference = (2 + 0.84) x SD of event-level discover Y1 loss / sqrt(events in the half), and the same with days; the larger is reported (80% power at t >= 2).",
    "Polymarket repeat: '5 same-side fills' cannot be checked on printed prices, so it is replaced by at least 5 printed hourly points in the prior 24 h; the scheduled anchor is Gamma's endDate. Universe fixed before any price read (see universe note). Only the last 28 days before each market's end were downloaded (14-day windows, the API refuses longer ones). Model and Y1 use the Kalshi discover fit unchanged.",
  ];

  // ---------- 1-2 ----------
  const MK = await stepMarkets();
  const HI = await stepHourly(MK);
  const gates = {
    archiveRows: { rule: `trade rows read = ${EXPECTED_TRADES} (drop-counts.json)`, value: HI.trades, pass: HI.trades === EXPECTED_TRADES },
    tickerRunsWhole: { rule: "every ticker's trades arrive as one run (no ticker split across runs)", value: HI.runsSplit, pass: HI.runsSplit === 0 },
  };
  log("gates:", JSON.stringify(gates));
  if (UNTIL === "hourly") return;
  // ---------- 3 ----------
  const U = stepUnits(MK, HI);
  const C = U.info.counts;
  log("\nPOWER (counts from snapshot eligibility alone, written before any target was read):");
  for (const [k, v] of Object.entries(C)) log(`  ${k}: ${v.units} units, ${v.events} events, ${v.days} days`);
  if (UNTIL === "units") return;
  // ---------- 4 ----------
  let FIT;
  if (existsSync(P.fit) && checkStep("fit")) FIT = JSON.parse(readFileSync(P.fit, "utf8"));
  else {
    log("\nstep 4: DISCOVER targets (markets created and targets before 2024-01-01) -> pooled z quantiles and Y1 cells");
    const t1 = readTargets(U, (i) => U.per1[i] === 0, 24), t7 = readTargets(U, (i) => U.per7[i] === 0, 168);
    const f1 = fitFrom(U, (i) => U.per1[i] === 0, t1.y, 24), f7 = fitFrom(U, (i) => U.per7[i] === 0, t7.y, 168);
    // discover-period Y1 loss for the power statement (event-level SD and day-level SD)
    const sel = []; for (let i = 0; i < U.n; i++) if (U.per1[i] === 0 && Number.isFinite(t1.y[i])) sel.push(i);
    const G = groupsOf(U, MK, sel, () => 0);
    const evSum = new Map(), daySum = new Map();
    for (let g = 0; g < G.ev.length; g++) {
      let s = 0; for (const i of G.members[g]) { const p0 = U.p0[i]; s += meanPinball(t1.y[i], y1Quantiles(p0, f1.y1[priceBand(p0) * 4 + timeBand(U.tl[i])].q)); }
      const m = s / G.n[g];
      const e = evSum.get(G.ev[g]) ?? [0, 0]; e[0] += m; e[1]++; evSum.set(G.ev[g], e);
      const d = daySum.get(G.day[g]) ?? [0, 0]; d[0] += m; d[1]++; daySum.set(G.day[g], d);
    }
    const sd = (mp) => { const v = [...mp.values()].map(([s, n]) => s / n); const mu = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - mu) ** 2, 0) / (v.length - 1)); };
    FIT = { note: "Fitted on DISCOVER targets only. No exam target had been read.", d1: f1, d7: f7, discoverY1Loss: { eventSD: r4(sd(evSum)), daySD: r4(sd(daySum)), events: evSum.size, days: daySum.size },
      discoverSettledInWindow: (() => { let a = 0, b = 0; for (let i = 0; i < U.n; i++) if (U.per1[i] === 0 && t1.st[i] !== 255) { b++; if (t1.st[i] === 1) a++; } return { settled: a, of: b }; })() };
    writeFileSync(P.fit, JSON.stringify(FIT, null, 1));
    record("fit", [P.fit]);
  }
  log("\nDISCOVER fit: z quantiles (24 h)", FIT.d1.zq.join(", "), "| units", FIT.d1.units);
  if (UNTIL === "fit") return;
  // ---------- 5 ----------
  let POWER;
  if (existsSync(P.power) && checkStep("power")) POWER = JSON.parse(readFileSync(P.power, "utf8"));
  else {
    const mde = (h) => { const c = C[`d1:${h}`]; const a = 2.8416 * FIT.discoverY1Loss.eventSD / Math.sqrt(c.events), b = 2.8416 * FIT.discoverY1Loss.daySD / Math.sqrt(c.days); return { ...c, mdeCentsByEvents: r4(a), mdeCentsByDays: r4(b), mdeCents: r4(Math.max(a, b)) }; };
    POWER = { note: "Counts from snapshot eligibility alone (written with the units, before any target). Minimum detectable pinball difference (cents, 80% power at t >= 2) from the discover-period Y1 loss SD, written before any exam target was read.", h1: mde("h1"), h2: mde("h2"), arm7Cats: U.info.arm7Cats };
    writeFileSync(P.power, JSON.stringify(POWER, null, 1));
    record("power", [P.power]);
  }
  log("POWER:", JSON.stringify({ h1: POWER.h1, h2: POWER.h2 }));
  if (UNTIL === "power") return;

  // ---------- 6. exam ----------
  log("\nstep 6: EXAM targets (2024-01-01 .. 2025-11-25)");
  const isExam1 = (i) => U.per1[i] === 1 || U.per1[i] === 2;
  const T1 = readTargets(U, isExam1, 24);
  const S1 = scoreSet(U, isExam1, T1.y, FIT.d1, 24);
  const rows = S1.idx;
  const noTarget = (() => { let a = 0; for (let i = 0; i < U.n; i++) if (isExam1(i) && !Number.isFinite(T1.y[i])) a++; return a; })();
  const G = groupsOf(U, MK, rows, (i) => U.per1[i]);
  const sY0 = halfStats(G, (i) => S1.L0[i] - S1.LM[i], [1, 2]), sY1 = halfStats(G, (i) => S1.L1[i] - S1.LM[i], [1, 2]), sY1b = halfStats(G, (i) => S1.L1b[i] - S1.LM[i], [1, 2]);
  const beats = (s) => [1, 2].every((h) => s[h] && s[h].eachEventEqual.t >= T_BAR && s[h].eachEventDayEqual.t >= T_BAR);
  const ML = { model: halfStats(G, (i) => S1.LM[i], [1, 2]), y0: halfStats(G, (i) => S1.L0[i], [1, 2]), y1: halfStats(G, (i) => S1.L1[i], [1, 2]), y1lit: halfStats(G, (i) => S1.L1b[i], [1, 2]) };
  // coverage (shift 0 = model, 3 = Y1, 6 = Y0)
  const ev = (i) => MK.event[U.mi[i]];
  function coverage(filter, shift = 0) {
    const sub = rows.filter(filter); if (!sub.length) return null;
    const o = { units: sub.length, events: new Set(sub.map(ev)).size };
    [50, 80, 95].forEach((lvl, k) => {
      const bit = 1 << (shift + k), inR = (i) => ((S1.BITS[i] & bit) ? 1 : 0);
      o[`unit${lvl}`] = r4(sub.reduce((a, i) => a + inR(i), 0) / sub.length);
      // event-weighted: event-day average, then each event equal (within this set)
      const ed = new Map(); for (const i of sub) { const kk = ev(i) + "|" + U.day[i]; const e = ed.get(kk) ?? { ev: ev(i), s: 0, n: 0 }; e.s += inR(i); e.n++; ed.set(kk, e); }
      const em = new Map(); for (const e of ed.values()) { const x = em.get(e.ev) ?? [0, 0]; x[0] += e.s / e.n; x[1]++; em.set(e.ev, x); }
      let s = 0; for (const [a, n] of em.values()) s += a / n; o[`event${lvl}`] = r4(s / em.size);
    });
    return o;
  }
  const settled = (i) => T1.st[i] === 1;
  const covAll = coverage(() => true), covSettled = coverage(settled), covNotSettled = coverage((i) => !settled(i));
  const within = (o, tol) => !!o && Math.abs(100 * o.unit80 - 80) <= tol && Math.abs(100 * o.event80 - 80) <= tol;
  const covPass = within(covAll, COVERAGE_TOL), covSettledPass = within(covSettled, COVERAGE_TOL_SETTLED);
  const byBand = PRICE_BAND_LABELS.map((lab, b) => ({ band: lab, ...coverage((i) => priceBand(U.p0[i]) === b) })).filter((x) => x.units);
  const byTime = TIME_BAND_LABELS.map((lab, b) => ({ timeLeft: lab, ...coverage((i) => timeBand(U.tl[i]) === b) })).filter((x) => x.units);
  const cats = [...new Set(rows.map((i) => MK.cat[U.mi[i]]))].sort();
  const byCat = cats.map((c) => ({ category: c, ...coverage((i) => MK.cat[U.mi[i]] === c) }));
  const byHalf = [1, 2].map((h) => ({ half: h, ...coverage((i) => U.per1[i] === h) }));
  const bySettled = [{ settledInWindow: true, ...covSettled }, { settledInWindow: false, ...covNotSettled }];
  const y1Cov = coverage(() => true, 3), y0Cov = coverage(() => true, 6);
  log(`exam units scored ${rows.length} (no target ${noTarget}); coverage 80: unit ${covAll.unit80}, event ${covAll.event80}; settled-in-window ${covSettled?.units}: unit ${covSettled?.unit80}, event ${covSettled?.event80}`);
  for (const h of [1, 2]) log(`  half ${h}: vs Y0 t=${sY0[h].eachEventEqual.t.toFixed(2)}/${sY0[h].eachEventDayEqual.t.toFixed(2)}  vs Y1 pooled t=${sY1[h].eachEventEqual.t.toFixed(2)}/${sY1[h].eachEventDayEqual.t.toFixed(2)}  vs Y1 literal t=${sY1b[h].eachEventEqual.t.toFixed(2)}/${sY1b[h].eachEventDayEqual.t.toFixed(2)}`);

  // ---------- placebo ----------
  log("\nplacebo: EWMA scale shuffled among units of the same day x price band x time-left cell, 200 seeds");
  const cellOf = new Map();
  for (const i of rows) { const k = U.day[i] * 40 + priceBand(U.p0[i]) * 4 + timeBand(U.tl[i]); if (!cellOf.has(k)) cellOf.set(k, []); cellOf.get(k).push(i); }
  let singleton = 0; for (const l of cellOf.values()) if (l.length === 1) singleton++;
  const sBase = new Float64Array(U.n); for (const i of rows) sBase[i] = Math.sqrt(U.v[i] * 24);
  const placeboRows = []; let placeboBeats = 0;
  const lmS = new Float64Array(U.n), sS = new Float64Array(U.n);
  for (let seed = 1; seed <= PLACEBO_SEEDS; seed++) {
    const rnd = rng(seed);
    for (const l of cellOf.values()) {
      const vals = l.map((i) => sBase[i]);
      for (let k = vals.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); const tmp = vals[k]; vals[k] = vals[j]; vals[j] = tmp; }
      l.forEach((i, k) => { sS[i] = vals[k]; });
    }
    for (const i of rows) lmS[i] = meanPinball(T1.y[i], modelQuantiles(U.p0[i], sS[i], FIT.d1.zq));
    const s = halfStats(G, (i) => S1.L1[i] - lmS[i], [1, 2]), sb = halfStats(G, (i) => S1.L1b[i] - lmS[i], [1, 2]);
    const b = [s, sb].some((x) => [1, 2].every((h) => x[h].eachEventEqual.t >= T_BAR) || [1, 2].every((h) => x[h].eachEventDayEqual.t >= T_BAR));
    if (b) placeboBeats++;
    placeboRows.push([seed, r2(s[1].eachEventEqual.t), r2(s[2].eachEventEqual.t), r2(s[1].eachEventDayEqual.t), r2(s[2].eachEventDayEqual.t), r2(sb[1].eachEventEqual.t), r2(sb[2].eachEventEqual.t), r2(sb[1].eachEventDayEqual.t), r2(sb[2].eachEventDayEqual.t), b ? 1 : 0]);
    if (seed % 25 === 0) log(`  seed ${seed}: beats so far ${placeboBeats}`);
  }
  const placeboVoid = placeboBeats / PLACEBO_SEEDS > PLACEBO_MAX_SHARE;
  // the most lenient reading: a seed beats only if it clears t >= 2 against BOTH Y1 versions under BOTH weightings in both halves (the real test's own rule)
  const placeboLenient = placeboRows.filter((r) => r.slice(1, 9).every((x) => x >= T_BAR)).length;

  // ---------- reviewer: planted-effect check of the placebo (synthetic prices only; no real target used) ----------
  // Every discover and exam unit gets a made-up next-day price y = invlogit(logit(p0) + s_own x N(0,1)), so the bet's OWN
  // swing is exactly what drives the move and the model's shape is the true one. Y1 and the z quantiles are refitted on the
  // synthetic discover units exactly as fitFrom() does. If the registered placebo still beats Y1 here, it cannot tell a
  // real own-swing effect from none, and a placebo VOID says nothing about whether the bet's own swings matter.
  const planted = (() => {
    const gr = rng(777); const gauss = () => { let u = 0; while (!u) u = gr(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * gr()); };
    const ys = new Float64Array(U.n).fill(NaN);
    for (let i = 0; i < U.n; i++) if (U.per1[i] === 0 || isExam1(i)) ys[i] = Math.min(99.5, Math.max(0.5, invlogitCents(logit(U.p0[i]) + Math.sqrt(U.v[i] * 24) * gauss())));
    const fs = fitFrom(U, (i) => U.per1[i] === 0, ys, 24);
    const lossY1 = new Float64Array(U.n), lossY1b = new Float64Array(U.n), lm = new Float64Array(U.n);
    for (const i of rows) { const k = priceBand(U.p0[i]) * 4 + timeBand(U.tl[i]); lossY1[i] = meanPinball(ys[i], y1Quantiles(U.p0[i], fs.y1[k].q)); lossY1b[i] = meanPinball(ys[i], y1Quantiles(U.p0[i], fs.y1lit[k].q)); }
    const judge = (sv) => {
      for (const i of rows) lm[i] = meanPinball(ys[i], modelQuantiles(U.p0[i], sv[i], fs.zq));
      const a = halfStats(G, (i) => lossY1[i] - lm[i], [1, 2]), b = halfStats(G, (i) => lossY1b[i] - lm[i], [1, 2]);
      const harder = [a, b].some((x) => [1, 2].every((h) => x[h].eachEventEqual.t >= T_BAR) || [1, 2].every((h) => x[h].eachEventDayEqual.t >= T_BAR));
      const lenient = [a, b].every((x) => [1, 2].every((h) => x[h].eachEventEqual.t >= T_BAR && x[h].eachEventDayEqual.t >= T_BAR));
      return { harder, lenient, tPooledEventEqual: [r2(a[1].eachEventEqual.t), r2(a[2].eachEventEqual.t)] };
    };
    const real = judge(sBase);
    const PS = 50; let hard = 0, len = 0; const ex = [];
    for (let seed = 1; seed <= PS; seed++) {
      const rnd = rng(1000 + seed);
      for (const l of cellOf.values()) { const vals = l.map((i) => sBase[i]); for (let k = vals.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); const tmp = vals[k]; vals[k] = vals[j]; vals[j] = tmp; } l.forEach((i, k) => { sS[i] = vals[k]; }); }
      const r = judge(sS); if (r.harder) hard++; if (r.lenient) len++; if (seed <= 3) ex.push(r.tPooledEventEqual);
    }
    return { note: "Reviewer check. Made-up prices in which each bet's OWN recent swing is exactly what drives its next-day move (the model is the true one). The registered shuffle placebo is then run on them. If shuffled seeds still beat Y1, this placebo cannot tell a real own-swing effect from none.", trueModelBeatsY1: real.lenient, trueModelTPooledEventEqual: real.tPooledEventEqual, seeds: PS, shuffledSeedsBeatingY1HarderReading: hard, shuffledSeedsBeatingY1LenientReading: len, exampleShuffledTPooledEventEqual: ex, placeboCanSeparate: hard / PS <= PLACEBO_MAX_SHARE };
  })();
  log("planted check:", JSON.stringify(planted));

  // ---------- 7-day arm (report only) ----------
  log("\n7-day arm (report only, powered categories only)");
  const isExam7 = (i) => U.per7[i] === 1 || U.per7[i] === 2;
  const poweredCats = new Set(Object.entries(U.info.arm7Cats).filter(([, o]) => o.powered).map(([c]) => c));
  let arm7 = [];
  if (poweredCats.size) {
    const T7 = readTargets(U, (i) => isExam7(i) && poweredCats.has(MK.cat[U.mi[i]]), 168);
    const S7 = scoreSet(U, (i) => isExam7(i) && poweredCats.has(MK.cat[U.mi[i]]), T7.y, FIT.d7, 168);
    for (const c of [...poweredCats].sort()) {
      const sub = S7.idx.filter((i) => MK.cat[U.mi[i]] === c); if (!sub.length) continue;
      const G7 = groupsOf(U, MK, sub, (i) => U.per7[i]);
      const a0 = halfStats(G7, (i) => S7.L0[i] - S7.LM[i], [1, 2]), a1 = halfStats(G7, (i) => S7.L1[i] - S7.LM[i], [1, 2]);
      const cov = sub.reduce((a, i) => a + ((S7.BITS[i] & 2) ? 1 : 0), 0) / sub.length;
      arm7.push({ category: c, units: sub.length, gainVsY0: [1, 2].map((h) => (a0[h] ? tStat(a0[h].eachEventEqual) : null)), gainVsY1: [1, 2].map((h) => (a1[h] ? tStat(a1[h].eachEventEqual) : null)), coverage80: r4(cov) });
    }
  }

  // ---------- verdict ----------
  const gatesPass = Object.values(gates).every((g) => g.pass);
  const beatY0 = beats(sY0), beatY1 = beats(sY1) && beats(sY1b);
  const pass = gatesPass && !placeboVoid && beatY0 && beatY1 && covPass && covSettledPass;
  const verdict = !gatesPass ? "VOID (a gate failed)" : placeboVoid ? "VOID (placebo)" : pass ? "PASS" : "FAIL";
  log(`\nVERDICT: ${verdict} | beats Y0 both halves ${beatY0}, beats Y1 both halves ${beatY1}, coverage within 3 ${covPass}, settled within 6 ${covSettledPass}, placebo ${placeboBeats}/${PLACEBO_SEEDS}`);

  // ---------- Polymarket ----------
  log("\nstep 7: Polymarket repeat (printed prices, sign only)");
  let poly = { ran: false };
  try {
    const L = await polyListing(!NO_NET);
    if (L.complete) {
      const PU = polyUniverse(L);
      const { hist, refused } = await polyHistory(PU, !NO_NET);
      const sc = polyScore(PU, hist, FIT.d1);
      poly = { ran: true, priceKind: "Polymarket PRINTED hourly prices (clob prices-history, fidelity 60), a different kind of price from Kalshi fills", universe: PU.note, eligibleMarkets: PU.eligible, sampled: PU.sample.length, histories: Object.keys(hist).length, truncatedListingDays: L.truncatedDays, refused: L.refused ?? refused ?? null, ...sc };
    } else poly = { ran: false, why: L.refused ?? "listing not complete (run without --no-network)" };
  } catch (e) { poly = { ran: false, why: String(e.message ?? e) }; }
  log("polymarket:", JSON.stringify(poly).slice(0, 600));

  // ---------- results file ----------
  const half = (s, h) => (s[h] ? { eachEventEqual: tStat(s[h].eachEventEqual), eachEventDayEqual: tStat(s[h].eachEventDayEqual) } : null);
  const loss = (h) => ({ model: r4(ML.model[h].eachEventEqual.mean), y0: r4(ML.y0[h].eachEventEqual.mean), y1: r4(ML.y1[h].eachEventEqual.mean), y1Literal: r4(ML.y1lit[h].eachEventEqual.mean) });
  const headline = pass
    ? `A day-ahead price range for a Kalshi bet, built from the bet's own recent hourly swings, beat both simple yardsticks in 2024 and in 2025 and its 80-in-100 range held about 80 in 100 times.`
    : verdict === "VOID (placebo)"
      ? `A day-ahead price range for Kalshi bets did not earn a place on the site: its 80-in-100 range caught the next-day price only about ${Math.round(100 * covAll.unit80)} times in 100 (${Math.round(100 * (covSettled?.unit80 ?? NaN))} when a bet jumped to near its final price within the day)${beatY0 ? "" : ", in 2024 it was no better than a simple textbook range"}, and the pre-set scramble check (swapping each bet's swing with a similar bet's) also beat the simple yardstick, which voids the test${planted.placeboCanSeparate ? "" : "; that check would have fired even if each bet's own swing truly mattered, so it does not show whether it does"}. No range is shown.`
      : verdict.startsWith("VOID")
      ? `The test of a day-ahead price range for Kalshi bets could not be judged (${verdict.slice(6, -1)}), so no range is shown.`
      : `A day-ahead price range for a Kalshi bet built from its own recent hourly swings did not pass its pre-set test, so bet cards will show only the rough upper limit on how far a price can swing.`;
  const failed = [];
  if (!beatY0) failed.push("did not beat the fixed theoretical yardstick (Y0) at t >= 2 in both halves");
  if (!beatY1) failed.push("did not beat the pooled-quantile yardstick (Y1) at t >= 2 in both halves");
  if (!covPass) failed.push(`80-in-100 range held ${r2(100 * covAll.unit80)} in 100 unit by unit and ${r2(100 * covAll.event80)} event-weighted, not within 3 of 80`);
  if (!covSettledPass) failed.push(`among settled-in-window units it held ${r2(100 * (covSettled?.unit80 ?? NaN))} / ${r2(100 * (covSettled?.event80 ?? NaN))} in 100, not within 6 of 80`);
  const data = {
    generatedAt: new Date().toISOString(),
    registerId: REGISTER_ID,
    registered: entry.registered,
    claim: entry.claim,
    passRule: entry.passRule,
    verdict,
    pass,
    headline,
    whyNotPass: failed,
    siteLine: pass
      ? "Bet card (Kalshi, once a live hourly Kalshi price source exists): 'In a day the price will likely be between {a} and {b} cents (80 in 100).'"
      : "Bet card: show only the theoretical bound p(1-p), labelled as an upper bound on how far the price can swing ('at most about +/-{sqrt(p(1-p) x 24 h / time left)} cents in a day; an upper bound, not a forecast'). No EWMA-type bet-price range may be registered and judged on Kalshi 2024-2025 again. Kalshi display stays blocked until a live hourly Kalshi price source exists.",
    gates,
    inputs: { manifest: manifest().steps.map((s) => ({ step: s.step, writtenAt: s.writtenAt, files: s.files })), archiveTrades: HI.trades, archiveFirstTrade: HI.firstTrade, archiveLastTrade: HI.lastTrade },
    power: { ...POWER, minimumDetectableNote: "In cents of mean pinball loss. 'events' and 'days' are the clusters of the two-way standard error." },
    exam: {
      unitsScored: rows.length, unitsWithoutTarget: noTarget, eventDays: G.ev.length,
      meanPinballCents: { half1: loss(1), half2: loss(2) },
      gainVsY0: { note: "Y0 loss minus model loss, cents (positive = the model's range was better).", half1: half(sY0, 1), half2: half(sY0, 2), beatsInBothHalves: beatY0 },
      gainVsY1: { note: "Y1 (pooled when a cell has under 100 discover units) loss minus model loss, cents (positive = the model's range was better).", half1: half(sY1, 1), half2: half(sY1, 2), beatsInBothHalves: beats(sY1) },
      gainVsY1Literal: { note: "Y1 from each cell's own discover units (fallback only for an empty cell) loss minus model loss, cents.", half1: half(sY1b, 1), half2: half(sY1b, 2), beatsInBothHalves: beats(sY1b) },
      beatsY1BothVersions: beatY1,
      coverage: { rule: "80-in-100 range = model quantiles 0.1 to 0.9; inclusive.", overall: covAll, overallPass: covPass, settledInWindow: covSettled, settledInWindowPass: covSettledPass, notSettled: covNotSettled, bySettledFlag: bySettled, byHalf, byPriceBand: byBand, byTimeLeft: byTime, byCategory: byCat, y1Overall: y1Cov, y0Overall: y0Cov },
      settledInWindowUnits: rows.filter(settled).length,
    },
    placebo: { rule: entry.placebo, seeds: PLACEBO_SEEDS, seedsBeatingY1BothHalves: placeboBeats, share: r4(placeboBeats / PLACEBO_SEEDS), void: placeboVoid,
      lenientReading: { note: "Seeds that beat Y1 by the real test's own rule (t >= 2 against both Y1 versions, both weightings, both halves). Over 10% here too means the VOID does not depend on the reading.", seeds: placeboLenient, share: r4(placeboLenient / PLACEBO_SEEDS) },
      plantedEffectCheck: planted,
      unitsInSingletonCells: singleton, singletonCells: singleton, note: "A cell with one unit cannot be shuffled, so its unit keeps its own swing.", cells: cellOf.size, columns: ["seed", "vs Y1 pooled: t half 1 (event equal)", "t half 2 (event equal)", "t half 1 (event-day equal)", "t half 2 (event-day equal)", "vs Y1 literal: t half 1 (event equal)", "t half 2 (event equal)", "t half 1 (event-day equal)", "t half 2 (event-day equal)", "beats"], rows: placeboRows },
    fit: { zQuantiles24h: FIT.d1.zq, zQuantiles7d: FIT.d7.zq, discoverUnits24h: FIT.d1.units, discoverUnits7d: FIT.d7.units, zeroSwingDiscoverUnitsDropped: FIT.d1.zeroSwingDropped, y1Cells: FIT.d1.y1.map((c, k) => ({ priceBand: PRICE_BAND_LABELS[Math.floor(k / 4)], timeLeft: TIME_BAND_LABELS[k % 4], ...c, literal: FIT.d1.y1lit[k] })), discoverSettledInWindow: FIT.discoverSettledInWindow },
    sevenDayArm: { note: "Report only. Categories with at least 40 events and 40 weeks in each half (from eligibility alone). gain = yardstick loss minus model loss, each event equal.", powered: [...poweredCats], rows: arm7 },
    polymarketRepeat: { note: "Sign only, report only; decides nothing. PRINTED prices, a different kind of price from Kalshi fills.", ...poly },
    dropped: { snapshotDays: U.info.drops, sevenDay: U.info.drops7, markets: { total: MK.total, anchored: MK.anchored, noAnchor: MK.drops }, tradesOnUnanchoredMarkets: HI.tradesOnUnanchored, tradesPriceOutside1to99: HI.priceOutside1to99,
      oneSidedShare: { note: "Share of candidate units (anchor far enough, 5 fills per side) skipped because the last traded hour before the snapshot had fills on one side only.", all: r4(U.info.oneSided.skipped.all / U.info.oneSided.reached.all), discover: r4(U.info.oneSided.skipped[0] / U.info.oneSided.reached[0]), half1: r4(U.info.oneSided.skipped[1] / U.info.oneSided.reached[1]), half2: r4(U.info.oneSided.skipped[2] / U.info.oneSided.reached[2]), counts: U.info.oneSided } },
    departures,
    reviewerDepartures: [
      "Added by the reviewer (not declared by the builder). Pooled Y1: with only 426 discover units, 36 of the 40 price band x time-left cells fell back to ALL discover units, 3 used their price band and only 1 (0-10 cents, over 30 days) had its own 100 units, so 'pooled Y1' is in effect one overall distribution of price changes, not the per-band, per-time-left yardstick the entry describes. Literal Y1 uses the cells' own units, most with 0 to 23, so its quantiles are crude. The model had to beat both, which is the harder reading, but neither is a strong yardstick.",
      "Placebo power: a planted-effect check (placebo.plantedEffectCheck) shows the registered shuffle placebo beats Y1 even on made-up prices where each bet's own swing is exactly what drives the move. So the placebo VOID is the registered outcome, but it is not evidence that the bet's own swings do not matter; the headline was rewritten to say so.",
      "Polymarket repeat (sign only, decides nothing): the universe filter 'listed volume >= 10,000' uses lifetime volume known only after the market closed, and Gamma's endDate on a closed market may be the realised end rather than the scheduled one, so both the universe and the time-left anchor may use hindsight. The EWMA and the '24 hourly changes' count start at the 28-day download window, not at the market's opening. Printed prices are clipped to 1-99 cents before the logit.",
      "Cache order: a cached step is checked only against its own sha256, not against the steps before it, so a rebuilt earlier step would not by itself force later steps to be rebuilt. The manifest timestamps for this run show the registered order (markets, hourly, units, fit, power, then exam).",
      "Coverage pass requires both the unit-by-unit and the event-weighted 80-in-100 to be within 3 of 80 (harder reading). Event-weighted alone (77.65) would be within 3; unit-by-unit (75.6) is not. The settled-in-window test fails under either reading, so the coverage leg fails regardless.",
    ],
    glossary: {
      "pinball loss": "a score for a range forecast: how far the real price fell outside each forecast level, weighted by the level. Lower is better.",
      EWMA: "an average of past squared moves that weights recent hours more (each hour's weight is 0.94 times the next).",
      "logit": "the log of price / (100 - price); moves in this scale shrink naturally near 0 and 100 cents.",
      "t": "the gain divided by its standard error (its luck margin); 2 or more is required.",
      "settled-in-window": "the bet traded at 2 cents or less, or 98 or more, or stopped trading, within the 24 hours.",
      "Y0": "the theoretical yardstick: a bell curve with spread sqrt(p(1-p) x 24 h / time left), nothing fitted.",
      "Y1": "the pooled yardstick: price moves seen before 2024 for the same price band and time left.",
    },
  };
  writeTs(OUT_TS, "backtest-bet-range.mjs", "BetRange", "betRange", data, "Results of register entry 2026-12-02-bet-price-range. All losses in cents of mean pinball loss over levels 0.025, 0.1, 0.25, 0.75, 0.9, 0.975. gain = yardstick loss minus model loss (positive = model better). SE two-way clustered by event and New York date.");
  log(`\nWrote ${OUT_TS.replace(REPO, "")}`);
}

// ---------- TypeScript writer (copied from scripts/stock-ranges-lib.mjs so later edits there cannot change this file) ----------
function inferT(v) {
  if (v === null) return { k: "null" };
  if (Array.isArray(v)) return { k: "arr", el: v.reduce((a, b) => mergeT(a, inferT(b)), null) };
  if (typeof v === "object") return { k: "obj", f: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, { t: inferT(x), opt: false }])) };
  return { k: typeof v };
}
function mergeT(a, b) {
  if (!a) return b; if (!b) return a;
  if (a.k === "union" || b.k === "union" || a.k !== b.k) {
    const parts = [...(a.k === "union" ? a.p : [a]), ...(b.k === "union" ? b.p : [b])], out = [];
    for (const p of parts) { const i = out.findIndex((q) => q.k === p.k); if (i >= 0) out[i] = mergeT(out[i], p); else out.push(p); }
    return out.length === 1 ? out[0] : { k: "union", p: out };
  }
  if (a.k === "arr") return { k: "arr", el: mergeT(a.el, b.el) };
  if (a.k === "obj") {
    const f = {};
    for (const key of new Set([...Object.keys(a.f), ...Object.keys(b.f)])) { const x = a.f[key], y = b.f[key]; f[key] = x && y ? { t: mergeT(x.t, y.t), opt: x.opt || y.opt } : { t: (x || y).t, opt: true }; }
    return { k: "obj", f };
  }
  return a;
}
function emitT(t, ind = "") {
  if (!t) return "never";
  switch (t.k) {
    case "null": return "number | null";
    case "number": case "string": case "boolean": return t.k;
    case "arr": { const e = emitT(t.el, ind); return /[|{]/.test(e) && !e.startsWith("{") ? `(${e})[]` : `${e}[]`; }
    case "union": { const names = t.p.map((p) => (p.k === "null" ? "null" : emitT(p, ind))); return [...new Set(names)].join(" | "); }
    case "obj": { const inner = ind + "  "; const lines = Object.entries(t.f).map(([k, x]) => `${inner}${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}${x.opt ? "?" : ""}: ${emitT(x.t, inner)};`); return `{\n${lines.join("\n")}\n${ind}}`; }
  }
  return "unknown";
}
function writeTs(path, scriptName, typeName, constName, data, doc) {
  const body = `// Generated by \`node scripts/${scriptName}\`. Do not edit by hand.\n${doc ? `/** ${doc} */\n` : ""}export type ${typeName} = ${emitT(inferT(data))};\n\nexport const ${constName}: ${typeName} = ${JSON.stringify(data)};\n`;
  writeFileSync(path, body);
  return Buffer.byteLength(body);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
void fileURLToPath;
