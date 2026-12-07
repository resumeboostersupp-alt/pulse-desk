// The history test of the model stock portfolio, exactly as registered in
// research/register.json entry 2026-12-02-model-stock-portfolio, written to
// src/lib/model-portfolio-results.ts.
//
//   node --experimental-strip-types scripts/backtest-model-portfolio.mjs
//
// Data: the monthly prices with dividends folded in that the factor test
// (scripts/backtest-factors.mjs) saves at data/cache/monthly.json, for the
// site's stock list (src/lib/universe-data.ts). The saved file is used
// whatever its age; the run says which months it covers. Only if it is missing
// is it read again, the way the factor test reads it: Yahoo's chart feed, one
// request per stock, six at a time with a pause, identified as the site's
// other Yahoo readers are. A 403, a 429 or a web page instead of data stops the
// run at once: no other client is tried and the result is written as VOID.
//
// Every rule, the seed and every remaining choice live in the header of
// src/lib/model-portfolio.ts, fixed before this script was first run. The
// calendar is the factor test's: month-ends from 2000-01 on, the newest
// (unfinished) month left out.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const HOST = "query1.finance.yahoo.com";
export const FROM = "2000-01";

/** A refusal is a 403, a 429 or a web page where data was expected. */
export function isRefusal(status, contentType) {
  return status === 403 || status === 429 || /text\/html/i.test(contentType ?? "");
}

/** Yahoo's monthly chart response to a map of "YYYY-MM" to the dividend-adjusted close (the factor test's parsing). */
export function parseMonthly(json) {
  const r = json?.chart?.result?.[0];
  const adj = r?.indicators?.adjclose?.[0]?.adjclose ?? r?.indicators?.quote?.[0]?.close ?? [];
  const byMonth = new Map();
  (r?.timestamp ?? []).forEach((stamp, k) => {
    const c = adj[k];
    if (c != null && Number.isFinite(c) && c > 0) byMonth.set(new Date(stamp * 1000).toISOString().slice(0, 7), c);
  });
  return byMonth;
}

/** The factor test's calendar: every month seen, from FROM on, without the newest (unfinished) one. */
export function buildCalendar(months) {
  return [...months].sort().filter((m) => m >= FROM).slice(0, -1);
}

/** Each stock's closes aligned to the calendar, null where missing. */
export function alignSeries(raw, calendar) {
  return new Map([...raw].map(([symbol, byMonth]) => [symbol, calendar.map((m) => byMonth.get(m) ?? null)]));
}

/** Month i to i+1 return of every stock with both closes. */
export function monthReturns(series, i) {
  const out = new Map();
  for (const [symbol, closes] of series) {
    const a = closes[i];
    const b = closes[i + 1];
    if (a != null && b != null && a > 0) out.set(symbol, b / a - 1);
  }
  return out;
}

const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;

/** The plain one-paragraph headline, built only from the result's own figures. */
export function headline(r) {
  if (r.void && !r.run) return `No history result: ${r.void}.`;
  const w = r.run.whole;
  const span = `${w.from?.slice(0, 4)} to ${w.to?.slice(0, 4)}`;
  const returns = `The 20-stock rule returned ${pct(w.portfolio.yearly)} a year after costs, ${span}, against ${pct(w.yardstick.yearly)} for owning every stock in the list equally. Its worst fall was ${pct(Math.abs(w.portfolio.worstFall), 0)}, against ${pct(Math.abs(w.yardstick.worstFall), 0)}.`;
  const test =
    r.verdict === "PASS"
      ? "It passed its registered test: ahead by at least 2 standard errors in both halves of history after costs, and ahead of 95% of portfolios run on a random ranking."
      : r.verdict === "VOID"
        ? `The test is void: ${r.why}.`
        : `It did not pass its registered test: ${r.why}.`;
  return `${returns} ${test} Companies that failed are missing from this history, which flatters it.`;
}

