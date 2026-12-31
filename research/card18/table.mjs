// card18: the bars over the parts of either program.  node research/card18/table.mjs js|py [rate] [mean] [rule in full]
import { readdirSync, readFileSync } from "node:fs";
export const WORLDS = ["right", "half", "quarter", "nothing", "worse"], HOWS = ["apart", "together"], POTS = ["hockey", "coins", "weather", "nba", "lines", "all"];
const at = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
/** cell[rule][pot][world|how] */
export function cells(prog, rate = "1", mean = "3", seed = "1") {
  const dir = new URL("parts/", import.meta.url), out = {};
  for (const f of readdirSync(dir).filter((x) => x.startsWith(`${prog}-`) && x.endsWith(`-${rate}-${mean}-${seed}.json`))) {
    const p = JSON.parse(readFileSync(new URL(f, dir), "utf8"));
    for (const [rule, pots] of Object.entries(p.total)) {
      out[rule] ??= {};
      for (const [pot, t] of Object.entries(pots)) {
        out[rule][pot] ??= {};
        out[rule][pot][`${p.world}|${p.how}`] = { seasons: p.seasons, middle: at(t.end, 0.5), tenth: at(t.end, 0.1), half: Math.round((1000 * t.half) / p.seasons) / 10, run: at(t.run, 0.5), most: Math.round(t.most * 100) / 100, over: Math.round((1000 * t.over) / p.seasons / 182) / 10, paid: Math.round(t.paid / p.seasons) };
      }
    }
  }
  return out;
}
/** Which bars a rule misses in one pot. */
export function misses(pot) {
  const bad = [];
  for (const how of HOWS) {
    const c = (w) => pot[`${w}|${how}`];
    if (c("right").middle < 100) bad.push(`right ${how}: middle ${c("right").middle}`);
    if (c("right").tenth < 75) bad.push(`right ${how}: worst tenth ${c("right").tenth}`);
    for (const [w, most] of [["right", 1], ["half", 5], ["quarter", 10], ["nothing", 20]]) if (c(w).half > most) bad.push(`${w} ${how}: $50 or less in ${c(w).half} of 100`);
    if (c("nothing").middle < 70) bad.push(`nothing ${how}: middle ${c("nothing").middle}`);
    const top = Math.max(...WORLDS.map((w) => c(w).most));
    if (top > 15.001) bad.push(`${how}: up to $${top} in one day`);
  }
  return bad;
}
if (process.argv[1]?.endsWith("table.mjs")) {
  const [prog = "js", rate = "1", mean = "3", full] = process.argv.slice(2), all = cells(prog, rate, mean);
  for (const [rule, pots] of Object.entries(all)) {
    const bad = POTS.map((k) => [k, misses(pots[k])]).filter(([, b]) => b.length);
    console.log(rule, bad.length ? "MISSES" : "MEETS EVERY BAR");
    for (const [k, b] of bad) console.log("   ", k, b.join("; "));
    if (rule === full) for (const k of POTS) for (const w of WORLDS) for (const h of HOWS) console.log("  ", k.padEnd(8), w.padEnd(8), h.padEnd(9), JSON.stringify(pots[k][`${w}|${h}`]));
  }
}
