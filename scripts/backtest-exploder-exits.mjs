// The exit-rule test registered as research/register.json entry 2026-12-02-exploder-exit-rules,
// written to src/lib/exploder-exits-results.ts.
//
//   node --max-old-space-size=6144 scripts/backtest-exploder-exits.mjs --inputs   # rebuild the picks and check their counts (no exit computed)
//   node --max-old-space-size=6144 scripts/backtest-exploder-exits.mjs --splits   # read split events for every picked stock, once (cached)
//   node --max-old-space-size=6144 scripts/backtest-exploder-exits.mjs            # the one run
//
// Every choice the register left open is fixed here, before any exit arm was computed, and is
// not changed after a result is seen:
//
// PICKS
// - The study's own stock-days, score and picks, rebuilt from the cached daily closes with the
//   study's own code (scripts/exploder-lib.mjs) and the same steps as scripts/backtest-exploder.mjs
//   (its panel and market-table steps are copied here unchanged, because that script does not
//   export them; the market series are read from its cache only, never fetched). The study's one
//   seeded generator is replayed in the study's order so its tie-breaks fall the same way.
// - Picks = the study's top-tenth masks exactly as the study drew them: CHECK = the top tenth of
//   all CHECK stock-days pooled across the half's dates (the study's "top" mask, 13,243 stock-days,
//   3,666 exploded), SEARCH = its "topS" mask (12,950 stock-days, 3,275 exploded). Each pick is
//   entered on its own date ("date by date"); a stock picked on several dates gives several picks.
//   The run stops with an error unless both counts, both EXPLODE counts and the score's
//   coefficients match src/lib/exploder-results.ts.
// - SEARCH is where the score was fitted, so its picks are flattered; this is said wherever shown.
//
// ARMS (the register's, fixed; closes only; a rule acts at the close that triggers it)
// - Entry at the pick-day close c0 (session 0). Sessions 1..60 are the stock's next 60 bars.
// - HOLD: sell everything at session 60.
// - TRAIL: sell everything at the first session t with c[t] / max(c[0..t]) <= 0.80 (the highest
//   close since entry includes the entry close and the close of day t itself).
// - STOP: sell everything at the first t with c[t] / c0 <= 0.85.
// - TARGET: sell everything at the first t with c[t] / c0 >= 1.50 or c[t] / c0 <= 0.80.
// - HALF: the position follows TRAIL as above; in addition, at the first t with c[t] / c0 >= 1.30,
//   if nothing has been sold yet, half is sold. If TRAIL triggers on that same close, all of it is
//   sold then. After the half-sale the rest follows TRAIL (same running highest close).
// - Anything not sold by session 60 is sold at session 60. Sold money sits in cash at zero.
// - Cost: 0.25% of the amount on the way in and 0.25% of the proceeds on the way out, so a pick's
//   net return is 0.9975 * 0.9975 * (sum of sold shares x exit close / c0) - 1. Charged on every
//   arm, HOLD included, and on the base.
// - Sessions held: the amount-weighted exit session (HALF: half x first exit + half x last exit).
//
// STATISTICS
// - Per pick and arm: the net return over the 60 sessions. Average, median, share with a net
//   return of -30% or worse, share with +50% or better, average sessions held.
// - Base: the same five arms on every sample stock-day of the half (picked or not).
// - Paired difference: arm minus HOLD per pick. Standard error from 1,000 resamples of whole
//   calendar months (the month of the pick date; the months the half's picks fall in, drawn with
//   replacement), statistic = sum of differences over number of picks in the draw. z = mean / SE.
// - Placebo, per arm per half: the pool of that arm's exit sessions over the half's picks
//   (amount-weighted: a full exit enters the pool twice, each half of a HALF exit once). 200 draws;
//   in each, every pick sells everything at one session drawn evenly from the pool, with the same
//   cost. The arm "beats the placebo" when its average is strictly above at least 190 of the 200
//   draw averages (95%).
// - An arm PASSES only if in BOTH halves: z >= 2.5, its median >= HOLD's median, its average >
//   the base stock-days' HOLD average, AND it beats its placebo. Otherwise NO BETTER THAN HOLDING.
//   HOLD itself is not tested. A pass is history only.
// - Seed EXIT_SEED below, one generator, used in a fixed order: SEARCH then CHECK; within a half
//   TRAIL, STOP, TARGET, HALF; for each arm the 1,000 resamples then the 200 placebo draws; then
//   the same resamples for the split-left-out rerun (reported, not used for the verdict).
//
// SPLITS
// - Yahoo v8 chart, range=10y, interval=1mo, events=split, once per picked stock (both halves),
//   cached under data/cache/exploder-splits/. At most 2 requests in flight, 300 ms pause after each.
//   A 403, a 429 or a web page stops the read for good; the split-left-out part is then "not
//   available" and the rest stands. No second client or host is tried.
// - A pick is left out of the rerun when its stock has any split (forward or reverse) dated after
//   the pick date. A pick whose stock's split history could not be read (an error answer, such as
//   a symbol Yahoo no longer knows) is left out of the rerun too, and counted separately.
// - The base stock-days are NOT filtered in the rerun (split events were read for picked stocks
//   only); the rerun compares the remaining picks with the same unfiltered base.
// - The score's EXPLODE and COLLAPSE lift on CHECK with those picks left out: the remaining
//   picks' rate over the rate of all CHECK stock-days (unfiltered), beside the full-pick figures.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseChart } from "./backtest-cheap-stocks.mjs";
import { handOver } from "./write-atomic.mjs";
import * as L from "./exploder-lib.mjs";
import { SEED, START, CUTOFF, MARKET_SYMBOLS, PRIOR_BAR, parseMarket, droppedFor } from "./backtest-exploder.mjs";

const { RULE, CANDIDATES, COMPANY, MARKET, SECTOR_FUND, SECTOR_FUNDS, groupsOf } = L;