async function fetchAll(symbols) {
  const raw = new Map();
  const months = new Set();
  let refused = null;
  const one = async (symbol) => {
    const res = await fetch(`https://${HOST}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1mo&range=max`, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(25000) });
    if (isRefusal(res.status, res.headers.get("content-type"))) {
      await res.body?.cancel().catch(() => {});
      refused = `${HOST} refused a request (${res.status})`;
      return;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return;
    }
    const byMonth = parseMonthly(await res.json());
    if (byMonth.size >= 24) {
      raw.set(symbol, byMonth);
      for (const m of byMonth.keys()) months.add(m);
    }
  };
  for (let i = 0; i < symbols.length && !refused; i += 6) {
    await Promise.all(symbols.slice(i, i + 6).map((s) => one(s).catch(() => {})));
    await new Promise((r) => setTimeout(r, 220));
  }
  return { raw, months, refused };
}

async function main() {
  const at = (p) => new URL(p, import.meta.url).href;
  const { universe } = await import(at("../src/lib/universe-data.ts"));
  const M = await import(at("../src/lib/model-portfolio.ts"));
  const R = M.MODEL_RULE;
  const sectorOf = new Map(universe.markets.map((m) => [m.s, m.sec]));
  const cacheDir = fileURLToPath(new URL("../data/cache/", import.meta.url));
  const cacheFile = `${cacheDir}monthly.json`;
  let raw = new Map();
  let months = new Set();
  let voidReason = null;
  let source;
  if (existsSync(cacheFile)) {
    for (const [symbol, entries] of Object.entries(JSON.parse(readFileSync(cacheFile, "utf8")))) {
      raw.set(symbol, new Map(entries));
      for (const [m] of entries) months.add(m);
    }
    source = `${HOST} monthly chart feed with dividends, as saved by the factor test on ${new Date(statSync(cacheFile).mtimeMs).toISOString().slice(0, 10)}`;
    console.log(`Using the monthly history the factor test saved on ${source.slice(-10)}.`);
  } else {
    const got = await fetchAll(universe.markets.map((m) => m.s));
    raw = got.raw;
    months = got.months;
    source = `${HOST} monthly chart feed with dividends, read ${new Date().toISOString().slice(0, 10)}`;
    if (got.refused) voidReason = got.refused;
    else {
      if (!existsSync(cacheDir)) mkdirSync(cacheDir, { recursive: true });
      writeFileSync(cacheFile, JSON.stringify(Object.fromEntries([...raw].map(([s, b]) => [s, [...b]]))));
    }
  }

  const calendar = buildCalendar(months);
  const series = alignSeries(raw, calendar);
  const survivorNote = "The stocks are today's survivors worth $1 billion or more. Companies that shrank or failed are missing from this history, which lifts every return here, the portfolio's and the yardstick's alike, and can flatter a rule that buys recent winners.";
  const base = {
    registerId: R.registerId,
    generatedAt: new Date().toISOString(),
    source,
    stocks: series.size,
    seed: R.seed,
    cost: R.cost,
    survivorNote,
    notes: [
      "Prices include dividends. The number of stocks grows over the years as companies list.",
      "Cost: 0.10% of the amount traded on every buy and every sell, trims and top-ups included. The yardstick is charged nothing.",
      "Each holding's time is counted in month-ends, from the one it was bought at to the one it was sold at.",
    ],
  };
  const write = (out) => {
    const header = `// Generated by scripts/backtest-model-portfolio.mjs. Do not edit by hand.
// The history test registered as research/register.json entry ${R.registerId}.
import type { ModelPortfolioResults } from "./model-portfolio.ts";

export const modelPortfolioResults: ModelPortfolioResults = `;
    const target = fileURLToPath(new URL("../src/lib/model-portfolio-results.ts", import.meta.url));
    writeFileSync(target, `${header}${JSON.stringify(out, null, 1)};\n`);
    console.log(`Wrote ${target}`);
  };
  if (voidReason || series.size < 500) {
    const out = { ...base, verdict: "VOID", why: voidReason ?? `only ${series.size} stocks had prices`, void: voidReason ?? `only ${series.size} stocks had prices`, from: null, to: null, split: null, run: null, doubleCost: null, holding: null, placebo: null, lastHoldings: [] };
    out.headline = headline(out);
    write(out);
    return;
  }

  const { out, run, dblRun, placebo } = runHistoryTest(M, series, calendar, sectorOf, base);
  write(out);
  logRun(series, out, run, dblRun, placebo);
}

