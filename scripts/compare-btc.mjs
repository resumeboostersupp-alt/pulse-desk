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
const { estimateBtc } = await import(new URL("../src/lib/btc-estimate.ts", import.meta.url).href);
// The second column replays what the site does: refit every hour on the bars
// so far and quote a range one bar into each window, over the last six days.
// It catches what a single fit cannot, such as US clocks changing mid-sample.
const replay = (options) => {
  const from = bars.at(-1).t - 6 * 86400;
  let model = null;
  let fitAt = 0;
  const all = { hits: 0, n: 0 };
  const session = { hits: 0, n: 0 };
  for (let i = 0; i + 2 < bars.length; i++) {
    const b = bars[i];
    if (b.t < from || b.t % 900 !== 0 || bars[i + 1].t !== b.t + 300 || bars[i + 2].t !== b.t + 600) continue;
    if (b.t - fitAt > 3600) {
      model = fitBtc(bars.slice(0, i), options);
      fitAt = b.t;
    }
    if (!model) continue;
    const est = estimateBtc(model, b.o, b.c, 600, (b.t + 300) * 1000);
    const inside = bars[i + 2].c >= est.low && bars[i + 2].c <= est.high;
    all.n += 1;
    if (inside) all.hits += 1;
    // The US stock session, 9:30 to 16:00 in New York.
    const ny = slotOf(b.t, "newyork30");
    if (ny >= 19 && ny < 32) {
      session.n += 1;
      if (inside) session.hits += 1;
    }
  }
  return { all, session };
};
const { slotOf } = await import(new URL("../src/lib/btc-estimate.ts", import.meta.url).href);
for (const [name, options] of [["all-day", { hourly: false }], ["UTC hour", { clock: "utc" }], ["New York hour", { clock: "newyork" }], ["New York half-hour", { clock: "newyork30" }]]) {
  const m = fitBtc(bars, options);
  const live = replay(options);
  console.log(`${name.padEnd(19)} one fit: overall ${pc(m.cover80)} | liveliest quarter ${pc(m.coverBusy)} | quietest ${pc(m.coverQuiet)} | miss ${m.brier.toFixed(4)}   replayed 6 days: overall ${pc(live.all)} | US session ${pc(live.session)}`);
}