export const REGISTER_ID = "2026-12-02-exploder-exit-rules";
export const EXIT_SEED = 2026120203;
export const H = 60;
export const COST_EACH = 0.0025;
export const ARMS = Object.freeze(["HOLD", "TRAIL", "STOP", "TARGET", "HALF"]);
export const TESTED = Object.freeze(["TRAIL", "STOP", "TARGET", "HALF"]);
export const TRAIL_DROP = 0.8;
export const STOP_LEVEL = 0.85;
export const TARGET_UP = 1.5;
export const TARGET_DOWN = 0.8;
export const HALF_UP = 1.3;
export const BOOT_DRAWS = 1000;
export const PLACEBO_DRAWS = 200;
export const PLACEBO_BEAT = 0.95;
export const PASS_Z = 2.5;
export const EXPECT = { check: { n: 13243, explodes: 3666 }, search: { n: 12950, explodes: 3275 } };

const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const HOST = "query1.finance.yahoo.com";
const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
const MCACHE = `${CACHE}exploder/`;
const SCACHE = `${CACHE}exploder-splits/`;
const OUTDIR = `${CACHE}exploder-exits/`;
const PAUSE_MS = 300;
const IN_FLIGHT = 2;

// ------------------------------------------------------------------ the arms (pure)

const KEEP = (1 - COST_EACH) * (1 - COST_EACH);

/**
 * One pick under one arm. c = the stock's closes, k = the pick bar. Returns the net return,
 * the amount-weighted sessions held and the exits [{ s, w }] (w = share of the position).
 */
export function armExit(c, k, arm, h = H) {
  const c0 = c[k];
  if (!(c0 > 0) || k + h >= c.length) throw new RangeError("a pick needs a close and 60 later closes");
  const exits = [];
  let left = 1;
  let hi = c0;
  for (let t = 1; t <= h && left > 0; t++) {
    const x = c[k + t];
    if (x > hi) hi = x;
    const rel = x / c0;
    if (arm === "TRAIL" || arm === "HALF") {
      if (x / hi <= TRAIL_DROP) {
        exits.push({ s: t, w: left, x });
        left = 0;
        break;
      }
      if (arm === "HALF" && left === 1 && rel >= HALF_UP) {
        exits.push({ s: t, w: 0.5, x });
        left = 0.5;
      }
    } else if (arm === "STOP") {
      if (rel <= STOP_LEVEL) {
        exits.push({ s: t, w: 1, x });
        left = 0;
      }
    } else if (arm === "TARGET") {
      if (rel >= TARGET_UP || rel <= TARGET_DOWN) {
        exits.push({ s: t, w: 1, x });
        left = 0;
      }
    } else if (arm !== "HOLD") throw new RangeError(`unknown arm ${arm}`);
  }
  if (left > 0) exits.push({ s: h, w: left, x: c[k + h] });
  let gross = 0;
  let held = 0;
  for (const e of exits) {
    gross += (e.w * e.x) / c0;
    held += e.w * e.s;
  }
  return { ret: KEEP * gross - 1, held, exits: exits.map(({ s, w }) => ({ s, w })) };
}

/** Selling everything at session s, with the same cost. */
export const sellAt = (c, k, s) => (KEEP * c[k + s]) / c[k] - 1;