/** Rankings, returns and the yardstick for every month-end the rule acts at (the first run's own loop). */
export function rankedMonths(M, series, calendar, sectorOf) {
  const R = M.MODEL_RULE;
  let start = -1;
  const rankings = [];
  const returns = [];
  const yard = [];
  const months2 = [];
  for (let i = R.firstIndex; i + 1 < calendar.length; i++) {
    const ranking = M.rankAll(series, i, (s) => sectorOf.get(s));
    if (start < 0 && ranking.length < R.minRanked) continue;
    if (start < 0) start = i;
    const r = monthReturns(series, i);
    rankings.push(ranking);
    returns.push(r);
    const all = [...r.values()];
    yard.push(all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0);
    months2.push(i);
  }
  const avgRanked = rankings.length ? rankings.reduce((s, r) => s + r.length, 0) / rankings.length : 0;
  return { rankings, returns, yard, months2, avgRanked };
}

/** The registered history test on aligned series: the first run's arithmetic, unchanged. */
export function runHistoryTest(M, series, calendar, sectorOf, base) {
  const R = M.MODEL_RULE;
  const { rankings, returns, yard, months2, avgRanked } = rankedMonths(M, series, calendar, sectorOf);
  const length = months2.length;
  const input = (cost, rankingAt) => ({
    length,
    monthAt: (k) => calendar[months2[k]],
    nextAt: (k) => calendar[months2[k] + 1],
    rankingAt,
    returnOf: (k, symbol) => returns[k].get(symbol) ?? null,
    yardAt: (k) => yard[k],
    cost,
  });
  const runOf = (sim) => {
    const [a, b] = M.halves(sim.cases);
    const years = sim.cases.length / 12;
    return {
      whole: M.block(sim.cases),
      first: M.block(a),
      second: M.block(b),
      recent: M.block(sim.cases.slice(-R.recentMonths)),
      tradesPerYear: (sim.trades) / years,
      turnoverPerYear: sim.turnover / years,
      costPerYear: sim.cases.reduce((s, c) => s + c.cost, 0) / years,
    };
  };

  const real = M.simulate(input(R.cost, (k) => rankings[k]));
  const run = runOf(real);
  const dbl = M.simulate(input(R.doubleCost, (k) => rankings[k]));
  const dblRun = runOf(dbl);

  // The placebo: 500 portfolios, the same mechanics and cost, a fresh random order of the same stocks at every month-end.
  const rand = M.seeded(R.seed);
  const gaps = [];
  let cleared = 0;
  for (let d = 0; d < R.placeboDraws; d++) {
    const sim = M.simulate(input(R.cost, (k) => M.shuffled(rankings[k], rand)));
    const [a, b] = M.halves(sim.cases);
    const ga = M.gapStats(a.map((c) => c.port - c.yard));
    const gb = M.gapStats(b.map((c) => c.port - c.yard));
    if (M.clearsBar(ga, gb)) cleared += 1;
    gaps.push(M.gapStats(sim.cases.map((c) => c.port - c.yard)).mean);
    if (d % 50 === 49) process.stdout.write(`placebo ${d + 1}/${R.placeboDraws}\n`);
  }
  const placebo = M.placeboSummary(run.whole.gap.mean, gaps, cleared);
  const sortedGaps = [...gaps].sort((x, y) => x - y);
  const { verdict, why } = M.verdictOf(run.first.gap, run.second.gap, placebo);
  const lastRanks = new Map(rankings[length - 1].map((r, k) => [r.symbol, k + 1]));
  const out = {
    ...base,
    verdict,
    why,
    void: verdict === "VOID" ? why : null,
    from: run.whole.from,
    to: run.whole.to,
    split: run.second.from,
    run,
    doubleCost: { ...dblRun, clearsBar: M.clearsBar(dblRun.first.gap, dblRun.second.gap) },
    holding: M.holdingStats(real.completed, real.open),
    placebo: { ...placebo, medianGap: M.quantile(sortedGaps, 0.5) },
    lastHoldings: (real.last?.holdings ?? [])
      .map((h) => ({ symbol: h.symbol, sector: h.sector, bought: h.bought }))
      .sort((a, b) => (lastRanks.get(a.symbol) ?? 1e9) - (lastRanks.get(b.symbol) ?? 1e9)),
  };
  out.headline = headline(out);
  return { out, run, dblRun, placebo, avgRanked };
}

