// History tests of the signals family (signals-2026-12-08) whose inputs models4 built (research/models4-design.md §5).
// Registered 2026-12-08 in research/register.json by signals2 before this script existed; scored here unchanged:
//   2026-12-08-sig-03-coin-xs-momentum        Coinbase daily candles of the board's coins (data/cache/models4/coinbase-*)
//   2026-12-08-sig-04-crypto-carry-crash      Deribit perpetual funding (models4 + explosive caches), Coinbase closes
//   2026-12-08-sig-09-pre2001-osap-composite  OSAP decile portfolios (data/cache/PredictorAltPorts_Deciles*.parquet)
//   2026-12-08-sig-17-fx-carry                BIS monthly policy rates, FRED H.10 daily FX (cached)
//   2026-12-08-sig-19-cot-hedging-pressure    CFTC disaggregated positions, Yahoo continuous futures
//   2026-12-08-sig-25-country-etf-value-momentum  Yahoo monthly adjusted closes of 20 country funds
// Not scored here: sig-21 (stress-scaled ranges) needs the weekly 80% ranges of 2026-12-02-xasset-swing-within-v2 rebuilt
// from their stored variances, which this round did not do; it stays unscored (p = 1 in the family).
// Writes src/lib/models4-signals-results.ts. OFFLINE once scripts/jobs-backfill-store.mjs fetch has run.
//
//   node --experimental-strip-types scripts/backtest-models4-signals.mjs [sig-03 sig-04 ...]
//
// Choices the entries left open, fixed here before any outcome was computed:
// All
// - Newey-West lag where an entry says only "Newey-West t": floor(4 (n/100)^(2/9)) (as signals2's sig-15).
// - Primary p: the larger two-sided normal p of the two halves' statistics; family BH (q = 0.10) over the 25 primaries,
//   signals2's sig-02/sig-15 primaries read from src/lib/signals-family-results.ts, unscored ones = 1.
// - Placebo counting: a path "reaches |t| > 2 in a half" per half; VOID when more than 7% of the 2 x 200 half-tests do,
//   or more than 1% of paths pass both halves (the entry's own sign and bar).
// - Turnover of a basket: sum |w_new - w_old| / 2 over names; cost = round trip x turnover, charged in the holding month.
// sig-03
// - A candle is the UTC day starting at its timestamp; its close is the close at the next 00:00 UTC. Ranking at each
//   Sunday 00:00 UTC uses the Saturday candle's close (t); the 7-day return runs to the next Saturday candle's close.
//   28-day return close(t)/close(t-28) - 1; 30-day dollar volume = mean of close x volume over the 30 candles to t.
//   "At least 60 days of candles" = 60 candles up to t. Coins: BOARD_COIN_IDS minus stablecoins (features.ts NOT_COINS).
// - Halves by ranking Sunday. Placebo: each Sunday's 28-day returns are taken from a uniformly drawn other Sunday (the
//   coins present at both), seed 20261213 + path.
// sig-04
// - Day d's funding = mean of the hourly interest_8h stamped on UTC day d (dailyFunding). Top decile: d's funding share
//   at or below it among days d-364..d (trailingPercentile, at least 300 days) >= 0.9. Closes: Coinbase BTC/ETH.
// - Hit-rate difference per half, pooled over both coins: (labels on flagged coin-days / flagged coin-days) - (labels on
//   all coin-days / coin-days). Stationary bootstrap over the half's days (both coins of a day kept together), mean
//   block 14 days, 2000 draws, seed 20261214; pass when the 2.5th percentile > 0. z = difference / bootstrap sd.
// - Brier: logistic on ln(30-day realised vol) alone vs with the top-decile flag, cross-fitted: fitted on one half,
//   scored on the other (both ways); per-day mean Brier gain bootstrapped as above; pass when the 2.5th percentile > 0
//   in both directions' scored halves.
// - Placebo: the funding series circularly shifted by a uniform 90-365 days (seed 20261215 + path); a half "reaches
//   |t| > 2" when its z > 2.
// sig-09
// - Members: LS portfolio Newey-West t (lag 12) >= 3 on months <= 2000-12 with >= 120 such months. Decile 10 = port "10".
// - VW market: Ken French Mkt-RF + RF (data/cache/history-us-french-F-F_Research_Data_Factors.zip). EW market: the mean
//   of all ten EW deciles of every predictor that month. Cost 0.5% x 0.7 a month. "2 SE": plain SE of the monthly gap
//   (as backtest-signals.mjs stretch()). Halves 2001-02..2013-06 and 2013-07..2025-12.
// - Placebo: members drawn uniformly (same count) from all predictors with >= 120 pre-2001 LS months, seed 20261216 + path;
//   VW after cost.
// sig-17
// - Spot: data/cache/history-world-github-exchange-rates-daily.csv (FRED H.10 noon rates), the last day of each month.
//   The entry names Yahoo month-ends; Yahoo's pairs start in 2003, so the 1999-2012 half could not be scored from them.
//   The H.10 series is the Federal Reserve's own record of the same spot rates. Excess return in USD of one unit of c
//   over month m+1: S(m+1)/S(m) - 1 (USD per unit) + (r_c - r_US)/1200 with rates at month-end m.
//   Correction logged 2026-12-08 21:50Z: the first run read EUR, GBP, AUD and NZD as USD per unit; the file quotes all nine
//   as units per USD (checked against 2009-04-30 rows). The reading was fixed and the test rerun unchanged; both runs
//   were 'no edge' on the entry's bar (first run: halves t -0.31 / 1.50).
// - Halves by hold month: 1999-02..2012-12 and 2013-01..2025-12.
// sig-19
// - Markets: COMMODITIES with a CFTC code and no 'added' date (24). Hedging pressure = -(prod_merc long - short) / open
//   interest; percentile of the newest among the market's last 156 reports (at least 52). Report Tuesday d; entry at the
//   close of the first trading day on or after d + 6 days (the Monday), exit 20 trading days later.
// - Top third / bottom third by percentile (floor(n/3) each), equal weights; turnover against the previous week's legs.
// - Roll gaps reported: daily moves above 15% in absolute value in the futures series used.
//   Correction logged 2026-12-08 21:53Z: the first run read monthly bars (Yahoo answers range=max in monthly bars), so its
//   '20 trading days' were 20 months; that run (halves t 1.73 / -1.70, no edge) is discarded. The fetch now asks for
//   daily bars by date range and refuses to save anything else; the test was rerun unchanged.
// - Halves by report date: 2006-01..2015-12, 2016-01..2025-12. Placebo: percentiles permuted across markets each week.
// sig-25
// - Month-end adjusted closes (Yahoo 1mo bars, each bar's close is its month's end). Halves by hold month:
//   2001-01..2012-12 and 2013-01..2025-12. "all" = every fund eligible that month (equal weight).
// - Placebo: each month's scores from a uniformly drawn other month (funds present at both).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import { benjaminiHochberg, mulberry32, neweyWestT, pTwoSided } from "../src/lib/harness.ts";
import { countryValueMomentum, COUNTRY_FUNDS, dailyFunding, NOT_COINS, trailingPercentile } from "../src/lib/store/features.ts";
import { BOARD_COIN_IDS } from "../src/lib/market-lists.ts";
import { COMMODITIES } from "../src/lib/outside/commodities.ts";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const M4 = `${CACHE}models4/`;
const OUT = at("../src/lib/models4-signals-results.ts");
const PATHS = 200;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const mean = (xs) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : NaN);
const nwLag = (n) => Math.floor(4 * (n / 100) ** (2 / 9));
const DAY = 86_400_000;

