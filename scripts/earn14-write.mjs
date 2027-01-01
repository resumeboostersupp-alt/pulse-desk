// earn14: writes the one judging of tn1 (part one of 2026-12-31-earn13-who-names-whom) into research/earn/round14.json and
// src/lib/trends/name-results.ts. Numbers only: no sentence and no name.
// node --experimental-strip-types scripts/earn14-write.mjs <folder with judged.json>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BAR, ID, KINDS } from "./earn13-names.mjs";
const j = JSON.parse(readFileSync(join(process.argv[2], "judged.json"), "utf8")), rd = (x) => (x == null ? null : Number(x.toFixed(3)));
const kinds = Object.fromEntries(KINDS.map((k) => { const x = j.by[k]; return [k, { taken: x.taken, right: x.right, there: x.there, rightLow: rd(x.rightLow), foundLow: rd(x.foundLow), answer: x.answer }]; }));
const all = { registerId: ID, status: "scored", part: "one", finder: "tn1", judged: j.judged, readersDiffered: j.differed, unclear: j.unclear, bar: BAR, kinds, passed: KINDS.filter((k) => j.by[k].answer === "passed").length };
writeFileSync(new URL("../research/earn/round14.json", import.meta.url), `${JSON.stringify({ ...all, sentencesWrong: Object.fromEntries(KINDS.map((k) => [k, j.by[k].wrong])), sentencesMissed: Object.fromEntries(KINDS.map((k) => [k, j.by[k].missed])) })}\n`);
writeFileSync(new URL("../src/lib/trends/name-results.ts", import.meta.url), `// Written by scripts/earn14-write.mjs from the one judging (research/earn/round14.json). Do not edit by hand.\n// How often the finder of ties between two companies agrees with AI readers who do not know its answer; no price was read.\nexport const nameResults = ${JSON.stringify(all, null, 1)} as const;\n`);
