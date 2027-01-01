// kpm187: what Kalshi's bets on the four clubs do to the count and the error of the running hockey test, on made-up seasons, with the real
// judge (src/lib/algo29/judge.server.ts). No stored row, price or result is read. The seasons are kpm185's. node research/kpm187/power.mjs
import { beforeCell, buyCell } from "../../src/lib/algo29/judge.server.ts";
let seed = 187;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, normal = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const cdf = (x) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp((-x * x) / 2), p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return x > 0 ? 1 - p : p; };
const SHARE = 1 - (28 * 27) / (32 * 31), SD = 2.4, GAMES = 650, A_DAY = 6.5, clip = (x) => Math.min(0.97, Math.max(0.03, x));
/** One made-up season: Kalshi's rows, and the same lines again from Polymarket. `skill`: how much of a game's true strength our chance knows. `gift`: cents a BUY earns beyond its cost. */
function season(skill, gift) {
  const kalshi = [], poly = [];
  for (let g = 0; g < GAMES; g++) {
    const day = new Date(Date.parse("2027-01-08T12:00:00Z") + Math.floor(g / A_DAY) * 86_400_000).toISOString().slice(0, 10), game = `NHL|${day}|A${g}|H${g}`, strength = 0.2 + 0.7 * normal(), off = skill ? 0 : 0.03 * normal();
    let m = Math.round(strength + SD * normal()); if (m === 0) m = rnd() < 0.5 ? 1 : -1;
    const home = 4 + Math.max(0, m), away = 4 + Math.max(0, -m), base = { at: `${day}T23:05:00.000Z`, game, p_before: 0, p_pace: 0, fee: 0, final_home: home, final_away: away };
    const row = (venue, id, kind, side, line) => {
      const s = side === "home" ? strength : -strength, mid = side === "home" ? 0.2 : -0.2, true_ = clip(1 - cdf((Math.max(line, 0) - s) / SD)), plain = clip(1 - cdf((Math.max(line, 0) - mid) / Math.hypot(SD, 0.7))), p = clip(plain + skill * (true_ - plain) + (side === "home" ? off : -off));
      const buy = kind === "spread" && rnd() < 0.12 ? (rnd() < 0.5 ? "yes" : "no") : null, fair = buy === "yes" ? true_ : 1 - true_;
      return { ...base, venue, id: `${venue}${g}${id}`, kind, side, line, p, p_plain: plain, buy_side: buy, cost: buy ? fair - gift : null };
    };
    for (const side of ["home", "away"]) { kalshi.push(row("kalshi", `w${side}`, "winner", side, 0)); for (const line of [1.5, 2.5]) { const k = row("kalshi", `s${side}${line}`, "spread", side, line); kalshi.push(k); if (line === 1.5 || side === "home") poly.push({ ...k, venue: "polymarket", id: `p${k.id}` }); } }
  }
  // A game has one of 4 clubs of 32 with chance 1 - (28 x 27) / (32 x 31) = 0.238. Before, such a game had Polymarket's rows alone, or none.
  const four = new Set(Array.from({ length: GAMES }, (_, g) => g).filter(() => rnd() < SHARE).map((g) => `A${g}|`)), rest = (r) => !four.has(`${r.game.split("|")[2]}|`);
  return { "before": [...kalshi.filter(rest), ...poly], "before, Polymarket without these games": [...kalshi, ...poly].filter(rest), "now": [...kalshi, ...poly] };
}
const SEASONS = 400, out = {};
const add = (k, f) => { (out[k] ??= []).push(f); };
for (const [name, skill, gift] of [["nothing in it", 0, 0], ["a little", 0.3, 0.03]]) for (let i = 0; i < SEASONS; i++) { const s = season(skill, gift); for (const [w, rows] of Object.entries(s)) { add(`${name}, chance, ${w}`, beforeCell(rows, 200)); add(`${name}, BUYs, ${w}`, buyCell(rows)); } }
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length, r = (x, k = 3) => Math.round(x * 10 ** k) / 10 ** k;
console.table(Object.fromEntries(Object.entries(out).map(([k, cs]) => [k, { counted: r(mean(cs.map((c) => c.rows)), 0), days: r(mean(cs.map((c) => c.dueDays)), 0), meanT: r(mean(cs.map((c) => c.t ?? 0)), 2), spreadOfT: r(Math.sqrt(mean(cs.map((c) => (c.t ?? 0) ** 2)) - mean(cs.map((c) => c.t ?? 0)) ** 2), 2), passes: `${r(100 * mean(cs.map((c) => (c.barsOk ? 1 : 0))), 1)}%` }])));
