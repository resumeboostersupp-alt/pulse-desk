// Scores each stock-selection rule on the whole universe and writes the result
// to src/lib/factor-results.ts.
//
//   npm run backtest:factors
//
// Every month for ten years, each rule ranks every stock on closes up to that
// month and its top tenth is held, equally weighted, for the next month. The
// yardstick is every stock in the universe held equally over the same month.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => new URL(p, import.meta.url).href;
const { universe } = await import(at("../src/lib/universe-data.ts"));
const { FACTORS, topTenth, factorVerdict } = await import(at("../src/lib/factors.ts"));
const { curveOf } = await import(at("../src/lib/trend.ts"));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const symbols = universe.markets.map((m) => m.s);
const raw = new Map();
const months = new Set();
// One request per stock for its whole monthly history, with dividends folded
// in. Slower than the bundled feed but it reaches back decades instead of ten
// years, which is what a test of a monthly rule needs.
let refused = false;
async function monthly(symbol) {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1mo&range=max`, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(25000) });
  if (res.status === 429 || res.status === 403) {
    refused = true;
    return;
  }
  if (!res.ok) return;
  const r = (await res.json()).chart?.result?.[0];
  const adj = r?.indicators?.adjclose?.[0]?.adjclose ?? r?.indicators?.quote?.[0]?.close ?? [];
  const byMonth = new Map();
  (r?.timestamp ?? []).forEach((stamp, k) => {
    const c = adj[k];
    if (c != null && Number.isFinite(c) && c > 0) byMonth.set(new Date(stamp * 1000).toISOString().slice(0, 7), c);
  });
  if (byMonth.size >= 24) {
    raw.set(symbol, byMonth);
    for (const m of byMonth.keys()) months.add(m);
  }
}
// The download takes several minutes, so it is kept for a day and a half.
// Trying another rule then costs seconds, not thousands of requests.
const cacheDir = fileURLToPath(new URL("../data/cache/", import.meta.url));
const cacheFile = `${cacheDir}monthly.json`;
if (existsSync(cacheFile) && Date.now() - statSync(cacheFile).mtimeMs < 36 * 3600 * 1000) {
  for (const [symbol, entries] of Object.entries(JSON.parse(readFileSync(cacheFile, "utf8")))) {
    raw.set(symbol, new Map(entries));
    for (const [m] of entries) months.add(m);
  }
  console.log(`Using the monthly history saved ${Math.round((Date.now() - statSync(cacheFile).mtimeMs) / 3600000)} hours ago.`);
} else {
  for (let i = 0; i < symbols.length && !refused; i += 6) {
    await Promise.all(symbols.slice(i, i + 6).map((symbol) => monthly(symbol).catch(() => {})));
    if ((i / 6) % 40 === 0) process.stdout.write(".");
    await sleep(220);
  }
  if (refused) throw new Error("Yahoo refused the request. Stop and try again later.");
  if (!existsSync(cacheDir)) mkdirSync(cacheDir, { recursive: true });
  writeFileSync(cacheFile, JSON.stringify(Object.fromEntries([...raw].map(([symbol, byMonth]) => [symbol, [...byMonth]]))));
}
// The current month is not finished, so it is neither read nor judged.
const FROM = "2000-01";
const calendar = [...months].sort().filter((m) => m >= FROM).slice(0, -1);
const series = new Map([...raw].map(([symbol, byMonth]) => [symbol, calendar.map((m) => byMonth.get(m) ?? null)]));

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const half = (cases) => {
  const gaps = cases.map((c) => c.top - c.all);
  const gap = mean(gaps);
  const variance = gaps.reduce((a, b) => a + (b - gap) ** 2, 0) / Math.max(1, gaps.length - 1);
  const se = Math.sqrt(variance / Math.max(1, gaps.length));
  return { months: cases.length, top: mean(cases.map((c) => c.top)), all: mean(cases.map((c) => c.all)), gap, t: se > 0 ? gap / se : 0 };
};

const results = [];
for (const factor of FACTORS) {
  const cases = [];
  for (let i = 12; i + 1 < calendar.length; i++) {
    const picks = topTenth(factor, series, i);
    const next = (symbol) => {
      const closes = series.get(symbol);
      return closes[i] != null && closes[i + 1] != null ? closes[i + 1] / closes[i] - 1 : null;
    };
    const topReturns = picks.map((p) => next(p.symbol)).filter((r) => r != null);
    const allReturns = [...series.keys()].map(next).filter((r) => r != null);
    if (topReturns.length < 20 || allReturns.length < 200) continue;
    cases.push({ month: calendar[i + 1], top: mean(topReturns), all: mean(allReturns) });
  }
  const cut = Math.floor(cases.length / 2);
  const first = half(cases.slice(0, cut));
  const second = half(cases.slice(cut));
  const top = curveOf(cases.map((c) => c.top));
  const all = curveOf(cases.map((c) => c.all));
  results.push({
    id: factor.id,
    months: cases.length,
    first,
    second,
    top: { yearly: top.yearly, swing: top.swing, worstFall: top.worstFall },
    all: { yearly: all.yearly, swing: all.swing, worstFall: all.worstFall },
    winMonths: cases.filter((c) => c.top > c.all).length / Math.max(1, cases.length),
    verdict: factorVerdict(first, second),
    recent: [60, 36].map((span) => ({ span, ...half(cases.slice(-span)) })),
  });
}

// One more, written down before it was scored: twelve-month winners, but only
// in months when the average stock is itself above its ten-month average.
// Momentum is known to do worst when the whole market is falling and then snaps back.
{
  const factor = FACTORS[0];
  const cases = [];
  const index = [1];
  for (let i = 0; i + 1 < calendar.length; i++) {
    const moves = [...series.values()].map((c) => (c[i] != null && c[i + 1] != null ? c[i + 1] / c[i] - 1 : null)).filter((r) => r != null);
    index.push(index[i] * (1 + (moves.length ? mean(moves) : 0)));
  }
  for (let i = 12; i + 1 < calendar.length; i++) {
    const next = (symbol) => {
      const closes = series.get(symbol);
      return closes[i] != null && closes[i + 1] != null ? closes[i + 1] / closes[i] - 1 : null;
    };
    const allReturns = [...series.keys()].map(next).filter((r) => r != null);
    if (allReturns.length < 200) continue;
    const marketUp = index[i] > mean(index.slice(i - 9, i + 1));
    const picks = marketUp ? topTenth(factor, series, i).map((p) => next(p.symbol)).filter((r) => r != null) : [];
    // Out of the market's uptrend the rule holds the average stock, so its edge that month is zero.
    cases.push({ month: calendar[i + 1], top: picks.length >= 20 ? mean(picks) : mean(allReturns), all: mean(allReturns) });
  }
  const cut = Math.floor(cases.length / 2);
  const first = half(cases.slice(0, cut));
  const second = half(cases.slice(cut));
  const top = curveOf(cases.map((c) => c.top));
  const all = curveOf(cases.map((c) => c.all));
  results.push({ id: "momentum+market", months: cases.length, first, second, top: { yearly: top.yearly, swing: top.swing, worstFall: top.worstFall }, all: { yearly: all.yearly, swing: all.swing, worstFall: all.worstFall }, winMonths: cases.filter((c) => c.top > c.all).length / Math.max(1, cases.length), verdict: factorVerdict(first, second), recent: [60, 36].map((span) => ({ span, ...half(cases.slice(-span)) })) });
}

// And one for the page's sake: the same rule, but taking the top tenth inside
// each sector, so the list is not all one industry. Written down before scoring.
{
  const factor = FACTORS[0];
  const sectorOf = new Map(universe.markets.map((m) => [m.s, m.sec]));
  const bySector = new Map();
  for (const [symbol, closes] of series) {
    const sector = sectorOf.get(symbol) ?? "Other";
    if (!bySector.has(sector)) bySector.set(sector, new Map());
    bySector.get(sector).set(symbol, closes);
  }
  const cases = [];
  for (let i = 12; i + 1 < calendar.length; i++) {
    const next = (symbol) => {
      const closes = series.get(symbol);
      return closes[i] != null && closes[i + 1] != null ? closes[i + 1] / closes[i] - 1 : null;
    };
    const picks = [];
    for (const group of bySector.values()) if (group.size >= 20) picks.push(...topTenth(factor, group, i).map((p) => p.symbol));
    const topReturns = picks.map(next).filter((r) => r != null);
    const allReturns = [...series.keys()].map(next).filter((r) => r != null);
    if (topReturns.length < 20 || allReturns.length < 200) continue;
    cases.push({ month: calendar[i + 1], top: mean(topReturns), all: mean(allReturns) });
  }
  const cut = Math.floor(cases.length / 2);
  const first = half(cases.slice(0, cut));
  const second = half(cases.slice(cut));
  const top = curveOf(cases.map((c) => c.top));
  const all = curveOf(cases.map((c) => c.all));
  results.push({ id: "momentum+sectors", months: cases.length, first, second, top: { yearly: top.yearly, swing: top.swing, worstFall: top.worstFall }, all: { yearly: all.yearly, swing: all.swing, worstFall: all.worstFall }, winMonths: cases.filter((c) => c.top > c.all).length / Math.max(1, cases.length), verdict: factorVerdict(first, second), recent: [60, 36].map((span) => ({ span, ...half(cases.slice(-span)) })) });
}

const out = {
  generatedAt: new Date().toISOString(),
  stocks: series.size,
  from: calendar[13],
  to: calendar.at(-1),
  notes: [
    "The stocks are today's survivors worth $1 billion or more. Companies that shrank or failed are missing, which lifts every return here and can flatter a rule that picks recent winners.",
    "Prices include dividends. The number of stocks grows over the years as companies list.",
    "No trading cost is charged. A top tenth that changes every month is expensive to follow.",
    "The latest three and five years are shown separately because fewer failed companies are missing from recent history.",
  ],
  rows: results,
};
const header = `// Generated by \`npm run backtest:factors\` (scripts/backtest-factors.mjs). Do not edit by hand.
import type { FactorResult } from "./factors.ts";

export const factorResults: { generatedAt: string; stocks: number; from: string; to: string; notes: string[]; rows: FactorResult[] } = `;
const target = fileURLToPath(new URL("../src/lib/factor-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out)};\n`);

const pc = (x) => `${(100 * x).toFixed(1)}%`.padStart(7);
console.log(`\n\n${series.size} stocks, ${out.from} to ${out.to}.\n`);
for (const r of results) {
  console.log(`${r.id.padEnd(16)} ${r.months} months  top-minus-average/mo: 1st ${pc(r.first.gap)} (t ${r.first.t.toFixed(1)})  2nd ${pc(r.second.gap)} (t ${r.second.t.toFixed(1)})  | top ${pc(r.top.yearly)}/yr fall ${pc(r.top.worstFall)}  all ${pc(r.all.yearly)}/yr fall ${pc(r.all.worstFall)}  beat avg ${pc(r.winMonths)} of months  ${r.verdict}`);
}
console.log("\nLatest years only, where missing failed companies matter least:");
for (const r of results.filter((x) => x.id.startsWith("momentum"))) console.log(`  ${r.id.padEnd(16)} ${r.recent.map((w) => `last ${w.span} months ${pc(w.gap)} (t ${w.t.toFixed(1)})`).join("   ")}`);
console.log(`\nWrote ${target}`);
