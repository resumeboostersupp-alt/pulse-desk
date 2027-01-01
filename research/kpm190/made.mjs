// kpm190, question 4: made-up nights only. Our chance is HONEST by construction; so is the price. Does the picking alone make our
// number look too high?   node research/kpm190/made.mjs      writes made.json beside this file. No real price, forecast or reading.
import { writeFileSync } from "node:fs";
import { feePerShare } from "../../src/lib/bet-value.ts";
import { mean, six, sum } from "./sums.mjs";
let s = 190; const rnd = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const cdf = (x) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp((-x * x) / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
const MISS = 1.6 / 0.797885, H = 0.07, N = 200_000; // a mean miss of 1.6 degrees is a spread of 2.0
/** `price`: mean miss of the price, in degrees. `own`: whether we know something the price does not (the two misses apart) or nothing. */
function run(priceMiss, own) {
  const sp = priceMiss / 0.797885, picks = [], all = Array.from({ length: 10 }, () => [0, 0, 0]), top = [0, 0, 0];
  for (let i = 0; i < N; i++) {
    // the day's high given each side's forecast: both start from a wide season (spread 8) and each side says its honest middle
    const high = 8 * gauss(), seen = (v) => { const err = Math.sqrt(1 / (1 / v ** 2 - 1 / 64)); return [err, high + err * gauss()]; };
    const [ep, xp] = seen(sp); let mo;
    if (own) { const [, x] = seen(MISS); mo = x * (1 - MISS ** 2 / 64); }
    else { const err = Math.sqrt(1 / (1 / MISS ** 2 - 1 / 64)), x = xp + Math.sqrt(err ** 2 - ep ** 2) * gauss(); mo = x * (1 - MISS ** 2 / 64); } // ours is the price's view with noise on top
    const mp = xp * (1 - sp ** 2 / 64), read = Math.round(high), at = 2 * Math.round(mp / 2) + (rnd() < 0.5 ? 0 : 1); // six ranges of two degrees around the price's middle
    const R = [[-Infinity, at - 4], [at - 3, at - 2], [at - 1, at], [at + 1, at + 2], [at + 3, at + 4], [at + 5, Infinity]], c = (m, v, [lo, hi]) => (hi === Infinity ? 1 : cdf((hi + 0.5 - m) / v)) - (lo === -Infinity ? 0 : cdf((lo - 0.5 - m) / v));
    for (let j = Math.floor(mo / 2) - 5; j <= Math.floor(mo / 2) + 5; j++) { const p = c(mo, MISS, [2 * j, 2 * j + 1]), b = all[Math.min(9, Math.floor(p * 10))]; b[0]++; b[1] += p; b[2] += read >= 2 * j && read <= 2 * j + 1 ? 1 : 0; } // honest on ranges nobody chose
    let best = null;
    for (const r of R) {
      const p = c(mo, MISS, r), q = c(mp, sp, r), y = read >= r[0] && read <= r[1] ? 1 : 0; if (p > 0.6) { top[0]++; top[1] += p; top[2] += y; }
      for (const [our, cost, won] of [[p, q, y], [1 - p, 1 - q, 1 - y]]) { const price = Math.round(cost * 100) / 100; if (price < 0.02 || price > 0.95) continue; const room = our - H - price - feePerShare("kalshi", price, null); if (room >= 0.02 - 1e-9 && (!best || room > best.room)) best = { room, our, price, won }; }
    }
    if (best && best.price <= 0.2) picks.push(best);
  }
  return { priceMiss, weKnowSomethingOfOurOwn: own, nights: N, worstTenthOnFixedRanges: six(Math.max(...all.filter((b) => b[0] >= 200).map(([n, p, y]) => Math.abs(p - y) / n))), onOfferedRangesOver60: { said: six(top[1] / top[0]), came: six(top[2] / top[0]) }, picksA100: six((100 * picks.length) / N), said: six(mean(picks.map((x) => x.our))), cost: six(mean(picks.map((x) => x.price))), came: six(mean(picks.map((x) => x.won))), w: six(sum(picks.map((x) => x.won - x.price)) / sum(picks.map((x) => x.our - x.price))) };
}
const out = [];
for (const m of [1.6, 1.5, 1.4, 1.2]) for (const own of [true, false]) if (own || m < 1.6) out.push(run(m, own));
writeFileSync(new URL("made.json", import.meta.url), JSON.stringify(out, null, 1) + "\n"); for (const o of out) console.log(JSON.stringify(o));