function logRun(series, out, run, dblRun, placebo) {
  const { verdict, why } = out;
  const line =(label, b) => console.log(`${label.padEnd(12)} ${b.months} mo  port ${pct(b.portfolio.yearly)}/yr swing ${pct(b.portfolio.swing)} fall ${pct(b.portfolio.worstFall)} | yard ${pct(b.yardstick.yearly)}/yr swing ${pct(b.yardstick.swing)} fall ${pct(b.yardstick.worstFall)} | gap ${pct(b.gap.mean, 2)}/mo t ${b.gap.t.toFixed(2)} ahead ${pct(b.ahead, 0)}`);
  console.log(`\n${series.size} stocks, ${out.from} to ${out.to}, split at ${out.split}.`);
  line("whole", run.whole);
  line("first half", run.first);
  line("second half", run.second);
  line("last 5 yrs", run.recent);
  line("2x cost", dblRun.whole);
  console.log(`2x cost halves t ${dblRun.first.gap.t.toFixed(2)} / ${dblRun.second.gap.t.toFixed(2)}`);
  console.log(`trades/yr ${run.tradesPerYear.toFixed(1)}, turnover/yr ${pct(run.turnoverPerYear, 0)}, cost/yr ${pct(run.costPerYear, 2)}`);
  console.log(`holding: ${JSON.stringify(out.holding)}`);
  console.log(`placebo: beaten ${pct(placebo.beaten)}, p95 ${pct(placebo.p95 ?? 0, 2)}/mo, cleared ${placebo.cleared}/${placebo.draws}`);
  console.log(`VERDICT ${verdict}: ${why}`);
  console.log(out.headline);
}

// ---------------------------------------------------------------------------
// Amendment 1 (register 2026-12-02-model-stock-portfolio, field amendment1):
// the same history test run once more on a complete monthly price file.
//
//   node --experimental-strip-types scripts/backtest-model-portfolio.mjs --monthly-full
//
// Writes src/lib/model-portfolio-monthly-results.ts. Never touches
// src/lib/model-portfolio-results.ts (the first run stays on the page).
//
// Choices fixed here BEFORE any repaired price was read, never changed after:
//  A1. Request: query1.finance.yahoo.com /v8/finance/chart/<symbol>,
//      interval=1mo, period1=0, period2=<the run's start time>, events=div,splits.
//      Why not range=max: one probe (MSFT, range=max, interval=1mo, made before
//      any other request of this run) came back with meta.dataGranularity "3mo",
//      i.e. one price every third month: the very flaw the amendment repairs. A
//      second MSFT probe with period1=0 came back "1mo" back to 1986. Both ask
//      for "monthly, as far back as it goes"; only the second delivers it. The
//      range=max probe is kept at data/cache/monthly-full-rangemax-probe-MSFT.json.
//  A2. Politeness: at most 2 requests in flight, a 300 ms pause after each pair,
//      User-Agent "Mozilla/5.0 (compatible; PulseDesk/1.0)". A 403, a 429 or a
//      web page stops the download for good; no other client or host is tried;
//      no new result is written and the first run stays the only result.
//  A3. Every raw response body is saved at data/cache/monthly-full-raw/<symbol>.json
//      (non-200 answers as {"__status": n}), so a re-run needs no network.
//  A4. Parsing, the 24-month minimum, the 2000-01 start and dropping the newest
//      (unfinished) month are exactly the first run's (parseMonthly,
//      buildCalendar). The parsed file is data/cache/monthly-full.json.
//  A5. The monthly check: among stocks in the file, how many have fewer than 12
//      closes in the last 13 calendar month-ends (reported, for the new file and
//      for the first run's file). Also reported: how many responses said a
//      granularity other than "1mo".
//  A6. "Still missing months": a stock with no close at any calendar month-end
//      from its first calendar month-end to the last calendar month-end is left
//      out of the test and counted. No gap is filled.
//  A7. "Stocks ranked on average per month": the mean count of ranked stocks
//      over the month-ends the rule acts at, computed for each run the same way
//      (the first run's from data/cache/monthly.json with no simulation).
//  A8. The test itself: runHistoryTest above, unchanged; the same rule, seed,
//      costs, yardstick, halves, bar and placebo.
export const FULL_INTERVAL = "1mo";

