// sig23: how long would a test of the coin, commodity and currency readings need? Planning only, run before the entries.
//   node --experimental-strip-types research/sig23/power.ts <folder with the kept Yahoo daily files> > research/sig23/power.json
// Part 1 reads kept daily closes up to 2026-12-01 for SPREADS ONLY: how much each market moves, how much its names move
// together, how often the page's rule reads BUY and how often that changes. It never prints or stores what the rule made:
// `spreadOf` returns no mean. Part 2 makes up worlds with those spreads, runs the page's own rule on made-up prices, plants
// an edge of a known size and counts how often each comparison would see it.
import { readFileSync } from "node:fs";
import { factsOf, indicatorRule } from "../../src/lib/signals/asset-signal.ts";
import { macd, rsi, sma } from "../../src/lib/indicators.ts";

type Series = { days: string[]; close: number[] };
const UP_TO = "2026-12-01";
const SETS = {
  coins: { year: 365, back: 91, cost: 0.01, names: 28, ids: ["ADA-USD", "ATOM-USD", "AVAX-USD", "BCH-USD", "BNB-USD", "BTC-USD", "DOGE-USD", "DOT-USD", "ETH-USD", "LINK-USD", "LTC-USD", "NEAR-USD", "SOL-USD", "XRP-USD"], daysTo2027End: 360, edges: [0.1, 0.2, 0.4, 0.8] },
  commodities: { year: 252, back: 63, cost: 0.001, names: 27, ids: ["CL=F", "GC=F", "HG=F", "HO=F", "NG=F", "RB=F", "SI=F", "ZC=F", "ZS=F", "ZW=F"], daysTo2027End: 248, edges: [0.05, 0.1, 0.2, 0.4] },
  currencies: { year: 260, back: 65, cost: 0.0005, names: 67, ids: ["AUDUSD=X", "EURUSD=X", "GBPUSD=X", "JPY=X", "NZDUSD=X", "USDCAD=X", "USDCHF=X"], daysTo2027End: 256, edges: [0.02, 0.04, 0.08, 0.16] },
} as const;

/** BUY on each bar, by the page's own rule (checked against indicatorRule below). `rel`: the name's return less SPY's. */
export function buysOf(close: readonly number[], spyRet: readonly (number | null)[], back: number): boolean[] {
  const c = [...close], a = sma(c, 50), b = sma(c, 200), r = rsi(c, 14), m = macd(c);
  return c.map((x, i) => {
    const s = spyRet[i];
    if (i < 209 || i < back || a[i] == null || b[i] == null || r[i] == null || m.macd[i] == null || m.signal[i] == null || s == null) return false;
    return x > a[i]! && a[i]! > b[i]! && m.macd[i]! > m.signal[i]! && r[i]! >= 40 && r[i]! <= 70 && x / c[i - back] - 1 - s > 0;
  });
}

/** One day's figures over the names: acting on the page less cash, less holding all of them, and less holding at its own average weight. */
export function daily(ret: readonly (readonly number[])[], buy: readonly (readonly boolean[])[], from: number, cost: number, edgePerDay = 0) {
  const T = ret[0].length, act: number[] = [], hold: number[] = [];
  let held = 0, turns = 0, cells = 0;
  for (let t = from; t < T; t++) {
    let a = 0, h = 0, n = 0;
    for (let i = 0; i < ret.length; i++) {
      const r = ret[i][t];
      if (!Number.isFinite(r)) continue;
      // The reading of bar t-2 was shown after that bar; the reader is in from the close of bar t-1; bar t is the first day earned.
      const p = buy[i][t - 2] ? 1 : 0, before = buy[i][t - 3] ? 1 : 0, turn = Math.abs(p - before);
      a += p * (r + edgePerDay) - (turn * cost) / 2;
      h += r; n++; held += p; turns += turn; cells++;
    }
    if (n) { act.push(a / n); hold.push(h / n); }
  }
  const w = held / cells;
  return { cash: act, hold: act.map((x, k) => x - hold[k]), even: act.map((x, k) => x - w * hold[k]), share: w, turnsPerDay: turns / cells };
}

const mean = (x: readonly number[]) => x.reduce((s, v) => s + v, 0) / x.length;
/** Newey-West standard error of the mean. */
export function nwSe(x: readonly number[], lag: number): number {
  const n = x.length, m = mean(x);
  let v = 0;
  for (let l = 0; l <= lag; l++) {
    let g = 0;
    for (let t = l; t < n; t++) g += (x[t] - m) * (x[t - l] - m);
    v += (l ? 2 * (1 - l / (lag + 1)) : 1) * (g / n);
  }
  return Math.sqrt(Math.max(v, 1e-18) / n);
}
const LAG = 10;

