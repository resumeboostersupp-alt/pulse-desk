// The history test registered as research/register.json entry 2026-12-02-entry-after-earnings-gap,
// written to src/lib/entry-earnings-results.ts.
//
//   node scripts/backtest-entry-earnings.mjs            (the one run)
//   node scripts/backtest-entry-earnings.mjs --prices   (fetch missing prices only; reads no outcome)
//
// Question: after a stock jumps (or falls) 5% or more beyond the market on its earnings report, does it keep
// drifting the same way over the next 20 sessions more than the average stock in the list?
//
// DATA
// - Earnings dates: Nasdaq's earnings calendar by day (api.nasdaq.com/api/calendar/earnings?date=...). Every NYSE
//   trading day 2008-01-02..2026-11-30 is already cached under data/cache/earnings-swing-nasdaq/ by the earlier
//   earnings study (one file per day, rows {symbol, name, time, fq, cap}), so this script asks Nasdaq for nothing.
//   The time field is "time-pre-market", "time-after-hours" or "time-not-supplied"; in the cached span it is almost
//   always "time-not-supplied", so most reaction days come from the register's fallback rule.
// - Prices and volumes: Yahoo's chart feed, daily, range 5y. The cheap-stocks study cached 5 years for nearly every
//   stock in src/lib/universe-data.ts (data/cache/cheap-stocks-yahoo-*.json); those are reused and never fetched
//   again. Stocks of the list that appear in the calendar but have no cache are fetched once, range 5y, under
//   data/cache/entry-earnings-yahoo-*.json, two at a time with a 300 ms pause. A 403, a 429 or a web page stops
//   the run at once: no other client, and the result is written as VOID.
// - SPAN: the register says 2019 to now, but the cached prices cover only 2021-12-02..2026-12-01, so the test runs
//   on that span (calendar dates from the first day with 20 earlier sessions to 2026-11-30). Said in the results.
//
// CHOICES FIXED HERE BEFORE ANY OUTCOME WAS READ (the register leaves these open)
//  1. Stock list = every stock in src/lib/universe-data.ts with usable prices. "All stocks in the list" for the
//     same-day and same-window averages = those same stocks, equal weight.
//  2. Prices: Yahoo adjusted close (splits and dividends) for returns; volume from the quote. Bars after
//     2026-12-01 are dropped (today's bar is not final). Sessions = days on which at least half the loaded stocks
//     have a bar.
//  3. Calendar symbols are matched exactly after writing "." or "/" as "-" (BRK.B -> BRK-B).
//  4. Duplicate listings: one listing per stock per day; a listing within 10 sessions after the stock's previous
//     kept listing is the same report and is dropped (counted).
//  5. Date check: the listed day must be a bar of the stock; prior 20-day average = mean volume of the stock's 20
//     bars before it; passes if the listed day's or the next bar's volume is >= 1.5x that average. A listing with
//     fewer than 20 earlier bars is not counted; a listed day missing from the stock's bars counts as a fail.
//     Share passing < 70% => the whole test is VOID.
//  6. Reaction day: pre-market => listed day; after-hours => next session; not supplied => whichever of the two
//     has the larger absolute raw return (ties go to the listed day; if only one is known, that one).
//  7. Returns whose price ratio is outside [0.1, 10] are treated as data errors: left out of the averages, and an
//     event with such a reaction or outcome is dropped.
//  8. Halves: cut at the middle session of the sessions that can hold a reaction day with a known 20-session
//     outcome; earlier half = reaction day before the cut.
//  9. Standard error: clustered by reaction month (YYYY-MM), CR1 (factor G/(G-1)). UP passes a half when
//     mean / SE >= 2.3; DOWN "passes" a half (kept falling) when mean / SE <= -2.3. Both halves needed.
// 10. Placebo A: each arm's events with the reaction day moved 30 sessions earlier, same measure, same halves rule
//     (by the moved day). If it passes, the arm is NO EDGE.
// 11. Placebo B: 200 draws. Pool = every stock-day of the list with a known 20-session outcome, not within 2
//     sessions of any listed date of that stock, binned by its same-day excess move in whole percentage points
//     (5..19 and 20+ on each side) and by half. Each event is matched with replacement to a pool day of the same
//     bin and half (whole span if that half's bin is empty). UP needs its mean 20-session excess above at least
//     95% of the 200 draw means (DOWN: below at least 95%), else NO EDGE.
// 12. Cost: 0.20% round trip taken off the average 20-session excess of an entry at the reaction close.
// 13. Seed 20261235 for Placebo B (mulberry32).
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

