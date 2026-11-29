// Learns and scores entry levels for every asset class, and writes the result
// to src/lib/entry-results.ts.
//
//   npm run backtest:entry
//
// For each market, every fifth session is one case: where was the lowest trade
// over the next five sessions, measured in units of the spread expected from
// recent volatility? The older 60% of each market's cases teach the shape. The
// newer 40% score it: did a level quoted at 50% fill about half the time, and
// was waiting for it better or worse than buying at once?
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const entryPath = new URL("../src/lib/entry.ts", import.meta.url).href;
const { ENTRY_HORIZON, ENTRY_ODDS, PLANS, entryVol, dipFor, riseFor, planOutcome } = await import(entryPath);

const CLASSES = {
  equity: "SPY QQQ IWM DIA GLD TLT XLF XLE XLK XLV SMH HYG AAPL MSFT NVDA AMZN META GOOGL AVGO TSLA AMD JPM LLY JNJ XOM UNH COST WMT ABBV PEP MA ORCL CAT HD GS BAC NFLX CRM DIS BA NKE MU KO MCD HON UNP LOW AMAT QCOM INTU BKNG NEE PG MRK CVX WFC AXP SBUX LIN CSCO".split(" "),
  crypto: "BTC-USD ETH-USD SOL-USD XRP-USD BNB-USD DOGE-USD LINK-USD ADA-USD AVAX-USD DOT-USD LTC-USD BCH-USD UNI-USD ATOM-USD NEAR-USD APT-USD SUI-USD TON-USD".split(" "),
  fx: "EURUSD=X JPY=X GBPUSD=X AUDUSD=X USDCHF=X USDCAD=X NZDUSD=X".split(" "),
  futures: "GC=F SI=F CL=F NG=F HG=F ZC=F ZW=F ZS=F ES=F NQ=F RB=F HO=F ZN=F ZB=F".split(" "),
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function bars(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=10y`;
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(20000) });
  if (res.status === 429 || res.status === 403) throw new Error(`Yahoo refused the request (${res.status}). Stop and try again later.`);
  if (!res.ok) throw new Error(`Yahoo ${res.status} for ${symbol}`);
  const result = (await res.json()).chart?.result?.[0];
  const quote = result?.indicators?.quote?.[0] ?? {};
  const out = [];
  (result?.timestamp ?? []).forEach((stamp, i) => {
    const c = quote.close?.[i];
    const l = quote.low?.[i];
    const h = quote.high?.[i];
    if (c == null || l == null || h == null || !(c > 0) || !(l > 0) || !(h > 0)) return;
    // A low above the close, or a high below it, is a bad print; the close bounds both.
    out.push({ d: new Date(stamp * 1000).toISOString().slice(0, 10), c, l: Math.min(l, c), h: Math.max(h, c) });
  });
  // The newest bar can be a session that is still open.
  return out.slice(0, -1);
}

/** One case per ENTRY_HORIZON sessions, so no two cases share a day. */
function casesFor(series) {
  const closes = series.map((bar) => bar.c);
  const out = [];
  for (let i = 80; i + ENTRY_HORIZON < series.length; i += ENTRY_HORIZON) {
    const vol = entryVol(series, i);
    if (!vol) continue;
    const spread = vol * Math.sqrt(ENTRY_HORIZON);
    let low = Infinity;
    let high = 0;
    const path = [];
    for (let k = 1; k <= ENTRY_HORIZON; k++) {
      low = Math.min(low, series[i + k].l);
      high = Math.max(high, series[i + k].h);
      path.push({ lo: Math.log(series[i + k].l / closes[i]) / spread, hi: Math.log(series[i + k].h / closes[i]) / spread });
    }
    out.push({ day: series[i].d, vol, spread, dip: Math.log(low / closes[i]) / spread, rise: Math.log(high / closes[i]) / spread, path, end: Math.log(closes[i + ENTRY_HORIZON] / closes[i]) });
  }
  return out;
}

const classes = [];
for (const [kind, symbols] of Object.entries(CLASSES)) {
  const learn = [];
  const score = [];
  let names = 0;
  for (const symbol of symbols) {
    try {
      const series = await bars(symbol);
      await sleep(300);
      const cases = casesFor(series);
      if (cases.length < 100) continue;
      const cut = Math.floor(cases.length * 0.6);
      learn.push(...cases.slice(0, cut));
      // Calm or wild is judged against this market's own later history.
      const later = cases.slice(cut);
      const ranked = [...later].sort((a, b) => a.vol - b.vol);
      later.forEach((c) => (c.regime = Math.min(2, Math.floor((3 * ranked.indexOf(c)) / ranked.length))));
      score.push(...later);
      names += 1;
      process.stdout.write(".");
    } catch (error) {
      if (String(error.message).includes("refused")) throw error;
      process.stdout.write("x");
    }
  }
  if (!learn.length || !score.length) continue;
  const dips = learn.map((c) => c.dip).sort((a, b) => a - b);
  const grid = [];
  for (let q = 0; q <= 100; q++) grid.push(Number(dips[Math.min(dips.length - 1, Math.round((q / 100) * (dips.length - 1)))].toFixed(4)));
  const rows = ENTRY_ODDS.map((odds) => {
    const depth = dipFor(grid, odds);
    let hits = 0;
    let discount = 0;
    const gains = [];
    for (const c of score) {
      const filled = c.dip <= depth;
      if (filled) {
        hits += 1;
        discount += -depth * c.spread;
        gains.push(-depth * c.spread);
      } else {
        // The order never traded, so the position is bought at the last close instead.
        gains.push(-c.end);
      }
    }
    const mean = gains.reduce((a, b) => a + b, 0) / gains.length;
    const variance = gains.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, gains.length - 1);
    return { odds, fills: { hits, n: score.length }, discount: hits ? discount / hits : 0, improvement: mean, improvementSe: Math.sqrt(variance / gains.length) };
  });
  // Exits: the mirror image, measured on each session's high.
  const rises = learn.map((c) => c.rise).sort((a, b) => a - b);
  const riseGrid = [];
  for (let q = 0; q <= 100; q++) riseGrid.push(Number(rises[Math.min(rises.length - 1, Math.round((q / 100) * (rises.length - 1)))].toFixed(4)));
  const exits = ENTRY_ODDS.map((odds) => {
    const height = riseFor(riseGrid, odds);
    let hits = 0;
    let premium = 0;
    for (const c of score) {
      if (c.rise >= height) {
        hits += 1;
        premium += height * c.spread;
      }
    }
    return { odds, fills: { hits, n: score.length }, discount: hits ? premium / hits : 0, improvement: 0, improvementSe: 0 };
  });
  // Plans: a stop and a target, and which is touched first.
  const plans = PLANS.map((plan) => {
    const tally = (cases) => {
      let target = 0;
      let stop = 0;
      const results = [];
      for (const c of cases) {
        const outcome = planOutcome(c.path, plan);
        if (outcome === "target") {
          target += 1;
          results.push(plan.target * c.spread);
        } else if (outcome === "stop") {
          stop += 1;
          results.push(-plan.stop * c.spread);
        } else {
          results.push(c.end);
        }
      }
      const mean = results.reduce((a, b) => a + b, 0) / results.length;
      const variance = results.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, results.length - 1);
      return { target, stop, n: cases.length, mean, se: Math.sqrt(variance / results.length) };
    };
    const seen = tally(learn);
    const fresh = tally(score);
    return { id: plan.id, learned: { target: seen.target / seen.n, stop: seen.stop / seen.n }, target: { hits: fresh.target, n: fresh.n }, stop: { hits: fresh.stop, n: fresh.n }, average: fresh.mean, averageSe: fresh.se };
  });
  const days = score.map((c) => c.day).sort();
  const hold = score.reduce((sum, c) => sum + c.end, 0) / score.length;
  const half = dipFor(grid, 0.5);
  const regime = (k) => ({ hits: score.filter((c) => c.regime === k && c.dip <= half).length, n: score.filter((c) => c.regime === k).length });
  const regimes = { calm: regime(0), middle: regime(1), wild: regime(2) };
  classes.push({ kind, names, cases: score.length, from: days[0], to: days.at(-1), grid, rows, riseGrid, exits, plans, hold, regimes });
}

const results = {
  generatedAt: new Date().toISOString(),
  horizon: ENTRY_HORIZON,
  notes: [
    "Each market's older 60% of cases teach the shape and its newer 40% score it.",
    "Volatility is measured from each day's high and low, weighted toward recent days. That measure scored best of four in every class.",
    "A level counts as filled only if a session's low reached it. A gap through the level would fill at a better price, which is not counted.",
    "Markets in a class move together, so the plus-or-minus on each average is narrower than it should be.",
    "No fee or spread is charged. A resting order usually pays less of both than a market order, which is not counted either.",
  ],
  classes,
};

const header = `// Generated by \`npm run backtest:entry\` (scripts/backtest-entry.mjs). Do not edit by hand.
import type { EntryClass } from "./entry.ts";

export type EntryResults = { generatedAt: string; horizon: number; notes: string[]; classes: EntryClass[] };

export const entryResults: EntryResults = `;
const target = fileURLToPath(new URL("../src/lib/entry-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(results)};\n`);

console.log("\n");
for (const cls of classes) {
  console.log(`${cls.kind} (${cls.names} markets, ${cls.cases} scored cases, ${cls.from} to ${cls.to})`);
  for (const row of cls.exits) console.log(`  exit quoted ${(row.odds * 100).toFixed(0)}%  traded ${((100 * row.fills.hits) / row.fills.n).toFixed(1)}%  premium ${(100 * row.discount).toFixed(2)}%`);
  for (const plan of cls.plans) console.log(`  plan ${plan.id.padEnd(6)} target first ${((100 * plan.target.hits) / plan.target.n).toFixed(1)}% (learned ${(100 * plan.learned.target).toFixed(1)}%)  stop first ${((100 * plan.stop.hits) / plan.stop.n).toFixed(1)}% (learned ${(100 * plan.learned.stop).toFixed(1)}%)  average ${(100 * plan.average).toFixed(3)}% ± ${(100 * plan.averageSe).toFixed(3)}%`);
  for (const row of cls.rows) {
    console.log(`  quoted ${(row.odds * 100).toFixed(0)}%  filled ${((100 * row.fills.hits) / row.fills.n).toFixed(1)}%  discount when filled ${(100 * row.discount).toFixed(2)}%  waiting vs buying at once ${(100 * row.improvement).toFixed(3)}% ± ${(100 * row.improvementSe).toFixed(3)}%`);
  }
}
console.log(`\nWrote ${target}`);