function load(dir: string, id: string): Series {
  const r = JSON.parse(readFileSync(`${dir}/entry-oc-yahoo-${id}.json`, "utf8")).chart.result[0];
  const q = r.indicators.adjclose?.[0]?.adjclose ?? r.indicators.quote[0].close, by = new Map<string, number>();
  (r.timestamp as number[]).forEach((t, k) => { const d = new Date(t * 1000).toISOString().slice(0, 10); if (d <= UP_TO && q[k] > 0) by.set(d, q[k]); });
  const days = [...by.keys()].sort();
  return { days, close: days.map((d) => by.get(d)!) };
}
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
function atOrBefore(s: Series, d: string): number | null {
  let lo = 0, hi = s.days.length - 1, got: number | null = null;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (s.days[m] <= d) { got = s.close[m]; lo = m + 1; } else hi = m - 1; }
  return got;
}

/** Part 1: spreads of real days. No mean leaves this function. */
function spreadOf(dir: string, key: keyof typeof SETS, spy: Series) {
  const S = SETS[key], all = S.ids.map((id) => load(dir, id));
  const FROM = "2018-01-01", grid = [...new Set(all.flatMap((s) => s.days))].filter((d) => d >= addDays(FROM, -500)).sort();
  let checked = 0, differ = 0;
  const ret: number[][] = [], buy: boolean[][] = [];
  for (const s of all) {
    const own = s.days.map((d, i) => {
      const a = atOrBefore(spy, d), b = atOrBefore(spy, addDays(d, -91)), c0 = atOrBefore(s, addDays(d, -91));
      return a && b && c0 && s.days[0] <= addDays(d, -91) ? { spy: a / b - 1, self: s.close[i] / c0 - 1 } : null;
    });
    const c = s.close, a = sma(c, 50), b = sma(c, 200), r = rsi(c, 14), m = macd(c);
    const bs = c.map((x, i) => i >= 209 && own[i] != null && x > a[i]! && a[i]! > b[i]! && m.macd[i]! > m.signal[i]! && r[i]! >= 40 && r[i]! <= 70 && own[i]!.self - own[i]!.spy > 0);
    for (let i = 520; i < c.length; i += 97) {
      const cut = Math.max(0, i - 519), f = factsOf(s.days.slice(cut, i + 1).map((d, k) => ({ day: d, close: c[cut + k] })), "crypto", spy.days.map((d, k) => ({ day: d, close: spy.close[k] })).filter((x) => x.day <= s.days[i] && x.day >= addDays(s.days[i], -120)));
      const rule = f ? indicatorRule(f, i + 1 - cut) : null;
      if (!rule) continue;
      checked++; if ((rule.reading === "buy") !== bs[i]) differ++;
    }
    const at = new Map(s.days.map((d, i) => [d, i]));
    let last = -1;
    const rr: number[] = [], bb: boolean[] = [];
    for (const d of grid) { const i = at.get(d); if (i == null) { rr.push(NaN); bb.push(last >= 0 && bs[last]); } else { rr.push(i > 0 ? c[i] / c[i - 1] - 1 : NaN); bb.push(bs[i]); last = i; } }
    ret.push(rr); buy.push(bb);
  }
  const from = grid.findIndex((d) => d >= FROM), f = daily(ret, buy, from, S.cost);
  const sd = (x: number[]) => { const v = x.filter(Number.isFinite), m = mean(v); return Math.sqrt(mean(v.map((y) => (y - m) ** 2))); };
  const win = (x: number) => Math.max(-0.5, Math.min(0.5, x));
  const vols = ret.map((r) => sd(r.slice(from).map(win)));
  let rho = 0, pairs = 0; // a pair quoted the other way round moves against the rest, so currencies count the size of the link, not its sign
  for (let i = 0; i < ret.length; i++) for (let j = 0; j < i; j++) {
    const x: number[] = [], y: number[] = [];
    for (let t = from; t < grid.length; t++) if (Number.isFinite(ret[i][t]) && Number.isFinite(ret[j][t])) { x.push(win(ret[i][t])); y.push(win(ret[j][t])); }
    if (x.length < 250) continue;
    const mx = mean(x), my = mean(y); const c = mean(x.map((v, k) => (v - mx) * (y[k] - my))) / (sd(x) * sd(y)); rho += key === "currencies" ? Math.abs(c) : c; pairs++;
  }
  const yearly = (x: number[]) => +(nwSe(x, LAG) * Math.sqrt(x.length) * Math.sqrt(S.year)).toFixed(4);
  return { names: S.ids.length, days: f.cash.length, ruleChecked: checked, ruleDiffers: differ, yearlyVol: +(mean(vols) * Math.sqrt(S.year)).toFixed(3), correlation: +(rho / pairs).toFixed(3), buyShare: +f.share.toFixed(3), changesPerNameYear: +(f.turnsPerDay * S.year).toFixed(1), yearlySpread: { cash: yearly(f.cash), hold: yearly(f.hold), even: yearly(f.even) } };
}

