// What $1,000 would have become since 2001 under the one stock rule this site
// kept, and how long a million would take at each rate.
//
//   npm run backtest:challenge     (needs the saved history from `npm run backtest:factors`)
//
// Writes src/lib/challenge-results.ts. The winners list is the top tenth by
// twelve-month gain, equally weighted, re-picked every month. Trading is
// charged on the share of the list that changes.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => new URL(p, import.meta.url).href;
const { FACTORS, topTenth } = await import(at("../src/lib/factors.ts"));
const { CHALLENGE_START, CHALLENGE_GOAL, CHALLENGE_COST, yearsTo } = await import(at("../src/lib/challenge.ts"));

const cacheFile = fileURLToPath(new URL("../data/cache/monthly.json", import.meta.url));
if (!existsSync(cacheFile)) throw new Error("Run `npm run backtest:factors` first: it saves the monthly history this reads.");
const raw = new Map();
const months = new Set();
for (const [symbol, entries] of Object.entries(JSON.parse(readFileSync(cacheFile, "utf8")))) {
  raw.set(symbol, new Map(entries));
  for (const [m] of entries) months.add(m);
}
const calendar = [...months].sort().filter((m) => m >= "2000-01").slice(0, -1);
const series = new Map([...raw].map(([symbol, byMonth]) => [symbol, calendar.map((m) => byMonth.get(m) ?? null)]));
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const momentum = FACTORS[0];

const listR = [];
const netR = [];
const allR = [];
const labels = [];
let before = null;
for (let i = 12; i + 1 < calendar.length; i++) {
  const move = (symbol) => {
    const closes = series.get(symbol);
    return closes[i] != null && closes[i + 1] != null ? closes[i + 1] / closes[i] - 1 : null;
  };
  const picks = topTenth(momentum, series, i).map((p) => p.symbol);
  const top = picks.map(move).filter((r) => r != null);
  const all = [...series.keys()].map(move).filter((r) => r != null);
  if (top.length < 20 || all.length < 200) continue;
  // The share of the list that is new this month is sold and bought, so it is charged twice.
  const now = new Set(picks);
  const changed = before ? picks.filter((s) => !before.has(s)).length / picks.length : 1;
  before = now;
  listR.push(mean(top));
  netR.push(mean(top) - changed * 2 * CHALLENGE_COST);
  allR.push(mean(all));
  labels.push(calendar[i + 1]);
}

// The same rule, narrowed to the very strongest names. Written down before
// scoring: fewer names means a higher backtest return, deeper falls, and more
// flattery from missing failed companies. Each is also set against the whole
// list, and only counts as better at two standard errors in both halves.
const NARROW = [
  { id: "top5", label: "Strongest twentieth", share: 0.5 },
  { id: "top2", label: "Strongest fiftieth", share: 0.2 },
  { id: "top1", label: "Strongest hundredth", share: 0.1 },
];
const narrowR = Object.fromEntries(NARROW.map((n) => [n.id, []]));
const narrowSize = Object.fromEntries(NARROW.map((n) => [n.id, 0]));
{
  const prior = Object.fromEntries(NARROW.map((n) => [n.id, null]));
  for (let i = 12; i + 1 < calendar.length; i++) {
    const move = (symbol) => {
      const closes = series.get(symbol);
      return closes[i] != null && closes[i + 1] != null ? closes[i + 1] / closes[i] - 1 : null;
    };
    const picks = topTenth(momentum, series, i).map((p) => p.symbol);
    const top = picks.map(move).filter((r) => r != null);
    const all = [...series.keys()].map(move).filter((r) => r != null);
    if (top.length < 20 || all.length < 200) continue;
    for (const n of NARROW) {
      const kept = picks.slice(0, Math.max(5, Math.round(picks.length * n.share)));
      const returns = kept.map(move).filter((r) => r != null);
      const changed = prior[n.id] ? kept.filter((x) => !prior[n.id].has(x)).length / kept.length : 1;
      prior[n.id] = new Set(kept);
      narrowR[n.id].push(mean(returns) - changed * 2 * CHALLENGE_COST);
      narrowSize[n.id] += kept.length;
    }
  }
}
const tOf = (a, b) => {
  const gaps = a.map((x, k) => x - b[k]);
  const m = mean(gaps);
  const v = gaps.reduce((sum, g) => sum + (g - m) ** 2, 0) / Math.max(1, gaps.length - 1);
  return { gap: m, t: v > 0 ? m / Math.sqrt(v / gaps.length) : 0 };
};

