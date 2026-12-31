// earn9: writes the one count into research/earn/round9.json and src/lib/trends/waves-results.ts.
// node --experimental-strip-types scripts/earn9-write.mjs <dir>
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SHOWN } from "../src/lib/trends/numbers-page.ts";
import { runsOf } from "./earn9-waves.mjs";
const dir = process.argv[2], { registerId, today, cells } = JSON.parse(readFileSync(join(dir, "cells.json"), "utf8")), held = JSON.parse(readFileSync(join(dir, "held.json"), "utf8"));
const lots = readdirSync(dir).filter((f) => /^lots-\d+\.json$/.test(f)).flatMap((f) => JSON.parse(readFileSync(join(dir, f), "utf8"))), sum = (k) => lots.reduce((s, x) => s + x[k], 0), rd = (x, n = 3) => Number(x.toFixed(n)), lines = cells.filter((c) => c.line);
const sizes = cells.filter((c) => c.size).length, by = (cs) => Object.fromEntries(SHOWN.map((k) => [k, cs.filter((c) => c.kind === k).length]));
const out = {
  registerId, status: "scored", countedOn: today, cells: cells.length, quarters: new Set(cells.map((c) => c.quarter)).size, sizesMet: sizes, lines: lines.length, runs: runsOf(lines).length,
  byLot: { deals: lots.length, linesMean: rd(sum("lines") / lots.length), quartersWithLinePer100: rd((100 * sum("withLine")) / sum("quarters")), sizesMetMean: rd(sum("sizes") / lots.length, 1), sizesMetMost: Math.max(...lots.map((l) => l.sizes)), dealsWithAsMany: lots.filter((l) => l.lines >= lines.length).length },
  needed: 12, readersAsked: false, answer: lines.length < 12 ? "too few to tell" : "see the readers",
};
const small = (c) => ({ quarter: c.quarter, kind: c.kind, industry: c.industry, now: [c.shows, c.read], yearBefore: [c.showsThen, c.readThen], othersNow: [c.others.shows, c.others.read], othersYearBefore: [c.others.showsThen, c.others.readThen], p: Number(c.p.toPrecision(2)) });
const newest = cells.map((c) => c.quarter).sort().at(-1), then = `${Number(newest.slice(0, 4)) - 1}${newest.slice(4)}`;
const readable = Object.fromEntries([...new Set(SHOWN.flatMap((k) => Object.entries(held[k][newest]).filter(([, n]) => n >= 10).map(([i]) => i)))].sort().map((i) => [i, Object.fromEntries(SHOWN.map((k) => [k, [held[k][newest][i] ?? 0, held[k][then][i] ?? 0]]))]));
writeFileSync(new URL("../research/earn/round9.json", import.meta.url), `${JSON.stringify({ ...out, lookedAtByKind: by(cells), sizesMetByKind: by(cells.filter((c) => c.size)), linesFound: lines.map(small), newest, readable })}\n`);
writeFileSync(new URL("../src/lib/trends/waves-results.ts", import.meta.url), `// Written by scripts/earn9-write.mjs from the one count (research/earn/round9.json holds more of it). Do not edit by hand.\n// How often a trend in company reports was shared by an industry, and how often luck alone made it look so; no price was read.\nexport const wavesResults = ${JSON.stringify(out, null, 1)} as const;\n`);
console.log(JSON.stringify(out));
