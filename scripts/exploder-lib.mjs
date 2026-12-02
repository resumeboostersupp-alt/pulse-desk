// The arithmetic of register entry 2026-12-02-exploder-anatomy, with no network,
// no files and no clock. scripts/backtest-exploder.mjs feeds it the cached prices;
// scripts/exploder-lib.test.mjs feeds it small hand-made series.
//
// Everything a condition reads on day i comes from closes and volumes at i or
// before. Outcomes read only the 60 sessions after i. Market-wide conditions are
// cut into thirds by their own earlier values only.

/** The rule as registered. Every number here was fixed before any outcome was read. */
export const RULE = Object.freeze({
  registerId: "2026-12-02-exploder-anatomy",
  step: 10,
  lookback: 250,
  horizon: 60,
  explode: 0.5,
  collapse: 0.4,
  minPrice: 1,
  minDollarVolume: 1e6,
  dvWindow: 20,
  carryLift: 1.5,
  carrySe: 3,
  confirmLift: 1.3,
  confirmSe: 3,
  scoreLift: 2,
  scoreSe: 3,
  topShare: 0.1,
  bootDraws: 1000,
  /** A group seen in fewer months than this has no standard error and cannot carry or confirm. */
  minGroupMonths: 2,
  placeboShuffles: 200,
  placeboShifts: 200,
  shiftMinMonths: 6,
  shiftMaxMonths: 30,
  /** Sessions in a month, used only to turn the 6-to-30-month shift into grid steps. */
  sessionsPerMonth: 21,
  placeboMaxShare: 0.05,
  /** A market-wide reading needs at least this many earlier daily values before it gets a third. */
  marketMinPast: 200,
  /** Beta needs at least this many paired daily returns out of the 120. */
  betaMinPairs: 100,
  underPrice: 5,
});

/**
 * The 30 candidates, in register order. kind "company" is ranked into fifths among
 * that day's stocks; kind "market" is cut into thirds by its own past (month: 12 groups).
 */
export const CANDIDATES = Object.freeze([
  { id: 1, key: "ret20", kind: "company", label: "20-session return" },
  { id: 2, key: "ret60", kind: "company", label: "60-session return" },
  { id: 3, key: "ret250skip20", kind: "company", label: "250-session return skipping the last 20" },
  { id: 4, key: "belowHigh", kind: "company", label: "Distance below the 250-session high" },
  { id: 5, key: "aboveLow", kind: "company", label: "Distance above the 250-session low" },
  { id: 6, key: "fallDepth", kind: "company", label: "Depth of the fall from the 250-session high to the low since" },
  { id: 7, key: "swing20", kind: "company", label: "Daily swing over 20 sessions" },
  { id: 8, key: "swingRatio", kind: "company", label: "Swing over 20 sessions divided by swing over 120" },
  { id: 9, key: "dvRatio", kind: "company", label: "Dollar volume of the last 5 sessions against the prior 60" },
  { id: 10, key: "maxGain20", kind: "company", label: "Largest one-day gain in the last 20 sessions" },
  { id: 11, key: "upDays20", kind: "company", label: "Up days in the last 20" },
  { id: 12, key: "price", kind: "company", label: "Price level" },
  { id: 13, key: "relSector", kind: "company", label: "20-session return minus its sector fund's" },
  { id: 14, key: "beta120", kind: "company", label: "Beta to SPY over 120 sessions" },
  { id: 15, key: "range20", kind: "company", label: "Width of the last 20 sessions' range against the price (closes only)" },
  { id: 16, key: "daysSinceHigh", kind: "company", label: "Sessions since the 250-session high" },
  { id: 17, key: "spyVs200", kind: "market", label: "SPY against its 200-session average" },
  { id: 18, key: "spyRet60", kind: "market", label: "SPY 60-session return" },
  { id: 19, key: "vix", kind: "market", label: "VIX level" },
  { id: 20, key: "vixChg20", kind: "market", label: "VIX 20-session change" },
  { id: 21, key: "tnxChg60", kind: "market", label: "10-year yield, 60-session change" },
  { id: 22, key: "curve", kind: "market", label: "10-year minus 3-month yield" },
  { id: 23, key: "dxyRet60", kind: "market", label: "Dollar index, 60-session change" },
  { id: 24, key: "oilRet60", kind: "market", label: "Crude oil, 60-session change" },
  { id: 25, key: "hygIef60", kind: "market", label: "HYG against IEF, 60-session change" },
  { id: 26, key: "iwmSpy60", kind: "market", label: "IWM against SPY, 60-session change" },
  { id: 27, key: "sectorRet60", kind: "market", label: "Own sector fund's 60-session return" },
  { id: 28, key: "breadth", kind: "market", label: "Share of stocks above their 50-session average" },
  { id: 29, key: "btcRet60", kind: "market", label: "Bitcoin 60-session return" },
  { id: 30, key: "month", kind: "market", label: "Calendar month" },
]);

