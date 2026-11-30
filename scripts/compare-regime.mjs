// Tests whether entry levels improve when the shape of the dip is learned
// separately for calm, middling and wild stretches, instead of once for all.
// A stretch is calm or wild by where today's volatility sits among the same
// market's previous fifty readings, so it is known at the time.
//
//   node --experimental-strip-types scripts/compare-regime.mjs
const { ENTRY_HORIZON, ENTRY_ODDS, entryVol, dipFor, regimeOf } = await import(new URL("../src/lib/entry.ts", import.meta.url).href);

const CLASSES = {
  equity: "SPY QQQ IWM DIA GLD TLT XLF XLE XLK XLV SMH HYG AAPL MSFT NVDA AMZN META GOOGL AVGO TSLA AMD JPM LLY JNJ XOM UNH COST WMT ABBV PEP MA ORCL CAT HD GS BAC NFLX CRM DIS BA NKE MU KO MCD HON UNP LOW AMAT QCOM INTU BKNG NEE PG MRK CVX WFC AXP SBUX LIN CSCO".split(" "),
  crypto: "BTC-USD ETH-USD SOL-USD XRP-USD BNB-USD DOGE-USD LINK-USD ADA-USD AVAX-USD DOT-USD LTC-USD BCH-USD".split(" "),
  fx: "EURUSD=X JPY=X GBPUSD=X AUDUSD=X USDCHF=X USDCAD=X NZDUSD=X".split(" "),
  futures: "GC=F SI=F CL=F NG=F HG=F ZC=F ZW=F ZS=F ES=F NQ=F RB=F HO=F ZN=F ZB=F".split(" "),
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function bars(symbol) {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=10y`, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(20000) });
  if (res.status === 429 || res.status === 403) throw new Error(`Yahoo refused the request (${res.status}).`);
  if (!res.ok) throw new Error(`Yahoo ${res.status}`);
  const q = (await res.json()).chart?.result?.[0]?.indicators?.quote?.[0] ?? {};
  const out = [];
  (q.close ?? []).forEach((c, i) => {
    if (c > 0 && q.low?.[i] > 0 && q.high?.[i] > 0) out.push({ c, l: Math.min(q.low[i], c), h: Math.max(q.high[i], c) });
  });
  return out.slice(0, -1);
}
const pinball = (q, predicted, actual) => (actual < predicted ? (1 - q) * (predicted - actual) : q * (actual - predicted));
const gridOf = (dips) => {
  const sorted = [...dips].sort((a, b) => a - b);
  return Array.from({ length: 101 }, (_, q) => sorted[Math.min(sorted.length - 1, Math.round((q / 100) * (sorted.length - 1)))]);
};

for (const [kind, symbols] of Object.entries(CLASSES)) {
  const learn = [];
  const score = [];
  for (const symbol of symbols) {
    try {
      const series = await bars(symbol);
      await sleep(250);
      const cases = [];
      const vols = [];
      for (let i = 80; i + ENTRY_HORIZON < series.length; i += ENTRY_HORIZON) {
        const vol = entryVol(series, i);
        if (!vol) continue;
        const spread = vol * Math.sqrt(ENTRY_HORIZON);
        let low = Infinity;
        for (let k = 1; k <= ENTRY_HORIZON; k++) low = Math.min(low, series[i + k].l);
        // Calm or wild against this market's own previous readings only.
        const regime = regimeOf(vol, vols.slice(-50));
        vols.push(vol);
        if (regime == null) continue;
        cases.push({ spread, regime, dip: Math.log(low / series[i].c) / spread, raw: Math.log(low / series[i].c) });
      }
      const cut = Math.floor(cases.length * 0.6);
      learn.push(...cases.slice(0, cut));
      score.push(...cases.slice(cut));
    } catch (error) {
      if (String(error.message).includes("refused")) throw error;
    }
  }
  const one = gridOf(learn.map((c) => c.dip));
  const three = [0, 1, 2].map((r) => gridOf(learn.filter((c) => c.regime === r).map((c) => c.dip)));
  const report = (label, gridFor) => {
    let loss = 0;
    const cells = [0, 1, 2].map(() => ({ n: 0, fills: 0 }));
    for (const c of score) {
      const grid = gridFor(c);
      for (const odds of ENTRY_ODDS) loss += pinball(odds, dipFor(grid, odds) * c.spread, c.raw);
      cells[c.regime].n += 1;
      if (c.dip <= dipFor(grid, 0.5)) cells[c.regime].fills += 1;
    }
    const pc = (cell) => `${((100 * cell.fills) / Math.max(1, cell.n)).toFixed(1)}%`;
    console.log(`  ${label.padEnd(12)} miss ${((1e4 * loss) / (score.length * ENTRY_ODDS.length)).toFixed(2)}  50% level filled: calm ${pc(cells[0])}  middle ${pc(cells[1])}  wild ${pc(cells[2])}`);
  };
  console.log(`${kind} (${score.length} cases)`);
  report("one shape", () => one);
  report("three shapes", (c) => three[c.regime]);
}
