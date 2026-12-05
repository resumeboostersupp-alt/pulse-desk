// The pure parts of the history test registered as research/register.json entry 2026-12-05-options-lean-history:
// ranking by call share within a session, the fifths, the daily gaps, Newey-West standard errors, the cell verdicts
// and the placebo. No network, no files. Every number here is the register entry's; nothing was tuned on results.

export const LEAN_RULE = Object.freeze({
  registerId: "2026-12-05-options-lean-history",
  firstDay: "2024-12-02",
  lastDay: "2026-10-30",
  /** The last session whose close was final when the cached prices were read (2026-12-02, before the close). */
  priceCut: "2026-12-01",
  minContracts: 100,
  minEligible: 100,
  top: 0.8,
  bottom: 0.2,
  horizons: [5, 20],
  bar: 2.3,
  cost: 0.005,
  minSessions: 250,
  minMedianEligible: 500,
  maxMissing: 0.1,
  placeboDraws: 200,
  placeboMaxPass: 0.1,
  seed: 20261205,
  /** The check that decides nothing: lean against the stock's own prior stored sessions. */
  usualWindow: 20,
  usualMin: 10,
});

/** mulberry32, the generator the site's other placebos use. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Percentile of each value within its list: (average rank - 0.5) / n, ranks 1-based, ties sharing their average rank.
 * Returns an array aligned with `values`.
 */
export function midrankPercentiles(values) {
  const n = values.length;
  const order = values.map((v, i) => i).sort((a, b) => values[a] - values[b]);
  const out = new Array(n);
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && values[order[j + 1]] === values[order[i]]) j++;
    const avgRank = (i + 1 + (j + 1)) / 2;
    for (let k = i; k <= j; k++) out[order[k]] = (avgRank - 0.5) / n;
    i = j + 1;
  }
  return out;
}

/**
 * One session's gaps for one horizon. `rows` are the eligible stocks: { share, ret }. Returns null when fewer than
 * minEligible; else the base (mean ret), each fifth's mean ret minus the base, its size and its mean share.
 */
export function sessionGaps(rows, rule = LEAN_RULE) {
  const n = rows.length;
  if (n < rule.minEligible) return null;
  const pct = midrankPercentiles(rows.map((r) => r.share));
  let base = 0;
  for (const r of rows) base += r.ret;
  base /= n;
  const fifth = (pick) => {
    let s = 0;
    let sh = 0;
    let k = 0;
    for (let i = 0; i < n; i++) {
      if (!pick(pct[i])) continue;
      s += rows[i].ret;
      sh += rows[i].share;
      k++;
    }
    return k ? { gap: s / k - base, n: k, share: sh / k } : null;
  };
  return { n, base, calls: fifth((p) => p >= rule.top), puts: fifth((p) => p < rule.bottom) };
}

/** Mean, Newey-West standard error (Bartlett weights out to `lags`) and t of a series. */
export function neweyWest(xs, lags) {
  const T = xs.length;
  if (T < 2) return { n: T, mean: T ? xs[0] : null, se: null, t: null };
  const mean = xs.reduce((a, b) => a + b, 0) / T;
  const e = xs.map((x) => x - mean);
  let v = 0;
  for (let t = 0; t < T; t++) v += e[t] * e[t];
  v /= T;
  for (let j = 1; j <= Math.min(lags, T - 1); j++) {
    let g = 0;
    for (let t = j; t < T; t++) g += e[t] * e[t - j];
    v += 2 * (1 - j / (lags + 1)) * (g / T);
  }
  const variance = Math.max(v, 0) / T;
  const se = variance > 0 ? Math.sqrt(variance) : null;
  return { n: T, mean, se, t: se ? mean / se : null };
}

/** The stated direction's t: positive for calls, negated for puts, so "at least bar" always means "in the stated direction". */
const signed = (arm, t) => (t == null ? null : arm === "calls" ? t : -t);

/**
 * One cell's score from its series of { day, gap } (session order). Halves split at the middle counted session.
 * `cost` is taken off every gap (for the usable check).
 */
