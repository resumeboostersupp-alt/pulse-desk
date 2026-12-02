// The history test registered as research/register.json entry
// 2026-12-02-entry-all-at-once-or-spread, written to src/lib/entry-spread-results.ts.
//
//   node scripts/backtest-entry-spread.mjs
//
// Question: a sum put into a market all at once, against the same sum put in
// equal parts at the start of each of the first N months (N = 3, 6, 12), both
// valued 24 months after the start. Cash waiting to go in earns nothing.
//
// CHOICES FIXED IN ADVANCE (written before any outcome was read, never tuned):
//  1. Prices: month-end prices with dividends (Yahoo adjusted closes). A daily
//     history already cached under data/cache by another study is reused (the
//     last adjusted close of each calendar month); otherwise Yahoo's monthly
//     chart (interval=1mo, period1=0) is read and cached as
//     data/cache/entry-spread-yahoo-<symbol>.json. The current, unfinished
//     calendar month is never used. Each market's history is its latest unbroken
//     run of calendar months (any gap cuts off what came before it).
//  2. Markets and groups (fixed lists below): the nine portfolio funds and the
//     other funds on the site's board, sorted into US stock funds, foreign stock
//     funds, bond funds, and gold and commodities (gold miners GDX counted with
//     gold); the 200 largest stocks of src/lib/universe-data.ts by market value,
//     as listed; bitcoin and ether. Board funds that hold coins (IBIT, BITO,
//     ETHA) or a currency (UUP) fit no group and are left out.
//  3. Measure per market and start month s (month-end index): all at once
//     a = P[s+24] / P[s]; spread b = mean over k = 0..N-1 of P[s+24] / P[s+k].
//     Outcome: the ratio a/b; the tested figure is its log.
//  4. Pooling: every group is pooled by start month (the mean log ratio of its
//     markets that month), giving one series per group and N. The tested figure
//     is the mean of that series.
//  5. Halves: the group's start months in date order, split in the middle (the
//     first floor(M/2) months, then the rest).
//  6. Standard error: non-overlapping blocks of 24 consecutive start months
//     within a half (a trailing part block joins the last block); the standard
//     error of the mean is the size-weighted batch-means formula. Independent
//     blocks = floor(months / 24). Fewer than 4 in either half: TOO FEW TO TELL.
//  7. Pass rule: PASSES when the mean log ratio is above zero by at least 2
//     standard errors in BOTH halves. Spreading protects is stated only when
//     spreading's 10th-percentile 24-month outcome is higher than all at once's
//     in both halves (and the cell is not too few or void).
//  8. Share ahead, average and median ratio, 10th percentiles and worst cases
//     are taken over every market-start in the half (percentile: linear
//     interpolation between order statistics, type 7).
//  9. Placebo: per group, each market's monthly log returns with its own mean
//     removed are shuffled (500 shuffles, one permutation per market per
//     shuffle, seeded); the group's whole-sample mean log ratio in the true
//     order (drift removed) must sit inside the shuffles' 2.5th to 97.5th
//     percentile, else that group and N is VOID. The same shuffles of the raw
//     returns (drift kept) are reported beside it.
// 10. Seed 20261202 (mulberry32 from src/lib/cheap-screen.ts). Groups are run
//     in the listed order. A 403, a 429 or a web page from any host stops the run
//     at once and the whole result is written as VOID.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mulberry32 } from "../src/lib/cheap-screen.ts";

export const REGISTER_ID = "2026-12-02-entry-all-at-once-or-spread";
export const SEED = 20261202;
export const HORIZON = 24;
export const SPREADS = [3, 6, 12];
export const BLOCK = 24;
export const MIN_BLOCKS = 4;
export const SE_BAR = 2;
export const PLACEBO_DRAWS = 500;
export const TOP_STOCKS = 200;
/** A log ratio this close to zero is a tie (floating-point noise), not a lead. */
export const TIE = 1e-12;

const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const HOST = "query1.finance.yahoo.com";
const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
const PREFIX = "entry-spread-yahoo-";
const AT_ONCE = 2;
const PAUSE_MS = 300;

