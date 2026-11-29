// Scores trend-following in every asset class and writes the result to
// src/lib/trend-results.ts.
//
//   npm run backtest:trend
//
// Each rule is read at a month's last close and judged on the next month.
// Markets in a class move together, so the class is scored as one basket:
// each month is a single case (the average across its markets), not one case
// per market. That is what keeps the standard errors honest.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const trendPath = new URL("../src/lib/trend.ts", import.meta.url).href;
const { TREND_RULES, monthEnds, trendVerdict, curveOf } = await import(trendPath);

const CLASSES = {
  equity: "SPY QQQ IWM DIA GLD TLT XLF XLE XLK XLV SMH HYG AAPL MSFT NVDA AMZN META GOOGL AVGO TSLA AMD JPM LLY JNJ XOM UNH COST WMT ABBV PEP MA ORCL CAT HD GS BAC NFLX CRM DIS BA NKE MU KO MCD HON UNP LOW AMAT QCOM INTU BKNG NEE PG MRK CVX WFC AXP SBUX LIN CSCO".split(" "),
  crypto: "BTC-USD ETH-USD SOL-USD XRP-USD BNB-USD DOGE-USD LINK-USD ADA-USD AVAX-USD DOT-USD LTC-USD BCH-USD UNI-USD ATOM-USD NEAR-USD APT-USD SUI-USD TON-USD".split(" "),
  fx: "EURUSD=X JPY=X GBPUSD=X AUDUSD=X USDCHF=X USDCAD=X NZDUSD=X".split(" "),
  futures: "GC=F SI=F CL=F NG=F HG=F ZC=F ZW=F ZS=F ES=F NQ=F RB=F HO=F ZN=F ZB=F".split(" "),
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function daily(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&period1=0&period2=${Math.floor(Date.now() / 1000)}`;
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(25000) });
  if (res.status === 429 || res.status === 403) throw new Error(`Yahoo refused the request (${res.status}). Stop and try again later.`);
  if (!res.ok) throw new Error(`Yahoo ${res.status} for ${symbol}`);
  const result = (await res.json()).chart?.result?.[0];
  const closes = result?.indicators?.quote?.[0]?.close ?? [];
  const out = [];
  (result?.timestamp ?? []).forEach((stamp, i) => {
    if (closes[i] != null && Number.isFinite(closes[i]) && closes[i] > 0) out.push({ d: new Date(stamp * 1000).toISOString().slice(0, 10), c: closes[i] });
  });
  return out;
}

const stretch = (cases) => {
  const gaps = cases.filter((c) => c.up != null && c.down != null).map((c) => c.up - c.down);
  const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
  const gap = mean(gaps);
  const variance = gaps.reduce((a, b) => a + (b - gap) ** 2, 0) / Math.max(1, gaps.length - 1);
  const se = Math.sqrt(variance / Math.max(1, gaps.length));
  return {
    months: gaps.length,
    afterUp: mean(cases.filter((c) => c.up != null).map((c) => c.up)),
    afterDown: mean(cases.filter((c) => c.down != null).map((c) => c.down)),
    gap,
    t: se > 0 ? gap / se : 0,
  };
};

const rows = [];
for (const [kind, symbols] of Object.entries(CLASSES)) {
  const markets = [];
  for (const symbol of symbols) {
    try {
      // The current month is not finished, so it is neither read nor judged.
      const months = monthEnds(await daily(symbol)).slice(0, -1);
      await sleep(300);
      if (months.length >= 36) markets.push({ closes: months.map((m) => m.c), index: new Map(months.map((m, i) => [m.m, i])) });
      process.stdout.write(".");
    } catch (error) {
      if (String(error.message).includes("refused")) throw error;
      process.stdout.write("x");
    }
  }
  const calendar = [...new Set(markets.flatMap((m) => [...m.index.keys()]))].sort();
  for (const rule of TREND_RULES) {
    const cases = [];
    for (const month of calendar) {
      const ups = [];
      const downs = [];
      const all = [];
      for (const market of markets) {
        const i = market.index.get(month);
        if (i == null || i + 1 >= market.closes.length) continue;
        const reading = rule.up(market.closes, i);
        if (reading == null) continue;
        const next = market.closes[i + 1] / market.closes[i] - 1;
        all.push(next);
        (reading ? ups : downs).push(next);
      }
      // A month needs a handful of markets before its average means anything.
      if (all.length < Math.min(4, markets.length)) continue;
      const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
      // Held only while up: the up markets earn their return, the rest sit in cash.
      cases.push({ month, up: mean(ups), down: mean(downs), always: mean(all), trend: ups.reduce((a, b) => a + b, 0) / all.length });
    }
    if (cases.length < 24) continue;
    const cut = Math.floor(cases.length / 2);
    const first = stretch(cases.slice(0, cut));
    const second = stretch(cases.slice(cut));
    rows.push({
      kind,
      rule: rule.id,
      names: markets.length,
      from: cases[0].month,
      to: cases.at(-1).month,
      first,
      second,
      always: curveOf(cases.map((c) => c.always)),
      trend: curveOf(cases.map((c) => c.trend)),
      verdict: trendVerdict(first, second),
    });
  }
}

const results = {
  generatedAt: new Date().toISOString(),
  notes: [
    "A rule is read at a month's last close and judged on the following month only.",
    "Each class is one basket: a month is one case, the average over that class's markets.",
    "The markets are today's survivors. Companies and coins that failed are missing, which flatters both columns.",
    "Cash earns nothing here and no trading cost is charged. Prices are not adjusted for dividends, and futures are the front contract with no roll cost.",
  ],
  rows,
};

const header = `// Generated by \`npm run backtest:trend\` (scripts/backtest-trend.mjs). Do not edit by hand.
import type { TrendRow } from "./trend.ts";

export type TrendResults = { generatedAt: string; notes: string[]; rows: TrendRow[] };

export const trendResults: TrendResults = `;
const target = fileURLToPath(new URL("../src/lib/trend-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(results)};\n`);

const pc = (x) => `${(100 * x).toFixed(1)}%`.padStart(7);
console.log("\n");
for (const r of rows) {
  console.log(`${r.kind.padEnd(8)} ${r.rule.padEnd(6)} ${r.from}..${r.to}  up-minus-down/mo: 1st ${pc(r.first.gap)} (t ${r.first.t.toFixed(1)})  2nd ${pc(r.second.gap)} (t ${r.second.t.toFixed(1)})  | always ${pc(r.always.yearly)}/yr ratio ${r.always.ratio.toFixed(2)} fall ${pc(r.always.worstFall)}  trend ${pc(r.trend.yearly)}/yr ratio ${r.trend.ratio.toFixed(2)} fall ${pc(r.trend.worstFall)}  ${r.verdict}`);
}
console.log(`\nWrote ${target}`);
