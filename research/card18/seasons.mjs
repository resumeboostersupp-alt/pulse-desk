// card18, the first program (register 2026-12-31-card18-practice-size-seasons): made-up seasons of practice cards, with the site's own
// sum for the amount. No price, chance or result of a real bet is read. Every figure below is the entry's.
//   node research/card18/seasons.mjs <world> <apart|together> <seasons> [seed] [rate 0.5|1|2] [mean points 1|3|8]
// writes one part into research/card18/parts/. table.mjs puts the parts together.
import { mkdirSync, writeFileSync } from "node:fs";
import { amountOf, feeOf } from "../../src/lib/kpm157/card.ts";
import { RULE } from "../../src/lib/kpm157/kinds.ts";
import { sharesFor } from "./share.mjs";

const [world, how, count, seed0 = "1", rate0 = "1", mean0 = "3"] = process.argv.slice(2), seasons = Number(count), RATE = Number(rate0), MEAN = Number(mean0) / 100, together = how === "together";
const REAL = { right: 1, half: 0.5, quarter: 0.25, nothing: 0, worse: 0 }[world], WORSE = world === "worse" ? 0.02 : 0;
if (REAL == null || !["apart", "together"].includes(how) || !(seasons > 0)) { console.error("say a world, apart or together, and how many seasons"); process.exit(1); }
const WEEKS = 26;
/** [kind, cards a day, lowest and highest price in cents, half the width of the range] */
const PARTS = [["hockey", 0.75, 21, 80, 0.08], ["hockey", 0.75, 3, 80, 0.08], ["coins", 0.7, 21, 80, 0.08], ["coins", 0.3, 3, 19, 0.08], ["weather", 1.4, 3, 19, 0.07], ["nba", 3, 21, 80, 0.08], ["lines", 0.12, 21, 80, 0.08]];
const KINDS = ["hockey", "coins", "weather", "nba", "lines"], DAY = { hockey: 15, coins: 5, weather: 15, nba: 15, lines: 15 };
const RULES = [{ id: "now" }]; for (const [n, bet] of [["one", 5], ["two", 2], ["three", 1]]) for (const week of [30, 25, 20, 15, 10]) RULES.push({ id: `${n}-${week}`, bet, week, day: 15 });

let s = (Number(seed0) * 7919 + ["right", "half", "quarter", "nothing", "worse"].indexOf(world) * 104729 + (together ? 15485863 : 0)) | 0;
const rnd = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const poisson = (m) => { let k = 0, p = Math.exp(-m), u = rnd(), c = p; while (u > c && k < 200) { k++; p *= m / k; c += p; } return k; };
// The cut of the bell curve below which a share p falls, by ten-thousandths, added up once.
const CUT = new Float64Array(10001); { let x = -6, c = 0, i = 1; const h = 0.0002; while (i < 10000 && x < 6) { c += Math.exp(-((x + h / 2) ** 2) / 2) * 0.3989422804014327 * h; x += h; while (i < 10000 && c >= i / 10000) CUT[i++] = x; } CUT[0] = -9; while (i <= 10000) CUT[i++] = 9; }