export const FUND_GROUPS = [
  { id: "us-stock-funds", label: "US stock funds", symbols: ["SPY", "IWM", "VNQ", "QQQ", "DIA", "VTI", "XLF", "XLE", "XLK", "XLV", "XLY", "XLP", "XLU", "XLB", "XLC", "XLI", "XLRE", "SMH", "SOXX", "IGV", "XBI", "XOP", "KRE", "ARKK", "SCHD", "VIG", "TAN", "OIH", "JETS", "XRT", "XHB", "ITB", "XME"] },
  { id: "foreign-stock-funds", label: "Foreign stock funds", symbols: ["EFA", "EEM", "VEA", "VWO", "IEMG", "EWJ", "EWZ", "FXI", "KWEB"] },
  { id: "bond-funds", label: "Bond funds", symbols: ["TLT", "IEF", "SHY", "TIP", "LQD", "HYG", "EMB"] },
  { id: "gold-commodities", label: "Gold and commodities", symbols: ["GLD", "DBC", "SLV", "PPLT", "CPER", "USO", "UNG", "DBA", "WEAT", "CORN", "GDX"] },
];
export const COINS = ["BTC-USD", "ETH-USD"];
export const LEFT_OUT = ["IBIT", "BITO", "ETHA", "UUP"];

export const CHOICES = [
  "Month-end prices with dividends (Yahoo adjusted closes); a daily history another study already cached is reused, else Yahoo's monthly chart is read once and cached.",
  "The current, unfinished month is never used; each market's history is its latest unbroken run of months.",
  "Groups: US stock funds, foreign stock funds, bond funds, gold and commodities (gold miners counted with gold), the 200 largest stocks of the site's list as listed, and bitcoin and ether. Coin and currency funds on the board (IBIT, BITO, ETHA, UUP) fit no group and are left out.",
  "All at once: everything at the first month-end. Spread: equal parts at the first N month-ends. Both valued 24 months after the start. Waiting cash earns nothing.",
  "Every group is pooled by start month; the tested figure is the mean of the monthly mean log ratio.",
  "Halves: the group's start months split in the middle by date.",
  "Standard errors from non-overlapping blocks of 24 start months (a part block joins the last); fewer than 4 blocks in a half is too few to tell.",
  "Passes when the mean log ratio is above zero by at least 2 standard errors in both halves. Spreading protects only when its 10th percentile is higher in both halves.",
  "Shares, averages, medians, 10th percentiles and worst cases are over every market-start; percentiles interpolate between ranks.",
  "Placebo: 500 shuffles of each market's monthly returns with its own drift removed; the true-order figure must sit in the shuffles' middle 95% or that group and spread is void. Shuffles with drift kept are reported too.",
  "Seed 20261202, fixed before any outcome was read.",
];

// ---------- pure helpers ----------

/** "YYYY-MM" to a month count, and back. */
export const monthIndex = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
export const monthOf = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;

/** Daily or monthly [day, price] rows (oldest first) to the last good price of each calendar month before `beforeMonth`. */
export function monthEnds(rows, beforeMonth) {
  const out = new Map();
  for (const [day, p] of rows) {
    if (p == null || !Number.isFinite(p) || !(p > 0)) continue;
    const m = day.slice(0, 7);
    if (m >= beforeMonth) continue;
    out.set(m, p);
  }
  return [...out].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
}

/** The latest unbroken run of calendar months: { start: "YYYY-MM", prices }. */
export function latestRun(monthRows) {
  if (!monthRows.length) return { start: null, prices: [] };
  let from = monthRows.length - 1;
  while (from > 0 && monthIndex(monthRows[from][0]) - monthIndex(monthRows[from - 1][0]) === 1) from -= 1;
  return { start: monthRows[from][0], prices: monthRows.slice(from).map((r) => r[1]) };
}

/** Yahoo chart JSON to [day, adjusted close] rows. */
export function chartRows(json) {
  const r = json?.chart?.result?.[0];
  const stamps = r?.timestamp ?? [];
  const adj = r?.indicators?.adjclose?.[0]?.adjclose ?? [];
  return stamps.map((t, k) => [new Date(t * 1000).toISOString().slice(0, 10), adj[k]]);
}

/**
 * Every start s with a full 24-month outcome: a = P[s+H]/P[s], b = mean over k < N of P[s+H]/P[s+k].
 * Prefix sums of 1/P keep it linear in the length.
 */
