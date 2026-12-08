// Pure pieces of the market-history study (register round 'history-study-2026-12-07'): statistics, event flags,
// calendar rules, placebos and the Benjamini-Hochberg step. No file or network access here, so the test file can
// check each piece on made-up data. Used by scripts/backtest-history-study.mjs.

/** mulberry32: the seeded generator every placebo in the register uses. */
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

/** A uniform integer on [lo, hi] from a generator. */
export const uniformInt = (rand, lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));

/**
 * OLS of y on a constant and x, with a Newey-West (Bartlett) standard error of the slope at `lag`.
 * Returns { b, se, t, n }. With x a 0/1 flag, b is the flagged mean minus the other mean.
 */
export function nwSlope(y, x, lag) {
  const n = y.length;
  if (n !== x.length || n < 3) return { b: NaN, se: NaN, t: NaN, n };
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += x[i];
    my += y[i];
  }
  mx /= n;
  my /= n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx;
    sxx += dx * dx;
    sxy += dx * (y[i] - my);
  }
  if (!(sxx > 0)) return { b: NaN, se: NaN, t: NaN, n };
  const b = sxy / sxx;
  const a = my - b * mx;
  // Score series g_i = (x_i - mx) * e_i; long-run variance with Bartlett weights.
  const g = new Float64Array(n);
  for (let i = 0; i < n; i++) g[i] = (x[i] - mx) * (y[i] - a - b * x[i]);
  let s = 0;
  for (let i = 0; i < n; i++) s += g[i] * g[i];
  const L = Math.min(lag, n - 1);
  for (let l = 1; l <= L; l++) {
    let c = 0;
    for (let i = l; i < n; i++) c += g[i] * g[i - l];
    s += 2 * (1 - l / (L + 1)) * c;
  }
  const se = Math.sqrt(Math.max(s, 0)) / sxx;
  return { b, se, t: se > 0 ? b / se : NaN, n };
}

/** The mean of y and its Newey-West t against zero (for a yearly series with no flag). */
export function nwMean(y, lag) {
  const n = y.length;
  if (n < 3) return { b: NaN, se: NaN, t: NaN, n };
  let m = 0;
  for (const v of y) m += v;
  m /= n;
  let s = 0;
  for (let i = 0; i < n; i++) s += (y[i] - m) ** 2;
  const L = Math.min(lag, n - 1);
  for (let l = 1; l <= L; l++) {
    let c = 0;
    for (let i = l; i < n; i++) c += (y[i] - m) * (y[i - l] - m);
    s += 2 * (1 - l / (L + 1)) * c;
  }
  const se = Math.sqrt(Math.max(s, 0)) / n;
  return { b: m, se, t: se > 0 ? m / se : NaN, n };
}

/** Flagged mean minus the other mean (fast; used inside placebo loops). NaN when either side is empty. */
export function flagGap(y, flag) {
  let s1 = 0;
  let n1 = 0;
  let s0 = 0;
  let n0 = 0;
  for (let i = 0; i < y.length; i++) {
    if (flag[i]) {
      s1 += y[i];
      n1++;
    } else {
      s0 += y[i];
      n0++;
    }
  }
  return n1 && n0 ? s1 / n1 - s0 / n0 : NaN;
}

/** Same as flagGap with the flag read circularly shifted by k: flag position (i + k) mod n goes with y[i]. */
export function flagGapShifted(y, flag, k) {
  const n = y.length;
  let s1 = 0;
  let n1 = 0;
  let s0 = 0;
  let n0 = 0;
  for (let i = 0; i < n; i++) {
    if (flag[(i + k) % n]) {
      s1 += y[i];
      n1++;
    } else {
      s0 += y[i];
      n0++;
    }
  }
  return n1 && n0 ? s1 / n1 - s0 / n0 : NaN;
}

/** OLS slope only (placebo loops). */
export function slope(y, x) {
  const n = y.length;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += x[i];
    my += y[i];
  }
  mx /= n;
  my /= n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx;
    sxx += dx * dx;
    sxy += dx * (y[i] - my);
  }
  return sxx > 0 ? sxy / sxx : NaN;
}

/** p = (1 + draws with |stat_k| >= |stat|) / (draws + 1). */
export function placeboP(stat, draws) {
  let c = 0;
  for (const d of draws) if (Math.abs(d) >= Math.abs(stat)) c++;
  return (1 + c) / (draws.length + 1);
}

/** Benjamini-Hochberg step-up: which of the p-values are discoveries at false-discovery rate q. */
export function benjaminiHochberg(ps, q) {
  const m = ps.length;
  const order = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]);
  let kMax = -1;
  for (let k = 0; k < m; k++) if (order[k][0] <= ((k + 1) / m) * q) kMax = k;
  const keep = new Array(m).fill(false);
  for (let k = 0; k <= kMax; k++) keep[order[k][1]] = true;
  return keep;
}

/** Episodes among flagged positions: a new one starts when the previous flagged position is more than `gap` earlier. */
export function countEpisodes(flagIdx, gap) {
  let n = 0;
  let last = -Infinity;
  for (const i of flagIdx) {
    if (i - last > gap) n++;
    last = i;
  }
  return n;
}

/**
 * Trailing percentile: for each t, the share of the previous up to `window` values below v[t] plus half the share
 * equal; null with fewer than `min` previous values (or v[t] null). O(n * window) with a sorted window.
 */
