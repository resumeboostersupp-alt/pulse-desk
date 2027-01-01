// kpm190: nights and dates until a live record of temperature long shots could show a true gain 8 times in 10.
//   node research/kpm190/power.mjs      writes power.json. Only card13's printed sums are read; no row.
import { readFileSync, writeFileSync } from "node:fs";
const L = JSON.parse(readFileSync(new URL("../card13/judge.json", import.meta.url), "utf8")).parts["long-shot"].all, KEPT = 238, POWER80 = 0.8416;
const spread = L.se * Math.sqrt(L.days), share = L.days / KEPT, FROM = Date.parse("2027-01-11T00:00:00Z"); // one night's error, from the error by night
const day = (n) => new Date(FROM + Math.ceil(n) * 864e5).toISOString().slice(0, 10), rows = [];
for (const [bar, z] of [["the cards' bar, t 2.5", 2.5], ["the whole register's bar on 1 January 2027, z 3.66", 3.66]]) for (const cents of [2, 3, 4.6]) for (const [pace, k] of [["every night card13's rule gives", 1], ["half of those nights", 0.5]]) {
  const nights = Math.ceil((((z + POWER80) * spread) / (cents / 100)) ** 2); rows.push({ bar, cents, pace, nightsWithABet: nights, calendarNights: Math.ceil(nights / (share * k)), lastNight: day(nights / (share * k)) });
}
const out = { from: "2027-01-11", spreadOfANight: Math.round(spread * 1e4) / 1e4, nightsWithABetA100: Math.round(share * 1000) / 10, rows };
writeFileSync(new URL("power.json", import.meta.url), JSON.stringify(out, null, 1) + "\n"); console.log(out.spreadOfANight, out.nightsWithABetA100); console.table(rows);