/** The amendment's request URL (choice A1). */
export function fullUrl(symbol, period2) {
  return `https://${HOST}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${FULL_INTERVAL}&period1=0&period2=${period2}&events=div%2Csplits`;
}

/** Stocks with fewer than `need` closes in the calendar's last `span` month-ends (choice A5). */
export function fewInLast(raw, calendar, span = 13, need = 12) {
  const last = calendar.slice(-span);
  let n = 0;
  for (const byMonth of raw.values()) if (last.filter((m) => byMonth.has(m)).length < need) n += 1;
  return n;
}

/** Choice A6: true when the stock lacks a close at some calendar month-end between its first one and the last. */
export function missingMonths(byMonth, calendar) {
  const first = calendar.findIndex((m) => byMonth.has(m));
  if (first < 0) return true;
  for (let i = first; i < calendar.length; i++) if (!byMonth.has(calendar[i])) return true;
  return false;
}

/** Split the file into complete stocks and the count left out (choice A6). */
export function keepComplete(raw, calendar) {
  const kept = new Map();
  const left = [];
  for (const [symbol, byMonth] of raw) {
    if (missingMonths(byMonth, calendar)) left.push(symbol);
    else kept.set(symbol, byMonth);
  }
  return { kept, left };
}

const firstLine = (cmp) =>
  cmp.agree
    ? `Both runs give the same verdict: ${cmp.second.verdict}.`
    : `The two runs disagree: the first run (on a price file missing two months in three for about a quarter of the stocks) said ${cmp.first.verdict}; the second run, on complete monthly prices and the result of record, says ${cmp.second.verdict}.`;

/** The side-by-side block of the two runs. */
export function compare(first, firstAvgRanked, second, secondAvgRanked) {
  const pick = (r, avg) => ({
    verdict: r.verdict,
    why: r.why,
    headline: r.headline,
    source: r.source,
    stocks: r.stocks,
    avgRanked: avg,
    from: r.from,
    to: r.to,
    split: r.split,
    portfolioYearly: r.run?.whole.portfolio.yearly ?? null,
    yardstickYearly: r.run?.whole.yardstick.yearly ?? null,
    portfolioWorstFall: r.run?.whole.portfolio.worstFall ?? null,
    yardstickWorstFall: r.run?.whole.yardstick.worstFall ?? null,
    gapPerMonth: r.run?.whole.gap.mean ?? null,
    firstHalfT: r.run?.first.gap.t ?? null,
    secondHalfT: r.run?.second.gap.t ?? null,
    placeboBeaten: r.placebo?.beaten ?? null,
  });
  const out = { agree: first.verdict === second.verdict, first: pick(first, firstAvgRanked), second: pick(second, secondAvgRanked) };
  out.firstLine = firstLine(out);
  return out;
}

async function fetchFull(symbols, rawDir, period2) {
  let refused = null;
  let fetched = 0;
  const one = async (symbol) => {
    const file = `${rawDir}${encodeURIComponent(symbol)}.json`;
    if (existsSync(file) || refused) return;
    const res = await fetch(fullUrl(symbol, period2), { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(25000) });
    fetched += 1;
    if (isRefusal(res.status, res.headers.get("content-type"))) {
      await res.body?.cancel().catch(() => {});
      refused = `${HOST} refused a request for ${symbol} (${res.status}, ${res.headers.get("content-type")})`;
      return;
    }
    const text = await res.text();
    writeFileSync(file, res.ok ? text : JSON.stringify({ __status: res.status }));
  };
  for (let i = 0; i < symbols.length && !refused; i += 2) {
    const pair = symbols.slice(i, i + 2);
    const todo = pair.filter((s) => !existsSync(`${rawDir}${encodeURIComponent(s)}.json`));
    await Promise.all(pair.map((s) => one(s).catch((e) => console.log(`${s}: ${e?.message ?? e}`))));
    if (todo.length) await new Promise((r) => setTimeout(r, 300));
    if (i % 200 === 0) console.log(`${i}/${symbols.length} (${fetched} fetched)`);
  }
  return { refused, fetched };
}

