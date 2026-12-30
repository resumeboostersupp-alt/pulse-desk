// The one bench for a new BUY idea (rules: research/buytest/bench-rules.md). Runs anywhere Node runs, GitHub Actions
// included, on histories kept outside the repository. A new idea needs its register entry before this is run on it.
//   node --max-old-space-size=2500 --experimental-strip-types scripts/bench.mjs <strategy.mjs> <kept charts dir> [first day]
// The strategy file: `export default (world) => (view) => [{ name, hold }, ...]` and, if wanted, `export const every = 5`
// (sessions between decisions). `view` holds the past only; one that looks ahead is found out and refused.
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { callsOf, looksAhead, runBench } from "../src/lib/buytest/bench.ts";

export function run(world, make, every = 5) {
  const sessions = []; for (let t = 60; t < world.asOf; t += every) sessions.push(t);
  const peek = looksAhead(world, make, sessions.filter((_, i) => i % 10 === 0));
  if (peek != null) return { refused: "the strategy changed its past calls when later prices changed: it looks ahead", at: peek };
  return { from: world.days[sessions[0]], to: world.days[world.asOf], ...runBench(world, callsOf(world, make(world), sessions)).whole };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [file, dir, from = "2021-12-02"] = process.argv.slice(2);
  if (!dir) { console.error("usage: bench.mjs <strategy.mjs> <kept charts dir> [first day]"); process.exit(2); }
  const { chartWorld } = await import("./buytest2-lib.mjs"), m = await import(pathToFileURL(resolve(file)).href);
  const r = run(chartWorld(dir, from), m.default, m.every);
  console.log(JSON.stringify(r, null, 1));
  if (r.refused && typeof r.refused === "string") process.exit(1);
}