export const COMPANY = CANDIDATES.filter((c) => c.kind === "company");
export const MARKET = CANDIDATES.filter((c) => c.kind === "market");
/** Candidates that overlap the cheap-stock study's flags: marked "not new" if confirmed. */
export const NOT_NEW = Object.freeze([1, 4, 9]);
export const groupsOf = (cand) => (cand.kind === "company" ? 5 : cand.key === "month" ? 12 : 3);

/** Sector name in src/lib/cheap-universe-data.ts to its SPDR sector fund. Fixed before any outcome was read. */
export const SECTOR_FUND = Object.freeze({
  Technology: "XLK",
  "Consumer Discretionary": "XLY",
  Industrials: "XLI",
  "Health Care": "XLV",
  Finance: "XLF",
  Energy: "XLE",
  "Consumer Staples": "XLP",
  Telecommunications: "XLC",
  "Basic Materials": "XLB",
  Utilities: "XLU",
  "Real Estate": "XLRE",
  // "Other" and "Miscellaneous" have no fund: those stocks sit out candidates 13 and 27.
});
export const SECTOR_FUNDS = Object.freeze(["XLK", "XLF", "XLV", "XLE", "XLI", "XLY", "XLP", "XLU", "XLB", "XLRE", "XLC"]);

// ------------------------------------------------------------------ small helpers

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

function sdOf(xs) {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}

export function median(xs) {
  if (!xs.length) return null;
  const s = Float64Array.from(xs).sort();
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}

/** A small seeded generator (the same mulberry32 the cheap-stock study uses). */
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

