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
  const from = bars.at(-1).t - 21 * 86400;
  let model = null;
  let fitAt = 0;
  const all = { hits: 0, n: 0 };
  const session = { hits: 0, n: 0 };
  // Mondays and weekends in New York, where a trailing day mixes two rhythms.
  const monday = { hits: 0, n: 0 };
  const weekend = { hits: 0, n: 0 };
  for (let i = 0; i + 2 < bars.length; i++) {
    const b = bars[i];
    if (b.t < from || b.t % 900 !== 0 || bars[i + 1].t !== b.t + 300 || bars[i + 2].t !== b.t + 600) continue;
    if (b.t - fitAt > 4 * 3600) {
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
    const weekday = new Date((b.t - newYorkLag(b.t)) * 1000).getUTCDay();
    if (ny >= 19 && ny < 32 && weekday >= 1 && weekday <= 5) {
      session.n += 1;
      if (inside) session.hits += 1;
    }
    if (weekday === 1) {
      monday.n += 1;
      if (inside) monday.hits += 1;
    }
    if (weekday === 0 || weekday === 6) {
      weekend.n += 1;
      if (inside) weekend.hits += 1;
    }
  }
  return { all, session, monday, weekend };
};
const { slotOf, newYorkLag } = await import(new URL("../src/lib/btc-estimate.ts", import.meta.url).href);
for (const [name, given] of [["all-day", { hourly: false, pull: false, fresh: false }], ["UTC hour", { clock: "utc", pull: false, fresh: false }], ["New York hour", { clock: "newyork", pull: false, byBar: false, fresh: false }], ["New York half-hour", { clock: "newyork30", pull: false, fresh: false }], ["NY hour + pull", { clock: "newyork", pull: true, byBar: false, fresh: false }], ["NY hour, by bar", { clock: "newyork", pull: false, byBar: true, fresh: false }], ["NY, by bar + pull", { clock: "newyork", pull: true, byBar: true, fresh: false }], ["NY hour + fresh", { clock: "newyork", pull: false, byBar: false, fresh: true }], ["NY + fresh + pull", { clock: "newyork", pull: true, byBar: false, fresh: true }], ["NY hour + temper", { clock: "newyork", pull: false, byBar: false, fresh: false, temper: true }], ["NY + pull + temper", { clock: "newyork", pull: true, byBar: false, fresh: false, temper: true }], ["IN USE BEFORE", { clock: "newyork", temper: true }], ["week clock", { clock: "newyorkweek", temper: true }], ["week, rhythm out", { clock: "newyorkweek", temper: true, deseason: true }], ["hour, rhythm out", { clock: "newyork", temper: true, deseason: true }], ["week, 6h memory", { clock: "newyorkweek", temper: true, volBars: 72 }], ["week out, 6h mem", { clock: "newyorkweek", temper: true, deseason: true, volBars: 72 }], ["week out, 12h mem", { clock: "newyorkweek", temper: true, deseason: true, volBars: 144 }], ["hour, learn from all", { clock: "newyork", temper: true, whole: true }], ["week, learn from all", { clock: "newyorkweek", temper: true, whole: true }], ["week out, from all", { clock: "newyorkweek", temper: true, deseason: true, whole: true }], ["half-hour, from all", { clock: "newyork30", temper: true, whole: true }], ["week reach, split", { clock: "newyorkweek", temper: true, scale: "reach" }], ["week reach, from all", { clock: "newyorkweek", temper: true, whole: true, scale: "reach" }], ["hour reach, from all", { clock: "newyork", temper: true, whole: true, scale: "reach" }], ["week out reach, all", { clock: "newyorkweek", temper: true, whole: true, scale: "reach", deseason: true }]]) {
  const options = { temper: false, pull: false, byBar: false, fresh: false, deseason: false, whole: false, scale: "spread", ...given };
  const m = fitBtc(bars, options);
  const live = replay(options);
  console.log(`${name.padEnd(19)} one fit: overall ${pc(m.cover80)} | liveliest quarter ${pc(m.coverBusy)} | quietest ${pc(m.coverQuiet)} | side at 70%+ ${pc(m.conf70)} | miss ${m.brier.toFixed(5)} | pull ${m.pull.map((x) => x.toFixed(3)).join(",")} fresh ${m.fresh} temper ${m.temper.join(",")} | side after 1 bar: quoted ${(100 * m.sideBy[1].quoted).toFixed(1)}% won ${pc(m.sideBy[1])}, after 2: quoted ${(100 * m.sideBy[2].quoted).toFixed(1)}% won ${pc(m.sideBy[2])}   replayed 21 days: overall ${pc(live.all)} | US session ${pc(live.session)} | Mondays ${pc(live.monday)} | weekends ${pc(live.weekend)}`);
}