function facts(kind, lo, hi, half) {
  const price = Math.round(lo + Math.floor(rnd() * (hi - lo + 1))) / 100, fee = feeOf("kalshi", price, null);
  const near = Math.min(0.97, price + fee + RULE.room - MEAN * Math.log(1 - rnd())), ours = Math.min(0.98, near + half), mid = price - (price <= 0.2 ? 0.01 : 0.015);
  return { kind, price, near, p: Math.max(0.005, mid + REAL * (ours - mid) - WORSE) };
}
/** One day's cards in the order they are shown: what each is, which event it hangs on, and whether it wins. */
function dayCards() {
  const out = []; let ev = 0;
  for (const kind of KINDS) {
    const parts = PARTS.filter((p) => p[0] === kind), tie = kind === "coins" || together ? 0.5 : 0.05, luck = gauss(), a = Math.sqrt(tie), b = Math.sqrt(1 - tie), threes = together && (kind === "hockey" || kind === "nba");
    for (const [, perDay, lo, hi, half] of parts) for (let n = poisson((perDay * RATE) / (threes ? 3 : 1)); n > 0; n--) {
      const f = facts(kind, lo, hi, half), won = a * luck + b * gauss() < CUT[Math.round(f.p * 10000)], event = ev++;
      for (let k = threes ? 3 : 1; k > 0; k--) out.push({ ...f, won, event, at: rnd() });
    }
  }
  return out.sort((x, y) => x.at - y.at);
}
const POTS = [...KINDS, "all"], nums = () => Object.fromEntries(POTS.map((k) => [k, { end: [], half: 0, run: [], most: 0, over: 0, paid: 0 }]));
const total = Object.fromEntries(RULES.map((r) => [r.id, nums()])), cheap = { cards: 0, lost: 0 }, cards = { n: 0, cost: 0, event: 0 };
const started = Date.now();
for (let r = 0; r < seasons; r++) {
  const pot = RULES.map(() => POTS.map(() => ({ money: 100, half: false, run: 0, longest: 0, week: 0, day: 0, back: 0 })));
  for (let d = 0; d < WEEKS * 7; d++) {
    if (d % 7 === 0) for (const ps of pot) for (const p of ps) p.week = 0;
    for (const ps of pot) for (const p of ps) { p.day = 0; p.back = 0; }
    const usedDay = {}, usedEvent = new Map();
    for (const c of dayCards()) {
      // The amount as the site writes it today: the kind's own $100.
      const left = { event: RULE.practice * RULE.perEvent - (usedEvent.get(c.event) ?? 0), day: DAY[c.kind] - (usedDay[c.kind] ?? 0) };
      const a = amountOf({ venue: "kalshi", price: c.price, feeRate: null, near: c.near, resting: 1e6 }, RULE.practice, left);
      if (!a.shares) continue;
      usedDay[c.kind] = (usedDay[c.kind] ?? 0) + a.cost; usedEvent.set(c.event, (usedEvent.get(c.event) ?? 0) + a.cost);
      cards.n++; cards.cost += a.cost; cards.event = Math.max(cards.event, usedEvent.get(c.event));
      if (c.price <= 0.2) { cheap.cards++; if (!c.won) cheap.lost++; }
      const own = KINDS.indexOf(c.kind), w = { venue: "kalshi", price: c.price, feeRate: null, ...a };
      for (let i = 0; i < RULES.length; i++) for (const j of [own, 5]) {
        const p = pot[i][j], R = RULES[i], give = i === 0 ? a : sharesFor(w, Math.min(R.bet, R.day - p.day, R.week - p.week));
        if (!give.shares) continue;
        p.day += give.cost; p.week += give.cost;
        if (p.money + 1e-9 < give.cost) continue;
        p.money -= give.cost; if (c.won) p.back += give.shares;
        p.run = c.won ? 0 : p.run + 1; if (p.run > p.longest) p.longest = p.run;
        total[R.id][POTS[j]].paid += give.cost;
      }
    }
    for (let i = 0; i < RULES.length; i++) for (let j = 0; j < 6; j++) { const p = pot[i][j], t = total[RULES[i].id][POTS[j]]; p.money += p.back; if (p.money <= 50 + 1e-9) p.half = true; if (p.day > t.most) t.most = p.day; if (p.day > 15 + 1e-6) t.over++; }
  }
  for (let i = 0; i < RULES.length; i++) for (let j = 0; j < 6; j++) { const p = pot[i][j], t = total[RULES[i].id][POTS[j]]; t.end.push(Math.round(p.money * 100) / 100); t.run.push(p.longest); if (p.half) t.half++; }
}
mkdirSync(new URL("parts/", import.meta.url), { recursive: true });
writeFileSync(new URL(`parts/js-${world}-${how}-${rate0}-${mean0}-${seed0}.json`, import.meta.url), JSON.stringify({ world, how, seasons, rate: RATE, mean: MEAN, cheap, cards, total }));
console.log(world, how, seasons, "seasons in", Math.round((Date.now() - started) / 1000), "s", "cards a day", (cards.n / seasons / 182).toFixed(2), "mean cost", (cards.cost / cards.n).toFixed(2));
