// Is there a better day to get into a fund, or a better way out, than the
// monthly trend check this site uses?
//
//   npm run backtest:fundtiming
//
// Registered in research/register.json (2026-11-30-fund-entry-exit) before any
// daily fund price was read for it. Three questions on the nine funds:
//   A. buying on a pullback inside an uptrend, against buying on any uptrend day
//   B. checking the trend every day, against once at month end
//   C. adding a 10% trailing stop to the monthly check
// Writes src/lib/fund-timing-results.ts.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => new URL(p, import.meta.url).href;
const { PORTFOLIO_ASSETS } = await import(at("../src/lib/portfolio.ts"));
const register = JSON.parse(readFileSync(fileURLToPath(new URL("../research/register.json", import.meta.url)), "utf8")).entries.find((e) => e.id === "2026-11-30-fund-entry-exit");
if (!register) throw new Error("The registered test is missing from research/register.json.");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function adjusted(symbol) {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&period1=0&period2=${Math.floor(Date.now() / 1000)}`, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(25000) });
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

const CASH = "BIL";
const COST = 0.001;
const LINE = 200;
const LOW = 10;
const STOP = 0.1;
const symbols = [...PORTFOLIO_ASSETS.map(([s]) => s), CASH];
const maps = [];
for (const symbol of symbols) {
  maps.push(await adjusted(symbol));
  await sleep(300);
}
const days = [...maps[0].keys()].filter((d) => maps.every((m) => m.has(d))).sort();
// The running session can still change; it is left out.
if (days.at(-1) === new Date().toISOString().slice(0, 10)) days.pop();
const series = maps.map((m) => days.map((d) => m.get(d)));
const funds = series.slice(0, -1);
const cash = series.at(-1);
const N = days.length;
const mid = Math.floor(N / 2);
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const tOf = (list) => {
  if (list.length < 3) return { mean: list.length ? mean(list) : 0, se: 0, t: 0, n: list.length };
  const m = mean(list);
  const se = Math.sqrt(list.reduce((a, b) => a + (b - m) ** 2, 0) / (list.length - 1) / list.length);
  return { mean: m, se, t: se > 0 ? m / se : 0, n: list.length };
};

// The 200-session average close up to and including each day.
const lines = funds.map((c) => {
  const out = new Array(N).fill(null);
  let sum = 0;
  for (let i = 0; i < N; i++) {
    sum += c[i];
    if (i >= LINE) sum -= c[i - LINE];
    if (i >= LINE - 1) out[i] = sum / LINE;
  }
  return out;
});

// A. Pullback entry.
function pullback(horizon) {
  const byMonth = new Map();
  for (let f = 0; f < funds.length; f++) {
    const c = funds[f];
    for (let i = LINE - 1; i + horizon < N; i++) {
      if (!(c[i] > lines[f][i])) continue;
      const fwd = c[i + horizon] / c[i] - 1;
      let low = true;
      for (let k = 1; k < LOW; k++) if (c[i - k] <= c[i]) low = false;
      const key = days[i].slice(0, 7);
      const cell = byMonth.get(key) ?? { all: [], dip: [], index: i };
      cell.all.push(fwd);
      if (low) cell.dip.push(fwd);
      byMonth.set(key, cell);
    }
  }
  const gaps = [...byMonth.values()].filter((cell) => cell.dip.length).map((cell) => ({ gap: mean(cell.dip) - mean(cell.all), first: cell.index < mid, dips: cell.dip.length, all: cell.all.length }));
  const stat = (list) => {
    const t = tOf(list.map((g) => g.gap));
    return { months: t.n, gap: t.mean, se: t.se, t: t.t, need: 2 * t.se };
  };
  return { horizon, pullbackDays: gaps.reduce((a, g) => a + g.dips, 0), first: stat(gaps.filter((g) => g.first)), second: stat(gaps.filter((g) => !g.first)), whole: stat(gaps) };
}
const A20 = pullback(20);
const A5 = pullback(5);
const aPass = A20.first.t >= 2 && A20.second.t >= 2;

// B and C. Each rule gives, for each fund and day, whether it is held through the NEXT session.
const monthEnd = days.map((d, i) => i + 1 < N && days[i + 1].slice(0, 7) !== d.slice(0, 7));
function monthlyHeld(c) {
  const held = new Array(N).fill(false);
  const ends = [];
  let state = false;
  for (let i = 0; i < N; i++) {
    if (monthEnd[i]) {
      ends.push(c[i]);
      if (ends.length >= 10) state = c[i] > mean(ends.slice(-10));
    }
    held[i] = state;
  }
  return held;
}
function dailyHeld(c, line) {
  return c.map((close, i) => line[i] != null && close > line[i]);
}
function stopHeld(c) {
  const base = monthlyHeld(c);
  const held = new Array(N).fill(false);
  let stopped = false;
  let high = 0;
  let prev = false;
  for (let i = 0; i < N; i++) {
    if (monthEnd[i]) stopped = false;
    let now = base[i] && !stopped;
    if (now && !prev) high = c[i];
    if (now) {
      high = Math.max(high, c[i]);
      if (c[i] <= high * (1 - STOP)) {
        stopped = true;
        now = false;
      }
    }
    held[i] = now;
    prev = now;
  }
  return held;
}
// The first day every rule can speak: 200 sessions and ten month ends.
const tenth = (() => {
  let count = 0;
  for (let i = 0; i < N; i++) if (monthEnd[i] && ++count === 10) return i;
  return N;
})();
const START = Math.max(LINE - 1, tenth);

function run(rule, from, to, cost) {
  // Nine equal sleeves, each run on its own from `from` to `to`.
  const value = new Array(to - from + 1).fill(0);
  let switches = 0;
  funds.forEach((c, f) => {
    const held = rule(c, lines[f]);
    let v = 1 / funds.length;
    let prev = false;
    value[0] += v;
    for (let i = from; i < to; i++) {
      if (held[i] !== prev) {
        v *= 1 - cost;
        if (i > from || held[i]) switches += 1;
        prev = held[i];
      }
      v *= held[i] ? c[i + 1] / c[i] : cash[i + 1] / cash[i];
      value[i - from + 1] += v;
    }
  });
  let peak = value[0];
  let worst = 0;
  for (const v of value) {
    peak = Math.max(peak, v);
    worst = Math.min(worst, v / peak - 1);
  }
  const years = (Date.parse(days[to]) - Date.parse(days[from])) / 31557600000;
  return { yearly: (value.at(-1) / value[0]) ** (1 / years) - 1, worst, switchesPerFundYear: switches / funds.length / years, years };
}
const halves = [
  ["first", START, Math.max(START + 1, mid)],
  ["second", Math.max(START + 1, mid), N - 1],
  ["whole", START, N - 1],
];
const RULES = [
  { id: "hold", label: "Hold all nine, never sell", rule: (c) => c.map(() => true) },
  { id: "monthly", label: "Checked once at month end (the rule in use)", rule: monthlyHeld },
  { id: "daily", label: "Checked every day against the 200-day average", rule: dailyHeld },
  { id: "stop", label: "Monthly check plus a 10% trailing stop", rule: stopHeld },
];
const exits = RULES.map((r) => ({ id: r.id, label: r.label, ...Object.fromEntries(halves.map(([name, from, to]) => [name, { ...run(r.rule, from, to, COST), gross: run(r.rule, from, to, 0).yearly }])) }));
const monthly = exits.find((e) => e.id === "monthly");
const better = (e) => ["first", "second"].every((h) => e[h].yearly > monthly[h].yearly && e[h].worst > monthly[h].worst);
const bPass = better(exits.find((e) => e.id === "daily"));
const cPass = better(exits.find((e) => e.id === "stop"));

const out = {
  generatedAt: new Date().toISOString(),
  registerId: register.id,
  registered: register.registered,
  funds: PORTFOLIO_ASSETS.map(([s]) => s),
  from: days[START],
  to: days.at(-1),
  split: days[mid],
  cost: COST,
  pullback: { rule: `closes at the lowest of its last ${LOW} sessions while above its ${LINE}-day average`, twenty: A20, five: A5, pass: aPass },
  exits,
  dailyPass: bPass,
  stopPass: cPass,
};
const header = `// Generated by \`npm run backtest:fundtiming\` (scripts/backtest-fund-timing.mjs). Do not edit by hand.
type Half = { months: number; gap: number; se: number; t: number; need: number };
type Pull = { horizon: number; pullbackDays: number; first: Half; second: Half; whole: Half };
type Span = { yearly: number; worst: number; switchesPerFundYear: number; years: number; gross: number };
export type FundExit = { id: string; label: string; first: Span; second: Span; whole: Span };

export const fundTiming: { generatedAt: string; registerId: string; registered: string; funds: string[]; from: string; to: string; split: string; cost: number; pullback: { rule: string; twenty: Pull; five: Pull; pass: boolean }; exits: FundExit[]; dailyPass: boolean; stopPass: boolean } = `;
const target = fileURLToPath(new URL("../src/lib/fund-timing-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out)};\n`);