export const REGISTER_ID = "2026-12-02-entry-after-earnings-gap";
const HOST = "query1.finance.yahoo.com";
const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
const NASDAQ_DIR = `${CACHE}earnings-swing-nasdaq/`;
const OUT = fileURLToPath(new URL("../src/lib/entry-earnings-results.ts", import.meta.url));
const AT_ONCE = 2;
const PAUSE_MS = 300;
export const LAST_DAY = "2026-12-01";
export const LAST_LISTED = "2026-11-30";
export const SEED = 20261235;
export const RULE = {
  move: 0.05,
  horizon: 20,
  horizons: [5, 20, 60],
  volumeMultiple: 1.5,
  volumeLookback: 20,
  dateCheckShare: 0.7,
  z: 2.3,
  placeboShift: 30,
  placeboDraws: 200,
  placeboBeat: 0.95,
  cost: 0.002,
  duplicateGap: 10,
  exclusion: 2,
  ratioLo: 0.1,
  ratioHi: 10,
};

// ------------------------------------------------------------------ pure helpers (tested)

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

/** Yahoo chart JSON -> daily bars oldest first: adjusted close (close if no adjusted series) and volume. */
export function parseBars(json, lastDay = LAST_DAY) {
  const r = json?.chart?.result?.[0];
  const ts = r?.timestamp ?? [];
  const q = r?.indicators?.quote?.[0] ?? {};
  const adj = r?.indicators?.adjclose?.[0]?.adjclose ?? null;
  const days = [], closes = [], volumes = [];
  ts.forEach((t, k) => {
    const c = adj ? adj[k] : q.close?.[k];
    const v = q.volume?.[k];
    const raw = q.close?.[k];
    if (raw == null || !(raw > 0)) return;
    if (c == null || v == null || !Number.isFinite(c) || !(c > 0) || !Number.isFinite(v) || v < 0) return;
    const day = new Date(t * 1000).toISOString().slice(0, 10);
    if (day > lastDay) return;
    if (days.length && days[days.length - 1] === day) {
      closes[closes.length - 1] = c;
      volumes[volumes.length - 1] = v;
      return;
    }
    days.push(day);
    closes.push(c);
    volumes.push(v);
  });
  return { days, closes, volumes };
}

export const calendarSymbol = (s) => String(s ?? "").trim().replace(/[./]/g, "-");

/** A refusal is a 403, a 429, or a web page where data was asked for. */
export const isRefusal = (status, contentType) => status === 403 || status === 429 || /text\/html/i.test(contentType ?? "");

/** A price ratio we believe (else a data error). */
export const okRatio = (x) => Number.isFinite(x) && x >= RULE.ratioLo && x <= RULE.ratioHi;

/**
 * The date check on one listing: i is the listed day's index in the stock's own bars (or -1 if missing).
 * Returns null when it cannot be measured (fewer than 20 earlier bars), else true / false.
 */
export function dateCheck(volumes, i, lookback = RULE.volumeLookback, multiple = RULE.volumeMultiple) {
  if (i == null || i < 0) return false;
  if (i < lookback) return null;
  let s = 0;
  for (let k = i - lookback; k < i; k++) s += volumes[k];
  const avg = s / lookback;
  if (!(avg > 0)) return false;
  const v0 = volumes[i];
  const v1 = i + 1 < volumes.length ? volumes[i + 1] : -1;
  return v0 >= multiple * avg || v1 >= multiple * avg;
}

/** Reaction day (session index) from the calendar time and the raw returns of the listed day d and d+1. */
export function reactionIndex(time, d, ret) {
  if (time === "time-pre-market") return d;
  if (time === "time-after-hours") return d + 1;
  const a = ret[d], b = ret[d + 1];
  const okA = Number.isFinite(a), okB = Number.isFinite(b);
  if (okA && okB) return Math.abs(b) > Math.abs(a) ? d + 1 : d;
  if (okA) return d;
  if (okB) return d + 1;
  return null;
}

/** Keep one listing per report: drop a listing within `gap` sessions after the previous kept one. idx sorted. */
export function dedupeListings(idx, gap = RULE.duplicateGap) {
  const kept = [];
  let dropped = 0;
  for (const i of idx) {
    if (kept.length && i - kept[kept.length - 1] <= gap) {
      dropped++;
      continue;
    }
    kept.push(i);
  }
  return { kept, dropped };
}

/** Middle of a sorted list of days: the first day of the later half. */
export function halfCut(days) {
  const s = [...new Set(days)].sort();
  return s.length ? s[Math.floor(s.length / 2)] : null;
}