async function mainMonthlyFull() {
  const at = (p) => new URL(p, import.meta.url).href;
  const { universe } = await import(at("../src/lib/universe-data.ts"));
  const M = await import(at("../src/lib/model-portfolio.ts"));
  const { modelPortfolioResults: first } = await import(at("../src/lib/model-portfolio-results.ts"));
  const R = M.MODEL_RULE;
  const sectorOf = new Map(universe.markets.map((m) => [m.s, m.sec]));
  const cacheDir = fileURLToPath(new URL("../data/cache/", import.meta.url));
  const rawDir = `${cacheDir}monthly-full-raw/`;
  if (!existsSync(rawDir)) mkdirSync(rawDir, { recursive: true });
  const symbols = universe.markets.map((m) => m.s);
  const period2 = Math.floor(Date.now() / 1000);
  const got = await fetchFull(symbols, rawDir, period2);
  if (got.refused) {
    console.log(`STOPPED: ${got.refused}. No second client is tried; no new result is written; the first run stays the only result.`);
    process.exitCode = 2;
    return;
  }

  // Parse every saved response exactly as the first run parses (choice A4).
  const raw = new Map();
  const months = new Set();
  let notOk = 0;
  let unreadable = 0;
  let under24 = 0;
  const granularity = {};
  let readFrom = null;
  for (const symbol of symbols) {
    const file = `${rawDir}${encodeURIComponent(symbol)}.json`;
    if (!existsSync(file)) { unreadable += 1; continue; }
    let json;
    try { json = JSON.parse(readFileSync(file, "utf8")); } catch { unreadable += 1; continue; }
    if (json?.__status) { notOk += 1; continue; }
    const g = json?.chart?.result?.[0]?.meta?.dataGranularity ?? "none";
    granularity[g] = (granularity[g] ?? 0) + 1;
    const mt = statSync(file).mtimeMs;
    if (readFrom == null || mt < readFrom) readFrom = mt;
    const byMonth = parseMonthly(json);
    if (byMonth.size >= 24) {
      raw.set(symbol, byMonth);
      for (const m of byMonth.keys()) months.add(m);
    } else under24 += 1;
  }
  writeFileSync(`${cacheDir}monthly-full.json`, JSON.stringify(Object.fromEntries([...raw].map(([s, b]) => [s, [...b]]))));

  const calendar = buildCalendar(months);
  const fewNew = fewInLast(raw, calendar);
  const { kept, left } = keepComplete(raw, calendar);
  const series = alignSeries(kept, calendar);

  // The first run's file, for the same check and its stocks ranked per month (choice A5, A7).
  const oldRaw = new Map();
  const oldMonths = new Set();
  for (const [symbol, entries] of Object.entries(JSON.parse(readFileSync(`${cacheDir}monthly.json`, "utf8")))) {
    oldRaw.set(symbol, new Map(entries));
    for (const [m] of entries) oldMonths.add(m);
  }
  const oldCalendar = buildCalendar(oldMonths);
  const fewOld = fewInLast(oldRaw, oldCalendar);
  const firstAvgRanked = rankedMonths(M, alignSeries(oldRaw, oldCalendar), oldCalendar, sectorOf).avgRanked;

  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  const monthlyCheck = {
    listed: symbols.length,
    notFound: notOk,
    unreadable,
    fewerThan24Months: under24,
    inFile: raw.size,
    granularity,
    lastThirteen: [calendar.at(-13) ?? null, calendar.at(-1) ?? null],
    fewerThan12OfLast13: fewNew,
    firstRunFile: { stocks: oldRaw.size, lastThirteen: [oldCalendar.at(-13) ?? null, oldCalendar.at(-1) ?? null], fewerThan12OfLast13: fewOld },
    leftOutMissingMonths: left.length,
    leftOutSymbols: left.sort(),
    used: series.size,
  };
  const base = {
    registerId: R.registerId,
    amendment: "amendment1",
    generatedAt: new Date().toISOString(),
    source: `${HOST} monthly chart feed with dividends (interval 1mo, from the earliest month), read ${readFrom ? day(readFrom) : day(Date.now())}`,
    stocks: series.size,
    seed: R.seed,
    cost: R.cost,
    survivorNote: first.survivorNote,
    notes: [
      ...first.notes,
      `Every stock has a price at every month-end from its first one on. ${left.length} stocks still missing a month were left out of this run.`,
    ],
  };
  const write = (out) => {
    const header = `// Generated by scripts/backtest-model-portfolio.mjs --monthly-full. Do not edit by hand.
// The history test registered as research/register.json entry ${R.registerId}, run again under its amendment1
// on a complete monthly price file. This is the result of record; the first run stays in model-portfolio-results.ts.
import type { ModelPortfolioResults, ModelVerdict } from "./model-portfolio.ts";

export type ModelRunSummary = {
  verdict: ModelVerdict;
  why: string;
  headline: string;
  source: string;
  stocks: number;
  avgRanked: number;
  from: string | null;
  to: string | null;
  split: string | null;
  portfolioYearly: number | null;
  yardstickYearly: number | null;
  portfolioWorstFall: number | null;
  yardstickWorstFall: number | null;
  gapPerMonth: number | null;
  firstHalfT: number | null;
  secondHalfT: number | null;
  placeboBeaten: number | null;
};

export type ModelPortfolioMonthlyResults = ModelPortfolioResults & {
  amendment: string;
  monthlyCheck: {
    listed: number;
    notFound: number;
    unreadable: number;
    fewerThan24Months: number;
    inFile: number;
    granularity: Record<string, number>;
    lastThirteen: [string | null, string | null];
    fewerThan12OfLast13: number;
    firstRunFile: { stocks: number; lastThirteen: [string | null, string | null]; fewerThan12OfLast13: number };
    leftOutMissingMonths: number;
    leftOutSymbols: string[];
    used: number;
  };
  comparedWithFirst: { agree: boolean; firstLine: string; first: ModelRunSummary; second: ModelRunSummary };
};

export const modelPortfolioMonthlyResults: ModelPortfolioMonthlyResults = `;
    const target = fileURLToPath(new URL("../src/lib/model-portfolio-monthly-results.ts", import.meta.url));
    writeFileSync(target, `${header}${JSON.stringify(out, null, 1)};\n`);
    console.log(`Wrote ${target}`);
  };
  console.log(`monthly check: ${JSON.stringify({ ...monthlyCheck, leftOutSymbols: monthlyCheck.leftOutSymbols.length })}`);

  if (series.size < 500) {
    const why = `only ${series.size} stocks had complete monthly prices`;
    const out = { ...base, monthlyCheck, verdict: "VOID", why, void: why, from: null, to: null, split: null, run: null, doubleCost: null, holding: null, placebo: null, lastHoldings: [] };
    out.headline = headline(out);
    out.comparedWithFirst = compare(first, firstAvgRanked, out, 0);
    write(out);
    return;
  }
  const { out: tested, run, dblRun, placebo, avgRanked } = runHistoryTest(M, series, calendar, sectorOf, base);
  const out = { ...tested, monthlyCheck };
  out.comparedWithFirst = compare(first, firstAvgRanked, out, avgRanked);
  write(out);
  logRun(series, out, run, dblRun, placebo);
  console.log(`stocks ranked per month on average: first ${firstAvgRanked.toFixed(1)}, second ${avgRanked.toFixed(1)}`);
  console.log(out.comparedWithFirst.firstLine);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes("--monthly-full")) await mainMonthlyFull();
  else await main();
}
