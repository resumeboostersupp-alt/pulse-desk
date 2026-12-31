// card18: 3,000 made-up cards with the site's own amount, for the second program to work out again.  node research/card18/deck.mjs
import { writeFileSync } from "node:fs";
import { amountOf } from "../../src/lib/kpm157/card.ts";
let s = 18;
const rnd = () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
const rows = [];
for (let i = 0; i < 3000; i++) {
  const price = Math.round(2 + rnd() * 93) / 100, near = Math.round(Math.min(0.99, price + rnd() * 0.25) * 1e4) / 1e4, event = Math.round(rnd() * 500) / 100, day = Math.round(rnd() * 1500) / 100;
  const a = amountOf({ venue: "kalshi", price, feeRate: null, near, resting: 1e6 }, 100, { event, day });
  rows.push([price, near, event, day, a.shares, a.cost]);
}
writeFileSync(new URL("deck.json", import.meta.url), `[\n${rows.map((r) => JSON.stringify(r)).join(",\n")}\n]\n`);
console.log(rows.filter((r) => r[4] > 0).length, "of 3000 with an amount");