export function outcomes(prices, n, horizon = HORIZON) {
  if (n > horizon) throw new Error("spread longer than the horizon");
  const T = prices.length;
  const inv = new Float64Array(T + 1);
  for (let i = 0; i < T; i++) inv[i + 1] = inv[i] + 1 / prices[i];
  const out = [];
  for (let s = 0; s + horizon < T; s++) {
    const end = prices[s + horizon];
    const a = end / prices[s];
    const b = (end * (inv[s + n] - inv[s])) / n;
    out.push({ s, a, b });
  }
  return out;
}

/** Linear-interpolation percentile (type 7) of an ascending list. */
export function percentile(sorted, q) {
  if (!sorted.length) return null;
  const h = (sorted.length - 1) * q;
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  return sorted[lo] + (h - lo) * (sorted[hi] - sorted[lo]);
}

/** The first month of the later half: the middle of the sorted distinct start months. */
export function halfCut(months) {
  const sorted = [...new Set(months)].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
}

/**
 * Mean and block standard error of a series in time order. Blocks of `block` consecutive values; a trailing part
 * block joins the last full one. se^2 = B/(B-1) * sum_b (n_b/n)^2 (mean_b - mean)^2, which is sd(block means)^2 / B
 * when the blocks are equal. Fewer than two blocks: no standard error.
 */
export function blockStats(values, block = BLOCK) {
  const n = values.length;
  const mean = n ? values.reduce((s, x) => s + x, 0) / n : null;
  const blocks = Math.floor(n / block);
  if (blocks < 2) return { mean, se: null, blocks };
  let acc = 0;
  for (let b = 0; b < blocks; b++) {
    const from = b * block;
    const to = b === blocks - 1 ? n : from + block;
    let sum = 0;
    for (let i = from; i < to; i++) sum += values[i];
    const size = to - from;
    acc += (size / n) ** 2 * (sum / size - mean) ** 2;
  }
  return { mean, se: Math.sqrt((blocks / (blocks - 1)) * acc), blocks };
}

/** The register's pass rule for one group and N, from its two halves. */
export function verdictOf(first, second, { placeboInside = true } = {}) {
  if (!placeboInside) return "VOID";
  if (first.blocks < MIN_BLOCKS || second.blocks < MIN_BLOCKS) return "TOO FEW TO TELL";
  const clears = (h) => h.meanLog != null && h.se != null && h.se > 0 && h.meanLog > 0 && h.meanLog >= SE_BAR * h.se;
  return clears(first) && clears(second) ? "PASSES" : "DOES NOT PASS";
}

/** Spreading protects only when its 10th percentile is higher in both halves (null when the cell decides nothing). */
export function protects(first, second, verdict) {
  if (verdict === "VOID" || verdict === "TOO FEW TO TELL") return null;
  if (first.p10All == null || second.p10All == null) return null;
  return first.p10Spread > first.p10All && second.p10Spread > second.p10All;
}

/** Pool market outcomes by start month. Members: { offset (global month index of prices[0]), prices }. */
export function pool(members, n) {
  const byMonth = new Map();
  const starts = [];
  for (const m of members) {
    for (const o of outcomes(m.prices, n)) {
      const month = m.offset + o.s;
      const lr = Math.log(o.a / o.b);
      const cell = byMonth.get(month) ?? { sum: 0, count: 0 };
      cell.sum += lr;
      cell.count += 1;
      byMonth.set(month, cell);
      starts.push({ month, a: o.a, b: o.b, lr });
    }
  }
  const months = [...byMonth.keys()].sort((x, y) => x - y);
  return { months, series: months.map((k) => byMonth.get(k).sum / byMonth.get(k).count), starts };
}

