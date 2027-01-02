// card45, card46: how long after a card is made a visitor can read of it, before and after, from the kept run times (runs.json) and the
// page's own rules for asking. Every opening moment of the page and every place of the device in the 20 seconds is counted alike. Times only.
//   node research/card45/waits.mjs
import { readFileSync } from "node:fs";
import { nextAsk } from "../../src/lib/card45/line.ts";

const runs = JSON.parse(readFileSync(new URL("./runs.json", import.meta.url), "utf8")), MIN = 60_000, STILL = 1.5 / 60, H = Date.UTC(2027, 0, 1);
const q = (v, p) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(p * v.length))], f = (x) => x.toFixed(1).padStart(5);
const say = (name, v) => console.log(`${name.padEnd(58)} middle ${f(q(v, 0.5))}  nine in ten under ${f(q(v, 0.9))}  longest ${f(Math.max(...v))}   (${v.length} cases)`);
for (const [k, name] of [["afterTheBuys", "hockey, NBA, weather"], ["afterTheLanes", "coins, bookmakers' odds"]]) {
  const made = runs[k], spreads = [0, 0.25, 0.5, 0.75, 1], phases = Array.from({ length: 36 }, (_, i) => (i + 0.5) / 12);
  const ask = (m, s) => (nextAsk(H + m * MIN, s) - H) / MIN - m;
  console.log(`\n${name}: made ${f(q(made, 0.5))} minutes past the half hour in the middle of ${made.length} runs, nine in ten by ${f(q(made, 0.9))}`);
  say("  a page with the cards open, before (every 3 minutes)", made.flatMap(() => phases));
  say("  the same, after", made.flatMap((m) => phases.flatMap((p) => spreads.map((s) => Math.min(p, ask(m, s))))));
  say("  any other page, after (before: never)", made.flatMap((m) => spreads.map((s) => ask(m, s) + STILL)));
}
console.log(`\nthe five lanes before the coin step: ${f(q(runs.lanesTookSec, 0.5) / 60)} minutes in the middle, ${f(q(runs.lanesTookSec, 0.9) / 60)} for nine in ten`);
