// Adds up the parts of /api/jobs?mode=algo27-prices: node research/algo27/add-parts.mjs part1.json part2.json ...
// Every number in the answers is a count of rows, so adding is all there is to it. Refuses a set that does not end.
import { readFileSync } from "node:fs";

const add = (a, b) => {
  if (typeof b === "number") return (a ?? 0) + b;
  const out = { ...(a ?? {}) };
  for (const [k, v] of Object.entries(b)) out[k] = add(out[k], v);
  return out;
};
const parts = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, "utf8")));
if (!parts.length || new Set(parts.map((p) => p.what)).size !== 1) throw new Error("give the parts of one count");
if (parts.filter((p) => p.done).length !== 1 || !parts.at(-1).done) throw new Error("the last part must be the one that says done, and only that one");
const sum = parts.map((p) => p.counts ?? p.buys).reduce(add, {});
if (sum.bySeries) sum.bySeries = Object.fromEntries(Object.entries(sum.bySeries).sort((a, b) => b[1].unknown - a[1].unknown).slice(0, 40));
console.log(JSON.stringify(sum, null, 1));
