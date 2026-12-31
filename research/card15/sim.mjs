// card15, way TWO: proof time by made-up bets, and the test over all cards. Written apart from formula.py; both read assume.json only.
// Made-up bets only: no price, no forecast, no result.
//   node research/card15/sim.mjs kinds [part ...]      each kind by itself, at the middle guess of cards a day
//   node research/card15/sim.mjs joint                 one test over all cards
// A day has a Poisson number of cards. Each costs a random price and pays 1 or 0. Cards of a day share part of their luck.
// The judge's own sum: mean by case, the error by day with the small-number factor, each half of the days above zero, the least counts.
import { readFileSync, writeFileSync } from "node:fs";
const here = new URL("./", import.meta.url), A = JSON.parse(readFileSync(new URL("assume.json", here), "utf8"));
let s = 20261231;
const rnd = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const poisson = (m) => { let k = 0, p = Math.exp(-m), u = rnd(), c = p; while (u > c && k < 200) { k++; p *= m / k; c += p; } return k; };
// The cut of a normal below which a share p falls, from a table made once by adding up the bell curve.
const CUT = new Float64Array(1001); { let x = -6, c = 0, i = 1; const h = 0.0005; while (i < 1000) { c += Math.exp(-((x + h / 2) ** 2) / 2) * 0.3989422804 * h; x += h; while (i < 1000 && c >= i / 1000) CUT[i++] = x; } CUT[0] = -9; CUT[1000] = 9; }
const DAY = 86_400_000, ms = (d) => Date.parse(`${d}T00:00:00Z`), iso = (t) => new Date(t).toISOString().slice(0, 10);
const weightOn = (t, seasons) => { const k = iso(t).slice(5); for (const [a, b, w] of seasons) if (a <= b ? k >= a && k <= b : k >= a || k <= b) return w; return 0; };
const calendar = (p, until) => { const out = []; for (let t = ms(p.start); t <= until; t += DAY) out.push([t, weightOn(t, p.seasons)]); return out; };

/** One day's cards of one part: how many, and the sum of what they made. */
function dayOf(rate, cost, gain, tie) {
  const n = poisson(rate); if (!n) return null;
  const luck = gauss(), a = Math.sqrt(tie), b = Math.sqrt(1 - tie); let x = 0;
  for (let i = 0; i < n; i++) { const c = cost[0] + (cost[1] - cost[0]) * rnd(), p = Math.min(0.99, Math.max(0.01, c + gain)); x += (a * luck + b * gauss() < CUT[Math.round(p * 1000)] ? 1 : 0) - c; }
  return [n, x];
}
/** The judge at the first k days that had cards, from running sums. */
class Book {
  n = [0]; x = [0]; xx = [0]; xn = [0]; nn = [0];
  add([n, x]) { const k = this.n.length - 1; this.n.push(this.n[k] + n); this.x.push(this.x[k] + x); this.xx.push(this.xx[k] + x * x); this.xn.push(this.xn[k] + x * n); this.nn.push(this.nn[k] + n * n); }
  pass(units, days, bar) {
    const k = this.n.length - 1, N = this.n[k]; if (N < units || k < days || k < 2) return false;
    const m = this.x[k] / N, ss = this.xx[k] - 2 * m * this.xn[k] + m * m * this.nn[k], se = Math.sqrt((ss * k) / (k - 1)) / N, h = k >> 1;
    return m > 0 && m / se >= bar && this.x[h] > 0 && this.x[k] - this.x[h] > 0;
  }
}
const pct = (k, n) => Math.round((1000 * k) / n) / 10;

function kinds(ids) {
  const out = {};
  for (const p of A.parts.filter((q) => !ids.length || ids.includes(q.id))) {
    const heavy = p.aDay > 5, tries = heavy ? 300 : 1000, end = ms(heavy ? "2029-12-31" : A.until), cal = calendar(p, end), row = {}, judged = p.judge ? ms(p.judge) : null, last = p.lastDay ? ms(p.lastDay) : null;
    // Asked on the 1st, 11th and 21st of each month 16 days after the last card, and on the registered day.
    const looks = cal.map(([t]) => t).filter((t) => [1, 11, 21].includes(new Date(t).getUTCDate()) && (!judged || t + 16 * DAY >= judged) && weightOn(t, p.seasons) > 0);
    for (const g of [0, 2, 4, 6]) {
      const hits = new Array(looks.length).fill(0); let on = 0;
      for (let r = 0; r < tries; r++) {
        const b = new Book(); let i = 0;
        for (const [t, w] of cal) {
          const d = w ? dayOf(p.aDay * w, p.cost, g / 100, p.tie ?? A.tie) : null; if (d) b.add(d);
          if (t === last && b.pass(p.units, p.days, p.t)) on++;
          if (t === looks[i]) { if (b.pass(p.units, p.days, p.t)) hits[i]++; i++; }
        }
      }
      const at = hits.findIndex((h, i) => h / tries >= 0.8 && hits.slice(i, i + 3).every((q) => q / tries >= 0.78));
      row[g] = { onTheDay: last ? pct(on, tries) : null, first: last && on / tries >= 0.8 ? p.judge : at < 0 ? null : iso(looks[at] + 16 * DAY) };
    }
    out[p.id] = { tries, ...row }; console.log(p.id, JSON.stringify(out[p.id]));
  }
  return out;
}

