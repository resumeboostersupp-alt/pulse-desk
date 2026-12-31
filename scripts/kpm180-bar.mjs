// kpm180: what the correction over the whole register asks of ONE new result today, and what each test with several looks can find
// with it. Reads the committed register and results only; asks no host and no store, and writes nothing.
//   node --experimental-strip-types scripts/kpm180-bar.mjs
import { readFileSync } from "node:fs";
import { otherCells } from "./algo7-look.mjs";
import { lookPower, registerP, zOf } from "../src/lib/kpm180/look-power.ts";
import { designOf } from "../src/lib/bp7/sequential.ts";

const others = await otherCells("2026-12-28-bp13-weather-after-fees-forward"), p = registerP(others);
console.log(`cells ${others.length + 1}; a new single result needs p ${p.toPrecision(3)} or less, z ${zOf(p).toFixed(2)}`);
const entries = JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries;
/** Rows a day: counted where a count exists (research/kpm180/assume.json says which), else the entry's own guess. */
const plans = JSON.parse(readFileSync(new URL("../research/kpm180/assume.json", import.meta.url), "utf8")).money.filter((m) => m.planned && !m.id.endsWith("-tied"));
for (const m of plans) {
  const share = m.season.reduce((a, [, , w]) => Math.max(a, w), 0);
  for (const rate of m.aDay) {
    const rows = lookPower(designOf(entries.find((e) => e.id === m.entry)), { from: m.start, perDay: rate * share, tie: m.rho, spread: 0.469 }, p);
    console.log(`${m.entry} at ${rate} a day: ${rows.map((r) => `${r.date} ${r.rows} rows, ${r.needs == null ? r.why : `z ${r.needs.toFixed(2)}, ${r.cents.toFixed(1)}c`}`).join(" | ")}`);
  }
}
