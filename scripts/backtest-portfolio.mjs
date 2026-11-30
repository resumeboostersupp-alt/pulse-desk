// Scores five portfolio rules across nine funds, month by month, and checks
// how well the portfolio's risk could be forecast.
//
//   npm run backtest:portfolio
//
// Each month-end the rule sets its weights from what was known that day; the
// weights are then held for the next month. Prices include dividends.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => new URL(p, import.meta.url).href;
const { PORTFOLIO_ASSETS, RULES, weightsFor, dailySwing, aboveTenMonth, portfolioSwing } = await import(at("../src/lib/portfolio.ts"));
const { curveOf } = await import(at("../src/lib/trend.ts"));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function adjusted(symbol) {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&period1=0&period2=${Math.floor(Date.now() / 1000)}`, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`Yahoo ${res.status} for ${symbol}`);
  const r = (await res.json()).chart.result[0];
  const adj = r.indicators.adjclose?.[0]?.adjclose ?? [];
  const out = new Map();
  r.timestamp.forEach((stamp, i) => {
    if (adj[i] != null && Number.isFinite(adj[i]) && adj[i] > 0) out.set(new Date(stamp * 1000).toISOString().slice(0, 10), adj[i]);
  });
  return out;
}

const symbols = PORTFOLIO_ASSETS.map(([s]) => s);
const maps = [];
for (const symbol of symbols) {
  maps.push(await adjusted(symbol));
  await sleep(300);
}
// Only days every fund traded, and never the newest day, which may be unfinished.
const days = [...maps[0].keys()].filter((d) => maps.every((m) => m.has(d))).sort().slice(0, -1);
const closes = maps.map((m) => days.map((d) => m.get(d)));
const monthEnd = [];
days.forEach((d, i) => {
  if (i + 1 === days.length || days[i + 1].slice(0, 7) !== d.slice(0, 7)) monthEnd.push(i);
});
monthEnd.pop(); // the current month is not finished

const series = Object.fromEntries(RULES.map((rule) => [rule.id, []]));
const invested = Object.fromEntries(RULES.map((rule) => [rule.id, []]));
const forecasts = [];
for (let m = 10; m + 1 < monthEnd.length; m++) {
  const i = monthEnd[m];
  const j = monthEnd[m + 1];
  if (i < 61) continue;
  const state = symbols.map((symbol, k) => ({
    symbol,
    vol: dailySwing(closes[k], i, 60),
    up: aboveTenMonth(monthEnd.slice(0, m + 1).map((e) => closes[k][e])),
  }));
  for (const rule of RULES) {
    const w = weightsFor(rule.id, state);
    series[rule.id].push({ month: days[j].slice(0, 7), r: symbols.reduce((sum, symbol, k) => sum + w[symbol] * (closes[k][j] / closes[k][i] - 1), 0) });
    invested[rule.id].push(symbols.reduce((sum, symbol) => sum + w[symbol], 0));
  }
  // How well could next month's risk be forecast, for the equal-risk portfolio?
  const w = symbols.map((symbol) => weightsFor("parity", state)[symbol]);
  const window = (from, to) => symbols.map((_, k) => Array.from({ length: to - from }, (_, d) => closes[k][from + d + 1] / closes[k][from + d] - 1));
  const predicted = portfolioSwing(w, window(i - 60, i));
  const realized = portfolioSwing(w, window(i, j));
  if (predicted && realized) forecasts.push({ predicted, realized });
}

const score = (list) => {
  const c = curveOf(list.map((x) => x.r));
  return { yearly: c.yearly, swing: c.swing, ratio: c.ratio, worstFall: c.worstFall };
};
const cut = Math.floor(series.sixty.length / 2);
const yard = { first: score(series.sixty.slice(0, cut)), second: score(series.sixty.slice(cut)) };
const rows = RULES.map((rule) => {
  const first = score(series[rule.id].slice(0, cut));
  const second = score(series[rule.id].slice(cut));
  return {
    id: rule.id,
    all: score(series[rule.id]),
    first,
    second,
    invested: invested[rule.id].reduce((a, b) => a + b, 0) / invested[rule.id].length,
    verdict: rule.id === "sixty" ? "yardstick" : first.ratio > yard.first.ratio && second.ratio > yard.second.ratio ? "better than 60/40 in both halves" : "not better",
  };
});

// Risk forecast: how close was the predicted swing to what followed?
const ratios = forecasts.map((f) => f.realized / f.predicted).sort((a, b) => a - b);
const mp = forecasts.reduce((a, f) => a + f.predicted, 0) / forecasts.length;
const mr = forecasts.reduce((a, f) => a + f.realized, 0) / forecasts.length;
const corr = forecasts.reduce((a, f) => a + (f.predicted - mp) * (f.realized - mr), 0) / Math.sqrt(forecasts.reduce((a, f) => a + (f.predicted - mp) ** 2, 0) * forecasts.reduce((a, f) => a + (f.realized - mr) ** 2, 0));
const risk = {
  months: forecasts.length,
  correlation: corr,
  median: ratios[Math.floor(ratios.length / 2)],
  within30: ratios.filter((r) => r >= 0.7 && r <= 1.3).length / ratios.length,
  under: ratios.filter((r) => r > 1.3).length / ratios.length,
};

const out = { generatedAt: new Date().toISOString(), from: series.sixty[0].month, to: series.sixty.at(-1).month, months: series.sixty.length, split: series.sixty[cut].month, rows, risk };
const header = `// Generated by \`npm run backtest:portfolio\` (scripts/backtest-portfolio.mjs). Do not edit by hand.
import type { RuleScore } from "./portfolio.ts";

export const portfolioResults: {
  generatedAt: string;
  from: string;
  to: string;
  months: number;
  split: string;
  rows: RuleScore[];
  /** How well next month's swing was forecast for the equal-risk portfolio. */
  risk: { months: number; correlation: number; median: number; within30: number; under: number };
} = `;
const target = fileURLToPath(new URL("../src/lib/portfolio-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out)};\n`);

const pc = (x) => `${(100 * x).toFixed(1)}%`.padStart(7);
console.log(`\n${out.months} months, ${out.from} to ${out.to} (halves split at ${out.split}).\n`);
for (const r of rows) {
  console.log(`${r.id.padEnd(12)} all ${pc(r.all.yearly)}/yr swing ${pc(r.all.swing)} ratio ${r.all.ratio.toFixed(2)} fall ${pc(r.all.worstFall)} | 1st ratio ${r.first.ratio.toFixed(2)} fall ${pc(r.first.worstFall)} | 2nd ratio ${r.second.ratio.toFixed(2)} fall ${pc(r.second.worstFall)} | invested ${pc(r.invested)}  ${r.verdict}`);
}
console.log(`\nRisk forecast, ${risk.months} months: predicted and realized swing correlate ${risk.correlation.toFixed(2)}; realized was within 30% of predicted in ${pc(risk.within30)} of months, and more than 30% above it in ${pc(risk.under)}.`);
console.log(`\nWrote ${target}`);