export function trailingPercentile(v, window, min) {
  const out = new Array(v.length).fill(null);
  const sorted = [];
  const lowerBound = (x) => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const upperBound = (x) => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] <= x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const queue = [];
  for (let t = 0; t < v.length; t++) {
    if (v[t] != null && sorted.length >= min) {
      const below = lowerBound(v[t]);
      const equal = upperBound(v[t]) - below;
      out[t] = (below + equal / 2) / sorted.length;
    }
    if (v[t] != null) {
      sorted.splice(lowerBound(v[t]), 0, v[t]);
      queue.push(v[t]);
      if (queue.length > window) {
        const old = queue.shift();
        sorted.splice(lowerBound(old), 1);
      }
    }
  }
  return out;
}

/**
 * Drawdown events on an index level series: for each level x (e.g. 0.1), the first index t since the last all-time
 * high at which I[t]/H[t] - 1 <= -x. Returns { [x]: Set of t } and the new-high flags (I[t] above every earlier I).
 */
export function drawdownEvents(I, levels) {
  const hit = Object.fromEntries(levels.map((x) => [x, new Set()]));
  const armed = Object.fromEntries(levels.map((x) => [x, true]));
  const newHigh = new Array(I.length).fill(false);
  let H = -Infinity;
  for (let t = 0; t < I.length; t++) {
    if (I[t] > H) {
      if (t > 0) newHigh[t] = true;
      H = I[t];
      for (const x of levels) armed[x] = true;
      continue;
    }
    const dd = I[t] / H - 1;
    for (const x of levels) {
      if (armed[x] && dd <= -x) {
        hit[x].add(t);
        armed[x] = false;
      }
    }
  }
  return { hit, newHigh };
}

// ------------------------------------------------------------------ calendar

const iso = (d) => d.toISOString().slice(0, 10);
const utc = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
/** The n-th (1-based) given weekday (0 Sunday) of a month; n = -1 for the last. */
export function nthWeekday(y, m, weekday, n) {
  if (n > 0) {
    const first = utc(y, m, 1).getUTCDay();
    return utc(y, m, 1 + ((weekday - first + 7) % 7) + 7 * (n - 1));
  }
  const lastDay = new Date(Date.UTC(y, m, 0));
  const back = (lastDay.getUTCDay() - weekday + 7) % 7;
  return utc(y, m, lastDay.getUTCDate() - back);
}

/** Easter Sunday (Anonymous Gregorian algorithm). */
export function easter(y) {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return utc(y, month, day);
}

/** The registered rule list of US market holidays for a year (dates, before any weekend shift). */
export function ruleHolidays(y) {
  const out = [
    utc(y, 1, 1),
    nthWeekday(y, 1, 1, 3), // Martin Luther King Day
    utc(y, 2, 12), // Lincoln's Birthday
    utc(y, 2, 22), // Washington's Birthday (fixed date)
    nthWeekday(y, 2, 1, 3), // Washington's Birthday (3rd Monday)
    new Date(easter(y).getTime() - 2 * 86400000), // Good Friday
    utc(y, 5, 30), // Memorial Day (fixed date)
    nthWeekday(y, 5, 1, -1), // Memorial Day (last Monday)
    utc(y, 6, 19), // Juneteenth
    utc(y, 7, 4),
    nthWeekday(y, 9, 1, 1), // Labor Day
    utc(y, 10, 12), // Columbus Day
    new Date(nthWeekday(y, 11, 1, 1).getTime() + 86400000), // Election Day
    utc(y, 11, 11), // Armistice / Veterans Day
    nthWeekday(y, 11, 4, 4), // Thanksgiving (4th Thursday)
    nthWeekday(y, 11, 4, -1), // Thanksgiving (last Thursday)
    utc(y, 12, 25),
  ];
  return out.map(iso);
}

/**
 * Pre-holiday sessions: index i is flagged when the run of missing Monday-Friday dates between dates[i] and
 * dates[i+1] holds a date within one calendar day of a rule-list holiday. Also returns the weekday closures that
 * were not counted.
 */
export function preHolidayFlags(dates) {
  const flags = new Array(dates.length).fill(false);
  const uncounted = [];
  const near = new Map();
  const nearSet = (y) => {
    if (!near.has(y)) {
      const s = new Set();
      for (const yy of [y - 1, y, y + 1]) for (const h of ruleHolidays(yy)) {
        const t = Date.parse(`${h}T00:00:00Z`);
        for (const dd of [-1, 0, 1]) s.add(iso(new Date(t + dd * 86400000)));
      }
      near.set(y, s);
    }
    return near.get(y);
  };
  for (let i = 0; i + 1 < dates.length; i++) {
    const a = Date.parse(`${dates[i]}T00:00:00Z`);
    const b = Date.parse(`${dates[i + 1]}T00:00:00Z`);
    const missing = [];
    for (let t = a + 86400000; t < b; t += 86400000) {
      const wd = new Date(t).getUTCDay();
      if (wd >= 1 && wd <= 5) missing.push(iso(new Date(t)));
    }
    if (!missing.length) continue;
    const holiday = missing.some((m) => nearSet(Number(m.slice(0, 4))).has(m));
    if (holiday) flags[i] = true;
    else uncounted.push(...missing);
  }
  return { flags, uncounted };
}

/** The third Friday of a month, as YYYY-MM-DD. */
export const thirdFriday = (y, m) => iso(nthWeekday(y, m, 5, 3));

/** Monday (YYYY-MM-DD) of the Monday-Sunday week holding the date. */
export function mondayOf(date) {
  const t = Date.parse(`${date}T00:00:00Z`);
  const wd = new Date(t).getUTCDay();
  return iso(new Date(t - ((wd + 6) % 7) * 86400000));
}