/** One test over all cards: the parts of each kind together, read on a day when no other test holds any of its bets. */
function joint() {
  const part = Object.fromEntries(A.parts.map((p) => [p.id, p])), rest = A.extra.map((e) => ({ ...part[e.like], ...e }));
  const all = { hockey: [part.hockey, rest[0]], coins: [part.coins, rest[1]], weather: [part.weather], nba: [part.nba, rest[2]], lines: [part.lines] };
  const TESTS = { "8 January 2028: hockey, coins, weather": [["hockey", "coins", "weather"], "2027-12-15"], "8 July 2028: all five": [["hockey", "coins", "weather", "nba", "lines"], "2028-06-20"] };
  // Cents a share after costs, by kind. "As we wrote" is the middle of the losses each entry expects, with the past gain for weather.
  const WORLDS = {
    "nothing after costs": [0, 0, 0, 0, 0], "nothing before costs (they lose the fee and half the gap)": [-2, -2, -1.2, -2, -2],
    "2 cents in every kind": [2, 2, 2, 2, 2], "4 cents in every kind": [4, 4, 4, 4, 4], "6 cents in every kind": [6, 6, 6, 6, 6],
    "as we wrote": [-3.5, -3, 4.6, -4, -3], "only weather makes 4.6, the rest nothing": [0, 0, 4.6, 0, 0], "only weather makes 8, the rest lose 2": [-2, -2, 8, -2, -2], "only NBA makes 6, the rest lose 1": [-1, -1, -1, 6, -1],
  };
  const out = {};
  for (const [name, [ks, last]] of Object.entries(TESTS)) {
    out[name] = {};
    for (const [world, gains] of Object.entries(WORLDS)) {
      const tries = gains.every((g) => g === 0) ? 6000 : 1500, G = Object.fromEntries(["hockey", "coins", "weather", "nba", "lines"].map((k, i) => [k, gains[i] / 100]));
      const cal = ks.map((k) => all[k].map((p) => [p, k, new Map(calendar(p, ms(last)))])).flat(); let pass = 0, firm = 0, cases = 0, carried = 0; const mine = Object.fromEntries(ks.map((k) => [k, 0]));
      for (let r = 0; r < tries; r++) {
        const b = new Book(), sum = Object.fromEntries(ks.map((k) => [k, [0, 0]]));
        for (let t = ms("2027-01-01"); t <= ms(last); t += DAY) {
          let n = 0, x = 0;
          for (const [p, k, c] of cal) { const w = c.get(t); if (!w) continue; const d = dayOf(p.aDay * w, p.cost, G[k], p.tie ?? A.tie); if (d) { n += d[0]; x += d[1]; sum[k][0] += d[0]; sum[k][1] += d[1]; } }
          if (n) b.add([n, x]);
        }
        cases += b.n.at(-1); for (const k of ks) mine[k] += sum[k][0];
        if (b.pass(300, 100, 2.5)) {
          pass++;
          // One kind carries it: without its best kind the rest is not above zero.
          const best = ks.reduce((a, k) => (sum[k][1] > sum[a][1] ? k : a)); if (ks.reduce((a, k) => a + (k === best ? 0 : sum[k][1]), 0) <= 0) carried++; else firm++;
        }
      }
      out[name][world] = { tries, passes: pct(pass, tries), carriedByOneKind: pct(carried, tries), passesWithoutItsBestKindTooAboveZero: pct(firm, tries), cases: Math.round(cases / tries), share: Object.fromEntries(ks.map((k) => [k, pct(mine[k], cases)])) };
      console.log(name, "|", world, JSON.stringify(out[name][world]));
    }
  }
  return out;
}
const [what, ...ids] = process.argv.slice(2), file = new URL("sim.json", here);
let had = {}; try { had = JSON.parse(readFileSync(file, "utf8")); } catch { /* the first run */ }
if (what === "kinds") writeFileSync(file, JSON.stringify({ ...had, kinds: { ...had.kinds, ...kinds(ids) } }, null, 1) + "\n");
else if (what === "joint") writeFileSync(file, JSON.stringify({ ...had, joint: joint() }, null, 1) + "\n");
else { console.error("say kinds or joint"); process.exit(1); }
