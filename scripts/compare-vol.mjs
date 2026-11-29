// Compares ways of measuring a market's volatility for the entry and exit
// levels. Each method learns its shape on the older 60% of ten years and is
// scored on the newer 40%, on two things: how far its quoted levels miss
// (lower is better), and whether a level quoted at 50% fills half the time in
// calm stretches and in wild ones alike.
//
//   node --experimental-strip-types scripts/compare-vol.mjs
const { ENTRY_HORIZON, ENTRY_ODDS, VOL_METHODS, volBy, dipFor } = await import(new URL("../src/lib/entry.ts", import.meta.url).href);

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
  const result = (await res.json()).chart?.result?.[0];
  const quote = result?.indicators?.quote?.[0] ?? {};
  const out = [];
  (result?.timestamp ?? []).forEach((_, i) => {
    const c = quote.close?.[i];
    const l = quote.low?.[i];
    const h = quote.high?.[i];
    if (c > 0 && l > 0 && h > 0) out.push({ c, l: Math.min(l, c), h: Math.max(h, c) });
  });
  return out.slice(0, -1);
}

const data = {};
for (const [kind, symbols] of Object.entries(CLASSES)) {
  data[kind] = [];
  for (const symbol of symbols) {
    try {
      data[kind].push(await bars(symbol));
      await sleep(250);
      process.stdout.write(".");
    } catch (error) {
      if (String(error.message).includes("refused")) throw error;
    }
  }
}

const pinball = (q, predicted, actual) => (actual < predicted ? (1 - q) * (predicted - actual) : q * (actual - predicted));
console.log("\n");
for (const [kind, markets] of Object.entries(data)) {
  console.log(kind);
  for (const method of VOL_METHODS) {
    const learn = [];
    const score = [];
    for (const series of markets) {
      const cases = [];
      for (let i = 80; i + ENTRY_HORIZON < series.length; i += ENTRY_HORIZON) {
        const vol = volBy(method, series, i);
        if (!vol) continue;
        const spread = vol * Math.sqrt(ENTRY_HORIZON);
        let low = Infinity;
        for (let k = 1; k <= ENTRY_HORIZON; k++) low = Math.min(low, series[i + k].l);
        cases.push({ vol, spread, dip: Math.log(low / series[i].c) / spread, raw: Math.log(low / series[i].c) });
      }
      const cut = Math.floor(cases.length * 0.6);
      learn.push(...cases.slice(0, cut));
      // Calm or wild is judged against this market's own later history.
      const later = cases.slice(cut);
      const ranked = [...later].sort((a, b) => a.vol - b.vol);
      later.forEach((c) => (c.regime = Math.min(2, Math.floor((3 * ranked.indexOf(c)) / ranked.length))));
      score.push(...later);
    }
    const dips = learn.map((c) => c.dip).sort((a, b) => a - b);
    const grid = Array.from({ length: 101 }, (_, q) => dips[Math.min(dips.length - 1, Math.round((q / 100) * (dips.length - 1)))]);
    let loss = 0;
    const regimes = [0, 1, 2].map(() => ({ n: 0, fills: 0 }));
    for (const c of score) {
      for (const odds of ENTRY_ODDS) loss += pinball(odds, dipFor(grid, odds) * c.spread, c.raw);
      const cell = regimes[c.regime];
      cell.n += 1;
      if (c.dip <= dipFor(grid, 0.5)) cell.fills += 1;
    }
    const pc = (cell) => `${((100 * cell.fills) / Math.max(1, cell.n)).toFixed(1)}%`;
    console.log(`  ${method.padEnd(8)} miss ${((1e4 * loss) / (score.length * ENTRY_ODDS.length)).toFixed(2)}  50% level filled: calm ${pc(regimes[0])}  middle ${pc(regimes[1])}  wild ${pc(regimes[2])}  (${score.length} cases)`);
  }
}