const pct = (x, d = 2) => `${x >= 0 ? "+" : ""}${(100 * x).toFixed(d)}%`;
console.log(`${days[START]} to ${days.at(-1)}, halves split at ${days[mid]}. Nine funds.`);
for (const [name, a] of [["20 sessions", A20], ["5 sessions (reference)", A5]]) console.log(`A. Pullback entry, next ${name}: ${a.pullbackDays} pullback days. Gap 1st ${pct(a.first.gap)} (t ${a.first.t.toFixed(1)}, ${a.first.months} months, needed ${pct(a.first.need)})  2nd ${pct(a.second.gap)} (t ${a.second.t.toFixed(1)}, ${a.second.months} months, needed ${pct(a.second.need)})`);
console.log(`   ${aPass ? "PASS" : "no pass"}`);
for (const e of exits) console.log(`${e.label.padEnd(48)} 1st ${pct(e.first.yearly, 1)}/yr worst ${pct(e.first.worst, 0)}  2nd ${pct(e.second.yearly, 1)}/yr worst ${pct(e.second.worst, 0)}  whole ${pct(e.whole.yearly, 1)}/yr worst ${pct(e.whole.worst, 0)} (before cost ${pct(e.whole.gross, 1)}), ${e.whole.switchesPerFundYear.toFixed(1)} switches a fund a year`);
console.log(`B. Daily check: ${bPass ? "PASS" : "no pass"}.  C. Trailing stop: ${cPass ? "PASS" : "no pass"}.`);
console.log(`Wrote ${target}`);