function guard(id) {
  const e = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing`);
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(M4, { recursive: true });
  const f = `${M4}register-hash-${id}.json`;
  if (existsSync(f)) {
    const s = JSON.parse(readFileSync(f, "utf8"));
    if (s.hash !== hash) throw new Error(`register entry ${id} changed since the first run (${s.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id, hash }));
  return hash;
}

const half = (xs, lag) => {
  const nw = neweyWestT(xs, lag ?? nwLag(xs.length));
  return { n: nw.n, mean: r6(nw.mean), t: r4(nw.t), p: r6(pTwoSided(nw.t)) };
};
const placeboTally = (paths) => {
  let halfHits = 0, both = 0;
  for (const [a, b] of paths) {
    if (Math.abs(a ?? 0) > 2) halfHits++;
    if (Math.abs(b ?? 0) > 2) halfHits++;
    if ((a ?? 0) > 2 && (b ?? 0) > 2) both++;
  }
  const shareHalf = paths.length ? halfHits / (2 * paths.length) : null;
  const shareBoth = paths.length ? both / paths.length : null;
  return { paths: paths.length, shareHalfOver2: r4(shareHalf), shareBoth: r4(shareBoth), void: paths.length ? shareHalf > 0.07 || shareBoth > 0.01 : null };
};
const turnover = (prev, next) => {
  const names = new Set([...Object.keys(prev), ...Object.keys(next)]);
  let s = 0;
  for (const n of names) s += Math.abs((next[n] ?? 0) - (prev[n] ?? 0));
  return s / 2;
};
const eqw = (names, w = 1) => Object.fromEntries(names.map((n) => [n, w / names.length]));

// ------------------------------------------------------------------ sig-03

function coinCandles() {
  const out = {};
  for (const id of BOARD_COIN_IDS) {
    const coin = id.replace(/-USD$/, "");
    if (NOT_COINS.has(coin.toLowerCase())) continue;
    const f = `${M4}coinbase-${coin.replace(/[^A-Za-z0-9._-]/g, "_")}.json`;
    if (!existsSync(f)) continue;
    const by = new Map();
    for (const c of JSON.parse(readFileSync(f, "utf8")).candles ?? []) {
      const d = new Date(c[0] * 1000).toISOString().slice(0, 10);
      if (Number(c[4]) > 0) by.set(d, { close: Number(c[4]), dv: Number(c[4]) * Number(c[5]) });
    }
    if (by.size) out[coin] = by;
  }
  return out;
}

function sig03() {
  const id = "2026-12-08-sig-03-coin-xs-momentum";
  const hash = guard(id);
  const coins = coinCandles();
  const names = Object.keys(coins);
  const days = [...new Set(names.flatMap((c) => [...coins[c].keys()]))].sort();
  const dayIx = new Map(days.map((d, i) => [d, i]));
  const firstIx = Object.fromEntries(names.map((c) => [c, dayIx.get([...coins[c].keys()].sort()[0])]));
  const close = (c, d) => coins[c].get(d)?.close ?? null;
  const shift = (d, k) => new Date(Date.parse(`${d}T00:00:00Z`) + k * DAY).toISOString().slice(0, 10);
  // Saturdays (candle day) from 2017-12-30 on.
  const sats = days.filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 6 && d >= "2017-12-30" && shift(d, 7) <= days[days.length - 1]);
  const universe = (d) => {
    const i = dayIx.get(d);
    const el = [];
    for (const c of names) {
      if (close(c, d) == null || close(c, shift(d, -28)) == null) continue;
      if (i - firstIx[c] + 1 < 60) continue;
      let s = 0, n = 0;
      for (let k = 0; k < 30; k++) {
        const v = coins[c].get(shift(d, -k));
        if (v) {
          s += v.dv;
          n++;
        }
      }
      if (n) el.push({ c, dv: s / n });
    }
    return el.sort((a, b) => b.dv - a.dv).slice(0, 20).map((x) => x.c);
  };
  const weeks = [];
  let prevTop = {};
  for (const d of sats) {
    const top20 = universe(d);
    const fwd = top20.filter((c) => close(c, shift(d, 7)) != null);
    if (fwd.length < 5) continue;
    const mom = (dd, c) => close(c, dd) / close(c, shift(dd, -28)) - 1;
    const ranked = [...fwd].sort((a, b) => mom(d, b) - mom(d, a));
    const top5 = ranked.slice(0, 5);
    const r7 = (c) => close(c, shift(d, 7)) / close(c, d) - 1;
    const w = eqw(top5);
    const to = turnover(prevTop, w);
    prevTop = w;
    const gross = mean(top5.map(r7)) - mean(fwd.map(r7));
    weeks.push({ d, n: top20.length, gross, net: gross - 0.003 * to, to, btcTop: top5.includes("BTC"), fwd, momOf: Object.fromEntries(fwd.map((c) => [c, mom(d, c)])), r7: Object.fromEntries(fwd.map((c) => [c, r7(c)])) });
  }
  const H = [["2017-12-30", "2021-12-31"], ["2022-01-01", "2025-11-30"]];
  const inH = (h) => weeks.filter((w) => w.d >= h[0] && w.d <= h[1]);
  const halves = H.map((h) => half(inH(h).map((w) => w.net), 2));
  const tooFew = H.map((h) => inH(h).filter((w) => w.n < 12).length / Math.max(1, inH(h).length) > 0.3);
  const last20 = weeks.slice(Math.floor(weeks.length * 0.8));
  const placebo = [];
  for (let p = 0; p < PATHS; p++) {
    const rnd = mulberry32(20261213 + p);
    const net = weeks.map((w) => {
      const o = weeks[Math.floor(rnd() * weeks.length)];
      const common = w.fwd.filter((c) => o.momOf[c] != null);
      if (common.length < 5) return 0;
      const top5 = [...common].sort((a, b) => o.momOf[b] - o.momOf[a]).slice(0, 5);
      return mean(top5.map((c) => w.r7[c])) - mean(common.map((c) => w.r7[c])) - 0.003 * w.to;
    });
    placebo.push(H.map((h) => neweyWestT(weeks.map((w, i) => (w.d >= h[0] && w.d <= h[1] ? net[i] : NaN)).filter(Number.isFinite), 2).t));
  }
  const pl = placeboTally(placebo);
  const passed = halves.every((h) => h.mean > 0 && h.t >= 2) && mean(last20.map((w) => w.net)) > 0 && !tooFew.some(Boolean);
  return {
    id, hash, coins: names.length, weeks: weeks.length, from: weeks[0]?.d, to: weeks.at(-1)?.d, halves, tooFewToTell: tooFew,
    last20pctMean: r6(mean(last20.map((w) => w.net))), grossMean: r6(mean(weeks.map((w) => w.gross))), meanTurnover: r4(mean(weeks.map((w) => w.to))),
    btcInTop5Share: r4(weeks.filter((w) => w.btcTop).length / weeks.length), placebo: pl,
    ownBar: passed, primaryP: r6(Math.max(...halves.map((h) => h.p ?? 1))),
    knownFlaw: "Coins delisted from Coinbase before the read are missing (the board's current coin list): survivorship flatters every coin return; the spread compares coins on the same list.",
  };
}

