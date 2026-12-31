// card42: can each kind reach enough cases by its day? Before any count: with the guesses of cards a day that card15 wrote down
// (research/card15/assume.json), over the days of season that are left, how often would a count that comes in by chance (Poisson)
// reach the number the entry asks for? Nothing here is a count, a price or a result.
//   node --experimental-strip-types research/card42/enough.mjs > research/card42/enough.json
import { readFileSync } from "node:fs";
import { KINDS } from "../../src/lib/card42/kinds.ts";
import { addDays, seasonDays } from "../../src/lib/card42/pace.ts";

const assume = JSON.parse(readFileSync(new URL("../card15/assume.json", import.meta.url), "utf8"));
const of = (id) => assume.parts.find((p) => p.id === id), rest = (id) => assume.extra.find((p) => p.id === id).aDay;
/** [low, middle, high] cases a full day of season for each part, and the first day. A part with no guess of its own takes its share of "the rest". */
const like = (id, mid) => { const p = of(id), f = mid / p.aDay; return [p.low * f, mid, p.high * f]; };
const G = {
  "spread-before": ["hockey", like("hockey", rest("hockey-rest") / 3)], "winner-live": ["hockey", like("hockey", 0.75)], "total-live": ["hockey", like("hockey", rest("hockey-rest") / 3)], "long-shot": ["hockey", like("hockey", rest("hockey-rest") / 3)],
  "coin-day": ["coins", like("coins", 0.7)], "coin-long-shot": ["coins", like("coins", rest("coins-long"))], "wx-long-shot": ["weather", like("weather", 1.4)],
  "nba-winner": ["nba", like("nba", 1.2)], "nba-spread": ["nba", like("nba", rest("nba-rest") / 3)], "nba-total": ["nba", like("nba", rest("nba-rest") / 3)], "nba-long-shot": ["nba", like("nba", rest("nba-rest") / 3)],
  "line-winner": ["lines", like("lines", 0.12)], btc15: ["btc15", [10, 15, 20]],
};
export function atLeast(mean, n) {
  let below = 0, log = -mean;
  for (let k = 0; k < n; k++) { below += Math.exp(log); log += Math.log(mean) - Math.log(k + 1); }
  return Math.max(0, 1 - below);
}
const r = (x) => Math.round(x * 10) / 10, pct = (x) => Math.round(100 * x);
const out = [];
for (const k of KINDS) for (const p of k.parts) {
  const g = G[p.part];
  if (!g) continue;
  const start = of(g[0]).start, days = seasonDays(start, p.by, k.season), firstGood = (a) => { for (let d = start; d < "2040-01-01"; d = addDays(d, 7)) if (atLeast(a * seasonDays(start, d, k.season), p.units) >= 0.8) return d; return null; };
  // The latest day on which counting could begin and still reach the number 80 times in 100.
  const latest = (a) => { let last = null; for (let d = start; d <= p.by; d = addDays(d, 1)) { if (atLeast(a * seasonDays(d, p.by, k.season), p.units) >= 0.8) last = d; else break; } return last; };
  out.push({ kind: k.name, part: p.name, id: p.part, from: start, judgedOn: p.on, needed: p.units, seasonDaysLeft: r(days), aDay: g[1].map((x) => Math.round(x * 100) / 100), expected: g[1].map((a) => r(a * days)), enoughIn100: g[1].map((a) => pct(atLeast(a * days, p.units))), neededADay: Math.round((100 * p.units) / days) / 100, latestStart: g[1].map(latest), day80In100: firstGood(g[1][1]) });
}
console.log(JSON.stringify({ about: "Guesses of cards a day at low, middle and high; chance counts, no result. See enough.mjs.", rows: out }, null, 1));
