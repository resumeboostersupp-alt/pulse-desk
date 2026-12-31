// earn8: writes the one judging (scripts/earn8-numbers.mjs judge ... aside) into research/earn/round8.json and
// src/lib/trends/numbers-results.ts. node --experimental-strip-types scripts/earn8-write.mjs <judged.json> <lot.json>
import { readFileSync, writeFileSync } from "node:fs";
const [judged, lot] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, "utf8"))), rd = (x) => (x == null ? null : Number(x.toFixed(3)));
const kinds = Object.fromEntries(Object.entries(judged.kinds).map(([k, v]) => [k, { taken: v.taken, right: v.right, there: v.there, found: v.found, rightLow: rd(v.rightLow), answer: v.answer }]));
const out = { registerId: judged.registerId, status: "scored", drawnFrom: { units: lot.units, companies: lot.companies }, judged: judged.units, workedOn: lot.work.length, kinds };
writeFileSync(new URL("../research/earn/round8.json", import.meta.url), `${JSON.stringify({ ...out, caught: judged.caught, differences: judged.wrong }, null, 1)}\n`);
writeFileSync(new URL("../src/lib/trends/numbers-results.ts", import.meta.url), `// Written by scripts/earn8-write.mjs from the one judging (research/earn/round8.json holds all of it). Do not edit by hand.\n// How often the finder of trends agrees with readers who do not know it, on real company-quarters kept apart; no price was read.\nexport const numbersResults = ${JSON.stringify(out, null, 1)} as const;\n`);