/** Index of the last entry of sorted `days` on or before `day` (strictly before when strict). -1 if none. */
export function asOfIndex(days, day, strict = false) {
  let lo = 0;
  let hi = days.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const ok = strict ? days[mid] < day : days[mid] <= day;
    if (ok) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** Closes of another series on the same dates as `days` (exact date match), NaN where it has none. */
export function alignCloses(days, otherDays, otherCloses) {
  const at = new Map();
  otherDays.forEach((d, k) => at.set(d, otherCloses[k]));
  return days.map((d) => (at.has(d) ? at.get(d) : NaN));
}

// ------------------------------------------------------------------ the sample

/** Average dollar volume over the 20 sessions ending at i (known at i's close). */
export function avgDollarVolume(c, v, i, n = RULE.dvWindow) {
  if (i < n - 1) return NaN;
  let s = 0;
  for (let k = i - n + 1; k <= i; k++) s += c[k] * v[k];
  return s / n;
}

/**
 * A stock-day is in the sample when it has 250 earlier sessions of its own (so every
 * company condition can be read), 60 later sessions (so the outcome is known), a close
 * of $1 or more and $1 million average dollar volume over the 20 sessions to that day.
 */
export function eligible(c, v, i) {
  if (i < RULE.lookback || i + RULE.horizon >= c.length) return false;
  if (!(c[i] >= RULE.minPrice)) return false;
  return avgDollarVolume(c, v, i) >= RULE.minDollarVolume;
}

/** EXPLODE, COLLAPSE and the 60-session return, from the 60 closes after i only. */
export function outcomeAt(c, i, h = RULE.horizon) {
  if (i + h >= c.length) return null;
  let hi = -Infinity;
  let lo = Infinity;
  for (let k = i + 1; k <= i + h; k++) {
    if (c[k] > hi) hi = c[k];
    if (c[k] < lo) lo = c[k];
  }
  const maxUp = hi / c[i] - 1;
  const maxDown = lo / c[i] - 1;
  return { explode: maxUp >= RULE.explode, collapse: maxDown <= -RULE.collapse, ret60: c[i + h] / c[i] - 1, maxUp, maxDown };
}

// ------------------------------------------------------------------ company conditions

const logRets = (c, from, to) => {
  const out = [];
  for (let k = from; k <= to; k++) out.push(Math.log(c[k] / c[k - 1]));
  return out;
};

/**
 * The 16 company-level readings at i, in candidate order (1..16). NaN where a reading
 * cannot be made. `spy` and `fund` are closes aligned to the stock's own bars (NaN where
 * missing), or null. Nothing after i is read.
 */
export function companyValues(c, v, i, spy, fund) {
  const out = new Array(16).fill(NaN);
  if (i < RULE.lookback) return out;
  const x = c[i];
  out[0] = x / c[i - 20] - 1;
  out[1] = x / c[i - 60] - 1;
  out[2] = c[i - 20] / c[i - 250] - 1;
  // 250-session window ends at i: sessions i-249..i.
  let hi = -Infinity;
  let hiAt = -1;
  let lo = Infinity;
  for (let k = i - 249; k <= i; k++) {
    if (c[k] >= hi) {
      hi = c[k];
      hiAt = k; // the latest session at the high
    }
    if (c[k] < lo) lo = c[k];
  }
  out[3] = 1 - x / hi;
  out[4] = x / lo - 1;
  let since = Infinity;
  for (let k = hiAt; k <= i; k++) if (c[k] < since) since = c[k];
  out[5] = 1 - since / hi;
  const s20 = sdOf(logRets(c, i - 19, i));
  const s120 = sdOf(logRets(c, i - 119, i));
  out[6] = s20;
  out[7] = s120 > 0 ? s20 / s120 : NaN;
  let dv5 = 0;
  for (let k = i - 4; k <= i; k++) dv5 += c[k] * v[k];
  let dv60 = 0;
  for (let k = i - 64; k <= i - 5; k++) dv60 += c[k] * v[k];
  out[8] = dv60 > 0 ? dv5 / 5 / (dv60 / 60) : NaN;
  let maxGain = -Infinity;
  let ups = 0;
  let r20hi = -Infinity;
  let r20lo = Infinity;
  for (let k = i - 19; k <= i; k++) {
    const g = c[k] / c[k - 1] - 1;
    if (g > maxGain) maxGain = g;
    if (c[k] > c[k - 1]) ups += 1;
    if (c[k] > r20hi) r20hi = c[k];
    if (c[k] < r20lo) r20lo = c[k];
  }
  out[9] = maxGain;
  out[10] = ups;
  out[11] = x;
  if (fund && Number.isFinite(fund[i]) && Number.isFinite(fund[i - 20]) && fund[i - 20] > 0) out[12] = out[0] - (fund[i] / fund[i - 20] - 1);
  if (spy) {
    const rs = [];
    const rm = [];
    for (let k = i - 119; k <= i; k++) {
      if (Number.isFinite(spy[k]) && Number.isFinite(spy[k - 1]) && spy[k - 1] > 0) {
        rs.push(c[k] / c[k - 1] - 1);
        rm.push(spy[k] / spy[k - 1] - 1);
      }
    }
    if (rs.length >= RULE.betaMinPairs) {
      const ms = mean(rs);
      const mm = mean(rm);
      let cov = 0;
      let vm = 0;
      for (let k = 0; k < rs.length; k++) {
        cov += (rs[k] - ms) * (rm[k] - mm);
        vm += (rm[k] - mm) ** 2;
      }
      if (vm > 0) out[13] = cov / vm;
    }
  }
  out[14] = (r20hi - r20lo) / x;
  out[15] = i - hiAt;
  return out;
}

/**
 * Fifths within one day: 0 = lowest fifth, 4 = highest. Ties share the average rank,
 * so tied stocks always land in the same fifth. NaN readings get -1.
 */
export function fifths(values) {
  const idx = [];
  values.forEach((x, k) => {
    if (Number.isFinite(x)) idx.push(k);
  });
  idx.sort((a, b) => values[a] - values[b]);
  const out = new Int8Array(values.length).fill(-1);
  const n = idx.length;
  let s = 0;
  while (s < n) {
    let e = s;
    while (e + 1 < n && values[idx[e + 1]] === values[idx[s]]) e += 1;
    const r = (s + e) / 2;
    const g = Math.min(4, Math.floor((5 * (r + 0.5)) / n));
    for (let k = s; k <= e; k++) out[idx[k]] = g;
    s = e + 1;
  }
  return out;
}

// ------------------------------------------------------------------ market-wide conditions

export const changeN = (c, n) => c.map((x, t) => (t >= n ? x - c[t - n] : NaN));
export const retN = (c, n) => c.map((x, t) => (t >= n && c[t - n] > 0 ? x / c[t - n] - 1 : NaN));
export function smaGap(c, n) {
  const out = new Array(c.length).fill(NaN);
  let s = 0;
  for (let t = 0; t < c.length; t++) {
    s += c[t];
    if (t >= n) s -= c[t - n];
    if (t >= n - 1) out[t] = c[t] / (s / n) - 1;
  }
  return out;
}

/** 1 where the close is above its 50-session average (the 50 sessions to that day), 0 where not, -1 before 50 sessions. */
export function aboveSma(c, n = 50) {
  const out = new Int8Array(c.length).fill(-1);
  let s = 0;
  for (let t = 0; t < c.length; t++) {
    s += c[t];
    if (t >= n) s -= c[t - n];
    if (t >= n - 1) out[t] = c[t] > s / n ? 1 : 0;
  }
  return out;
}

/**
 * Thirds by an expanding window: day t's reading is placed among the readings strictly
 * before it (0 = low third, 2 = high). -1 until there are `minPast` earlier readings.
 * A later value can never change an earlier third.
 */
export function expandingThirds(values, minPast = RULE.marketMinPast) {
  const out = new Int8Array(values.length).fill(-1);
  const past = [];
  for (let t = 0; t < values.length; t++) {
    const x = values[t];
    if (!Number.isFinite(x)) continue;
    if (past.length >= minPast) {
      let below = 0;
      let equal = 0;
      for (const p of past) {
        if (p < x) below += 1;
        else if (p === x) equal += 1;
      }
      const q = (below + 0.5 * equal) / past.length;
      out[t] = q < 1 / 3 ? 0 : q < 2 / 3 ? 1 : 2;
    }
    past.push(x);
  }
  return out;
}

// ------------------------------------------------------------------ halves

/**
 * SEARCH = the first half of grid dates; CHECK = the second half less every date within
 * 60 sessions of the last SEARCH date (the gap), so no two outcome windows overlap.
 * `gridSessions` are master-calendar session numbers, ascending.
 */
export function splitHalves(gridSessions, horizon = RULE.horizon) {
  const n = gridSessions.length;
  const half = Math.floor(n / 2);
  const search = gridSessions.slice(0, half);
  const last = search[search.length - 1];
  const gap = [];
  const check = [];
  for (const s of gridSessions.slice(half)) (s - last <= horizon ? gap : check).push(s);
  return { search, gap, check };
}

// ------------------------------------------------------------------ comparison

/**
 * Stock-day counts by group and month. groups[r] is the row's group (-1 = none),
 * monthOf[r] its month number, hit[r] 1 when the outcome happened, include[r] 1 when in
 * the half being read. The base counts every included row, grouped or not.
 */
export function tally(groups, monthOf, hit, include, nGroups, nMonths, perm = null) {
  const gN = new Float64Array(nGroups * nMonths);
  const gE = new Float64Array(nGroups * nMonths);
  const bN = new Float64Array(nMonths);
  const bE = new Float64Array(nMonths);
  for (let r = 0; r < groups.length; r++) {
    if (!include[r]) continue;
    const m = monthOf[r];
    const e = hit[perm ? perm[r] : r];
    bN[m] += 1;
    bE[m] += e;
    const g = groups[r];
    if (g < 0) continue;
    gN[g * nMonths + m] += 1;
    gE[g * nMonths + m] += e;
  }
  return { gN, gE, bN, bE, nGroups, nMonths };
}

/**
 * One group against the base over the months the base has in this half, with a standard
 * error from resampling whole calendar months (group and base together).
 */
export function compareGroup(t, g, rng, draws = RULE.bootDraws) {
  const { gN, gE, bN, bE, nMonths } = t;
  const months = [];
  for (let m = 0; m < nMonths; m++) if (bN[m] > 0) months.push(m);
  let n = 0;
  let e = 0;
  let bn = 0;
  let be = 0;
  let groupMonths = 0;
  for (const m of months) {
    const k = g * nMonths + m;
    n += gN[k];
    e += gE[k];
    bn += bN[m];
    be += bE[m];
    if (gN[k] > 0) groupMonths += 1;
  }
  const rate = n ? e / n : null;
  const baseRate = bn ? be / bn : null;
  const excess = rate != null && baseRate != null ? rate - baseRate : null;
  const lift = rate != null && baseRate ? rate / baseRate : null;
  let se = null;
  if (n && groupMonths >= RULE.minGroupMonths && months.length >= 2) {
    const ex = [];
    for (let d = 0; d < draws; d++) {
      let rn = 0;
      let re = 0;
      let rbn = 0;
      let rbe = 0;
      for (let j = 0; j < months.length; j++) {
        const m = months[Math.floor(rng() * months.length)];
        rn += gN[g * nMonths + m];
        re += gE[g * nMonths + m];
        rbn += bN[m];
        rbe += bE[m];
      }
      if (rn && rbn) ex.push(re / rn - rbe / rbn);
    }
    const s = sdOf(ex);
    se = Number.isFinite(s) ? s : null;
  }
  const z = excess != null && se != null && se > 0 ? excess / se : null;
  return { n, hits: e, baseN: bn, baseHits: be, rate, baseRate, lift, excess, se, z, groupMonths };
}

/** The group with the highest EXPLODE rate (ties: the lower group). -1 when no group has rows. */
export function bestGroup(t) {
  let best = -1;
  let bestRate = -Infinity;
  for (let g = 0; g < t.nGroups; g++) {
    let n = 0;
    let e = 0;
    for (let m = 0; m < t.nMonths; m++) {
      n += t.gN[g * t.nMonths + m];
      e += t.gE[g * t.nMonths + m];
    }
    if (n > 0 && e / n > bestRate) {
      bestRate = e / n;
      best = g;
    }
  }
  return best;
}

export const clears = (cmp, lift, se) => cmp != null && cmp.lift != null && cmp.z != null && cmp.lift >= lift && cmp.z >= se;
export const carries = (cmp) => clears(cmp, RULE.carryLift, RULE.carrySe);
export const confirms = (cmp) => clears(cmp, RULE.confirmLift, RULE.confirmSe);

/**
 * The search-then-check pipeline for one candidate: pick the best group on SEARCH, carry
 * it if it clears 1.5x and 3 standard errors, confirm it on CHECK at 1.3x and 3 standard
 * errors. `allGroups` also measures every SEARCH group (for the report).
 */
export function runCandidate({ groups, nGroups, monthOf, hit, searchMask, checkMask, nMonths, rng, draws = RULE.bootDraws, perm = null, allGroups = false }) {
  const ts = tally(groups, monthOf, hit, searchMask, nGroups, nMonths, perm);
  const best = bestGroup(ts);
  const search = [];
  if (allGroups) for (let g = 0; g < nGroups; g++) search.push(compareGroup(ts, g, rng, draws));
  const bestCmp = best < 0 ? null : allGroups ? search[best] : compareGroup(ts, best, rng, draws);
  const carried = carries(bestCmp);
  let check = null;
  if (carried) check = compareGroup(tally(groups, monthOf, hit, checkMask, nGroups, nMonths, perm), best, rng, draws);
  return { best, bestCmp, search, carried, check, confirmed: carried && confirms(check) };
}

// ------------------------------------------------------------------ placebos

/** Shuffle outcomes among the stocks of each date: perm[r] is the row whose outcome row r now carries. */
export function shuffleWithinDates(rowsByDate, nRows, rng) {
  const perm = new Int32Array(nRows);
  for (let r = 0; r < nRows; r++) perm[r] = r;
  for (const rows of rowsByDate) {
    const vals = rows.map((r) => r);
    for (let k = vals.length - 1; k > 0; k--) {
      const j = Math.floor(rng() * (k + 1));
      const tmp = vals[k];
      vals[k] = vals[j];
      vals[j] = tmp;
    }
    rows.forEach((r, k) => {
      perm[r] = vals[k];
    });
  }
  return perm;
}

/** The shift sizes, in grid steps, for 6 to 30 months. */
export function shiftRange(step = RULE.step) {
  const lo = Math.round((RULE.shiftMinMonths * RULE.sessionsPerMonth) / step);
  const hi = Math.round((RULE.shiftMaxMonths * RULE.sessionsPerMonth) / step);
  return [lo, hi];
}

/**
 * A market-wide condition's groups after a circular shift of its series by `shift` grid
 * dates. table[key][gridPos] is the group read on that date for that key (one key for
 * most conditions; one per sector fund for candidate 27); rowKey[r] and rowGrid[r] place
 * each stock-day.
 */
export function shiftedGroups(table, rowKey, rowGrid, shift) {
  const G = table[0].length;
  const out = new Int8Array(rowKey.length);
  for (let r = 0; r < rowKey.length; r++) {
    const key = rowKey[r];
    out[r] = key < 0 ? -1 : table[key][(((rowGrid[r] - shift) % G) + G) % G];
  }
  return out;
}

// ------------------------------------------------------------------ the score

/** Dummy columns for the carried candidates: one per group except the lowest (group 0, the reference). */
export function scoreColumns(carried) {
  const cols = [];
  for (const { id, nGroups } of carried) for (let g = 1; g < nGroups; g++) cols.push({ id, group: g });
  return cols;
}

/** One stock-day's dummy row. groupOf(id) is the row's group for candidate id (-1 = none: all zeros). */
export function designRow(cols, groupOf) {
  return cols.map(({ id, group }) => (groupOf(id) === group ? 1 : 0));
}

function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c];
    if (Math.abs(d) < 1e-300) throw new Error("singular system in the logistic fit");
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / d;
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/**
 * A plain logistic fit (Newton's method, no penalty; a 1e-9 ridge on the curvature only so
 * the system can always be solved). X: rows of 0/1 dummies; y: 0/1. Returns
 * [intercept, ...coefficients]. Rows are grouped into identical patterns first, which gives
 * the same answer as row by row.
 */