// ------------------------------------------------------------------ sig-04

function fundingRows(coin) {
  const rows = [];
  for (const f of [`${M4}deribit-funding-${coin}.json`, `${CACHE}explosive/deribit-funding-${coin}.json`]) {
    if (!existsSync(f)) continue;
    for (const w of Object.values(JSON.parse(readFileSync(f, "utf8")).windows ?? {})) for (const r of w) if (Number.isFinite(r[0]) && Number.isFinite(r[1])) rows.push([r[0], r[1]]);
  }
  const seen = new Set();
  return rows.filter((r) => (seen.has(r[0]) ? false : (seen.add(r[0]), true))).sort((a, b) => a[0] - b[0]);
}

function logit2Fit(X, y) {
  // Two- or three-column logistic (intercept + features), Newton, tiny ridge for stability.
  const k = X[0].length;
  const b = new Array(k).fill(0);
  for (let it = 0; it < 50; it++) {
    const g = new Array(k).fill(0);
    const Hm = Array.from({ length: k }, () => new Array(k).fill(0));
    for (let i = 0; i < X.length; i++) {
      const z = X[i].reduce((s, x, j) => s + x * b[j], 0);
      const p = 1 / (1 + Math.exp(-z));
      for (let a = 0; a < k; a++) {
        g[a] += (y[i] - p) * X[i][a];
        for (let c = 0; c < k; c++) Hm[a][c] += p * (1 - p) * X[i][a] * X[i][c];
      }
    }
    for (let a = 0; a < k; a++) Hm[a][a] += 1e-6;
    // Solve Hm step = g (small k).
    const M = Hm.map((row, i) => [...row, g[i]]);
    for (let c = 0; c < k; c++) {
      let piv = c;
      for (let r = c + 1; r < k; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      [M[c], M[piv]] = [M[piv], M[c]];
      for (let r = 0; r < k; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let j = c; j <= k; j++) M[r][j] -= f * M[c][j];
      }
    }
    let big = 0;
    for (let a = 0; a < k; a++) {
      const s = M[a][k] / M[a][a];
      b[a] += s;
      big = Math.max(big, Math.abs(s));
    }
    if (big < 1e-10) break;
  }
  return (x) => 1 / (1 + Math.exp(-x.reduce((s, v, j) => s + v * b[j], 0)));
}

function dayBootstrap(byDay, stat, seed) {
  // byDay: array of per-day objects; stat: (arrayOfDays) -> number. Stationary bootstrap, mean block 14.
  const rnd = mulberry32(seed);
  const n = byDay.length;
  const draws = [];
  for (let d = 0; d < 2000; d++) {
    const sample = [];
    let i = Math.floor(rnd() * n);
    for (let k = 0; k < n; k++) {
      if (k > 0) i = rnd() < 1 / 14 ? Math.floor(rnd() * n) : (i + 1) % n;
      sample.push(byDay[i]);
    }
    draws.push(stat(sample));
  }
  draws.sort((a, b) => a - b);
  const m = mean(draws);
  const sdv = Math.sqrt(draws.reduce((s, x) => s + (x - m) ** 2, 0) / (draws.length - 1));
  return { lo: draws[50], hi: draws[1949], sd: sdv };
}

