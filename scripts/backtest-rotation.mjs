// Tests the "past year's winners" rule where survivorship cannot flatter it:
// on fixed sets of funds that have all existed since they were launched and
// none of which has failed. If the rule only worked because failed companies
// are missing from the stock test, it should show nothing here.
//
//   npm run backtest:rotation
//
// Each month the funds in a set are ranked by their gain over the past twelve
// months, leaving out the latest one. The top third is held for the next month
// and compared with holding the whole set equally. Prices include dividends.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => new URL(p, import.meta.url).href;
const { FACTORS, factorVerdict } = await import(at("../src/lib/factors.ts"));
const { curveOf } = await import(at("../src/lib/trend.ts"));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const GROUPS = [
  { id: "sectors", label: "US sectors", funds: [["XLK", "Technology"], ["XLF", "Financials"], ["XLE", "Energy"], ["XLV", "Health care"], ["XLY", "Discretionary"], ["XLP", "Staples"], ["XLU", "Utilities"], ["XLI", "Industrials"], ["XLB", "Materials"]] },
  { id: "countries", label: "Countries", funds: [["SPY", "United States"], ["EWJ", "Japan"], ["EWG", "Germany"], ["EWU", "United Kingdom"], ["EWC", "Canada"], ["EWA", "Australia"], ["EWZ", "Brazil"], ["EWH", "Hong Kong"], ["EWS", "Singapore"], ["EWT", "Taiwan"], ["EWY", "South Korea"], ["EWW", "Mexico"], ["EWP", "Spain"], ["EWI", "Italy"], ["EWQ", "France"], ["EWL", "Switzerland"], ["EWD", "Sweden"], ["EWN", "Netherlands"]] },
  { id: "assets", label: "Asset classes", funds: [["SPY", "US large stocks"], ["IWM", "US small stocks"], ["EFA", "Developed markets"], ["EEM", "Emerging markets"], ["VNQ", "Real estate"], ["TLT", "Long Treasuries"], ["IEF", "7-10 year Treasuries"], ["GLD", "Gold"], ["DBC", "Commodities"]] },
];

const cache = new Map();
async function monthly(symbol) {
  if (cache.has(symbol)) return cache.get(symbol);
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1mo&range=max`, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error(`Yahoo ${res.status} for ${symbol}`);
  const r = (await res.json()).chart.result[0];
  const adj = r.indicators.adjclose?.[0]?.adjclose ?? [];
  const byMonth = new Map();
  r.timestamp.forEach((stamp, k) => {
    if (adj[k] != null && Number.isFinite(adj[k]) && adj[k] > 0) byMonth.set(new Date(stamp * 1000).toISOString().slice(0, 7), adj[k]);
  });
  cache.set(symbol, byMonth);
  await sleep(250);
  return byMonth;
}

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const half = (cases) => {
  const gaps = cases.map((c) => c.top - c.all);
  const gap = mean(gaps);
  const se = Math.sqrt(gaps.reduce((a, b) => a + (b - gap) ** 2, 0) / Math.max(1, gaps.length - 1) / Math.max(1, gaps.length));
  return { months: cases.length, top: mean(cases.map((c) => c.top)), all: mean(cases.map((c) => c.all)), gap, t: se > 0 ? gap / se : 0 };
};
const momentum = FACTORS[0];

const rows = [];
for (const group of GROUPS) {
  const maps = [];
  for (const [symbol] of group.funds) maps.push(await monthly(symbol));
  // Only months every fund in the set has a price, and not the unfinished current month.
  const calendar = [...maps[0].keys()].filter((m) => maps.every((map) => map.has(m))).sort().slice(0, -1);
  const closes = maps.map((map) => calendar.map((m) => map.get(m)));
  const hold = Math.round(group.funds.length / 3);
  const cases = [];
  let latest = [];
  for (let i = 12; i < calendar.length; i++) {
    const ranked = closes.map((c, k) => ({ k, score: momentum.score(c, i) })).filter((x) => x.score != null).sort((a, b) => b.score - a.score);
    const picks = ranked.slice(0, hold);
    if (i + 1 < calendar.length) {
      const next = (k) => closes[k][i + 1] / closes[k][i] - 1;
      cases.push({ top: mean(picks.map((p) => next(p.k))), all: mean(closes.map((_, k) => next(k))) });
    } else {
      latest = ranked.map((x, rank) => ({ symbol: group.funds[x.k][0], name: group.funds[x.k][1], gain: x.score, held: rank < hold }));
    }
  }
  const cut = Math.floor(cases.length / 2);
  const first = half(cases.slice(0, cut));
  const second = half(cases.slice(cut));
  const top = curveOf(cases.map((c) => c.top));
  const all = curveOf(cases.map((c) => c.all));
  rows.push({
    id: group.id, label: group.label, funds: group.funds.length, hold, from: calendar[13], to: calendar.at(-1), months: cases.length, first, second,
    top: { yearly: top.yearly, swing: top.swing, worstFall: top.worstFall, ratio: top.ratio },
    all: { yearly: all.yearly, swing: all.swing, worstFall: all.worstFall, ratio: all.ratio },
    winMonths: cases.filter((c) => c.top > c.all).length / Math.max(1, cases.length),
    verdict: factorVerdict(first, second),
    asOf: calendar.at(-1),
    now: latest,
  });
}

const header = `// Generated by \`npm run backtest:rotation\` (scripts/backtest-rotation.mjs). Do not edit by hand.
import type { FactorHalf } from "./factors.ts";

type Curve = { yearly: number; swing: number; worstFall: number; ratio: number };
export type RotationRow = {
  id: string;
  label: string;
  funds: number;
  hold: number;
  from: string;
  to: string;
  months: number;
  first: FactorHalf;
  second: FactorHalf;
  top: Curve;
  all: Curve;
  winMonths: number;
  verdict: string;
  /** The ranking at the last finished month: every fund, strongest first. */
  asOf: string;
  now: Array<{ symbol: string; name: string; gain: number; held: boolean }>;
};

export const rotationResults: { generatedAt: string; rows: RotationRow[] } = `;
const target = fileURLToPath(new URL("../src/lib/rotation-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify({ generatedAt: new Date().toISOString(), rows })};\n`);

const pc = (x) => `${(100 * x).toFixed(1)}%`.padStart(7);
for (const r of rows) {
  console.log(`${r.label.padEnd(14)} ${r.funds} funds, top ${r.hold}, ${r.months} months ${r.from}..${r.to}  edge/mo: 1st ${pc(r.first.gap)} (t ${r.first.t.toFixed(1)})  2nd ${pc(r.second.gap)} (t ${r.second.t.toFixed(1)})  | top ${pc(r.top.yearly)}/yr fall ${pc(r.top.worstFall)}  all ${pc(r.all.yearly)}/yr fall ${pc(r.all.worstFall)}  beat ${pc(r.winMonths)}  ${r.verdict}`);
  console.log(`   now (${r.asOf}): ${r.now.filter((x) => x.held).map((x) => `${x.symbol} ${(100 * x.gain).toFixed(0)}%`).join(", ")}`);
}
console.log(`\nWrote ${target}`);
