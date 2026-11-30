// Checks the Bitcoin 15-minute model with and without its hour-of-day
// adjustment, on sixty days of 5-minute bars.
//
//   node --experimental-strip-types scripts/compare-btc.mjs
const { fitBtc } = await import(new URL("../src/lib/btc-estimate.ts", import.meta.url).href);
const res = await fetch("https://query1.finance.yahoo.com/v8/finance/chart/BTC-USD?interval=5m&range=60d", { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(30000) });
const r = (await res.json()).chart.result[0];
const q = r.indicators.quote[0];
const running = Math.floor(r.timestamp.at(-1) / 300) * 300;
const bars = [];
r.timestamp.forEach((t, i) => {
  if (t % 300 === 0 && t < running && q.open[i] > 0 && q.close[i] > 0) bars.push({ t, o: q.open[i], c: q.close[i] });
});
const pc = (t) => `${((100 * t.hits) / Math.max(1, t.n)).toFixed(1)}% of ${t.n}`;
for (const hourly of [false, true]) {
  const m = fitBtc(bars, { hourly });
  console.log(`${hourly ? "by hour " : "all-day "}  80% range held: overall ${pc(m.cover80)} | six liveliest hours ${pc(m.coverBusy)} | six quietest ${pc(m.coverQuiet)} | side at 70%+ ${pc(m.conf70)} | miss ${m.brier.toFixed(4)}`);
  if (hourly) console.log("hour scale (UTC 0-23):", m.hourScale.map((x) => x.toFixed(2)).join(" "));
}
