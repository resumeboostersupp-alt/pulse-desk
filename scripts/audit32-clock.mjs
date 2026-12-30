// audit32: at which end of the day the stored daily closes were taken, on the project's kept charts (outside the
// repository). Prints counts and medians only. No request is made. Result: research/audit32/clock.json.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { CLOCK, clockOf } from "../src/lib/audit32/price-clock.ts";
import { cacheDir } from "./strat2-lib.mjs";

const dir = cacheDir(), raw = (p) => JSON.parse(readFileSync(dir + p, "utf8"));
const dates = new Map();
const dateIn = (sec, zone) => { if (!dates.has(zone)) dates.set(zone, new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" })); return dates.get(zone).format(new Date(sec * 1000)); };
function read(p) {
  let r;
  try { r = raw(p)?.chart?.result?.[0]; } catch { return null; }
  const q = r?.indicators?.quote?.[0];
  if (!r?.timestamp || !q?.open) return null;
  // the newest bar was still running when it was fetched
  const bars = r.timestamp.slice(0, -1).map((t, i) => ({ day: dateIn(t, r.meta.exchangeTimezoneName), o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i] })).filter((b) => b.c > 0 && b.o > 0);
  return { type: r.meta.instrumentType, symbol: r.meta.symbol, bars };
}
const mid = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : null), two = (x) => (x == null ? null : Math.round(x * 100) / 100);
const seen = new Map(), files = readdirSync(dir).filter((f) => /yahoo/.test(f) && f.endsWith(".json")).concat(readdirSync(dir + "breakout").filter((f) => /^yahoo/.test(f)).map((f) => `breakout/${f}`), readdirSync(dir + "models4").filter((f) => /^yahoo-1d/.test(f)).map((f) => `models4/${f}`));
for (const f of files) { const s = read(f); if (s && s.bars.length > 80 && !(seen.get(s.symbol)?.bars.length >= s.bars.length)) seen.set(s.symbol, s); }
const kinds = {};
for (const s of seen.values()) {
  const k = (kinds[s.type] ??= { series: 0, start: [], few: 0, atOpen: [], yesterday: [], today: [], tries: 0, falseTries: 0 });
  const now = clockOf(s.bars);
  k.series++;
  if (now.says === "too few") k.few++;
  if (now.says === "start") k.start.push([s.symbol, now.atOpen, now.withYesterday, now.withToday, now.n]);
  if (now.atOpen != null) k.atOpen.push(now.atOpen), k.yesterday.push(now.withYesterday), k.today.push(now.withToday);
  // every stretch of 60 bars since 2015, one after another
  const b = s.bars.filter((x) => x.day >= "2015-01-01");
  for (let i = CLOCK.window + 2; i <= b.length; i += CLOCK.window) { const c = clockOf(b.slice(i - CLOCK.window - 2, i)); if (c.says !== "too few") { k.tries++; if (c.says === "start") k.falseTries++, s.type !== "CURRENCY" && (k.when ??= []).push([s.symbol, b[i - 1].day, c.atOpen, c.withYesterday, c.withToday]); } }
}
const out = { rule: "2026-12-30-audit32-price-clock-rule", bars: CLOCK, kinds: Object.fromEntries(Object.entries(kinds).map(([t, k]) => [t, { series: k.series, tooFew: k.few, saysStart: k.start.length, which: k.start.slice(0, 12), middleAtOpen: two(mid(k.atOpen)), mostAtOpen: two(Math.max(...k.atOpen)), middleWithYesterday: two(mid(k.yesterday)), middleWithToday: two(mid(k.today)), stretchesOf60: k.tries, stretchesSayingStart: k.falseTries, ...(k.when ? { thoseStretches: k.when } : {}) }])) };

// Coins: Yahoo's close beside Coinbase's own candle of the same day, whose close is the last trade before 24:00 UTC.
const coins = [];
for (const f of readdirSync(dir + "models4").filter((x) => x.startsWith("coinbase-"))) {
  const j = raw(`models4/${f}`), y = [`breakout/yahoo-${j.coin}-USD.json`].filter((p) => existsSync(dir + p)).map(read)[0];
  if (!y) continue;
  const at = new Map(j.candles.map((c) => [new Date(c[0] * 1000).toISOString().slice(0, 10), c])), d = y.bars.filter((b) => b.day >= "2024-01-01" && at.has(b.day));
  coins.push({ coin: j.coin, days: d.length, toClose: mid(d.map((b) => Math.abs(Math.log(b.c / at.get(b.day)[4])))) * 1e4, toOpen: mid(d.map((b) => Math.abs(Math.log(b.c / at.get(b.day)[3])))) * 1e4 });
}
out.coinsAgainstCoinbase = { coins: coins.length, days: coins.reduce((s, c) => s + c.days, 0), middleGapToItsClose: two(mid(coins.map((c) => c.toClose))), middleGapToItsOpen: two(mid(coins.map((c) => c.toOpen))), unit: "hundredths of a percent; the middle coin's middle day" };

// Currencies: which moment goes with the Fed's noon rate. The close as it stands, and the next bar's open in its place.
const { readPrices, FILE } = await import("./strat3-lib.mjs"), { pairStat } = await import("../src/lib/strat2/check.ts");
const fed = readPrices(), fx = {};
for (const [cur, sym] of Object.entries(FILE)) {
  const s = read(`entry-oc-yahoo-${sym}.json`), flip = sym.startsWith(cur) && cur !== "JPY" ? 1 : -1, at = new Map(s.bars.map((b, i) => [b.day, { c: b.c, next: s.bars[i + 1]?.o }]));
  const days = fed.days.map((d, i) => [d, i]).filter(([d, i]) => d >= "2010-01-01" && at.get(d)?.next > 0 && fed.price[cur][i] > 0), f = [], c = [], e = [], before = [], cAfter = [], eAfter = [];
  for (let k = 1; k < days.length; k++) { const [a, b] = [days[k - 1], days[k]]; const m = (v) => flip * Math.log(at.get(b[0])[v] / at.get(a[0])[v]); f.push(Math.log(fed.price[cur][b[1]] / fed.price[cur][a[1]])); c.push(m("c")); e.push(m("next")); }
  const co = (x, y) => two(pairStat(x, y).corr);
  fx[sym] = { days: f.length, closeWithSameDay: co(f, c), closeWithDayBefore: co(f.slice(0, -1), c.slice(1)), nextOpenWithSameDay: co(f, e), nextOpenWithDayBefore: co(f.slice(0, -1), e.slice(1)) };
}
out.currenciesAgainstTheFedsNoonRate = fx;
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out, null, 1) + "\n");
console.log(JSON.stringify(out, null, 1));
