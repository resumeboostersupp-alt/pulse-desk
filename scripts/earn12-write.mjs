// earn12: writes the four judgings, each made once, into research/earn/round12.json and src/lib/trends/said-results.ts.
// node --experimental-strip-types scripts/earn12-write.mjs <doubt> <doubt2> <weak> <weak4>   (folders with judged.json)
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BAR, low } from "./earn11-signs.mjs";
const dirs = process.argv.slice(2), rd = (x) => (x == null ? null : Number(x.toFixed(3)));
const of = [["ws1Part2", "2026-12-31-earn11-signs-of-trouble", "ws1", "doubt"], ["ws3Results", "2026-12-31-earn12-doubt-ws3", "ws3", "doubt"], ["ws2Results", "2026-12-31-earn12-weak-controls-ws2", "ws2", "weak"], ["ws4Results", "2026-12-31-earn12-weak-controls-ws4", "ws4", "weak"]];
const all = {}, whole = {};
of.forEach(([name, registerId, finder, sign], i) => {
  const j = JSON.parse(readFileSync(join(dirs[i], "judged.json"), "utf8"));
  all[name] = { registerId, status: "scored", finder, sign, judged: j.judged, unclear: j.unclear, readersDiffered: j.differed, taken: j.taken, right: j.right, there: j.there, rightLow: rd(low(j.right, j.taken)), foundLow: rd(low(j.right, j.there)), bar: BAR, answer: j.answer };
  whole[name] = { ...all[name], wrong: j.wrong, missed: j.missed };
});
writeFileSync(new URL("../research/earn/round12.json", import.meta.url), `${JSON.stringify(whole)}\n`);
writeFileSync(new URL("../src/lib/trends/said-results.ts", import.meta.url), `// Written by scripts/earn12-write.mjs from the judgings, each made once (research/earn/round12.json). Do not edit by hand.\n// How often each finder of a company's own sentence agrees with AI readers who do not know its answer; no price was read.\n${Object.entries(all).map(([k, v]) => `export const ${k} = ${JSON.stringify(v, null, 1)} as const;`).join("\n")}\n`);