export function scoreCell(arm, h, series, rule = LEAN_RULE, cost = 0) {
  const xs = series.map((s) => s.gap - cost);
  const mid = Math.ceil(xs.length / 2);
  const whole = neweyWest(xs, h);
  const first = neweyWest(xs.slice(0, mid), h);
  const second = neweyWest(xs.slice(mid), h);
  const ok = (r) => r.t != null && signed(arm, r.t) >= rule.bar;
  return {
    sessions: xs.length,
    split: series[mid]?.day ?? null,
    whole,
    first,
    second,
    pass: ok(first) && ok(second),
    /** The gap each half would have needed to reach the bar, in the stated direction. */
    needed: [first, second].map((r) => (r.se == null ? null : rule.bar * r.se)),
  };
}

/**
 * Daily gaps for all cells from per-session eligible rows. `sessions` is [{ day, rows: { [h]: [{ share, ret }] } }].
 * Returns { [cellId]: [{ day, gap, n, share, base, beat }] } and per-session eligible counts.
 */
export function cellSeries(sessions, rule = LEAN_RULE) {
  const out = {};
  const eligible = {};
  for (const h of rule.horizons) {
    out[`calls-${h}`] = [];
    out[`puts-${h}`] = [];
    eligible[h] = [];
  }
  for (const s of sessions) {
    for (const h of rule.horizons) {
      const g = sessionGaps(s.rows[h] ?? [], rule);
      if (!g) continue;
      eligible[h].push(g.n);
      for (const arm of ["calls", "puts"]) {
        const f = g[arm];
        if (f) out[`${arm}-${h}`].push({ day: s.day, gap: f.gap, n: f.n, share: f.share, base: g.base });
      }
    }
  }
  return { series: out, eligible };
}

export const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Shuffle the shares among each session's rows (Fisher-Yates), returning new sessions. Prices stay with their stock. */
export function shuffleShares(sessions, draw, horizons = LEAN_RULE.horizons) {
  return sessions.map((s) => {
    const rows = {};
    for (const h of horizons) {
      const src = s.rows[h] ?? [];
      const shares = src.map((r) => r.share);
      for (let i = shares.length - 1; i > 0; i--) {
        const j = Math.floor(draw() * (i + 1));
        [shares[i], shares[j]] = [shares[j], shares[i]];
      }
      rows[h] = src.map((r, i) => ({ share: shares[i], ret: r.ret }));
    }
    return { day: s.day, rows };
  });
}

/** Share of placebo draws that pass each cell's rule. */
export function placebo(sessions, rule = LEAN_RULE, draws = rule.placeboDraws) {
  const draw = rng(rule.seed);
  const passed = {};
  for (const h of rule.horizons) for (const arm of ["calls", "puts"]) passed[`${arm}-${h}`] = 0;
  for (let k = 0; k < draws; k++) {
    const { series } = cellSeries(shuffleShares(sessions, draw, rule.horizons), rule);
    for (const id of Object.keys(passed)) {
      const [arm, h] = id.split("-");
      if (scoreCell(arm, Number(h), series[id], rule).pass) passed[id]++;
    }
  }
  return Object.fromEntries(Object.entries(passed).map(([id, n]) => [id, draws ? n / draws : null]));
}

/**
 * A cell's verdict word, from its score, the placebo share and the test-wide gates. One of PASS, USABLE (a calls cell
 * that also passes after cost), NO EDGE, TOO FEW TO TELL, VOID.
 */
export function cellVerdict({ arm, score, afterCost, placeboShare, tooFew, voided, rule = LEAN_RULE }) {
  if (voided) return "VOID";
  if (placeboShare != null && placeboShare > rule.placeboMaxPass) return "VOID";
  if (tooFew) return "TOO FEW TO TELL";
  if (!score.pass) return "NO EDGE";
  if (arm === "calls") return afterCost?.pass ? "USABLE" : "PASS";
  return "PASS";
}

/** The plain-words lean against the stock's own usual: the check that decides nothing. Null without enough history. */
export function relativeShare(share, prior, rule = LEAN_RULE) {
  const seen = prior.slice(-rule.usualWindow).filter((x) => x != null);
  if (seen.length < rule.usualMin) return null;
  return share - seen.reduce((a, b) => a + b, 0) / seen.length;
}
