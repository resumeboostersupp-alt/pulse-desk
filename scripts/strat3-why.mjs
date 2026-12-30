// strat3: why the currency line missed two of its bars. Looked at after the check had failed; it changes no bar and no verdict, and no strategy is worked out here.
//   PULSE_CACHE=<cache folder> node --experimental-strip-types scripts/strat3-why.mjs <result file>
import { readFileSync, writeFileSync } from "node:fs";
import { cashOf } from "../src/lib/strat2/line.ts";
import { pairStat } from "../src/lib/strat2/check.ts";
import { BASKET, basketOf, FEE, gainsOf, monthly, SEVEN } from "../src/lib/strat3/line.ts";
import { cacheDir, chart } from "./strat2-lib.mjs";
import { FILE, market, readPolicy, readPrices, yahooPairs } from "./strat3-lib.mjs";

const p = readPrices(), r = readPolicy(), b = basketOf(p, gainsOf(p, r)), cash = cashOf(p.days, chart("history-us-yahoo-IRX-from1927.json", false)), at = new Map(p.days.map((d, i) => [d, i]));
const fund = new Map(chart("xasset-yahoo-UUP.json")), index = new Map(chart("xasset-yahoo-DX-Y_NYB.json", false)), m = market(), rms = (x) => Math.sqrt(x.reduce((s, z) => s + z * z, 0) / x.length), pts = (x) => Number((100 * x).toFixed(3));
const end = (y) => p.days.filter((d) => d.startsWith(`${y}-12`) && fund.has(d)).at(-1), years = [];
for (let y = 2008; y <= 2025; y++) {
  const [s, t] = [end(y - 1), end(y)], [i, j] = [at.get(s), at.get(t)], ln = (a) => Math.log(a[j] / a[i]), beside = Math.log(fund.get(t) / fund.get(s)) + FEE / 100 - ln(cash);
  const rates = Object.entries(BASKET).map(([c, w]) => { const a = m("USD", y), z = m(c, y); return a == null || z == null ? null : (w * (a - z)) / 100; });
  years.push({ year: y, fund: pts(beside - ln(b.spot)), fundOnTheIndexClose: index.has(s) && index.has(t) ? pts(beside - Math.log(index.get(t) / index.get(s))) : null, policy: pts(ln(b.held) - ln(b.spot)), market: rates.some((x) => x === null) ? null : pts(rates.reduce((x, z) => x + z, 0)) });
}
const miss = (a, k, rows = years) => { const u = rows.filter((x) => x[a] !== null && x[k] !== null), s = pairStat(u.map((x) => x[k]), u.map((x) => x[a])); return { years: u.length, rms: rms(u.map((x) => x[a] - x[k])), half: rms(u.map((x) => x[a])) / 2, mean: u.reduce((z, x) => z + x[a] - x[k], 0) / u.length, corr: s.corr, slope: s.slope }; };
const early = years.filter((x) => x.market !== null), y = yahooPairs();
const pairs = Object.fromEntries(SEVEN.map((c) => {
  const q = monthly(p.days, p.price[c], y[c], "2007-01", "2026-10").map((x) => ({ month: x.month, gap: x.other - x.line, line: x.line, other: x.other })), top = q.slice().sort((a, z) => Math.abs(z.gap) - Math.abs(a.gap)).slice(0, 4), left = q.filter((x) => !top.includes(x));
  return [c, { rmsOfGap: pts(rms(q.map((x) => x.gap))), swingOfMonth: pts(rms(q.map((x) => x.line))), largest: top.map((x) => [x.month, pts(x.gap)]), corrWithoutThem: pairStat(left.map((x) => x.line), left.map((x) => x.other)).corr }];
}));
// Which moment of its day does Yahoo's kept daily "close" of a pair belong to? Its own open says, and so does the Fed's noon rate of the day before.
const PERIODS = [["2007", "2009"], ["2010", "2012"], ["2013", "2016"], ["2017", "2020"], ["2021", "2023"], ["2024", "2026"]], clock = PERIODS.map(([a, z]) => {
  const inside = (d) => d.slice(0, 4) >= a && d.slice(0, 4) <= z; let days = 0, atOpen = 0; const same = [], before = [];
  for (const c of SEVEN) {
    const q = JSON.parse(readFileSync(`${cacheDir()}entry-oc-yahoo-${FILE[c]}.json`, "utf8")).chart.result[0], { open, close } = q.indicators.quote[0], has = new Map(y[c]), D = p.days.map((d, i) => [d, i]).filter(([d]) => inside(d) && has.has(d));
    q.timestamp.forEach((t, i) => { if (open[i] > 0 && close[i] > 0 && inside(new Date((t + 3600) * 1000).toISOString())) { days++; if (Math.abs(close[i] / open[i] - 1) < 0.0002) atOpen++; } });
    const f = [], g = []; for (let k = 1; k < D.length; k++) { f.push(Math.log(p.price[c][D[k][1]] / p.price[c][D[k - 1][1]])); g.push(Math.log(has.get(D[k][0]) / has.get(D[k - 1][0]))); }
    same.push(pairStat(f, g).corr); before.push(pairStat(f.slice(0, -1), g.slice(1)).corr);
  }
  const avg = (x) => x.reduce((s, v) => s + v, 0) / x.length; return { from: a, to: z, days, closeAtItsOwnOpen: atOpen / days, withTheSameDay: avg(same), withTheDayBefore: avg(before) };
});
/** From 2010, by month, with each close taken as the price at the START of its day, so the end of the weekday before. */
const moved = Object.fromEntries(SEVEN.map((c) => { const k = y[c].slice(1).map(([, v], i) => [y[c][i][0], v]), q = (z) => { const w = monthly(p.days, p.price[c], z, "2010-01", "2026-10"); return pairStat(w.map((x) => x.line), w.map((x) => x.other)).corr; }; return [c, { asDated: q(y[c]), asTheDayBefore: q(k) }]; }));
const out = { of: "2026-12-30-strat3-currency-line-check", note: "Looked at after the check failed. No bar and no verdict changes.", unit: "points; fund: UUP plus its fee less price and bills; policy and market: the interest the basket's rates say", years, noonAgainstPolicy: miss("fund", "policy"), indexCloseAgainstPolicy: miss("fundOnTheIndexClose", "policy"), sameYearsPolicy: miss("fundOnTheIndexClose", "policy", early), sameYearsMarket: miss("fundOnTheIndexClose", "market", early), pairs, clock, moved };
writeFileSync(process.argv[2], `${JSON.stringify(out, (_k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(5)) : v), 1)}\n`);
console.log(years.map((x) => Object.values(x).join("\t")).join("\n")); const { years: _y, ...rest } = out; console.log(JSON.stringify(rest));