/** Mean and clustered standard error (CR1, factor G/(G-1)) of xs with cluster keys. */
export function clusteredStat(xs, keys) {
  const n = xs.length;
  if (!n) return { n: 0, mean: null, se: null, t: null, clusters: 0 };
  const mean = xs.reduce((a, x) => a + x, 0) / n;
  const g = new Map();
  xs.forEach((x, k) => g.set(keys[k], (g.get(keys[k]) ?? 0) + (x - mean)));
  const G = g.size;
  if (G < 2) return { n, mean, se: null, t: null, clusters: G };
  let ss = 0;
  for (const v of g.values()) ss += v * v;
  const se = Math.sqrt((G / (G - 1)) * ss) / n;
  return { n, mean, se, t: se > 0 ? mean / se : null, clusters: G };
}

/** The register's rule for one arm: beyond zero by 2.3 SE in the arm's direction, in BOTH halves. */
export function passRule(dir, first, second, z = RULE.z) {
  const ok = (h) => h && h.t != null && (dir === "UP" ? h.t >= z : h.t <= -z);
  return ok(first) && ok(second);
}

/** Size bin of an excess move: whole percentage points, 5..19 and 20 for 20+, signed; null under 5%. */
export function sizeBin(x) {
  if (!Number.isFinite(x) || Math.abs(x) < RULE.move) return null;
  const b = Math.min(Math.floor(Math.abs(x) * 100 + 1e-9), 20);
  return x > 0 ? b : -b;
}

/** Share of placebo draw means the arm beats in its own direction. */
export function placeboBeaten(dir, armMean, drawMeans) {
  if (!drawMeans.length || armMean == null) return null;
  const beat = drawMeans.filter((m) => (dir === "UP" ? armMean > m : armMean < m)).length;
  return beat / drawMeans.length;
}

/** Placebo B draws: each event takes one pool value from its own (half, bin), else the bin over the whole span. */
export function placeboDraws(events, pools, wholePools, draws, rng) {
  const means = [];
  for (let d = 0; d < draws; d++) {
    let s = 0;
    for (const e of events) {
      const pool = pools.get(`${e.half}|${e.bin}`)?.length ? pools.get(`${e.half}|${e.bin}`) : wholePools.get(e.bin);
      if (!pool?.length) return null;
      s += pool[Math.floor(rng() * pool.length)];
    }
    means.push(s / events.length);
  }
  return means;
}

