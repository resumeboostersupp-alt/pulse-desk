// earn11: writes the one judging into research/earn/round11.json and src/lib/trends/sign-results.ts.
// node --experimental-strip-types scripts/earn11-write.mjs <judged.json>
import { readFileSync, writeFileSync } from "node:fs";
import { BAR, ENTRY } from "./earn11-signs.mjs";
const j = JSON.parse(readFileSync(process.argv[2], "utf8")), rd = (x) => (x == null ? null : Number(x.toFixed(3)));
const out = { registerId: ENTRY, status: "scored", part: "one", judged: j.judged, readersDiffered: j.differed, unclear: j.unclear, bar: BAR, weak: { taken: j.taken, right: j.right, there: j.there, found: j.found, rightLow: rd(j.lowEnd), answer: j.answer }, doubt: { answer: "waits for part two" }, labelShownToday: { sentences: j.judged, right: j.labelRight } };
writeFileSync(new URL("../research/earn/round11.json", import.meta.url), `${JSON.stringify({ ...out, wrong: j.wrong, missed: j.missed })}\n`);
writeFileSync(new URL("../src/lib/trends/sign-results.ts", import.meta.url), `// Written by scripts/earn11-write.mjs from the one judging (research/earn/round11.json). Do not edit by hand.\n// How often the finder of a stated weakness in controls agrees with readers who do not know it; no price was read.\nexport const signResults = ${JSON.stringify(out, null, 1)} as const;\n`);