/** The numbers for one half (or the whole) of a pooled group. */
export function halfNumbers(pooled, keep) {
  const idx = pooled.months.map((m, i) => [m, i]).filter(([m]) => keep(m));
  const values = idx.map(([, i]) => pooled.series[i]);
  const { mean, se, blocks } = blockStats(values);
  const starts = pooled.starts.filter((s) => keep(s.month));
  const ratios = starts.map((s) => s.a / s.b).sort((x, y) => x - y);
  const all = starts.map((s) => s.a).sort((x, y) => x - y);
  const spread = starts.map((s) => s.b).sort((x, y) => x - y);
  return {
    from: idx.length ? monthOf(idx[0][0]) : null,
    to: idx.length ? monthOf(idx[idx.length - 1][0]) : null,
    starts: starts.length,
    months: values.length,
    blocks,
    meanLog: mean,
    se,
    z: mean != null && se != null && se > 0 ? mean / se : null,
    avgRatio: ratios.length ? ratios.reduce((s, x) => s + x, 0) / ratios.length : null,
    medianRatio: percentile(ratios, 0.5),
    // Ahead means strictly ahead: a start whose prices did not move over the spread months is an exact tie, and the
    // rounding left in a and b must not count it either way (review fix, not a tuning choice).
    shareAhead: starts.length ? starts.filter((s) => s.lr > TIE).length / starts.length : null,
    p10All: percentile(all, 0.1),
    p10Spread: percentile(spread, 0.1),
    worstAll: all.length ? all[0] : null,
    worstSpread: spread.length ? spread[0] : null,
  };
}

/** Monthly log returns of a price list. */
export const logReturns = (prices) => prices.slice(1).map((p, i) => Math.log(p / prices[i]));

/** Prices rebuilt from log returns, starting at 1. */
export function pricesFrom(returns) {
  const out = new Array(returns.length + 1);
  out[0] = 1;
  for (let i = 0; i < returns.length; i++) out[i + 1] = out[i] * Math.exp(returns[i]);
  return out;
}

/** Fisher-Yates shuffle of 0..n-1 with a seeded generator. */
export function permutation(n, rng) {
  const p = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
}

/** Whole-sample pooled mean log ratio of a group for N. */
export function groupMean(members, n, horizon = HORIZON) {
  if (!members.length) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const m of members) {
    lo = Math.min(lo, m.offset);
    hi = Math.max(hi, m.offset + m.prices.length);
  }
  const sum = new Float64Array(hi - lo);
  const count = new Uint32Array(hi - lo);
  for (const m of members) {
    const P = m.prices;
    const T = P.length;
    let inv = 0;
    for (let k = 0; k < n && k < T; k++) inv += 1 / P[k];
    for (let s = 0; s + horizon < T; s++) {
      if (s > 0) inv += 1 / P[s + n - 1] - 1 / P[s - 1];
      const end = P[s + horizon];
      const at = m.offset + s - lo;
      sum[at] += Math.log(end / P[s] / ((end * inv) / n));
      count[at] += 1;
    }
  }
  let total = 0;
  let months = 0;
  for (let i = 0; i < sum.length; i++) {
    if (count[i]) {
      total += sum[i] / count[i];
      months += 1;
    }
  }
  return months ? total / months : null;
}

/**
 * The placebo for one group, every N at once. True order with drift removed must sit inside the middle 95% of the
 * drift-removed shuffles. The same permutations applied to the raw returns (drift kept) are reported beside it.
 */
export function placebo(members, spreads, rng, draws = PLACEBO_DRAWS) {
  const prepared = members.map((m) => {
    const r = logReturns(m.prices);
    const mu = r.length ? r.reduce((s, x) => s + x, 0) / r.length : 0;
    return { offset: m.offset, raw: r, flat: r.map((x) => x - mu) };
  });
  const realFlat = Object.fromEntries(spreads.map((n) => [n, groupMean(prepared.map((p) => ({ offset: p.offset, prices: pricesFrom(p.flat) })), n)]));
  const realRaw = Object.fromEntries(spreads.map((n) => [n, groupMean(members, n)]));
  const flatDraws = Object.fromEntries(spreads.map((n) => [n, []]));
  const rawDraws = Object.fromEntries(spreads.map((n) => [n, []]));
  for (let d = 0; d < draws; d++) {
    const flat = [];
    const raw = [];
    for (const p of prepared) {
      const perm = permutation(p.raw.length, rng);
      flat.push({ offset: p.offset, prices: pricesFrom(perm.map((i) => p.flat[i])) });
      raw.push({ offset: p.offset, prices: pricesFrom(perm.map((i) => p.raw[i])) });
    }
    for (const n of spreads) {
      flatDraws[n].push(groupMean(flat, n));
      rawDraws[n].push(groupMean(raw, n));
    }
  }
  const band = (real, list) => {
    const sorted = list.filter((x) => x != null).sort((x, y) => x - y);
    const lo = percentile(sorted, 0.025);
    const hi = percentile(sorted, 0.975);
    return { real, lo, hi, inside: real != null && lo != null && real >= lo && real <= hi };
  };
  return Object.fromEntries(spreads.map((n) => [n, { draws, ...band(realFlat[n], flatDraws[n]), driftKept: band(realRaw[n], rawDraws[n]) }]));
}

