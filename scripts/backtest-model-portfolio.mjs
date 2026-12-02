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

  // Rankings, returns and the yardstick for every month-end the rule acts at.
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
  write(out);

  const line = (label, b) => console.log(`${label.padEnd(12)} ${b.months} mo  port ${pct(b.portfolio.yearly)}/yr swing ${pct(b.portfolio.swing)} fall ${pct(b.portfolio.worstFall)} | yard ${pct(b.yardstick.yearly)}/yr swing ${pct(b.yardstick.swing)} fall ${pct(b.yardstick.worstFall)} | gap ${pct(b.gap.mean, 2)}/mo t ${b.gap.t.toFixed(2)} ahead ${pct(b.ahead, 0)}`);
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