export function fitLogistic(X, y, { maxIter = 100, tol = 1e-10 } = {}) {
  const p = (X[0]?.length ?? 0) + 1;
  const pats = new Map();
  for (let r = 0; r < X.length; r++) {
    const k = X[r].join("");
    const cell = pats.get(k) ?? { x: [1, ...X[r]], n: 0, e: 0 };
    cell.n += 1;
    cell.e += y[r];
    pats.set(k, cell);
  }
  const cells = [...pats.values()];
  let beta = new Array(p).fill(0);
  let iter = 0;
  let converged = false;
  for (; iter < maxIter; iter++) {
    const H = Array.from({ length: p }, () => new Array(p).fill(0));
    const g = new Array(p).fill(0);
    for (const { x, n, e } of cells) {
      const eta = x.reduce((s, xi, k) => s + xi * beta[k], 0);
      const mu = 1 / (1 + Math.exp(-eta));
      const w = n * mu * (1 - mu);
      for (let a = 0; a < p; a++) {
        if (!x[a]) continue;
        g[a] += x[a] * (e - n * mu);
        for (let b = 0; b < p; b++) if (x[b]) H[a][b] += w * x[a] * x[b];
      }
    }
    for (let a = 0; a < p; a++) H[a][a] += 1e-9;
    const step = solve(H, g);
    beta = beta.map((b, k) => b + step[k]);
    if (Math.max(...step.map(Math.abs)) < tol) {
      converged = true;
      iter += 1;
      break;
    }
  }
  return { coef: beta, iterations: iter, converged };
}

export const scoreOf = (coef, row) => row.reduce((s, x, k) => s + x * coef[k + 1], coef[0]);

/**
 * The top share of rows by score. Ties are broken by a seeded random key so exactly
 * floor(n * share) rows are taken. Returns a 0/1 mask.
 */
export function topShareMask(scores, include, share, rng) {
  const idx = [];
  const key = new Float64Array(scores.length);
  for (let r = 0; r < scores.length; r++) {
    key[r] = rng();
    if (include[r]) idx.push(r);
  }
  idx.sort((a, b) => scores[b] - scores[a] || key[a] - key[b]);
  const mask = new Uint8Array(scores.length);
  const take = Math.floor(idx.length * share);
  for (let k = 0; k < take; k++) mask[idx[k]] = 1;
  return mask;
}