function sig04() {
  const id = "2026-12-08-sig-04-crypto-carry-crash";
  const hash = guard(id);
  const coins = coinCandles();
  const H = [["2019-05-01", "2022-06-30"], ["2022-07-01", "2025-11-30"]];
  const build = (shiftDays) => {
    const rows = [];
    for (const coin of ["BTC", "ETH"]) {
      const f = dailyFunding(fundingRows(coin));
      const fv = f.map(([, v]) => v);
      const fd = f.map(([d]) => d);
      const n = fv.length;
      const flagOn = new Map();
      for (let i = 0; i < n; i++) {
        const window = [];
        for (let k = Math.max(0, i - 364); k <= i; k++) window.push(fv[shiftDays ? (k - shiftDays + n) % n : k]);
        const pct = trailingPercentile(window, 365, 300);
        flagOn.set(fd[i], pct == null ? null : pct >= 0.9 ? 1 : 0);
      }
      const c = coins[coin];
      if (!c) continue;
      const cd = [...c.keys()].sort();
      const ci = new Map(cd.map((d, i) => [d, i]));
      for (const d of fd) {
        const i = ci.get(d);
        if (i == null || i < 30 || i + 14 >= cd.length) continue;
        const flag = flagOn.get(d);
        if (flag == null) continue;
        const c0 = c.get(d).close;
        let mn = Infinity;
        for (let k = 1; k <= 14; k++) mn = Math.min(mn, c.get(cd[i + k]).close);
        let s2 = 0;
        for (let k = i - 29; k <= i; k++) s2 += Math.log(c.get(cd[k]).close / c.get(cd[k - 1]).close) ** 2;
        rows.push({ coin, d, flag, y: mn / c0 - 1 <= -0.15 ? 1 : 0, lnVol: Math.log(Math.sqrt((s2 / 30) * 365)) });
      }
    }
    return rows;
  };
  const diffStat = (dayGroups) => {
    let fl = 0, fy = 0, al = 0, ay = 0;
    for (const g of dayGroups) for (const r of g) {
      al++;
      ay += r.y;
      if (r.flag) {
        fl++;
        fy += r.y;
      }
    }
    return fl ? fy / fl - ay / al : 0;
  };
  const byDayGroups = (rows, h) => {
    const m = new Map();
    for (const r of rows) if (r.d >= h[0] && r.d <= h[1]) (m.get(r.d) ?? m.set(r.d, []).get(r.d)).push(r);
    return [...m.entries()].sort().map(([, g]) => g);
  };
  const rows = build(0);
  const halves = H.map((h, k) => {
    const g = byDayGroups(rows, h);
    const flat = g.flat();
    const d = diffStat(g);
    const bs = dayBootstrap(g, diffStat, 20261214 + k);
    const perCoin = Object.fromEntries(["BTC", "ETH"].map((c) => {
      const rs = flat.filter((r) => r.coin === c);
      const f = rs.filter((r) => r.flag);
      return [c, { days: rs.length, topDecileDays: f.length, hitTop: r4(mean(f.map((r) => r.y))), hitAll: r4(mean(rs.map((r) => r.y))) }];
    }));
    return { from: h[0], to: h[1], coinDays: flat.length, diff: r6(d), lo: r6(bs.lo), hi: r6(bs.hi), z: r4(bs.sd > 0 ? d / bs.sd : null), perCoin };
  });
  // Brier, cross-fitted between halves.
  const brier = H.map((h, k) => {
    const other = H[1 - k];
    const train = rows.filter((r) => r.d >= other[0] && r.d <= other[1]);
    const f1 = logit2Fit(train.map((r) => [1, r.lnVol]), train.map((r) => r.y));
    const f2 = logit2Fit(train.map((r) => [1, r.lnVol, r.flag]), train.map((r) => r.y));
    const g = byDayGroups(rows, h).map((grp) => grp.map((r) => ({ v: (f1([1, r.lnVol]) - r.y) ** 2 - (f2([1, r.lnVol, r.flag]) - r.y) ** 2 })));
    const st = (gs) => mean(gs.flat().map((x) => x.v));
    const bs = dayBootstrap(g, st, 20261224 + k);
    return { scoredHalf: h, fittedOn: other, gain: r6(st(g)), lo: r6(bs.lo), hi: r6(bs.hi) };
  });
  const tooFew = halves.map((h) => Object.values(h.perCoin).some((c) => c.topDecileDays < 30));
  const placebo = [];
  for (let p = 0; p < PATHS; p++) {
    const rnd = mulberry32(20261215 + p);
    const sh = 90 + Math.floor(rnd() * 276);
    const pr = build(sh);
    placebo.push(H.map((h, k) => {
      const g = byDayGroups(pr, h);
      const d = diffStat(g);
      // A cheaper bootstrap for the placebo z (200 draws) keeps 200 paths affordable; same block rule.
      const rb = mulberry32(20261300 + p * 2 + k);
      const n = g.length;
      const ds = [];
      for (let b = 0; b < 200; b++) {
        const s = [];
        let i = Math.floor(rb() * n);
        for (let q = 0; q < n; q++) {
          if (q > 0) i = rb() < 1 / 14 ? Math.floor(rb() * n) : (i + 1) % n;
          s.push(g[i]);
        }
        ds.push(diffStat(s));
      }
      const m = mean(ds);
      const sdv = Math.sqrt(ds.reduce((s, x) => s + (x - m) ** 2, 0) / (ds.length - 1));
      return sdv > 0 ? d / sdv : 0;
    }));
    if (p % 50 === 49) log(`  sig-04 placebo ${p + 1}`);
  }
  const pl = placeboTally(placebo);
  const ownBar = halves.every((h) => h.diff > 0 && h.lo > 0) && brier.every((b) => b.gain > 0 && b.lo > 0) && !tooFew.some(Boolean);
  const primaryP = Math.max(...halves.map((h) => pTwoSided(h.z) ?? 1));
  return { id, hash, coinDays: rows.length, halves, brier, tooFewToTell: tooFew, placebo: pl, ownBar, primaryP: r6(primaryP), note: "Risk statement, not a trade: no cost applies." };
}

// ------------------------------------------------------------------ sig-09

function zipText(path) {
  const zip = readFileSync(path);
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const central = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(central + 10);
  const packed = zip.readUInt32LE(central + 20);
  const local = zip.readUInt32LE(central + 42);
  const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const body = zip.subarray(dataAt, dataAt + packed);
  return (method === 8 ? inflateRawSync(body) : body).toString("latin1").split(/\r?\n/);
}

function frenchMarket() {
  const lines = zipText(`${CACHE}history-us-french-F-F_Research_Data_Factors.zip`);
  const head = lines.findIndex((l) => /Mkt-RF/.test(l));
  const cols = lines[head].split(",").map((c) => c.trim());
  const mkt = cols.indexOf("Mkt-RF"), rf = cols.indexOf("RF");
  const out = new Map();
  for (let i = head + 1; i < lines.length; i++) {
    const c = lines[i].split(",").map((x) => x.trim());
    if (!/^\d{6}$/.test(c[0])) break;
    out.set(`${c[0].slice(0, 4)}-${c[0].slice(4)}`, (Number(c[mkt]) + Number(c[rf])) / 100);
  }
  return out;
}

async function osap(name) {
  const { asyncBufferFromFile, parquetReadObjects } = await import("hyparquet");
  const { compressors } = await import("hyparquet-compressors");
  const rows = await parquetReadObjects({ file: await asyncBufferFromFile(`${CACHE}${name}.parquet`), compressors, columns: ["signalname", "port", "date", "ret"] });
  const out = new Map(); // signal -> { ls: Map(month->ret), d10: Map, all: Map(month -> [10]) }
  for (const r of rows) {
    if (r.ret == null) continue;
    const m = new Date(r.date).toISOString().slice(0, 7);
    let e = out.get(r.signalname);
    if (!e) out.set(r.signalname, (e = { ls: new Map(), d10: new Map(), all: new Map() }));
    const v = r.ret / 100;
    if (r.port === "LS") e.ls.set(m, v);
    else {
      const k = Number(r.port);
      if (k === 10) e.d10.set(m, v);
      if (k >= 1 && k <= 10) {
        if (!e.all.has(m)) e.all.set(m, []);
        e.all.get(m).push(v);
      }
    }
  }
  return out;
}