export function median(xs) {
  if (!xs.length) return null;
  const s = Float64Array.from(xs).sort();
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

/** n, average, median and share above zero. */
export function summarize(xs) {
  return { n: xs.length, avg: xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null, median: median(xs), sharePositive: xs.length ? xs.filter((x) => x > 0).length / xs.length : null };
}

/** The arm's verdict from its rule and both placebos. */
export function armVerdict({ n, passes, placeboAPasses, beaten }) {
  if (!n || beaten == null) return "VOID";
  return passes && !placeboAPasses && beaten >= RULE.placeboBeat ? "PASS" : "NO EDGE";
}

export const pct = (x, d = 1) => (x == null || !Number.isFinite(x) ? "n/a" : `${x >= 0 ? "+" : ""}${(100 * x).toFixed(d)}%`);

/** The plain one-sentence headline. */
export function headline(r) {
  if (r.void) return `This test has no result: ${r.void}`;
  const up = r.arms.find((a) => a.id === "UP");
  const down = r.arms.find((a) => a.id === "DOWN");
  const upSaid = up.verdict === "PASS" ? "kept beating the average stock over the next 20 sessions in both halves" : "did not keep beating the average stock in a way that passed the test, so a strong report has not been a better entry here";
  const downSaid = down.verdict === "PASS" ? "kept lagging it in both halves" : "showed no lasting drift that passed the test";
  return `From ${r.from} to ${r.to}, stocks that jumped 5% or more beyond the market on their report (${up.n.toLocaleString("en-US")} cases, average ${pct(up.horizons.h20.avg)} against the average stock over 20 sessions) ${upSaid}; those that fell 5% or more (${down.n.toLocaleString("en-US")} cases, ${pct(down.horizons.h20.avg)}) ${downSaid}.`;
}

// ------------------------------------------------------------------ network

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function cachedFile(symbol) {
  for (const p of ["cheap-stocks-yahoo-", "entry-earnings-yahoo-"]) {
    const f = `${CACHE}${p}${symbol}.json`;
    if (existsSync(f)) return f;
  }
  return null;
}

async function fetchChart(symbol) {
  const target = `${CACHE}entry-earnings-yahoo-${symbol}.json`;
  const res = await fetch(`https://${HOST}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5y`, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
  if (isRefusal(res.status, res.headers.get("content-type"))) {
    await res.body?.cancel().catch(() => undefined);
    return { refused: `${HOST} answered ${res.status} for ${symbol}` };
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    if (res.status === 404) writeFileSync(target, JSON.stringify({ chart: { result: null, error: { code: "Not Found" } } }));
    return { failed: `status ${res.status}` };
  }
  const text = await res.text();
  JSON.parse(text);
  writeFileSync(`${target}.tmp`, text);
  renameSync(`${target}.tmp`, target);
  return { ok: true };
}

/** Fetch every listed-and-calendared stock that has no cache. Returns a refusal string or null. */
async function fetchMissing(symbols) {
  const todo = symbols.filter((s) => !cachedFile(s));
  console.log(`${symbols.length} stocks of the list appear in the calendar; ${todo.length} have no cached prices and are fetched now.`);
  let fetched = 0, failed = 0;
  for (let i = 0; i < todo.length; i += AT_ONCE) {
    const batch = todo.slice(i, i + AT_ONCE);
    const answers = await Promise.all(batch.map((s) => fetchChart(s).catch((e) => ({ failed: String(e?.message ?? e) }))));
    for (const a of answers) {
      if (a.refused) return { refused: a.refused, fetched, failed };
      if (a.ok) fetched++;
      else failed++;
    }
    await sleep(PAUSE_MS);
  }
  return { refused: null, fetched, failed, asked: todo.length };
}

// ------------------------------------------------------------------ results file

function writeResults(result) {
  const header = `// Generated by scripts/backtest-entry-earnings.mjs. Do not edit by hand.
// The history test registered as research/register.json entry ${REGISTER_ID}.

export type EntryEarningsVerdict = "PASS" | "NO EDGE" | "VOID";

export type EntryEarningsStat = { n: number; mean: number | null; se: number | null; t: number | null; clusters: number };

export type EntryEarningsSummary = { n: number; avg: number | null; median: number | null; sharePositive: number | null };

export type EntryEarningsArm = {
  id: "UP" | "DOWN";
  label: string;
  verdict: EntryEarningsVerdict;
  plain: string;
  n: number;
  stocks: number;
  first: EntryEarningsStat;
  second: EntryEarningsStat;
  passRule: boolean;
  horizons: { h5: EntryEarningsSummary; h20: EntryEarningsSummary; h60: EntryEarningsSummary };
  netOfCost20: number | null;
  halves: { first: EntryEarningsSummary; second: EntryEarningsSummary };
  placeboShift: { n: number; first: EntryEarningsStat; second: EntryEarningsStat; passes: boolean; avg20: number | null };
  placeboDraws: { draws: number; beaten: number | null; p5: number | null; p50: number | null; p95: number | null; fallbacks: number };
};

export type EntryEarningsResults = {
  registerId: string;
  generatedAt: string;
  void: string | null;
  headline: string;
  span: string;
  from: string | null;
  to: string | null;
  cut: string | null;
  sessions: number;
  seed: number;
  sources: { dates: string; prices: string };
  counts: {
    listed: number;
    stocksInList: number;
    stocksPriced: number;
    pricesFetchedNow: number;
    listingsOfListStocks: number;
    sameDayDuplicates: number;
    listingsUnpriced: number;
    nearDuplicates: number;
    notMeasurable: number;
    checked: number;
    passedCheck: number;
    dateCheckShare: number | null;
    dateCheckByYear: Array<{ year: string; checked: number; passed: number; share: number | null }>;
    timeField: { preMarket: number; afterHours: number; notSupplied: number };
    reactions: number;
    droppedNoReaction: number;
    droppedNoOutcome: number;
    up: number;
    down: number;
  };
  arms: EntryEarningsArm[];
  choices: string[];
  caveats: string[];
};

export const entryEarningsResults: EntryEarningsResults = `;
  const tmp = `${CACHE}entry-earnings-results.ts.tmp`;
  writeFileSync(tmp, `${header}${JSON.stringify(result, null, 1)};\n`);
  renameSync(tmp, OUT);
  return OUT;
}

const CHOICES = [
  "Stock list: every stock in the site's list of US stocks worth $1 billion or more (src/lib/universe-data.ts) with usable prices; the market average is the equal-weight average of those stocks.",
  "Prices: Yahoo daily adjusted closes and volumes, range 5 years; bars after 2026-12-01 left out; a session is a day on which at least half the loaded stocks have a bar.",
  "Calendar symbols matched exactly after writing '.' or '/' as '-'.",
  "One listing per stock per day; a listing within 10 sessions after the stock's previous kept listing is treated as the same report and dropped.",
  "Date check: listed day's or next bar's volume at least 1.5x the mean of the stock's 20 bars before; a listed day missing from the stock's bars fails; fewer than 20 earlier bars is not counted. Under 70% passing makes the test void.",
  "Reaction day: pre-market = listed day; after-hours = next session; time not given = the day of the two with the larger absolute raw move (ties to the listed day).",
  "Price ratios outside 0.1 to 10 are treated as data errors and left out.",
  "Halves: cut at the middle session of the sessions that can hold a reaction day with a known 20-session outcome.",
  "Standard error clustered by reaction month (CR1). UP passes a half at mean/SE >= 2.3; DOWN at mean/SE <= -2.3; both halves needed.",
  "Placebo A: reaction day moved 30 sessions earlier; if it passes the same rule, the arm is NO EDGE.",
  "Placebo B: 200 draws matching each event to a non-report stock-day (not within 2 sessions of a listed date) with the same excess move in whole percentage points (20%+ pooled) in the same half; the arm must beat at least 95% of draw means.",
  "Cost: 0.20% round trip taken off the average 20-session excess.",
  `Seed ${SEED} (mulberry32) for Placebo B.`,
];

const CAVEATS = [
  "Prices cover only December 2021 to December 2026 (the cached five years), not 2019 onward as registered.",
  "Companies that failed or were bought out are missing, and the list is today's large stocks, which flatters every return here.",
  "Nasdaq's calendar rarely says whether a report came before the open or after the close in this span, so the reaction day is usually the larger-move day of the two, which picks the bigger move. That choice, and the volume check, look at the day after the report, which no one could see at the report day's close.",
  "Equal-weight averages over large US stocks; dividends are in the adjusted prices.",
  "History only. This is a record, not advice, and it places no trades.",
];

// ------------------------------------------------------------------ main

async function main() {
  const pricesOnly = process.argv.includes("--prices");
  const { universe } = await import(new URL("../src/lib/universe-data.ts", import.meta.url).href);
  const listSet = new Set(universe.markets.map((m) => m.s));
  mkdirSync(CACHE, { recursive: true });

  // Calendar rows of list stocks, from the cached Nasdaq days (no request to Nasdaq).
  const calDays = readdirSync(NASDAQ_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map((f) => f.slice(0, 10)).filter((d) => d >= "2021-12-02" && d <= LAST_LISTED).sort();
  const listings = new Map(); // symbol -> Map(day -> time)
  let listed = 0, listingsOfList = 0, sameDay = 0;
  for (const d of calDays) {
    const j = JSON.parse(readFileSync(`${NASDAQ_DIR}${d}.json`, "utf8"));
    for (const row of j.rows) {
      listed++;
      const s = calendarSymbol(row.symbol);
      if (!listSet.has(s)) continue;
      listingsOfList++;
      if (!listings.has(s)) listings.set(s, new Map());
      const m = listings.get(s);
      if (m.has(d)) { sameDay++; continue; }
      m.set(d, row.time ?? "time-not-supplied");
    }
  }
  const calSymbols = [...listings.keys()].sort();

  const shell = {
    registerId: REGISTER_ID, generatedAt: new Date().toISOString(), void: null, headline: "",
    span: "Prices cover 2021-12-02 to 2026-12-01 (the five years already cached); the register asked for 2019 onward.",
    from: null, to: null, cut: null, sessions: 0, seed: SEED,
    sources: { dates: `api.nasdaq.com earnings calendar by day, cached earlier under data/cache/earnings-swing-nasdaq (${calDays.length} trading days ${calDays[0]} to ${calDays[calDays.length - 1]} read; no new request)`, prices: `${HOST} v8 chart, daily, range 5y, adjusted close and volume (reused cheap-stocks cache plus missing stocks fetched once)` },
    counts: { listed, stocksInList: listSet.size, stocksPriced: 0, pricesFetchedNow: 0, listingsOfListStocks: listingsOfList, sameDayDuplicates: sameDay, listingsUnpriced: 0, nearDuplicates: 0, notMeasurable: 0, checked: 0, passedCheck: 0, dateCheckShare: null, dateCheckByYear: [], timeField: { preMarket: 0, afterHours: 0, notSupplied: 0 }, reactions: 0, droppedNoReaction: 0, droppedNoOutcome: 0, up: 0, down: 0 },
    arms: [], choices: CHOICES, caveats: CAVEATS,
  };

  const got = await fetchMissing(calSymbols);
  shell.counts.pricesFetchedNow = got.fetched;
  if (got.refused) {
    const result = { ...shell, void: `the price feed refused a request (${got.refused}); the run stopped and no other client was tried.` };
    result.headline = headline(result);
    console.log(`VOID: ${got.refused}\nWrote ${writeResults(result)}`);
    return;
  }
  if (pricesOnly) { console.log(`Prices: ${got.fetched} fetched, ${got.failed} without data.`); return; }

  // Load every list stock with a cache (the market average uses the whole list).
  const bars = new Map();
  for (const m of universe.markets) {
    const f = cachedFile(m.s);
    if (!f) continue;
    const b = parseBars(JSON.parse(readFileSync(f, "utf8")));
    if (b.days.length >= 63) bars.set(m.s, b);
  }
  shell.counts.stocksPriced = bars.size;
  const dayCount = new Map();
  for (const b of bars.values()) for (const d of b.days) dayCount.set(d, (dayCount.get(d) ?? 0) + 1);
  const days = [...dayCount.entries()].filter(([, c]) => c >= bars.size / 2).map(([d]) => d).sort();
  const T = days.length;
  const dayIdx = new Map(days.map((d, i) => [d, i]));
  const syms = [...bars.keys()];
  const C = new Map();
  for (const s of syms) {
    const a = new Float64Array(T).fill(NaN);
    const b = bars.get(s);
    b.days.forEach((d, k) => { const i = dayIdx.get(d); if (i != null) a[i] = b.closes[k]; });
    C.set(s, a);
  }
  const retOf = (a) => { const r = new Float64Array(T).fill(NaN); for (let t = 1; t < T; t++) { const x = a[t] / a[t - 1]; if (okRatio(x)) r[t] = x - 1; } return r; };
  const R = new Map(syms.map((s) => [s, retOf(C.get(s))]));
  const mkt1 = new Float64Array(T).fill(NaN);
  for (let t = 1; t < T; t++) { let s = 0, n = 0; for (const sym of syms) { const x = R.get(sym)[t]; if (Number.isFinite(x)) { s += x; n++; } } if (n) mkt1[t] = s / n; }
  const mktH = {};
  for (const h of RULE.horizons) {
    const a = new Float64Array(T).fill(NaN);
    for (let t = 0; t + h < T; t++) { let s = 0, n = 0; for (const sym of syms) { const c = C.get(sym); const x = c[t + h] / c[t]; if (okRatio(x)) { s += x - 1; n++; } } if (n) a[t] = s / n; }
    mktH[h] = a;
  }
  const excessAt = (sym, t, h) => { if (t < 0 || t + h >= T) return null; const c = C.get(sym); const x = c[t + h] / c[t]; if (!okRatio(x) || !Number.isFinite(mktH[h][t])) return null; return x - 1 - mktH[h][t]; };

  const eligible = [];
  for (let t = 1; t + RULE.horizon < T; t++) eligible.push(days[t]);
  const cut = halfCut(eligible);
  const halfOf = (t) => (days[t] < cut ? "first" : "second");
  const monthOf = (t) => days[t].slice(0, 7);

  // Events.
  let near = 0, notMeasurable = 0, checked = 0, passed = 0, noReaction = 0, noOutcome = 0;
  const byYear = new Map();
  const timeField = { preMarket: 0, afterHours: 0, notSupplied: 0 };
  const events = [];
  const excluded = new Map(); // sym -> Set of session indices near any listed date
  let unpriced = 0;
  for (const sym of calSymbols) {
    const b = bars.get(sym);
    if (!b) { unpriced += listings.get(sym).size; continue; } // listed stock without usable prices: counted, not used
    const own = new Map(b.days.map((d, k) => [d, k]));
    const m = listings.get(sym);
    const ex = new Set();
    const listedIdx = [...m.keys()].map((d) => dayIdx.get(d)).filter((i) => i != null).sort((a, c) => a - c);
    for (const i of listedIdx) for (let k = -RULE.exclusion; k <= RULE.exclusion; k++) ex.add(i + k);
    excluded.set(sym, ex);
    const { kept, dropped } = dedupeListings(listedIdx);
    near += dropped;
    for (const d of [...m.keys()]) if (dayIdx.get(d) == null) notMeasurable++; // listed day that is not a session at all
    for (const md of kept) {
      const d = days[md];
      const k = own.has(d) ? own.get(d) : -1;
      const firstOwn = b.days[0];
      if (d < firstOwn) { notMeasurable++; continue; }
      const ok = dateCheck(b.volumes, k);
      if (ok === null) { notMeasurable++; continue; }
      checked++;
      const y = d.slice(0, 4);
      if (!byYear.has(y)) byYear.set(y, { checked: 0, passed: 0 });
      byYear.get(y).checked++;
      if (!ok) continue;
      passed++;
      byYear.get(y).passed++;
      const time = m.get(d);
      if (time === "time-pre-market") timeField.preMarket++; else if (time === "time-after-hours") timeField.afterHours++; else timeField.notSupplied++;
      const r = reactionIndex(time, md, R.get(sym));
      if (r == null || r >= T || !Number.isFinite(R.get(sym)[r]) || !Number.isFinite(mkt1[r])) { noReaction++; continue; }
      const reaction = R.get(sym)[r] - mkt1[r];
      const out = Object.fromEntries(RULE.horizons.map((h) => [h, excessAt(sym, r, h)]));
      if (out[RULE.horizon] == null) { noOutcome++; continue; }
      events.push({ sym, r, reaction, out });
    }
  }
  const checkShare = checked ? passed / checked : null;
  Object.assign(shell.counts, {
    listingsUnpriced: unpriced, nearDuplicates: near, notMeasurable, checked, passedCheck: passed, dateCheckShare: checkShare,
    dateCheckByYear: [...byYear.entries()].sort().map(([year, g]) => ({ year, checked: g.checked, passed: g.passed, share: g.checked ? g.passed / g.checked : null })),
    timeField, reactions: events.length, droppedNoReaction: noReaction, droppedNoOutcome: noOutcome,
  });
  Object.assign(shell, { from: days[0], to: days[T - 1], cut, sessions: T });
  console.log(`${bars.size} stocks priced, ${T} sessions ${days[0]}..${days[T - 1]}, cut ${cut}. Date check: ${passed} of ${checked} (${pct(checkShare)}).`);
  if (checkShare == null || checkShare < RULE.dateCheckShare) {
    const result = { ...shell, void: `only ${passed} of ${checked} listed earnings days (${checkShare == null ? "n/a" : (100 * checkShare).toFixed(1) + "%"}) showed the volume jump the date check needs; 70% was required.` };
    result.headline = headline(result);
    console.log(`VOID by the date check.\nWrote ${writeResults(result)}`);
    return;
  }

  // Placebo B pools: non-report stock-days with a big excess move.
  const pools = new Map(), wholePools = new Map();
  for (const sym of syms) {
    const r = R.get(sym), ex = excluded.get(sym);
    for (let t = 1; t + RULE.horizon < T; t++) {
      if (ex?.has(t) || !Number.isFinite(r[t]) || !Number.isFinite(mkt1[t])) continue;
      const bin = sizeBin(r[t] - mkt1[t]);
      if (bin == null) continue;
      const o = excessAt(sym, t, RULE.horizon);
      if (o == null) continue;
      const key = `${halfOf(t)}|${bin}`;
      if (!pools.has(key)) pools.set(key, []);
      pools.get(key).push(o);
      if (!wholePools.has(bin)) wholePools.set(bin, []);
      wholePools.get(bin).push(o);
    }
  }

  const rng = mulberry32(SEED);
  const ARMS = [
    { id: "UP", label: "Jumped 5% or more beyond the market on the report", test: (x) => x >= RULE.move },
    { id: "DOWN", label: "Fell 5% or more beyond the market on the report", test: (x) => x <= -RULE.move },
  ];
  const arms = [];
  for (const arm of ARMS) {
    const ev = events.filter((e) => arm.test(e.reaction));
    const h20 = ev.map((e) => e.out[RULE.horizon]);
    const firstEv = ev.filter((e) => halfOf(e.r) === "first"), secondEv = ev.filter((e) => halfOf(e.r) === "second");
    const statOf = (list) => clusteredStat(list.map((e) => e.out[RULE.horizon]), list.map((e) => monthOf(e.r)));
    const first = statOf(firstEv), second = statOf(secondEv);
    const passes = passRule(arm.id, first, second);
    // Placebo A.
    const shifted = ev.map((e) => ({ t: e.r - RULE.placeboShift, sym: e.sym })).filter((p) => p.t >= 1).map((p) => ({ ...p, o: excessAt(p.sym, p.t, RULE.horizon) })).filter((p) => p.o != null);
    const pStat = (list) => clusteredStat(list.map((p) => p.o), list.map((p) => monthOf(p.t)));
    const pFirst = pStat(shifted.filter((p) => halfOf(p.t) === "first")), pSecond = pStat(shifted.filter((p) => halfOf(p.t) === "second"));
    const placeboAPasses = passRule(arm.id, pFirst, pSecond);
    // Placebo B.
    const matched = ev.map((e) => ({ half: halfOf(e.r), bin: sizeBin(e.reaction) }));
    const fallbacks = matched.filter((e) => !pools.get(`${e.half}|${e.bin}`)?.length).length;
    const drawMeans = ev.length ? placeboDraws(matched, pools, wholePools, RULE.placeboDraws, rng) : null;
    const armMean = h20.length ? h20.reduce((a, x) => a + x, 0) / h20.length : null;
    const beaten = drawMeans ? placeboBeaten(arm.id, armMean, drawMeans) : null;
    const q = (p) => { if (!drawMeans) return null; const s = [...drawMeans].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
    const verdict = armVerdict({ n: ev.length, passes, placeboAPasses, beaten });
    const horizons = { h5: summarize(ev.map((e) => e.out[5]).filter((x) => x != null)), h20: summarize(h20), h60: summarize(ev.map((e) => e.out[60]).filter((x) => x != null)) };
    const plain = arm.id === "UP"
      ? verdict === "PASS" ? `After a strong report, these stocks kept beating the average stock over the next 20 sessions (${pct(horizons.h20.avg)} on average), in both halves and beyond what big moves on other days did.` : verdict === "VOID" ? "No valid result." : `After a strong report, these stocks averaged ${pct(horizons.h20.avg)} against the average stock over the next 20 sessions; that did not pass the test, so a strong report has not been a better entry here.`
      : verdict === "PASS" ? `After a weak report, these stocks kept lagging the average stock over the next 20 sessions (${pct(horizons.h20.avg)} on average), in both halves and beyond what big falls on other days did.` : verdict === "VOID" ? "No valid result." : `After a weak report, these stocks averaged ${pct(horizons.h20.avg)} against the average stock over the next 20 sessions; that did not pass the test, so no lasting drift was shown.`;
    arms.push({
      id: arm.id, label: arm.label, verdict, plain, n: ev.length, stocks: new Set(ev.map((e) => e.sym)).size,
      first, second, passRule: passes, horizons,
      netOfCost20: armMean == null ? null : armMean - RULE.cost,
      halves: { first: summarize(firstEv.map((e) => e.out[RULE.horizon])), second: summarize(secondEv.map((e) => e.out[RULE.horizon])) },
      placeboShift: { n: shifted.length, first: pFirst, second: pSecond, passes: placeboAPasses, avg20: shifted.length ? shifted.reduce((a, p) => a + p.o, 0) / shifted.length : null },
      placeboDraws: { draws: drawMeans ? drawMeans.length : 0, beaten, p5: q(0.05), p50: q(0.5), p95: q(0.95), fallbacks },
    });
  }
  shell.counts.up = arms[0].n;
  shell.counts.down = arms[1].n;
  const result = { ...shell, arms };
  result.headline = headline(result);

  for (const a of arms) {
    console.log(`\n${a.id}: n ${a.n} (${a.stocks} stocks). 20s avg ${pct(a.horizons.h20.avg, 2)} median ${pct(a.horizons.h20.median, 2)} positive ${pct(a.horizons.h20.sharePositive)}; 5s ${pct(a.horizons.h5.avg, 2)}; 60s ${pct(a.horizons.h60.avg, 2)}; net ${pct(a.netOfCost20, 2)}`);
    console.log(`  first: mean ${pct(a.first.mean, 2)} se ${pct(a.first.se, 2)} t ${a.first.t?.toFixed(2)} (n ${a.first.n}, ${a.first.clusters} months); second: mean ${pct(a.second.mean, 2)} se ${pct(a.second.se, 2)} t ${a.second.t?.toFixed(2)} (n ${a.second.n}, ${a.second.clusters} months)`);
    console.log(`  placebo A (-30): n ${a.placeboShift.n} avg ${pct(a.placeboShift.avg20, 2)} t ${a.placeboShift.first.t?.toFixed(2)} / ${a.placeboShift.second.t?.toFixed(2)} passes ${a.placeboShift.passes}`);
    console.log(`  placebo B: beaten ${pct(a.placeboDraws.beaten)} p5 ${pct(a.placeboDraws.p5, 2)} p50 ${pct(a.placeboDraws.p50, 2)} p95 ${pct(a.placeboDraws.p95, 2)} fallbacks ${a.placeboDraws.fallbacks}`);
    console.log(`  verdict: ${a.verdict}`);
  }
  console.log(`\n${result.headline}\nWrote ${writeResults(result)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error?.stack || error);
    process.exit(1);
  });
}
