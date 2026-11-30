// Stress-tests the one rule on this site that holds funds: keep a fund only
// while it is in an uptrend. Is the result a property of the idea, or of the
// one setting that happened to be chosen?
//
//   npm run compare:fundtrend
//
// Nine funds, month by month since 2007, equal amounts. Each row changes one
// thing: how the uptrend is read, or what the idle money earns. A rule that
// only works at one setting is not to be trusted; one that gives much the
// same answer at every setting is. Writes src/lib/fund-trend-results.ts.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => new URL(p, import.meta.url).href;
const { PORTFOLIO_ASSETS } = await import(at("../src/lib/portfolio.ts"));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function adjusted(symbol) {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&period1=0&period2=${Math.floor(Date.now() / 1000)}`, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(30000) });
  if (res.status === 429 || res.status === 403) throw new Error("Yahoo refused the request. Stop and try again later.");
  if (!res.ok) throw new Error(`Yahoo ${res.status} for ${symbol}`);
  const r = (await res.json()).chart.result[0];
  const adj = r.indicators.adjclose?.[0]?.adjclose ?? [];
  const out = new Map();
  r.timestamp.forEach((stamp, i) => {
    if (adj[i] != null && Number.isFinite(adj[i]) && adj[i] > 0) out.set(new Date(stamp * 1000).toISOString().slice(0, 10), adj[i]);
  });
  return out;
}

// BIL holds one-to-three-month Treasury bills: what idle money really earns.
const CASH = "BIL";
const symbols = [...PORTFOLIO_ASSETS.map(([s]) => s), CASH];
const maps = [];
for (const symbol of symbols) {
  maps.push(await adjusted(symbol));
  await sleep(300);
}
const days = [...maps[0].keys()].filter((d) => maps.every((m) => m.has(d))).sort();
// Month-end closes for every fund on the days they all traded. The running month is left out.
const ends = [];
days.forEach((d, i) => {
  if (i + 1 < days.length && days[i + 1].slice(0, 7) !== d.slice(0, 7)) ends.push(d);
});
const month = maps.map((m) => ends.map((d) => m.get(d)));
const funds = month.slice(0, -1);
const cash = month.at(-1);
const labels = ends.map((d) => d.slice(0, 7));

const avg = (list) => list.reduce((a, b) => a + b, 0) / list.length;
/** Ways of reading an uptrend from month-end closes up to and including index i. */
const READS = [
  { id: "ma6", label: "Above its 6-month average", need: 6, up: (c, i) => c[i] > avg(c.slice(i - 5, i + 1)) },
  { id: "ma8", label: "Above its 8-month average", need: 8, up: (c, i) => c[i] > avg(c.slice(i - 7, i + 1)) },
  { id: "ma10", label: "Above its 10-month average", need: 10, up: (c, i) => c[i] > avg(c.slice(i - 9, i + 1)) },
  { id: "ma12", label: "Above its 12-month average", need: 12, up: (c, i) => c[i] > avg(c.slice(i - 11, i + 1)) },
  { id: "ret6", label: "Higher than 6 months ago", need: 7, up: (c, i) => c[i] > c[i - 6] },
  { id: "ret12", label: "Higher than 12 months ago", need: 13, up: (c, i) => c[i] > c[i - 12] },
];
const START = 13;

function run(read, cashEarns) {
  const returns = [];
  let invested = 0;
  let switches = 0;
  let before = null;
  for (let i = START; i + 1 < ends.length; i++) {
    const held = funds.map((c) => (read ? read.up(c, i) : true));
    const share = 1 / funds.length;
    let r = 0;
    held.forEach((on, k) => {
      r += share * (on ? funds[k][i + 1] / funds[k][i] - 1 : cashEarns ? cash[i + 1] / cash[i] - 1 : 0);
    });
    returns.push(r);
    invested += held.filter(Boolean).length / funds.length;
    if (before) switches += held.filter((on, k) => on !== before[k]).length;
    before = held;
  }
  return { returns, invested: invested / returns.length, switchesPerYear: (switches / returns.length) * 12 };
}

const stats = (returns) => {
  let level = 1;
  let peak = 1;
  let worst = 0;
  for (const r of returns) {
    level *= 1 + r;
    peak = Math.max(peak, level);
    worst = Math.min(worst, level / peak - 1);
  }
  const m = avg(returns);
  const swing = Math.sqrt((returns.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, returns.length - 1)) * 12);
  // Compounded: what the money actually grew at.
  const yearly = level ** (12 / returns.length) - 1;
  return { yearly, swing, worstFall: worst, ratio: swing > 0 ? yearly / swing : 0 };
};
const describe = (id, label, result) => {
  const cut = Math.floor(result.returns.length / 2);
  return { id, label, invested: result.invested, switchesPerYear: result.switchesPerYear, all: stats(result.returns), first: stats(result.returns.slice(0, cut)), second: stats(result.returns.slice(cut)) };
};

const always = describe("always", "Always hold all nine", run(null, true));
// The usual yardstick, over the same months: sixty percent US stocks, forty percent 7-10 year Treasuries, re-set monthly.
const spy = symbols.indexOf("SPY");
const ief = symbols.indexOf("IEF");
const sixtyReturns = [];
for (let i = START; i + 1 < ends.length; i++) sixtyReturns.push(0.6 * (funds[spy][i + 1] / funds[spy][i] - 1) + 0.4 * (funds[ief][i + 1] / funds[ief][i] - 1));
const sixty = describe("sixty", "60% US stocks, 40% Treasuries", { returns: sixtyReturns, invested: 1, switchesPerYear: 0 });
const rows = [always];
for (const read of READS) rows.push(describe(read.id, read.label, run(read, true)));
// The setting in use, with idle money earning nothing: how it was first scored.
const zero = describe("ma10-zero", "10-month average, idle money earning nothing", run(READS.find((r) => r.id === "ma10"), false));

const trendRows = rows.filter((row) => row.id !== "always");
const falls = trendRows.map((row) => row.all.worstFall);
const out = {
  generatedAt: new Date().toISOString(),
  from: labels[START + 1],
  to: labels.at(-1),
  months: always.all ? run(null, true).returns.length : 0,
  funds: funds.length,
  cash: CASH,
  rows,
  zero,
  sixty,
  // The whole point: does every way of reading the trend cut the worst fall, in both halves?
  robust: trendRows.every((row) => row.first.worstFall > always.first.worstFall && row.second.worstFall > always.second.worstFall),
  fallRange: [Math.min(...falls), Math.max(...falls)],
  yearlyRange: [Math.min(...trendRows.map((row) => row.all.yearly)), Math.max(...trendRows.map((row) => row.all.yearly))],
  betterReturn: trendRows.filter((row) => row.first.yearly > always.first.yearly && row.second.yearly > always.second.yearly).length,
};
const header = `// Generated by \`npm run compare:fundtrend\` (scripts/compare-fund-trend.mjs). Do not edit by hand.
export type FundTrendStats = { yearly: number; swing: number; worstFall: number; ratio: number };
export type FundTrendRow = { id: string; label: string; invested: number; switchesPerYear: number; all: FundTrendStats; first: FundTrendStats; second: FundTrendStats };

export const fundTrendResults: { generatedAt: string; from: string; to: string; months: number; funds: number; cash: string; rows: FundTrendRow[]; zero: FundTrendRow; sixty: FundTrendRow; robust: boolean; fallRange: number[]; yearlyRange: number[]; betterReturn: number } = `;
const target = fileURLToPath(new URL("../src/lib/fund-trend-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out)};\n`);

const pc = (x) => `${(100 * x).toFixed(1)}%`.padStart(7);
console.log(`${out.funds} funds, ${out.from} to ${out.to}, ${out.months} months. Compounded yearly return, worst fall, return per unit of swing.\n`);
for (const r of [sixty, ...rows, zero]) console.log(`${r.label.padEnd(46)} ${pc(r.all.yearly)}/yr fall ${pc(r.all.worstFall)} ratio ${r.all.ratio.toFixed(2)} | 1st ${pc(r.first.yearly)} fall ${pc(r.first.worstFall)} | 2nd ${pc(r.second.yearly)} fall ${pc(r.second.worstFall)} | invested ${pc(r.invested)} switches/yr ${r.switchesPerYear.toFixed(1)}`);
console.log(`\nEvery reading cut the worst fall in both halves: ${out.robust}. Readings that also earned more in both halves: ${out.betterReturn} of ${trendRows.length}.`);
console.log(`Wrote ${target}`);