const meanOf = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
function sdOf(xs) {
  if (xs.length < 2) return NaN;
  const m = meanOf(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}

/** Average, median, share -30% or worse, share +50% or better, average sessions held. */
export function summarize(rets, helds) {
  const n = rets.length;
  if (!n) return { n: 0, mean: null, median: null, down30: null, up50: null, held: null };
  let d = 0;
  let u = 0;
  for (const r of rets) {
    if (r <= -0.3) d += 1;
    if (r >= 0.5) u += 1;
  }
  return { n, mean: meanOf(rets), median: L.median(rets), down30: d / n, up50: u / n, held: meanOf(helds) };
}

/**
 * The paired difference's mean and its standard error from resampling whole months.
 * diffs[i] and months[i] belong to pick i.
 */
export function pairedMonthSE(diffs, months, rng, draws = BOOT_DRAWS) {
  const byMonth = new Map();
  for (let i = 0; i < diffs.length; i++) {
    const b = byMonth.get(months[i]) ?? { s: 0, n: 0 };
    b.s += diffs[i];
    b.n += 1;
    byMonth.set(months[i], b);
  }
  const ms = [...byMonth.keys()].sort((a, b) => a - b).map((m) => byMonth.get(m));
  const mean = diffs.length ? diffs.reduce((s, x) => s + x, 0) / diffs.length : null;
  let se = null;
  if (ms.length >= 2) {
    const out = [];
    for (let d = 0; d < draws; d++) {
      let s = 0;
      let n = 0;
      for (let j = 0; j < ms.length; j++) {
        const b = ms[Math.floor(rng() * ms.length)];
        s += b.s;
        n += b.n;
      }
      if (n) out.push(s / n);
    }
    const v = sdOf(out);
    se = Number.isFinite(v) ? v : null;
  }
  const z = mean != null && se != null && se > 0 ? mean / se : null;
  return { mean, se, z, months: ms.length };
}

/**
 * Placebo: each draw sells every pick at one session drawn from `pool` (exit sessions,
 * amount-weighted), with the same cost. Returns the draw averages and whether `armMean`
 * is strictly above at least 95% of them.
 */
export function placeboTiming(picks, pool, armMean, rng, draws = PLACEBO_DRAWS) {
  const avgs = [];
  for (let d = 0; d < draws; d++) {
    let s = 0;
    for (const p of picks) s += sellAt(p.c, p.k, pool[Math.floor(rng() * pool.length)]);
    avgs.push(s / picks.length);
  }
  const below = avgs.filter((a) => armMean > a).length;
  const sorted = [...avgs].sort((a, b) => a - b);
  return { draws, below, share: below / draws, beats: below >= Math.ceil(PLACEBO_BEAT * draws), p95: sorted[Math.min(draws - 1, Math.ceil(PLACEBO_BEAT * draws) - 1)] };
}

/** The pool of exit sessions an arm used: a full exit twice, each half-exit once. */
export function exitPool(results) {
  const pool = [];
  for (const r of results) for (const e of r.exits) for (let k = 0; k < Math.round(e.w * 2); k++) pool.push(e.s);
  return pool;
}

/** The register's pass rule for one arm in one half. */
export function halfPasses({ z, median, holdMedian, mean, baseHoldMean, placeboBeats }) {
  return z != null && z >= PASS_Z && median != null && holdMedian != null && median >= holdMedian && mean != null && baseHoldMean != null && mean > baseHoldMean && placeboBeats === true;
}

/** Yahoo's chart answer to split dates (YYYY-MM-DD) and ratios. */
export function parseSplits(json) {
  const ev = json?.chart?.result?.[0]?.events?.splits ?? {};
  return Object.values(ev)
    .map((e) => ({ date: new Date(Number(e.date) * 1000).toISOString().slice(0, 10), ratio: e.splitRatio ?? `${e.numerator}:${e.denominator}` }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export const splitAfter = (splits, date) => splits.some((s) => s.date > date);

// ------------------------------------------------------------------ the study's panel (copied from backtest-exploder.mjs)

const fileOf = (sym) => `${MCACHE}yahoo-${sym.replace(/[^A-Za-z0-9.=-]/g, "_")}.json`;

function loadMarketCached() {
  const out = new Map();
  const notes = [];
  for (const sym of MARKET_SYMBOLS) {
    const file = fileOf(sym);
    if (!existsSync(file)) {
      notes.push(`${sym}: not in the study's cache`);
      continue;
    }
    out.set(sym, parseMarket(JSON.parse(readFileSync(file, "utf8"))));
  }
  return { series: out, notes };
}

async function loadPanel(market) {
  const { cheapUniverse } = await import(new URL("../src/lib/cheap-universe-data.ts", import.meta.url).href);
  const spy = market.get("SPY");
  const master = spy.days.filter((d) => d >= START && d <= CUTOFF);
  const masterIdx = new Map(master.map((d, k) => [d, k]));
  const gridSessions = [];
  for (let s = RULE.lookback; s + RULE.horizon <= master.length - 1; s += RULE.step) gridSessions.push(s);
  const gridDates = gridSessions.map((s) => master[s]);
  const gridPos = new Map(gridDates.map((d, k) => [d, k]));
  const spyMap = new Map(spy.days.map((d, k) => [d, spy.closes[k]]));
  const fundMaps = new Map();
  for (const f of SECTOR_FUNDS) {
    const s = market.get(f);
    if (s) fundMaps.set(f, new Map(s.days.map((d, k) => [d, s.closes[k]])));
  }
  const up = new Float64Array(master.length);
  const tot = new Float64Array(master.length);
  const rows = { sym: [], grid: [], close: [], explode: [], collapse: [], ret60: [], maxUp: [], fund: [], vals: [], bar: [] };
  const symbols = [];
  const closesOf = [];
  let read = 0;
  for (const m of cheapUniverse.markets) {
    const file = `${CACHE}cheap-stocks-yahoo-${m.s}.json`;
    if (!existsSync(file)) continue;
    const raw = parseChart(JSON.parse(readFileSync(file, "utf8")));
    let n = raw.days.length;
    while (n && raw.days[n - 1] > CUTOFF) n -= 1;
    const days = raw.days.slice(0, n);
    const c = raw.closes.slice(0, n);
    const v = raw.volumes.slice(0, n);
    if (n < 2) continue;
    read += 1;
    const ab = L.aboveSma(c, 50);
    for (let k = 0; k < n; k++) {
      if (ab[k] < 0) continue;
      const mi = masterIdx.get(days[k]);
      if (mi == null) continue;
      tot[mi] += 1;
      up[mi] += ab[k];
    }
    const fundSym = SECTOR_FUND[m.sec] ?? null;
    const fundMap = fundSym ? fundMaps.get(fundSym) : null;
    const spyA = days.map((d) => spyMap.get(d) ?? NaN);
    const fundA = fundMap ? days.map((d) => fundMap.get(d) ?? NaN) : null;
    let symIdx = -1;
    for (let k = RULE.lookback; k < n; k++) {
      const p = gridPos.get(days[k]);
      if (p == null || !L.eligible(c, v, k)) continue;
      const o = L.outcomeAt(c, k);
      if (!o) continue;
      if (symIdx < 0) {
        symIdx = symbols.length;
        symbols.push({ s: m.s, n: m.n, sec: m.sec });
        closesOf.push(Float64Array.from(c));
      }
      rows.sym.push(symIdx);
      rows.grid.push(p);
      rows.close.push(c[k]);
      rows.explode.push(o.explode ? 1 : 0);
      rows.collapse.push(o.collapse ? 1 : 0);
      rows.ret60.push(o.ret60);
      rows.maxUp.push(o.maxUp);
      rows.fund.push(fundSym ? SECTOR_FUNDS.indexOf(fundSym) : -1);
      rows.vals.push(L.companyValues(c, v, k, spyA, fundA));
      rows.bar.push(k);
    }
  }
  const breadth = { days: master, closes: master.map((_, k) => (tot[k] >= 100 ? up[k] / tot[k] : NaN)) };
  return { master, gridSessions, gridDates, rows, symbols, closesOf, breadth, listed: cheapUniverse.markets.length, read };
}

function marketTables(market, breadth, gridDates, dropped) {
  const sp = market.get("SPY");
  const by = (sym) => market.get(sym);
  const onOwn = (sym, values) => ({ days: by(sym).days, values, strict: PRIOR_BAR.has(sym) });
  const ratio = (a, b) => {
    const A = by(a);
    const B = by(b);
    const bc = L.alignCloses(A.days, B.days, B.closes);
    return { days: A.days, closes: A.closes.map((x, k) => x / bc[k]) };
  };
  const defs = {};
  const have = (id) => !dropped.has(id);
  if (have(17)) defs[17] = [onOwn("SPY", L.smaGap(sp.closes, 200))];
  if (have(18)) defs[18] = [onOwn("SPY", L.retN(sp.closes, 60))];
  if (have(19)) defs[19] = [onOwn("^VIX", by("^VIX").closes)];
  if (have(20)) defs[20] = [onOwn("^VIX", L.changeN(by("^VIX").closes, 20))];
  if (have(21)) defs[21] = [onOwn("^TNX", L.changeN(by("^TNX").closes, 60))];
  if (have(22)) {
    const T = by("^TNX");
    const I = by("^IRX");
    const irx = T.days.map((d) => {
      const k = L.asOfIndex(I.days, d);
      return k >= 0 ? I.closes[k] : NaN;
    });
    defs[22] = [onOwn("^TNX", T.closes.map((x, k) => x - irx[k]))];
  }
  if (have(23)) defs[23] = [onOwn("DX-Y.NYB", L.retN(by("DX-Y.NYB").closes, 60))];
  if (have(24)) defs[24] = [onOwn("CL=F", L.retN(by("CL=F").closes, 60))];
  if (have(25)) {
    const r = ratio("HYG", "IEF");
    defs[25] = [{ days: r.days, values: L.retN(r.closes, 60), strict: false }];
  }
  if (have(26)) {
    const r = ratio("IWM", "SPY");
    defs[26] = [{ days: r.days, values: L.retN(r.closes, 60), strict: false }];
  }
  if (have(27)) defs[27] = SECTOR_FUNDS.map((f) => onOwn(f, L.retN(by(f).closes, 60)));
  defs[28] = [{ days: breadth.days, values: breadth.closes, strict: false }];
  if (have(29)) defs[29] = [onOwn("BTC-USD", L.retN(by("BTC-USD").closes, 60))];
  const tables = {};
  for (const [id, list] of Object.entries(defs)) {
    const group = [];
    for (const d of list) {
      const thirds = L.expandingThirds(d.values);
      const g = new Int8Array(gridDates.length).fill(-1);
      gridDates.forEach((D, p) => {
        const k = L.asOfIndex(d.days, D, d.strict);
        if (k >= 0) g[p] = thirds[k];
      });
      group.push(g);
    }
    tables[id] = { group };
  }
  tables[30] = { group: [Int8Array.from(gridDates.map((D) => Number(D.slice(5, 7)) - 1))] };
  return tables;
}

function readStudy() {
  const t = readFileSync(fileURLToPath(new URL("../src/lib/exploder-results.ts", import.meta.url)), "utf8");
  const at = t.indexOf("exploderResults: ExploderResults = ");
  return JSON.parse(t.slice(at + "exploderResults: ExploderResults = ".length).replace(/;\s*$/, ""));
}

/** The study's picks, rebuilt and replayed with its own generator. Throws unless they match the study. */
async function rebuildPicks() {
  const study = readStudy();
  const m = loadMarketCached();
  if (!m.series.has("SPY")) throw new Error("SPY is not in the study's cache");
  const dropped = new Map(droppedFor(m.series).map((d) => [d.id, d.why]));
  const panel = await loadPanel(m.series);
  const { rows, gridDates, gridSessions } = panel;
  const R = rows.sym.length;
  const { search, gap, check } = L.splitHalves(gridSessions);
  const posOfSession = new Map(gridSessions.map((s, p) => [s, p]));
  const half = new Int8Array(gridDates.length);
  for (const s of gap) half[posOfSession.get(s)] = 1;
  for (const s of check) half[posOfSession.get(s)] = 2;
  const monthKeys = [...new Set(gridDates.map((d) => d.slice(0, 7)))].sort();
  const monthIdOfPos = gridDates.map((d) => monthKeys.indexOf(d.slice(0, 7)));
  const P = { R, sym: Int32Array.from(rows.sym), grid: Int32Array.from(rows.grid), close: Float64Array.from(rows.close), explode: Uint8Array.from(rows.explode), collapse: Uint8Array.from(rows.collapse), fund: Int32Array.from(rows.fund), bar: Int32Array.from(rows.bar) };
  P.monthOf = Int32Array.from(rows.grid.map((p) => monthIdOfPos[p]));
  const searchMask = Uint8Array.from(rows.grid.map((p) => (half[p] === 0 ? 1 : 0)));
  const checkMask = Uint8Array.from(rows.grid.map((p) => (half[p] === 2 ? 1 : 0)));
  const nMonths = monthKeys.length;
  const rowsByPos = Array.from({ length: gridDates.length }, () => []);
  for (let r = 0; r < R; r++) rowsByPos[P.grid[r]].push(r);
  const groupsById = new Map();
  COMPANY.forEach((cand, j) => {
    if (dropped.has(cand.id)) return;
    const g = new Int8Array(R).fill(-1);
    const raw = new Float64Array(R);
    for (let r = 0; r < R; r++) raw[r] = rows.vals[r][j];
    for (const list of rowsByPos) {
      const f = L.fifths(list.map((r) => raw[r]));
      list.forEach((r, k) => {
        g[r] = f[k];
      });
    }
    groupsById.set(cand.id, g);
  });
  rows.vals = null;
  const tables = marketTables(m.series, panel.breadth, gridDates, dropped);
  for (const cand of MARKET) {
    if (dropped.has(cand.id)) continue;
    const key = cand.id === 27 ? P.fund : new Int32Array(R);
    groupsById.set(cand.id, L.shiftedGroups(tables[cand.id].group, key, P.grid, 0));
  }
  // Replay the study's generator in its order.
  const rng = L.mulberry32(SEED);
  const under5Mask = Uint8Array.from(checkMask, (x, r) => (x && P.close[r] >= RULE.underPrice ? 1 : 0));
  const carried = [];
  for (const cand of CANDIDATES) {
    if (dropped.has(cand.id)) continue;
    const nGroups = groupsOf(cand);
    const groups = groupsById.get(cand.id);
    const res = L.runCandidate({ groups, nGroups, monthOf: P.monthOf, hit: P.explode, searchMask, checkMask, nMonths, rng, allGroups: true });
    if (res.carried) {
      L.compareGroup(L.tally(groups, P.monthOf, P.explode, under5Mask, nGroups, nMonths), res.best, rng);
      carried.push({ id: cand.id, nGroups });
    }
  }
  const cols = L.scoreColumns(carried);
  const rowDesign = (r) => L.designRow(cols, (id) => groupsById.get(id)[r]);
  const X = [];
  const y = [];
  for (let r = 0; r < R; r++) {
    if (!searchMask[r]) continue;
    X.push(rowDesign(r));
    y.push(P.explode[r]);
  }
  const fit = L.fitLogistic(X, y);
  const scores = new Float64Array(R);
  for (let r = 0; r < R; r++) scores[r] = L.scoreOf(fit.coef, rowDesign(r));
  const top = L.topShareMask(scores, checkMask, RULE.topShare, rng);
  const chk = L.compareGroup(L.tally(Int8Array.from(top, (x) => (x ? 0 : -1)), P.monthOf, P.explode, checkMask, 1, nMonths), 0, rng);
  const top5 = L.topShareMask(scores, under5Mask, RULE.topShare, rng);
  L.compareGroup(L.tally(Int8Array.from(top5, (x) => (x ? 0 : -1)), P.monthOf, P.explode, under5Mask, 1, nMonths), 0, rng);
  const topS = L.topShareMask(scores, searchMask, RULE.topShare, rng);

  // ---- the match against the study
  const count = (mask, extra) => {
    let n = 0;
    let e = 0;
    for (let r = 0; r < R; r++) if (mask[r]) {
      n += 1;
      e += extra[r];
    }
    return { n, explodes: e };
  };
  const got = { check: count(top, P.explode), search: count(topS, P.explode) };
  const coefOk = study.score && study.score.coefficients.length === fit.coef.length && study.score.coefficients.every((x, k) => x === fit.coef[k]);
  const want = { check: { n: study.score.check.n, explodes: study.score.check.explodes }, search: { n: study.score.searchInSample.n, explodes: study.score.searchInSample.explodes } };
  const ok = coefOk && got.check.n === want.check.n && got.check.explodes === want.check.explodes && got.search.n === want.search.n && got.search.explodes === want.search.explodes && want.check.n === EXPECT.check.n && want.check.explodes === EXPECT.check.explodes && chk.n === want.check.n;
  if (!ok) throw new Error(`the rebuilt picks do not match the study: got ${JSON.stringify(got)}, study ${JSON.stringify(want)}, coefficients ${coefOk ? "match" : "differ"}`);

  const datesOf = (list) => list.map((s) => gridDates[posOfSession.get(s)]);
  const sD = datesOf(search);
  const cD = datesOf(check);
  return { P, panel, gridDates, searchMask, checkMask, top, topS, got, study, monthKeys, halves: { search: { from: sD[0], to: sD[sD.length - 1] }, check: { from: cD[0], to: cD[cD.length - 1] } }, marketNotes: m.notes };
}

// ------------------------------------------------------------------ splits (network)

const splitFile = (sym) => `${SCACHE}yahoo-${sym.replace(/[^A-Za-z0-9.=-]/g, "_")}.json`;

async function readSplits(symbols, { fetchMissing }) {
  mkdirSync(SCACHE, { recursive: true });
  const out = new Map();
  let refused = null;
  let requests = 0;
  const failed = [];
  const todo = [];
  for (const s of symbols) {
    const f = splitFile(s);
    if (existsSync(f)) {
      const j = JSON.parse(readFileSync(f, "utf8"));
      if (j?.chart?.result?.[0]) out.set(s, parseSplits(j));
      else failed.push(`${s}: ${j?.chart?.error?.code ?? j?.__status ?? "no result"}`);
    } else todo.push(s);
  }
  if (fetchMissing) {
    let next = 0;
    const worker = async () => {
      while (!refused && next < todo.length) {
        const s = todo[next++];
        requests += 1;
        try {
          const res = await fetch(`https://${HOST}/v8/finance/chart/${encodeURIComponent(s)}?range=10y&interval=1mo&events=split`, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
          const type = res.headers.get("content-type") ?? "";
          if (res.status === 403 || res.status === 429 || /text\/html/i.test(type)) {
            await res.body?.cancel().catch(() => undefined);
            refused = `${HOST} answered ${res.status}${/text\/html/i.test(type) ? " with a web page (possible bot challenge)" : ""} for ${s}`;
            break;
          }
          let j;
          try {
            j = await res.json();
          } catch {
            j = { __status: res.status };
          }
          if (!res.ok) j = { ...j, __status: res.status };
          writeFileSync(splitFile(s), JSON.stringify(j));
          if (j?.chart?.result?.[0]) out.set(s, parseSplits(j));
          else failed.push(`${s}: ${j?.chart?.error?.code ?? res.status}`);
        } catch (error) {
          failed.push(`${s}: ${String(error?.message ?? error)}`);
        }
        await new Promise((r) => setTimeout(r, PAUSE_MS));
      }
    };
    await Promise.all(Array.from({ length: IN_FLIGHT }, worker));
    if (refused) writeFileSync(`${SCACHE}REFUSED.txt`, `${new Date().toISOString()} ${refused}\n`);
  } else if (existsSync(`${SCACHE}REFUSED.txt`)) refused = readFileSync(`${SCACHE}REFUSED.txt`, "utf8").trim();
  const missing = symbols.filter((s) => !out.has(s) && !failed.some((f) => f.startsWith(`${s}:`)));
  return { splits: out, failed, missing, refused, requests };
}

// ------------------------------------------------------------------ the run

const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Number(x.toPrecision(6)));
const round = (s) => ({ n: s.n, mean: r6(s.mean), median: r6(s.median), down30: r6(s.down30), up50: r6(s.up50), held: r6(s.held) });
const pct = (x) => (x == null ? "n/a" : `${(100 * x).toFixed(1)}%`);
const sgn = (x) => (x == null ? "n/a" : `${x > 0 ? "+" : ""}${(100 * x).toFixed(1)}%`);

function armTable(list) {
  // list: [{ c, k }]. Returns per arm: results array.
  const out = {};
  for (const a of ARMS) out[a] = list.map((p) => armExit(p.c, p.k, a));
  return out;
}

function statsOf(res) {
  const o = {};
  for (const a of ARMS) o[a] = round(summarize(res[a].map((x) => x.ret), res[a].map((x) => x.held)));
  return o;
}

function writeResults(result) {
  const header = `// Generated by scripts/backtest-exploder-exits.mjs. Do not edit by hand.
// The exit-rule test registered as research/register.json entry ${REGISTER_ID}.
// History only. No arm here is a way to trade, and nothing here is advice.

export type ExitArm = "HOLD" | "TRAIL" | "STOP" | "TARGET" | "HALF";
export type ExitStats = { n: number; mean: number | null; median: number | null; down30: number | null; up50: number | null; held: number | null };
export type ExitTest = { diff: number | null; se: number | null; z: number | null; months: number; medianNotBelow: boolean; aboveBaseHold: boolean; placeboShare: number; placeboBeats: boolean; placeboP95: number | null; passes: boolean };
export type ExitHalf = { label: string; from: string; to: string; flattered: boolean; picks: number; baseN: number; arms: Record<ExitArm, ExitStats>; base: Record<ExitArm, ExitStats>; tests: Record<Exclude<ExitArm, "HOLD">, ExitTest> };
export type ExitSplitHalf = { picks: number; leftOut: number; unknown: number; arms: Record<ExitArm, ExitStats>; diffs: Record<Exclude<ExitArm, "HOLD">, { diff: number | null; se: number | null; z: number | null }> };
export type ExitLift = { picks: number; explodeRate: number; collapseRate: number; baseExplodeRate: number; baseCollapseRate: number; explodeLift: number; collapseLift: number };
export type ExploderExitsResults = {
  registerId: string;
  generatedAt: string;
  seed: number;
  source: string;
  picksMatch: { check: { n: number; explodes: number }; search: { n: number; explodes: number } };
  rules: Record<ExitArm, string>;
  cost: string;
  halves: { search: ExitHalf; check: ExitHalf };
  verdicts: Record<Exclude<ExitArm, "HOLD">, "PASSES" | "NO BETTER THAN HOLDING">;
  anyPass: boolean;
  splits: { available: boolean; reason: string | null; stocks: number; read: number; failed: number; requests: number; withLaterSplit: number; search: ExitSplitHalf | null; check: ExitSplitHalf | null; lift: { all: ExitLift; leftOut: ExitLift } | null };
  findings: string[];
  flaws: string[];
};

export const exploderExitsResults: ExploderExitsResults = `;
  mkdirSync(OUTDIR, { recursive: true });
  const target = fileURLToPath(new URL("../src/lib/exploder-exits-results.ts", import.meta.url));
  const staged = `${OUTDIR}exploder-exits-results.ts.staged`;
  writeFileSync(staged, `${header}${JSON.stringify(result, null, 1)};\n`);
  handOver(staged, target);
  return target;
}

async function main() {
  const mode = process.argv[2] ?? "";
  const B = await rebuildPicks();
  const { P, panel, gridDates, searchMask, checkMask, top, topS } = B;
  console.log(`picks match the study: CHECK ${B.got.check.n} (${B.got.check.explodes} exploded), SEARCH ${B.got.search.n} (${B.got.search.explodes} exploded)`);
  const pickedSyms = new Set();
  for (let r = 0; r < P.R; r++) if (top[r] || topS[r]) pickedSyms.add(panel.symbols[P.sym[r]].s);
  const symList = [...pickedSyms].sort();
  console.log(`picked stocks (both halves): ${symList.length}`);
  if (mode === "--inputs") return;
  if (mode === "--splits") {
    const s = await readSplits(symList, { fetchMissing: true });
    console.log(`splits read for ${s.splits.size} of ${symList.length}; failed ${s.failed.length}; new requests ${s.requests}${s.refused ? `; REFUSED: ${s.refused}` : ""}`);
    for (const f of s.failed.slice(0, 20)) console.log(`  ${f}`);
    return;
  }
  if (mode !== "") throw new Error(`unknown mode ${mode}`);

  const sp = await readSplits(symList, { fetchMissing: false });
  const splitsAvailable = !sp.refused && sp.missing.length === 0;
  const pickOf = (r) => ({ r, c: panel.closesOf[P.sym[r]], k: P.bar[r], month: P.monthOf[r], date: gridDates[P.grid[r]], sym: panel.symbols[P.sym[r]].s });
  const rng = L.mulberry32(EXIT_SEED);
  const halves = {};
  const splitHalves = {};
  const picksByHalf = {};
  for (const [name, pickMask, halfMask] of [["search", topS, searchMask], ["check", top, checkMask]]) {
    const picks = [];
    const base = [];
    for (let r = 0; r < P.R; r++) {
      if (!halfMask[r]) continue;
      const p = pickOf(r);
      base.push(p);
      if (pickMask[r]) picks.push(p);
    }
    picksByHalf[name] = picks;
    const res = armTable(picks);
    const baseRes = armTable(base);
    const arms = statsOf(res);
    const baseStats = statsOf(baseRes);
    const tests = {};
    for (const a of TESTED) {
      const diffs = res[a].map((x, i) => x.ret - res.HOLD[i].ret);
      const se = pairedMonthSE(diffs, picks.map((p) => p.month), rng);
      const armMean = summarize(res[a].map((x) => x.ret), []).mean;
      const median = L.median(res[a].map((x) => x.ret));
      const holdMedian = L.median(res.HOLD.map((x) => x.ret));
      const baseHoldMean = summarize(baseRes.HOLD.map((x) => x.ret), []).mean;
      const pl = placeboTiming(picks, exitPool(res[a]), armMean, rng);
      const t = { diff: r6(se.mean), se: r6(se.se), z: r6(se.z), months: se.months, medianNotBelow: median >= holdMedian, aboveBaseHold: armMean > baseHoldMean, placeboShare: pl.share, placeboBeats: pl.beats, placeboP95: r6(pl.p95) };
      t.passes = halfPasses({ z: se.z, median, holdMedian, mean: armMean, baseHoldMean, placeboBeats: pl.beats });
      tests[a] = t;
    }
    halves[name] = { label: name === "search" ? "Earlier half (the score was fitted here, so its picks are flattered)" : "Later half (the score had not seen it)", from: B.halves[name].from, to: B.halves[name].to, flattered: name === "search", picks: picks.length, baseN: base.length, arms, base: baseStats, tests };
    halves[name]._res = res;
  }
  // ---- split-left-out rerun (after the main draws, same generator)
  let withLaterSplit = 0;
  let lift = null;
  if (splitsAvailable) {
    const laterSyms = new Set();
    for (const name of ["search", "check"]) {
      const picks = picksByHalf[name];
      const res = halves[name]._res;
      const keep = [];
      let leftOut = 0;
      let unknown = 0;
      picks.forEach((p, i) => {
        const s = sp.splits.get(p.sym);
        if (!s) unknown += 1;
        else if (splitAfter(s, p.date)) {
          leftOut += 1;
          laterSyms.add(p.sym);
        } else keep.push(i);
      });
      const sub = {};
      for (const a of ARMS) sub[a] = keep.map((i) => res[a][i]);
      const diffs = {};
      for (const a of TESTED) {
        const se = pairedMonthSE(keep.map((i) => res[a][i].ret - res.HOLD[i].ret), keep.map((i) => picks[i].month), rng);
        diffs[a] = { diff: r6(se.mean), se: r6(se.se), z: r6(se.z) };
      }
      splitHalves[name] = { picks: keep.length, leftOut, unknown, arms: statsOf(sub), diffs };
      if (name === "check") {
        let bn = 0;
        let be = 0;
        let bc = 0;
        for (let r = 0; r < P.R; r++) if (checkMask[r]) {
          bn += 1;
          be += P.explode[r];
          bc += P.collapse[r];
        }
        const liftOf = (idx) => {
          const e = idx.reduce((s, i) => s + P.explode[picks[i].r], 0) / idx.length;
          const c = idx.reduce((s, i) => s + P.collapse[picks[i].r], 0) / idx.length;
          return { picks: idx.length, explodeRate: r6(e), collapseRate: r6(c), baseExplodeRate: r6(be / bn), baseCollapseRate: r6(bc / bn), explodeLift: r6(e / (be / bn)), collapseLift: r6(c / (bc / bn)) };
        };
        lift = { all: liftOf(picks.map((_, i) => i)), leftOut: liftOf(keep) };
      }
    }
    withLaterSplit = laterSyms.size;
  }
  for (const name of ["search", "check"]) delete halves[name]._res;

  const verdicts = {};
  for (const a of TESTED) verdicts[a] = halves.search.tests[a].passes && halves.check.tests[a].passes ? "PASSES" : "NO BETTER THAN HOLDING";
  const anyPass = TESTED.some((a) => verdicts[a] === "PASSES");
  const rules = {
    HOLD: "Sell at session 60.",
    TRAIL: "Sell at the first close 20% or more below the highest close since entry.",
    STOP: "Sell at the first close 15% or more below the entry close.",
    TARGET: "Sell at the first close 50% or more above entry, or 20% or more below entry, whichever comes first.",
    HALF: "Sell half at the first close 30% or more above entry; the rest follows TRAIL.",
  };

  // ---- words (every number read from the computed result)
  const C = halves.check;
  const S = halves.search;
  const findings = [];
  findings.push(anyPass ? `${TESTED.filter((a) => verdicts[a] === "PASSES").join(", ")} passed the registered bar in both halves. This is history only; it is not a way to trade.` : "No exit rule passed the registered bar: on this history, none did better than simply holding the score's picks for 60 sessions.");
  findings.push(`Later half, ${C.picks.toLocaleString()} picks: holding for 60 sessions averaged ${sgn(C.arms.HOLD.mean)} after costs, with a typical (middle) result of ${sgn(C.arms.HOLD.median)}; ${pct(C.arms.HOLD.down30)} ended 30% or more down and ${pct(C.arms.HOLD.up50)} ended 50% or more up. All stocks held the same way averaged ${sgn(C.base.HOLD.mean)}.`);
  for (const a of TESTED) {
    const c = C.tests[a];
    const s = S.tests[a];
    const why = [];
    for (const [h, t] of [["earlier", s], ["later", c]]) {
      const miss = [];
      if (!(t.z != null && t.z >= PASS_Z)) miss.push(`its difference from holding was ${t.z == null ? "not measurable" : `${t.z.toFixed(1)} standard errors (needed +2.5 or more)`}`);
      if (!t.medianNotBelow) miss.push("its middle result was below holding's");
      if (!t.aboveBaseHold) miss.push("its average was not above all stocks held");
      if (!t.placeboBeats) miss.push(`its timing beat only ${pct(t.placeboShare)} of random-timing draws (needed 95%)`);
      if (miss.length) why.push(`in the ${h} half ${miss.join(", ")}`);
    }
    findings.push(`${a} (${(rules[a][0].toLowerCase() + rules[a].slice(1)).replace(/\.$/, "")}): later half average ${sgn(C.arms[a].mean)} against holding's ${sgn(C.arms.HOLD.mean)} (difference ${sgn(c.diff)}, ${c.z == null ? "no" : c.z.toFixed(1)} standard errors), middle ${sgn(C.arms[a].median)}, ${pct(C.arms[a].down30)} ended 30% or more down and ${pct(C.arms[a].up50)} 50% or more up, held ${C.arms[a].held?.toFixed(1)} sessions on average. ${verdicts[a]}${why.length ? `: ${why.join("; ")}.` : "."}`);
  }
  findings.push(`Earlier half (flattered: the score was fitted there), ${S.picks.toLocaleString()} picks: holding averaged ${sgn(S.arms.HOLD.mean)}, middle ${sgn(S.arms.HOLD.median)}; all stocks held averaged ${sgn(S.base.HOLD.mean)}.`);
  if (splitsAvailable && lift) {
    findings.push(`Leaving out every pick whose stock later had a split (${splitHalves.search.leftOut} earlier-half picks and ${splitHalves.check.leftOut} later-half picks, ${withLaterSplit} stocks): in the later half holding averaged ${sgn(splitHalves.check.arms.HOLD.mean)} with a middle of ${sgn(splitHalves.check.arms.HOLD.median)}.`);
    findings.push(`The score's later-half lift with those picks left out: ${pct(lift.leftOut.explodeRate)} had a close 50% higher within 60 sessions (${lift.leftOut.explodeLift?.toFixed(2)}x all stocks, against ${lift.all.explodeLift?.toFixed(2)}x with every pick), and ${pct(lift.leftOut.collapseRate)} had a close 40% lower (${lift.leftOut.collapseLift?.toFixed(2)}x, against ${lift.all.collapseLift?.toFixed(2)}x).`);
  } else findings.push(`The rerun without later-split picks is not available: ${sp.refused ?? `split histories for ${sp.missing.length} picked stocks were not read`}.`);
  findings.push("History only. No arm here is a way to trade, and nothing here is advice to buy or sell.");

  const flaws = [
    "Closes only: a real sale happens at a price after the signal, and a stock that gaps down overnight sells well below the rule's level. Highs and lows inside the day are ignored, so stops and targets may have been touched on days the rule did not see.",
    "The flat 0.5% round-trip cost leaves out the wide spreads and thin trading of many of these stocks; HALF and the triggered arms pay it on smaller pieces at worse moments.",
    "Companies that failed or were delisted are not in the data, so the worst collapses are under-counted for every arm and for holding.",
    "Closes are adjusted for later splits. A correct adjustment scales every earlier close by the same factor, so a pick's percentage path is unchanged; what a later split can change is which stock-days counted as eligible (the $1 minimum price is checked on adjusted prices, so a stock that later did a reverse split can look as if it traded above $1 when it did not), and a split the feed adjusted wrongly would show as a false jump or fall. The rerun without those picks measures this only for stocks whose split history could be read.",
    "The rerun without later-split picks repeats the averages, middles, shares, sessions held and the paired differences; it does not repeat the random-timing check, and the all-stocks figures beside it are not filtered (split histories were read only for picked stocks).",
    "Dividends are not added back.",
    "Picks on neighbouring dates overlap in time and many come from the same stocks, so the month-block standard errors are likely too small.",
    "The earlier half is where the score was fitted, so its picks are flattered there; the later half is the fair test.",
    "The study's picks are its top tenth of each half pooled across dates (as the study drew them), not a fresh top tenth on each date.",
    "Money from a sale sits at zero until session 60; no interest is counted, which slightly favours holding.",
  ];
  if (sp.failed.length) flaws.push(`Split histories could not be read for ${sp.failed.length} picked stocks (for example a symbol Yahoo no longer serves); their picks are left out of the rerun as unknown.`);

  const result = {
    registerId: REGISTER_ID,
    generatedAt: new Date().toISOString(),
    seed: EXIT_SEED,
    source: `The sharp-rise study's stock-days and picks (${B.study.registerId}, rebuilt from the cached ${HOST} daily closes through ${CUTOFF}); split events from ${HOST} v8 chart (range 10y, monthly, events=split).`,
    picksMatch: B.got,
    rules,
    cost: "0.25% of the amount on the way in and 0.25% of the proceeds on the way out (0.5% a round trip), on every arm and on the base.",
    halves,
    verdicts,
    anyPass,
    splits: { available: splitsAvailable, reason: splitsAvailable ? null : sp.refused ?? `${sp.missing.length} picked stocks not read`, stocks: symList.length, read: sp.splits.size, failed: sp.failed.length, requests: sp.requests, withLaterSplit, search: splitHalves.search ?? null, check: splitHalves.check ?? null, lift },
    findings,
    flaws,
  };
  for (const f of findings) console.log(`- ${f}`);
  for (const name of ["search", "check"]) {
    console.log(`\n${name}: ${halves[name].picks} picks, base ${halves[name].baseN}`);
    for (const a of ARMS) {
      const s = halves[name].arms[a];
      const b = halves[name].base[a];
      const t = halves[name].tests[a];
      console.log(`  ${a.padEnd(6)} mean ${sgn(s.mean)} med ${sgn(s.median)} down30 ${pct(s.down30)} up50 ${pct(s.up50)} held ${s.held?.toFixed(1)} | base mean ${sgn(b.mean)} med ${sgn(b.median)}${t ? ` | diff ${sgn(t.diff)} z ${t.z} placebo ${pct(t.placeboShare)} pass ${t.passes}` : ""}`);
    }
  }
  console.log(`Wrote ${writeResults(result)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error?.stack || error);
    process.exit(1);
  });
}
