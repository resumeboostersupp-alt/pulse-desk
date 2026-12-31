// card13: how long would a test of weather long shots (2 to 20 cents) take? The same sum as power.mjs with other prices and counts.
// Made-up bets only: no price, no forecast, no result.   node research/card13/power-long.mjs
// A day has some cards; each pays 1 or 0. Prices 3 to 19 cents. All cards of a day share part of their luck (one weather
// map over many cities). A true gain is added to the chance. The bar is the one of the other cards: t 2.5 by day, both halves above 0.
let s = 20261231;
const rnd = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const inv = (p) => { let a = -6, b = 6; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (cdf(m) < p) a = m; else b = m; } return (a + b) / 2; };
const cdf = (x) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp((-x * x) / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
const CUT = new Map(); const cut = (p) => { const k = Math.round(p * 1000); if (!CUT.has(k)) CUT.set(k, inv(k / 1000)); return CUT.get(k); };
/** Share of made-up years that pass, and that show a loss as clear (t at most -2.5). */
function run(days, aDay, gain, shared, tries = 400) {
  let pass = 0, loses = 0;
  for (let r = 0; r < tries; r++) {
    const sum = [], n = [];
    for (let d = 0; d < days; d++) {
      const luck = gauss(); let x = 0, k = 0;
      const today = Math.floor(aDay) + (rnd() < aDay % 1 ? 1 : 0);
      for (let i = 0; i < today; i++) {
        const cost = 0.03 + 0.16 * rnd(), p = Math.min(0.99, Math.max(0.01, cost + gain));
        // half of the picks are YES and half NO, so shared luck helps one and hurts the other as often as not: `shared` is what is left
        x += (Math.sqrt(shared) * luck + Math.sqrt(1 - shared) * gauss() < cut(p) ? 1 : 0) - cost; k++;
      }
      sum.push(x); n.push(k);
    }
    const N = n.reduce((a, b) => a + b, 0), m = sum.reduce((a, b) => a + b, 0) / N;
    const se = Math.sqrt(sum.reduce((a, x, i) => a + (x - m * n[i]) ** 2, 0) * (days / (days - 1))) / N;
    const h = days >> 1, half = (a, b) => sum.slice(a, b).reduce((p, q) => p + q, 0);
    if (m / se >= 2.5 && half(0, h) > 0 && half(h) > 0) pass++;
    if (m / se <= -2.5) loses++;
  }
  return [pass, loses].map((v) => `${Math.round((100 * v) / tries)}%`.padStart(4));
}
const ENDS = [["2028-01-08, cards of 11 Jan to 15 Dec 2027", 338], ["2028-12-31, cards of 11 Jan 2027 to 15 Dec 2028", 704]];
for (const [name, days] of ENDS) for (const aDay of [1, 1.4, 2]) {
  console.log(`${name}, ${aDay} cards a day: ` + [0, 0.02, 0.046, 0.06].map((g) => `${g * 100}c ${run(days, aDay, g, 0.05)[0]}`).join("  ") + `  | a loss of 3c shows ${run(days, aDay, -0.03, 0.05)[1]}`);
}