function mulberry(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Part 2: made-up worlds. One shared shock and one own shock a day, both with fat tails (Student, 5 degrees of freedom). */
function worlds(key: keyof typeof SETS, vol: number, rho: number, count: number) {
  const S = SETS[key], u = mulberry(20261229), g = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  const t5 = () => { let s = 0; for (let k = 0; k < 5; k++) s += g() ** 2; return g() / Math.sqrt(s / 5) / Math.sqrt(5 / 3); };
  const day = vol / Math.sqrt(S.year), WARM = 260, spans = [["to 2027-12-31", S.daysTo2027End], ["3 years", 3 * S.year], ["10 years", 10 * S.year]] as const, T = WARM + 10 * S.year;
  const hits = new Map<string, number>(), add = (k: string) => hits.set(k, (hits.get(k) ?? 0) + 1), sds: Record<string, number[]> = { cash: [], hold: [], even: [] };
  let share = 0, turns = 0;
  for (let w = 0; w < count; w++) {
    const shared = Array.from({ length: T }, t5);
    let sp = 100; const spy = shared.map(() => (sp *= Math.exp((0.16 / Math.sqrt(S.year)) * g() )));
    const spyRet = spy.map((x, i) => (i < S.back ? null : x / spy[i - S.back] - 1));
    const ret: number[][] = [], buy: boolean[][] = [];
    for (let i = 0; i < S.names; i++) {
      const side = key === "currencies" && u() < 0.5 ? -1 : 1, v = day * (0.6 + 0.8 * u()), close: number[] = [], r: number[] = []; let p = 100;
      for (let t = 0; t < T; t++) { const x = Math.max(-0.6, Math.min(0.8, v * (side * Math.sqrt(rho) * shared[t] + Math.sqrt(1 - rho) * t5()))); p *= 1 + x; r.push(x); close.push(p); }
      ret.push(r); buy.push(buysOf(close, spyRet, S.back));
    }
    const base = daily(ret, buy, WARM, 0); share += base.share; turns += base.turnsPerDay;
    for (const e of [0, ...S.edges]) {
      const f = daily(ret, buy, WARM, S.cost, e / S.year);
      for (const [span, n] of spans) {
        const z = Object.fromEntries((["cash", "hold", "even"] as const).map((k) => { const x = f[k].slice(0, n); return [k, mean(x) / nwSe(x, LAG)]; })) as Record<"cash" | "hold" | "even", number>;
        for (const k of ["cash", "hold", "even"] as const) if (z[k] > 1.96) add(`${e}|${span}|${k}`);
        if (z.cash > 1.96 && z.hold > 1.96) add(`${e}|${span}|both`);
      }
      if (e === 0) for (const k of ["cash", "hold", "even"] as const) sds[k].push(nwSe(f[k], LAG) * Math.sqrt(f[k].length * S.year));
    }
  }
  const table = [0, ...S.edges].flatMap((e) => spans.map(([span]) => ({ edgeAYearOnBuyDays: e, span, seen: Object.fromEntries(["cash", "hold", "even", "both"].map((k) => [k, +((hits.get(`${e}|${span}|${k}`) ?? 0) / count).toFixed(3)])) })));
  const sh = share / count, cost = (turns / count) * S.year * S.cost / 2;
  // Years for an even chance (and four in five) that one comparison clears 1.96, from the worlds' own spread. The edge counts only on days in, and pays the changes.
  const years = S.edges.map((e) => { const gain = e * sh - cost; return { edgeAYearOnBuyDays: e, afterCostsOnAllMoney: +gain.toFixed(4), evenChance: Object.fromEntries((["cash", "even", "hold"] as const).map((k) => [k, gain > 0 ? +(((1.96 * mean(sds[k])) / gain) ** 2).toFixed(1) : null])), fourInFive: Object.fromEntries((["cash", "even", "hold"] as const).map((k) => [k, gain > 0 ? +(((2.8 * mean(sds[k])) / gain) ** 2).toFixed(1) : null])) }; });
  return { worlds: count, names: S.names, buyShare: +sh.toFixed(3), changesPerNameYear: +((turns / count) * S.year).toFixed(1), costAYearOnAllMoney: +cost.toFixed(4), yearlySpread: Object.fromEntries(Object.entries(sds).map(([k, v]) => [k, +mean(v).toFixed(4)])), table, years };
}

if (process.argv[1]?.endsWith("power.ts")) {
  const dir = process.argv[2], count = Number(process.argv[3] ?? 200), spy = load(dir, "SPY");
  const out: Record<string, unknown> = { about: "Planning only. Part 'days' is spreads of real days to 2026-12-01, with no mean of anything. Part 'madeUp' is invented prices.", bar: "one comparison clears 1.96 standard errors (one-sided 2.5%), before any whole-register step", lag: LAG };
  for (const k of Object.keys(SETS) as Array<keyof typeof SETS>) { const days = spreadOf(dir, k, spy); out[k] = { days, madeUp: worlds(k, days.yearlyVol, days.correlation, count) }; }
  console.log(JSON.stringify(out, null, 1));
}
