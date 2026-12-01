import { createServerFn } from "@tanstack/react-start";
import { aboveTenMonth, dailySwing, monthEndCheck, nextExitLevel, PORTFOLIO_ASSETS, portfolioSwing, RULES, tenMonthLine, weightsFor, type RuleId } from "@/lib/portfolio";

/** Whether the close at `end` is above the 200-session average, and whether it is the lowest close of the last ten sessions. */
function dipOf(closes: number[], end: number): { above: boolean; low: boolean } | null {
  if (end < 199) return null;
  let sum = 0;
  for (let i = end - 199; i <= end; i++) sum += closes[i];
  let low = true;
  for (let k = 1; k < 10; k++) if (closes[end - k] <= closes[end]) low = false;
  return { above: closes[end] > sum / 200, low };
}

export type FundState = { symbol: string; name: string; price: number; yearlySwing: number | null; up: boolean | null; /** Its ten-month average at the last finished month-end: the line it must close above to be held. */ line: number | null; /** The level its next month-end close must beat to stay held: the average of the nine finished month-end closes before it. */ exit: number | null; /** The day of that next check. */ checkOn: string; /** The tested entry day: above its 200-session average and closing at the lowest of its last ten sessions. null when there is too little history. */ dip: { above: boolean; low: boolean } | null };
export type PortfolioNow = {
  asOf: string;
  /** The average move of the nine funds over the latest session, for a benchmark of always holding them all. */
  dayMove: number | null;
  funds: FundState[];
  /** For each rule: its weights now and the yearly swing those weights imply from the last 60 sessions. */
  rules: Array<{ id: RuleId; weights: Record<string, number>; cash: number; yearlySwing: number | null }>;
};

let cache: { at: number; data: PortfolioNow } | null = null;

export const loadPortfolio = createServerFn({ method: "GET" }).handler(async (): Promise<PortfolioNow | null> => portfolioNow());

/** The nine funds' readings now. Shared by the page and by the collector, which runs the pretend account on them. */
export async function portfolioNow(): Promise<PortfolioNow | null> {
  if (cache && Date.now() - cache.at < 60 * 60 * 1000) return cache.data;
  const maps: Array<Map<string, number>> = [];
  for (const [symbol] of PORTFOLIO_ASSETS) {
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&range=2y`, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    const r = ((await res.json()) as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { adjclose?: Array<{ adjclose?: Array<number | null> }> } }> } }).chart?.result?.[0];
    const adj = r?.indicators?.adjclose?.[0]?.adjclose ?? [];
    const out = new Map<string, number>();
    (r?.timestamp ?? []).forEach((stamp, i) => {
      const v = adj[i];
      if (v != null && Number.isFinite(v) && v > 0) out.set(new Date(stamp * 1000).toISOString().slice(0, 10), v);
    });
    maps.push(out);
  }
  // Only days every fund traded. The newest day is left out only while it is unfinished:
  // it is today's date and the US close (21:00 UTC at the latest) has not yet passed.
  const every = [...maps[0].keys()].filter((d) => maps.every((m) => m.has(d))).sort();
  const clock = new Date();
  const unfinished = every.at(-1) === clock.toISOString().slice(0, 10) && clock.getUTCHours() * 60 + clock.getUTCMinutes() < 21 * 60 + 15;
  const days = unfinished ? every.slice(0, -1) : every;
  if (days.length < 230) return null;
  const closes = maps.map((m) => days.map((d) => m.get(d)!));
  const end = days.length - 1;
  const monthEnds: number[] = [];
  days.forEach((d, i) => {
    if (i === end || days[i + 1].slice(0, 7) !== d.slice(0, 7)) monthEnds.push(i);
  });
  // A rule reads the trend at the last finished month-end, the same as when it was scored.
  const finished = days[end].slice(0, 7) === new Date().toISOString().slice(0, 7) ? monthEnds.slice(0, -1) : monthEnds;
  const state = PORTFOLIO_ASSETS.map(([symbol], k) => ({ symbol, vol: dailySwing(closes[k], end, 60), up: aboveTenMonth(finished.map((e) => closes[k][e])) }));
  const window = PORTFOLIO_ASSETS.map((_, k) => Array.from({ length: 60 }, (_, d) => closes[k][end - 60 + d + 1] / closes[k][end - 60 + d] - 1));
  const data: PortfolioNow = {
    asOf: days[end],
    dayMove: closes.reduce((sum, c) => sum + (c[end] / c[end - 1] - 1), 0) / closes.length,
    funds: PORTFOLIO_ASSETS.map(([symbol, name], k) => ({ symbol, name, price: closes[k][end], yearlySwing: state[k].vol != null ? state[k].vol! * Math.sqrt(252) : null, up: state[k].up, line: tenMonthLine(finished.map((e) => closes[k][e])), exit: nextExitLevel(finished.map((e) => closes[k][e])), checkOn: monthEndCheck(new Date().toISOString().slice(0, 10)), dip: dipOf(closes[k], end) })),
    rules: RULES.map((rule) => {
      const weights = weightsFor(rule.id, state);
      const swing = portfolioSwing(PORTFOLIO_ASSETS.map(([symbol]) => weights[symbol] ?? 0), window);
      return { id: rule.id, weights, cash: Math.max(0, 1 - Object.values(weights).reduce((a, b) => a + b, 0)), yearlySwing: swing != null ? swing * Math.sqrt(252) : null };
    }),
  };
  cache = { at: Date.now(), data };
  return data;
}