const path = (returns) => {
  let value = CHALLENGE_START;
  let peak = value;
  let worst = 0;
  let reached = null;
  const points = [];
  returns.forEach((r, k) => {
    value *= 1 + r;
    peak = Math.max(peak, value);
    worst = Math.min(worst, value / peak - 1);
    if (reached == null && value >= CHALLENGE_GOAL) reached = labels[k];
    if (labels[k].endsWith("-12") || k === returns.length - 1) points.push({ month: labels[k], value: Math.round(value) });
  });
  const years = returns.length / 12;
  const yearly = (value / CHALLENGE_START) ** (1 / years) - 1;
  return { final: Math.round(value), yearly, worstFall: worst, reached, yearsToGoal: yearsTo(CHALLENGE_START, CHALLENGE_GOAL, yearly), points };
};
const list = path(listR);
const net = path(netR);
const all = path(allR);
// The history is missing companies that failed, which lifts the list more than
// the average. One sober case: the average stock's rate plus half the list's margin over it.
const top5 = path(narrowR.top5);
const halfway = all.yearly + (top5.yearly - all.yearly) / 2;
// And one anchored outside this data: the long-run return usually quoted for US stocks.
const MARKET = 0.1;
const out = {
  generatedAt: new Date().toISOString(),
  from: labels[0],
  to: labels.at(-1),
  years: labels.length / 12,
  stocks: series.size,
  rows: [
    { id: "top5", label: "Strongest twentieth, the account's rule", ...top5 },
    { id: "net", label: "The whole winners list", ...net },
    { id: "all", label: "Every stock held equally", ...all },
  ],
  narrow: NARROW.map((n) => {
    const r = narrowR[n.id];
    const cut = Math.floor(r.length / 2);
    const first = tOf(r.slice(0, cut), netR.slice(0, cut));
    const second = tOf(r.slice(cut), netR.slice(cut));
    const p = path(r);
    // The number of single years that ended lower than they began.
    let down = 0;
    let years = 0;
    for (let k = 0; k + 12 <= r.length; k += 12) {
      years += 1;
      if (r.slice(k, k + 12).reduce((v, x) => v * (1 + x), 1) < 1) down += 1;
    }
    return { id: n.id, label: n.label, size: Math.round(narrowSize[n.id] / r.length), final: p.final, yearly: p.yearly, worstFall: p.worstFall, reached: p.reached, yearsToGoal: p.yearsToGoal, first, second, better: first.t >= 2 && second.t >= 2, downYears: down, years };
  }),
  cases: [
    { id: "top5", label: "The account's rule in the backtest, after costs", yearly: top5.yearly, years: yearsTo(CHALLENGE_START, CHALLENGE_GOAL, top5.yearly) },
    { id: "halfway", label: "Half that rule's margin over the average stock", yearly: halfway, years: yearsTo(CHALLENGE_START, CHALLENGE_GOAL, halfway) },
    { id: "all", label: "The average stock in this history", yearly: all.yearly, years: yearsTo(CHALLENGE_START, CHALLENGE_GOAL, all.yearly) },
    { id: "market", label: "10% a year, the usual long-run figure for US stocks", yearly: MARKET, years: yearsTo(CHALLENGE_START, CHALLENGE_GOAL, MARKET) },
  ],
};
const header = `// Generated by \`npm run backtest:challenge\` (scripts/backtest-challenge.mjs). Do not edit by hand.
export type ChallengePath = { id: string; label: string; final: number; yearly: number; worstFall: number; reached: string | null; yearsToGoal: number | null; points: Array<{ month: string; value: number }> };
export type ChallengeNarrow = { id: string; label: string; size: number; final: number; yearly: number; worstFall: number; reached: string | null; yearsToGoal: number | null; first: { gap: number; t: number }; second: { gap: number; t: number }; better: boolean; downYears: number; years: number };
export type ChallengeCase = { id: string; label: string; yearly: number; years: number | null };

export const challengeResults: { generatedAt: string; from: string; to: string; years: number; stocks: number; rows: ChallengePath[]; cases: ChallengeCase[]; narrow: ChallengeNarrow[] } = `;
const target = fileURLToPath(new URL("../src/lib/challenge-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out)};\n`);
console.log(`$${CHALLENGE_START} from ${out.from} to ${out.to} (${out.years.toFixed(1)} years):`);
for (const r of out.rows) console.log(`  ${r.label.padEnd(32)} $${r.final.toLocaleString().padStart(11)}  ${(100 * r.yearly).toFixed(1)}%/yr compounded  worst fall ${(100 * r.worstFall).toFixed(0)}%  reached $1M: ${r.reached ?? "no"}`);
console.log("Narrower versions, after costs (and against the whole list):");
for (const n of out.narrow) console.log(`  ${n.label.padEnd(22)} ~${String(n.size).padStart(3)} stocks  $${n.final.toLocaleString().padStart(13)}  ${(100 * n.yearly).toFixed(1)}%/yr  worst fall ${(100 * n.worstFall).toFixed(0)}%  down years ${n.downYears}/${n.years}  reached $1M: ${n.reached ?? "no"}  vs list 1st ${(100 * n.first.gap).toFixed(2)}% (t ${n.first.t.toFixed(1)}) 2nd ${(100 * n.second.gap).toFixed(2)}% (t ${n.second.t.toFixed(1)})  ${n.better ? "better in both halves" : "not better"}`);
console.log("Years from $1,000 to $1,000,000:");
for (const c of out.cases) console.log(`  ${c.label.padEnd(52)} ${(100 * c.yearly).toFixed(1)}%/yr  ${c.years == null ? "never" : c.years.toFixed(0) + " years"}`);
console.log(`\nWrote ${target}`);