export const pct = (x, d = 1) => (x == null ? "n/a" : `${(100 * x).toFixed(d)}%`);
const gap = (r) => (r == null ? "n/a" : `${r >= 1 ? "+" : ""}${(100 * (r - 1)).toFixed(1)}%`);
const list = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** Lower-case a group label inside a sentence, but keep "US". */
export const inSentence = (s) => (/^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

/** The plain finding for one group, from the whole-sample numbers and each spread length's verdict. */
export function finding(group, cells) {
  const mine = cells.filter((c) => c.group === group.id);
  if (!mine.length || mine.every((c) => c.whole.starts === 0)) return `${group.label}: no usable history.`;
  const shares = mine.map((c) => `${pct(c.whole.shareAhead, 0)} of starts against spreading over ${c.n} months`).join(", ");
  const ns = (v) => mine.filter((c) => c.verdict === v).map((c) => `${c.n}`);
  const said = [];
  if (ns("PASSES").length) said.push(`the lead cleared the bar in both halves of history for ${list(ns("PASSES"))} months`);
  if (ns("DOES NOT PASS").length) said.push(`it did not clear the bar in both halves for ${list(ns("DOES NOT PASS"))} months`);
  if (ns("TOO FEW TO TELL").length) said.push(`there was too little history to tell for ${list(ns("TOO FEW TO TELL"))} months`);
  if (ns("VOID").length) said.push(`the check on the method failed for ${list(ns("VOID"))} months, so those decide nothing`);
  const decided = mine.filter((c) => c.spreadingProtects != null);
  const safer = decided.filter((c) => c.spreadingProtects).map((c) => `${c.n}`);
  if (decided.length) said.push(safer.length ? `spreading over ${list(safer)} months made the bad cases less bad in both halves` : "spreading did not make the bad cases less bad in both halves");
  return `${group.label}: all at once ended ahead in ${shares}; ${said.join("; ")}.`;
}

/** The plain one-sentence headline, from the verdicts and numbers only. */
export function headline(result) {
  if (result.void) return `No result: ${result.void}`;
  const live = result.cells.filter((c) => c.verdict !== "VOID" && c.whole.shareAhead != null);
  if (!live.length) return "No result: every group and spread length was void.";
  const shares = live.map((c) => c.whole.shareAhead);
  const label = (id) => inSentence(result.groups.find((g) => g.id === id)?.label ?? id);
  // A group named with the spread lengths that hold when not all of its decided ones do.
  const named = (pred, pool) =>
    result.groups
      .map((g) => {
        const mine = result.cells.filter((c) => c.group === g.id && pool(c));
        const hit = mine.filter(pred).map((c) => `${c.n}`);
        if (!hit.length) return null;
        return hit.length === mine.length ? label(g.id) : `${label(g.id)} (${list(hit)} months only)`;
      })
      .filter(Boolean);
  const passed = named((c) => c.verdict === "PASSES", (c) => c.verdict === "PASSES" || c.verdict === "DOES NOT PASS");
  const safer = named((c) => c.spreadingProtects === true, (c) => c.spreadingProtects != null);
  const undecided = result.groups.filter((g) => result.cells.filter((c) => c.group === g.id).every((c) => c.verdict === "VOID" || c.verdict === "TOO FEW TO TELL")).map((g) => label(g.id));
  const parts = [
    `Over 24 months, going in all at once ended ahead of spreading over 3, 6 or 12 months in ${pct(Math.min(...shares), 0)} to ${pct(Math.max(...shares), 0)} of past starts, depending on the asset and the spread`,
    passed.length ? `the lead cleared the bar in both halves of history only for ${list(passed)}` : "the lead cleared the bar in both halves of history for no group",
    safer.length ? `spreading made the bad cases less bad for ${list(safer)}` : "spreading did not make the bad cases less bad in both halves for any group",
  ];
  if (undecided.length) parts.push(`${list(undecided)} gave no answer (too little history, or the method check failed)`);
  return `${parts.join("; ")}.`;
}

/** A refusal is a 403, a 429, or a web page where data was asked for. */
export function isRefusal(status, contentType) {
  return status === 403 || status === 429 || /text\/html/i.test(contentType ?? "");
}

// ---------- data ----------

const safe = (s) => s.replace(/[^A-Za-z0-9.-]/g, "_");

/** A daily history another study already cached, if one covers the market's start and the last finished month. */
function fromOtherCaches(symbol, lastMonth) {
  const tries = [];
  for (const p of ["xasset-yahoo-", "levels-yahoo-"]) {
    const f = `${CACHE}${p}${safe(symbol)}.json`;
    if (!existsSync(f)) continue;
    try {
      const json = JSON.parse(readFileSync(f, "utf8"));
      const r = json?.chart?.result?.[0];
      if (r?.meta?.dataGranularity !== "1d" || !r?.indicators?.adjclose) continue;
      const first = r.timestamp?.[0];
      // Full history only: the first bar within a month of the first trade (or of 1970, where the feed starts).
      const floor = Math.max(r.meta.firstTradeDate ?? Infinity, 0);
      if (!Number.isFinite(floor) || first == null || first - floor > 31 * 86400) continue;
      tries.push({ source: `${p}${safe(symbol)}.json`, rows: chartRows(json) });
    } catch {
      /* unreadable: ignore */
    }
  }
  for (const p of ["below-line-swing-yahoo-", "deep-break-yahoo-", "trend-age-yahoo-", "flip-chance-yahoo-"]) {
    const f = `${CACHE}${p}${safe(symbol)}.json`;
    if (!existsSync(f)) continue;
    try {
      const rows = JSON.parse(readFileSync(f, "utf8"));
      if (Array.isArray(rows) && rows.length && Array.isArray(rows[0])) tries.push({ source: `${p}${safe(symbol)}.json`, rows: rows.map((r) => [r[0], r[1]]) });
    } catch {
      /* unreadable: ignore */
    }
  }
  const ok = tries.filter((t) => t.rows.some(([d]) => d.slice(0, 7) === lastMonth));
  ok.sort((x, y) => (x.rows[0][0] < y.rows[0][0] ? -1 : x.rows[0][0] > y.rows[0][0] ? 1 : 0));
  return ok[0] ?? null;
}

async function fetchMonthly(symbol) {
  const cached = `${CACHE}${PREFIX}${safe(symbol)}.json`;
  if (existsSync(cached)) return { json: JSON.parse(readFileSync(cached, "utf8")), cached: true };
  const url = `https://${HOST}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1mo&period1=0&period2=${Math.floor(Date.now() / 1000)}`;
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
  if (isRefusal(res.status, res.headers.get("content-type"))) {
    await res.body?.cancel().catch(() => undefined);
    return { refused: `${HOST} answered ${res.status}${/text\/html/i.test(res.headers.get("content-type") ?? "") ? " with a web page (possible bot challenge)" : ""} for ${symbol}` };
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    if (res.status === 404) writeFileSync(cached, JSON.stringify({ chart: { result: null, error: { code: "Not Found" } } }));
    return { failed: `status ${res.status}` };
  }
  const json = await res.json();
  writeFileSync(cached, JSON.stringify(json));
  return { json };
}

function writeResults(result) {
  const header = `// Generated by scripts/backtest-entry-spread.mjs. Do not edit by hand.
// The history test registered as research/register.json entry ${REGISTER_ID}.

export type EntrySpreadVerdict = "PASSES" | "DOES NOT PASS" | "TOO FEW TO TELL" | "VOID";
export type EntrySpreadGroupId = "us-stock-funds" | "foreign-stock-funds" | "bond-funds" | "gold-commodities" | "single-stocks" | "coins";

/** One half (or the whole) of a group's starts. Ratios are all at once over spread; outcomes are value multiples after 24 months. */
export type EntrySpreadHalf = {
  from: string | null;
  to: string | null;
  /** Market-starts. */
  starts: number;
  /** Distinct start months. */
  months: number;
  /** Independent 24-month blocks. */
  blocks: number;
  /** Mean over start months of the month's mean log ratio: the tested figure. */
  meanLog: number | null;
  se: number | null;
  z: number | null;
  avgRatio: number | null;
  medianRatio: number | null;
  shareAhead: number | null;
  p10All: number | null;
  p10Spread: number | null;
  worstAll: number | null;
  worstSpread: number | null;
};

export type EntrySpreadBand = { real: number | null; lo: number | null; hi: number | null; inside: boolean };

export type EntrySpreadCell = {
  group: EntrySpreadGroupId;
  label: string;
  n: number;
  verdict: EntrySpreadVerdict;
  spreadingProtects: boolean | null;
  first: EntrySpreadHalf;
  second: EntrySpreadHalf;
  whole: EntrySpreadHalf;
  placebo: (EntrySpreadBand & { draws: number; driftKept: EntrySpreadBand }) | null;
};

export type EntrySpreadGroup = {
  id: EntrySpreadGroupId;
  label: string;
  listed: number;
  used: string[];
  noHistory: string[];
  from: string | null;
  to: string | null;
  finding: string;
};

export type EntrySpreadResults = {
  registerId: string;
  generatedAt: string;
  void: string | null;
  source: string;
  horizonMonths: number;
  spreads: number[];
  seed: number;
  placeboDraws: number;
  lastMonth: string;
  /** Markets whose history came from Yahoo's monthly chart (read once by this study, then cached). */
  fetched: number;
  /** Markets whose history came from a daily history another study had cached. */
  fromOtherCaches: number;
  leftOut: string[];
  choices: string[];
  groups: EntrySpreadGroup[];
  cells: EntrySpreadCell[];
  headline: string;
};

export const entrySpreadResults: EntrySpreadResults = `;
  const target = fileURLToPath(new URL("../src/lib/entry-spread-results.ts", import.meta.url));
  writeFileSync(target, `${header}${JSON.stringify(result, null, 1)};\n`);
  return target;
}

async function main() {
  const { universe } = await import(new URL("../src/lib/universe-data.ts", import.meta.url).href);
  const { PORTFOLIO_ASSETS } = await import(new URL("../src/lib/portfolio.ts", import.meta.url).href);
  mkdirSync(CACHE, { recursive: true });
  // Every portfolio fund must be in a group.
  const funds = new Set(FUND_GROUPS.flatMap((g) => g.symbols));
  for (const [s] of PORTFOLIO_ASSETS) if (!funds.has(s)) throw new Error(`portfolio fund ${s} has no group`);

  const now = new Date();
  const thisMonth = now.toISOString().slice(0, 7);
  const lastMonth = monthOf(monthIndex(thisMonth) - 1);
  const stocks = [...universe.markets].sort((a, b) => b.cap - a.cap).slice(0, TOP_STOCKS).map((m) => m.s);
  const groups = [
    ...FUND_GROUPS,
    { id: "single-stocks", label: "Single stocks", symbols: stocks },
    { id: "coins", label: "Coins", symbols: COINS },
  ];

  const series = new Map();
  const missing = new Map();
  let refused = null;
  let fetched = 0;
  let reused = 0;
  const need = [];
  for (const s of [...new Set(groups.flatMap((g) => g.symbols))]) {
    const other = fromOtherCaches(s, lastMonth);
    if (other) {
      series.set(s, latestRun(monthEnds(other.rows, thisMonth)));
      reused += 1;
    } else need.push(s);
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < need.length && !refused; i += AT_ONCE) {
    const batch = need.slice(i, i + AT_ONCE);
    const answers = await Promise.all(batch.map(async (s) => {
      try {
        return [s, await fetchMonthly(s)];
      } catch (error) {
        return [s, { failed: String(error?.message ?? error) }];
      }
    }));
    for (const [s, a] of answers) {
      if (a.refused) {
        refused = a.refused;
        break;
      }
      if (!a.json) {
        missing.set(s, a.failed ?? "no data");
        continue;
      }
      const r = a.json?.chart?.result?.[0];
      if (!r || r.meta?.dataGranularity !== "1mo") {
        missing.set(s, r ? `granularity ${r.meta?.dataGranularity}` : "not carried");
        continue;
      }
      // Counted whether read now or from this study's own cache of an earlier read.
      fetched += 1;
      series.set(s, latestRun(monthEnds(chartRows(a.json), thisMonth)));
    }
    process.stdout.write(`\r${Math.min(i + AT_ONCE, need.length)} of ${need.length} read`);
    if (answers.some(([, a]) => !a.cached)) await sleep(PAUSE_MS);
  }
  process.stdout.write("\n");

  const shell = {
    registerId: REGISTER_ID,
    generatedAt: now.toISOString(),
    void: null,
    source: `${HOST} v8 chart: month-end adjusted closes (dividends folded in), from daily histories other studies cached or the monthly chart`,
    horizonMonths: HORIZON,
    spreads: SPREADS,
    seed: SEED,
    placeboDraws: PLACEBO_DRAWS,
    lastMonth,
    fetched,
    fromOtherCaches: reused,
    leftOut: LEFT_OUT,
    choices: CHOICES,
    groups: [],
    cells: [],
    headline: "",
  };
  if (refused) {
    const result = { ...shell, void: `the price read was refused (${refused}); the run stopped and no other client was tried.` };
    result.headline = headline(result);
    console.log(`VOID: ${refused}`);
    console.log(`Wrote ${writeResults(result)}`);
    return;
  }

  const rng = mulberry32(SEED);
  const cells = [];
  const outGroups = [];
  for (const g of groups) {
    const members = [];
    const noHistory = [];
    for (const s of g.symbols) {
      const run = series.get(s);
      if (!run || run.prices.length < HORIZON + 1) noHistory.push(s);
      else members.push({ symbol: s, offset: monthIndex(run.start), prices: run.prices });
    }
    console.log(`${g.label}: ${members.length} of ${g.symbols.length} with 25+ months; running ${PLACEBO_DRAWS} placebo shuffles...`);
    const plac = members.length ? placebo(members, SPREADS, rng) : null;
    let from = null;
    let to = null;
    for (const n of SPREADS) {
      const pooled = pool(members, n);
      const cut = halfCut(pooled.months);
      const whole = halfNumbers(pooled, () => true);
      const first = halfNumbers(pooled, (m) => cut != null && m < cut);
      const second = halfNumbers(pooled, (m) => cut != null && m >= cut);
      const pl = plac?.[n] ?? null;
      const verdict = !members.length ? "VOID" : verdictOf(first, second, { placeboInside: pl?.inside ?? false });
      from = whole.from;
      to = whole.to;
      cells.push({ group: g.id, label: `${g.label}, spread over ${n} months`, n, verdict, spreadingProtects: protects(first, second, verdict), first, second, whole, placebo: pl });
    }
    outGroups.push({ id: g.id, label: g.label, listed: g.symbols.length, used: members.map((m) => m.symbol), noHistory, from, to, finding: "" });
  }
  for (const g of outGroups) g.finding = finding(g, cells);
  const result = { ...shell, groups: outGroups, cells };
  result.headline = headline(result);

  const f = (x, d = 3) => (x == null ? "n/a" : x.toFixed(d));
  for (const c of cells) {
    console.log(`\n${c.label}: ${c.verdict}${c.spreadingProtects ? " (spreading protects)" : ""}`);
    for (const [name, h] of [["first", c.first], ["second", c.second], ["whole", c.whole]]) {
      console.log(`  ${name.padEnd(6)} ${h.from}..${h.to} starts ${h.starts} months ${h.months} blocks ${h.blocks} meanLog ${f(h.meanLog, 4)} se ${f(h.se, 4)} z ${f(h.z, 2)} avg ${f(h.avgRatio)} med ${f(h.medianRatio)} ahead ${pct(h.shareAhead)} p10 all ${f(h.p10All)} spread ${f(h.p10Spread)} worst all ${f(h.worstAll)} spread ${f(h.worstSpread)}`);
    }
    if (c.placebo) console.log(`  placebo (drift removed) real ${f(c.placebo.real, 4)} band ${f(c.placebo.lo, 4)}..${f(c.placebo.hi, 4)} ${c.placebo.inside ? "inside" : "OUTSIDE"}; drift kept real ${f(c.placebo.driftKept.real, 4)} band ${f(c.placebo.driftKept.lo, 4)}..${f(c.placebo.driftKept.hi, 4)} ${c.placebo.driftKept.inside ? "inside" : "outside"}`);
  }
  for (const g of outGroups) console.log(`\n${g.finding}${g.noHistory.length ? ` No usable history: ${g.noHistory.join(" ")}.` : ""}`);
  console.log(`\n${result.headline}`);
  console.log(`Used ${fetched} monthly histories from Yahoo's monthly chart (read once, then cached); reused ${reused} daily histories other studies cached.`);
  console.log(`Wrote ${writeResults(result)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error?.stack || error);
    process.exit(1);
  });
}