async function sig09() {
  const id = "2026-12-08-sig-09-pre2001-osap-composite";
  const hash = guard(id);
  const vw = await osap("PredictorAltPorts_DecilesVW");
  log(`  OSAP VW: ${vw.size} predictors`);
  const select = (data, tMin) => {
    const eligible = [], members = [];
    for (const [s, e] of data) {
      const pre = [...e.ls.entries()].filter(([m]) => m <= "2000-12").sort().map(([, v]) => v);
      if (pre.length < 120) continue;
      eligible.push(s);
      const t = neweyWestT(pre, 12).t;
      if (t != null && t >= tMin) members.push(s);
    }
    return { eligible: eligible.sort(), members: members.sort() };
  };
  const sel = select(vw, 3);
  const sel2 = select(vw, 2);
  const mkt = frenchMarket();
  const COST = 0.005 * 0.7;
  const H = [["2001-02", "2013-06"], ["2013-07", "2025-12"]];
  const gapSeries = (data, members, market, cost) => {
    const months = [...new Set(members.flatMap((s) => [...data.get(s).d10.keys()]))].filter((m) => m >= "2001-01" && market(m) != null).sort();
    return months.map((m) => {
      const xs = members.map((s) => data.get(s).d10.get(m)).filter((v) => v != null);
      return xs.length ? { m, v: mean(xs) - market(m) - cost } : null;
    }).filter(Boolean);
  };
  const plainT = (xs) => {
    const mu = mean(xs);
    const se = Math.sqrt(xs.reduce((s, x) => s + (x - mu) ** 2, 0) / Math.max(1, xs.length - 1) / Math.max(1, xs.length));
    return { n: xs.length, mean: r6(mu), t: r4(se > 0 ? mu / se : null), p: r6(pTwoSided(se > 0 ? mu / se : null)) };
  };
  const halvesOf = (s) => H.map((h) => plainT(s.filter((x) => x.m >= h[0] && x.m <= h[1]).map((x) => x.v)));
  if (sel.members.length < 10) return { id, hash, verdict: "too few members", members: sel.members };
  const vwNet = halvesOf(gapSeries(vw, sel.members, (m) => mkt.get(m) ?? null, COST));
  const vwGross = halvesOf(gapSeries(vw, sel.members, (m) => mkt.get(m) ?? null, 0));
  const vwT2 = halvesOf(gapSeries(vw, sel2.members, (m) => mkt.get(m) ?? null, COST));
  const last60 = gapSeries(vw, sel.members, (m) => mkt.get(m) ?? null, COST).slice(-60);
  const placebo = [];
  for (let p = 0; p < PATHS; p++) {
    const rnd = mulberry32(20261216 + p);
    const pool = [...sel.eligible];
    const pick = [];
    for (let k = 0; k < sel.members.length; k++) pick.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
    const hs = halvesOf(gapSeries(vw, pick, (m) => mkt.get(m) ?? null, COST));
    placebo.push(hs.map((h) => h.t));
  }
  // Free the VW map before reading EW.
  vw.clear();
  const ew = await osap("PredictorAltPorts_DecilesEW");
  const ewMarket = new Map();
  for (const [, e] of ew) for (const [m, xs] of e.all) {
    const o = ewMarket.get(m) ?? { s: 0, n: 0 };
    for (const x of xs) {
      o.s += x;
      o.n++;
    }
    ewMarket.set(m, o);
  }
  const ewNet = halvesOf(gapSeries(ew, sel.members.filter((s) => ew.has(s)), (m) => (ewMarket.has(m) ? ewMarket.get(m).s / ewMarket.get(m).n : null), COST));
  const pass = (hs) => hs.every((h) => h.mean > 0 && h.t >= 2);
  const verdict = pass(vwNet) ? "usable" : pass(ewNet) || pass(vwGross) ? "real but not usable" : "no edge";
  const pl = placeboTally(placebo);
  return {
    id, hash, eligible: sel.eligible.length, members: sel.members, membersAtT2: sel2.members.length, costPerMonth: COST,
    vwNet, vwGross, ewNet, vwNetT2Members: vwT2, last60: plainT(last60.map((x) => x.v)), placebo: pl,
    ownBar: verdict === "usable", verdictOwn: verdict, primaryP: r6(Math.max(...vwNet.map((h) => h.p ?? 1))),
  };
}

// ------------------------------------------------------------------ sig-17

function sig17() {
  const id = "2026-12-08-sig-17-fx-carry";
  const hash = guard(id);
  const COUNTRY = { EUR: "Euro", JPY: "Japan", GBP: "United Kingdom", CHF: "Switzerland", CAD: "Canada", AUD: "Australia", NZD: "New Zealand", SEK: "Sweden", NOK: "Norway" };
  const BIS = { EUR: "XM", JPY: "JP", GBP: "GB", CHF: "CH", CAD: "CA", AUD: "AU", NZD: "NZ", SEK: "SE", NOK: "NO" };
  const lines = readFileSync(`${CACHE}history-world-github-exchange-rates-daily.csv`, "utf8").trim().split(/\r?\n/).slice(1);
  const spot = {}; // ccy -> month -> USD per unit at the month's last day
  const byCountry = Object.fromEntries(Object.entries(COUNTRY).map(([c, n]) => [n, c]));
  for (const l of lines) {
    const [d, country, v] = l.split(",");
    const c = byCountry[country];
    const x = Number(v);
    if (!c || !(x > 0)) continue;
    (spot[c] ??= new Map()).set(d.slice(0, 7), 1 / x); // the file quotes every currency as units per US dollar
  }
  const bisText = readFileSync(`${M4}bis-cbpol-M.csv`, "utf8").trim().split(/\r?\n/);
  const head = bisText[0].split(",").map((x) => x.replace(/"/g, "").trim());
  const ia = head.indexOf("REF_AREA"), it = head.indexOf("TIME_PERIOD"), iv = head.indexOf("OBS_VALUE");
  const rate = {};
  for (const l of bisText.slice(1)) {
    const c = l.split(",").map((x) => x.replace(/"/g, "").trim());
    const v = Number(c[iv]);
    if (Number.isFinite(v)) (rate[c[ia]] ??= new Map()).set(c[it].slice(0, 7), v);
  }
  const months = [...spot.EUR.keys()].filter((m) => m >= "1999-01").sort();
  const series = [];
  const build = (rankMonthOf) => {
    const out = [];
    let pw = {};
    for (let i = 0; i + 1 < months.length; i++) {
      const m = months[i], next = months[i + 1];
      const rm = rankMonthOf(i);
      const us = rate.US?.get(rm);
      if (us == null) continue;
      const avail = Object.keys(COUNTRY).filter((c) => spot[c]?.get(m) && spot[c]?.get(next) && rate[BIS[c]]?.get(rm) != null && rate[BIS[c]]?.get(m) != null);
      if (avail.length < 6) continue;
      const gap = (c) => rate[BIS[c]].get(rm) - us;
      const sorted = [...avail].sort((a, b) => gap(b) - gap(a));
      const top = sorted.slice(0, 3), bot = sorted.slice(-3);
      const usNow = rate.US.get(m);
      const ex = (c) => spot[c].get(next) / spot[c].get(m) - 1 + (rate[BIS[c]].get(m) - usNow) / 1200;
      const w = { ...eqw(top), ...Object.fromEntries(bot.map((c) => [c, -1 / 3])) };
      const to = turnover(pw, w);
      pw = w;
      out.push({ m: next, v: mean(top.map(ex)) - mean(bot.map(ex)) - 0.001 * to, gross: mean(top.map(ex)) - mean(bot.map(ex)), top, bot });
    }
    return out;
  };
  series.push(...build((i) => months[i]));
  const H = [["1999-02", "2012-12"], ["2013-01", "2025-12"]];
  const halves = H.map((h) => half(series.filter((x) => x.m >= h[0] && x.m <= h[1]).map((x) => x.v)));
  const placebo = [];
  for (let p = 0; p < PATHS; p++) {
    const rnd = mulberry32(20261217 + p);
    const s = build(() => months[Math.floor(rnd() * (months.length - 1))]);
    placebo.push(H.map((h) => neweyWestT(s.filter((x) => x.m >= h[0] && x.m <= h[1]).map((x) => x.v), nwLag(150)).t));
  }
  const worst = [...series].sort((a, b) => a.v - b.v).slice(0, 5).map((x) => ({ month: x.m, net: r6(x.v) }));
  return {
    id, hash, months: series.length, from: series[0]?.m, to: series.at(-1)?.m, halves, grossMean: r6(mean(series.map((x) => x.gross))), crashMonths: worst,
    placebo: placeboTally(placebo), ownBar: halves.every((h) => h.mean > 0 && h.t >= 2), primaryP: r6(Math.max(...halves.map((h) => h.p ?? 1))),
    correction: "The first run inverted EUR, GBP, AUD and NZD (the file quotes all nine per US dollar); fixed and rerun. First run: no edge (halves t -0.31 / 1.50).",
    deviation: "Spot from the Federal Reserve's H.10 daily rates (cached FRED copy) instead of Yahoo month-ends, which start in 2003 and could not cover the 1999-2012 half.",
  };
}

// ------------------------------------------------------------------ sig-19

function yahooDaily(path) {
  const r = JSON.parse(readFileSync(path, "utf8")).chart.result[0];
  const off = r.meta?.gmtoffset ?? 0;
  const cl = r.indicators.adjclose?.[0]?.adjclose ?? r.indicators.quote[0].close;
  const out = [];
  r.timestamp.forEach((t, i) => {
    const c = cl[i];
    if (c > 0) out.push([new Date((t + off) * 1000).toISOString().slice(0, 10), c]);
  });
  return out;
}

function sig19() {
  const id = "2026-12-08-sig-19-cot-hedging-pressure";
  const hash = guard(id);
  const markets = COMMODITIES.filter((x) => x.cftc && !x.added);
  const cot = JSON.parse(readFileSync(`${M4}cftc-disagg.json`, "utf8"));
  const hpBy = {}; // code -> [[date, hp]]
  for (const r of cot) {
    const code = String(r.cftc_contract_market_code ?? "").trim();
    const net = Number(r.prod_merc_positions_long) - Number(r.prod_merc_positions_short);
    const oi = Number(r.open_interest_all);
    if (!code || !(oi > 0) || !Number.isFinite(net)) continue;
    (hpBy[code] ??= []).push([String(r.report_date_as_yyyy_mm_dd).slice(0, 10), -net / oi]);
  }
  for (const k of Object.keys(hpBy)) hpBy[k].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const px = {};
  let rollGaps = 0;
  for (const m of markets) {
    const f = `${M4}yahoo-1d-${m.yahoo.replace(/[^A-Za-z0-9._-]/g, "_")}.json`;
    if (!existsSync(f)) continue;
    const rows = yahooDaily(f);
    for (let i = 1; i < rows.length; i++) if (Math.abs(rows[i][1] / rows[i - 1][1] - 1) > 0.15) rollGaps++;
    px[m.cftc] = rows;
  }
  const entryExit = (rows, d) => {
    const target = new Date(Date.parse(`${d}T00:00:00Z`) + 6 * DAY).toISOString().slice(0, 10);
    let i = rows.findIndex((r) => r[0] >= target);
    if (i < 0 || i + 20 >= rows.length) return null;
    return rows[i + 20][1] / rows[i][1] - 1;
  };
  const dates = [...new Set(Object.values(hpBy).flatMap((x) => x.map(([d]) => d)))].filter((d) => d >= "2006-01-01" && d <= "2025-12-31").sort();
  const pctAt = (code, d) => {
    const s = hpBy[code];
    if (!s) return null;
    const i = s.findIndex((r) => r[0] === d);
    if (i < 0) return null;
    const w = s.slice(Math.max(0, i - 155), i + 1).map((r) => r[1]);
    if (w.length < 52) return null;
    return w.filter((x) => x <= s[i][1]).length / w.length;
  };
  const pcts = dates.map((d) => Object.fromEntries(markets.map((m) => [m.cftc, pctAt(m.cftc, d)]).filter(([c, v]) => v != null && px[c])));
  const retAt = dates.map((d) => Object.fromEntries(Object.keys(px).map((c) => [c, entryExit(px[c], d)])));
  const build = (permute) => {
    const out = [];
    let pw = {};
    dates.forEach((d, k) => {
      let p = pcts[k];
      const codes = Object.keys(p);
      if (codes.length < 9) return;
      if (permute) {
        const vals = codes.map((c) => p[c]);
        for (let i = vals.length - 1; i > 0; i--) {
          const j = Math.floor(permute() * (i + 1));
          [vals[i], vals[j]] = [vals[j], vals[i]];
        }
        p = Object.fromEntries(codes.map((c, i) => [c, vals[i]]));
      }
      const rets = Object.fromEntries(codes.map((c) => [c, retAt[k][c]]).filter(([, r]) => r != null));
      const ok = codes.filter((c) => rets[c] != null);
      if (ok.length < 9) return;
      const sorted = [...ok].sort((a, b) => p[b] - p[a]);
      const n3 = Math.floor(ok.length / 3);
      const top = sorted.slice(0, n3), bot = sorted.slice(-n3);
      const w = { ...eqw(top), ...Object.fromEntries(bot.map((c) => [c, -1 / n3])) };
      const to = turnover(pw, w);
      pw = w;
      out.push({ d, v: mean(top.map((c) => rets[c])) - mean(bot.map((c) => rets[c])) - 0.001 * to, n: ok.length });
    });
    return out;
  };
  const series = build(null);
  const H = [["2006-01-01", "2015-12-31"], ["2016-01-01", "2025-12-31"]];
  const halves = H.map((h) => half(series.filter((x) => x.d >= h[0] && x.d <= h[1]).map((x) => x.v), 4));
  const placebo = [];
  for (let p = 0; p < PATHS; p++) {
    const s = build(mulberry32(20261219 + p));
    placebo.push(H.map((h) => neweyWestT(s.filter((x) => x.d >= h[0] && x.d <= h[1]).map((x) => x.v), 4).t));
  }
  return {
    id, hash, correction: "The first run read monthly bars by mistake (20 months, not 20 trading days); discarded and rerun on daily bars.", markets: Object.keys(px).length, weeks: series.length, from: series[0]?.d, to: series.at(-1)?.d, halves, rollGapsOver15pct: rollGaps,
    placebo: placeboTally(placebo), ownBar: halves.every((h) => h.mean > 0 && h.t >= 2), primaryP: r6(Math.max(...halves.map((h) => h.p ?? 1))),
  };
}

// ------------------------------------------------------------------ sig-25

function sig25() {
  const id = "2026-12-08-sig-25-country-etf-value-momentum";
  const hash = guard(id);
  const by = {};
  for (const s of COUNTRY_FUNDS) {
    const f = `${M4}yahoo-1mo-${s}.json`;
    if (!existsSync(f)) continue;
    const r = JSON.parse(readFileSync(f, "utf8")).chart.result[0];
    const adj = r.indicators.adjclose?.[0]?.adjclose ?? [];
    const m = new Map();
    r.timestamp.forEach((t, i) => {
      if (adj[i] > 0) m.set(new Date((t + 43200) * 1000).toISOString().slice(0, 7), adj[i]);
    });
    by[s] = m;
  }
  const months = [...new Set(Object.values(by).flatMap((m) => [...m.keys()]))].sort().filter((m) => m <= "2025-12");
  const closes = Object.fromEntries(Object.entries(by).map(([s, m]) => [s, months.map((x) => m.get(x) ?? null)]));
  const scoresAt = (t) => countryValueMomentum(closes, t, 5);
  const build = (rankT) => {
    const out = [];
    let pw = {};
    for (let t = 60; t + 1 < months.length; t++) {
      const sc = scoresAt(rankT(t));
      const now = scoresAt(t);
      const funds = Object.keys(now).filter((s) => closes[s][t + 1] != null && sc[s]);
      if (funds.length < 6) continue;
      const top = [...funds].sort((a, b) => sc[b].score - sc[a].score).slice(0, 5);
      const r = (s) => closes[s][t + 1] / closes[s][t] - 1;
      const w = eqw(top);
      const to = turnover(pw, w);
      pw = w;
      out.push({ m: months[t + 1], v: mean(top.map(r)) - mean(funds.map(r)) - 0.002 * to, n: funds.length, momOnly: null });
    }
    return out;
  };
  const series = build((t) => t);
  const H = [["2001-01", "2012-12"], ["2013-01", "2025-12"]];
  const halves = H.map((h) => half(series.filter((x) => x.m >= h[0] && x.m <= h[1]).map((x) => x.v)));
  const placebo = [];
  for (let p = 0; p < PATHS; p++) {
    const rnd = mulberry32(20261225 + p);
    const s = build(() => 60 + Math.floor(rnd() * (months.length - 61)));
    placebo.push(H.map((h) => neweyWestT(s.filter((x) => x.m >= h[0] && x.m <= h[1]).map((x) => x.v), nwLag(150)).t));
  }
  return {
    id, hash, funds: Object.keys(by).length, months: series.length, from: series[0]?.m, to: series.at(-1)?.m, halves,
    placebo: placeboTally(placebo), ownBar: halves.every((h) => h.mean > 0 && h.t >= 2), primaryP: r6(Math.max(...halves.map((h) => h.p ?? 1))),
  };
}

// ------------------------------------------------------------------ ledger words

const pct = (x, d = 2) => (x == null ? "n/a" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(d)}%`);
const tt = (h) => `t ${h?.t == null ? "n/a" : h.t.toFixed(2)}`;
function words(k, r) {
  const v = r.verdict;
  const ledgerVerdict = v === "passed" ? "passed" : v === "void (placebo)" ? "void" : "did not pass";
  const bh = r.bhAdjusted == null ? "" : ` Family check (25 tests, Benjamini-Hochberg q 0.10): adjusted p ${r.bhAdjusted.toFixed(3)}.`;
  const why = v === "void (placebo)" ? `The placebo reached the void line (${(r.placebo.shareHalfOver2 * 100).toFixed(1)}% of shuffled half-tests over |t| 2; the line is 7%).` : v === "passed" ? null : "The bar was not met in both halves.";
  const h = r.halves;
  if (k === "sig-03") return { verdict: r.tooFewToTell?.every(Boolean) ? "too few to tell" : ledgerVerdict, headline: `Large-coin momentum (top 5 of the 20 most traded coins by 28-day return, weekly, after 0.3% on turnover): ${v.toUpperCase()}. Net spread ${pct(h[0].mean)} a week in ${r.from.slice(0, 4)}-2021 (${tt(h[0])}${r.tooFewToTell?.[0] ? ", fewer than 12 coins in most weeks" : ""}) and ${pct(h[1].mean)} in 2022-2025 (${tt(h[1])}).${bh}`, why };
  if (k === "sig-04") return { verdict: ledgerVerdict, headline: `Very high perpetual funding as a crash warning for Bitcoin and Ether (15% fall within 14 days): ${v.toUpperCase()}. Top-tenth funding days minus all days: ${pct(h[0].diff, 1)} in 2019-2022 and ${pct(h[1].diff, 1)} in 2022-2025 (falls were rarer, not commoner, after high funding in the later half).${bh}`, why };
  if (k === "sig-09") return { verdict: ledgerVerdict, headline: `Stock factors chosen on pre-2001 data only (${r.members.length} of ${r.eligible} predictors), best tenth against the market after cost: ${v.toUpperCase()}. Value-weighted gap ${pct(r.vwNet[0].mean)} a month in 2001-2013 (${tt(r.vwNet[0])}) and ${pct(r.vwNet[1].mean)} in 2013-2025 (${tt(r.vwNet[1])}); equal-weighted ${pct(r.ewNet[0].mean)} (${tt(r.ewNet[0])}) and ${pct(r.ewNet[1].mean)} (${tt(r.ewNet[1])}).${bh}`, why: v === "real but not usable" ? "Only the equal-weighted or before-cost version cleared the bar; the value-weighted after-cost one did not." : why };
  if (k === "sig-17") return { verdict: ledgerVerdict, headline: `Currency carry (3 highest-rate of 9 major currencies against the 3 lowest, monthly, after 0.1% on turnover): ${v.toUpperCase()}. Net ${pct(h[0].mean)} a month in 1999-2012 (${tt(h[0])}) and ${pct(h[1].mean)} in 2013-2025 (${tt(h[1])}); worst month ${r.crashMonths[0].month} (${pct(r.crashMonths[0].net, 1)}).${bh}`, why };
  if (k === "sig-19") return { verdict: ledgerVerdict, headline: `Producer hedging pressure in the CFTC report (top third of ${r.markets} commodity futures against the bottom third, 4 weeks, after 0.1% on turnover): ${v.toUpperCase()}. Net ${pct(h[0].mean)} per 4 weeks in 2006-2015 (${tt(h[0])}) and ${pct(h[1].mean)} in 2016-2025 (${tt(h[1])}).${bh}`, why };
  if (k === "sig-25") return { verdict: ledgerVerdict, headline: `Country funds by momentum plus 5-year reversal (top 5 of ${r.funds} against all, monthly, after 0.2% on turnover): ${v.toUpperCase()}. Net ${pct(h[0].mean)} a month in 2001-2012 (${tt(h[0])}) and ${pct(h[1].mean)} in 2013-2025 (${tt(h[1])}).${bh}`, why };
  throw new Error(k);
}

// ------------------------------------------------------------------ main

const RUNS = { "sig-03": sig03, "sig-04": sig04, "sig-09": sig09, "sig-17": sig17, "sig-19": sig19, "sig-25": sig25 };

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const want = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(RUNS);
  const prevFile = `${M4}signals-results.json`;
  const out = existsSync(prevFile) ? JSON.parse(readFileSync(prevFile, "utf8")) : { results: {} };
  for (const k of want) {
    log(`scoring ${k}`);
    try {
      out.results[k] = await RUNS[k]();
    } catch (e) {
      out.results[k] = { error: String(e).slice(0, 300) };
      log(`  ${k} failed: ${e}`);
    }
    writeFileSync(prevFile, JSON.stringify(out, null, 1));
  }
  // Family BH over the 25 primaries.
  const fam = readFileSync(at("../src/lib/signals-family-results.ts"), "utf8");
  const p02 = Number(/sig02Results = \{[\s\S]*?"primaryP": ([0-9.e-]+)/.exec(fam)?.[1] ?? 1);
  const p15 = Number(/sig15Results = \{[\s\S]*?"primaryP": ([0-9.e-]+)/.exec(fam)?.[1] ?? 1);
  const ids = Array.from({ length: 25 }, (_, i) => `sig-${String(i + 1).padStart(2, "0")}`);
  const ps = ids.map((s) => (s === "sig-02" ? p02 : s === "sig-15" ? p15 : out.results[s]?.primaryP ?? null));
  const bh = benjaminiHochberg(ps, 0.1);
  out.familyBh = { q: 0.1, ids, primaries: ps, adjusted: bh.adjusted.map(r6), survives: bh.survives, note: "Unscored primaries count as p = 1 (sig-02 and sig-15 from signals2's results file). sig-12 also counts as p = 1: sig2 scored it VOID in its own results file (a two-sided p of 0 on a wrong-signed net spread), and entering that p here would mark a failed test as surviving; how it enters is the owner's decision (sig4 and sig5 owner question)." };
  for (const [k, r] of Object.entries(out.results)) {
    if (!r || r.error) continue;
    const i = ids.indexOf(k);
    r.bhAdjusted = r6(bh.adjusted[i]);
    r.verdict = r.placebo?.void ? "void (placebo)" : r.ownBar && bh.survives[i] ? "passed" : k === "sig-09" && r.verdictOwn === "real but not usable" ? "real but not usable" : "no edge";
  }
  out.generatedAt = new Date().toISOString();
  writeFileSync(prevFile, JSON.stringify(out, null, 1));
  // Ledger words (src/lib/test-ledger.ts reads these): one plain line per test, the ledger's verdict vocabulary.
  const ledger = {};
  for (const k of ["sig-03", "sig-04", "sig-09", "sig-17", "sig-19", "sig-25"]) {
    const r = out.results[k];
    const ID = { "sig-03": "2026-12-08-sig-03-coin-xs-momentum", "sig-04": "2026-12-08-sig-04-crypto-carry-crash", "sig-09": "2026-12-08-sig-09-pre2001-osap-composite", "sig-17": "2026-12-08-sig-17-fx-carry", "sig-19": "2026-12-08-sig-19-cot-hedging-pressure", "sig-25": "2026-12-08-sig-25-country-etf-value-momentum" }[k];
    if (!r || r.error) {
      ledger[k] = { registerId: ID, status: "not scored", verdict: "not yet run", headline: r?.error ? "The scoring script failed on this machine; not scored." : "Not scored yet.", why: null };
      continue;
    }
    ledger[k] = { registerId: ID, status: "scored", ...words(k, r) };
  }
  out.ledger = ledger;
  writeFileSync(prevFile, JSON.stringify(out, null, 1));
  writeFileSync(OUT, `// Generated by scripts/backtest-models4-signals.mjs (signals family signals-2026-12-08, the entries models4 built inputs for).\n// Descriptive statistics of past returns. Nothing here is a pick or an instruction. Not advice.\nexport const MODELS4_SIGNALS_RESULTS = ${JSON.stringify(out, null, 1)} as const;\n${Object.entries(ledger).map(([k, l]) => `\nexport const m4${k.replace("sig-", "Sig")} = ${JSON.stringify(l, null, 1)} as const;\n`).join("")}`);
  log(Object.entries(out.results).map(([k, r]) => `${k}: ${r.verdict ?? r.error}`).join("; "));
}
