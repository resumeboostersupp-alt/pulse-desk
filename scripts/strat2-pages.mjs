// strat2: the few stored figures the pages and the ledger say, made from the stored runs.
//   PULSE_CACHE=<cache folder> node --experimental-strip-types scripts/strat2-pages.mjs rise     what a rise of one point takes off a new bond of each length, at the last day's yields: research/strat2/rise.json
//   node --experimental-strip-types scripts/strat2-pages.mjs write                               src/lib/strat2/results.ts from the stored files
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { worth } from "../src/lib/strat2/line.ts";

const here = (p) => fileURLToPath(new URL(p, import.meta.url)), read = (p) => JSON.parse(readFileSync(here(`../research/strat2/${p}.json`), "utf8")), round = (x) => Number(x.toPrecision(6));
export function pagesFile(run = read("results"), line = read("line-check"), rise = read("rise"), fund = read("q4-fund-second")) {
  const cells = run.cells.map((c) => ({ id: c.id, verdict: c.verdict, calls: c.calls, from: c.from.slice(0, 4), to: c.to.slice(0, 4), leads: Object.fromEntries(c.parts.map((p) => [p.over, { before: round(p.before.mean), after: round(p.after.mean), t: round(p.after.t), halves: p.halves.map(round) }])) }));
  const out = { registerId: run.registerId, lineId: line.registerId, tests: run.tests, days: line.days, lineHolds: line.bars.every((b) => b.ok) && line.programs.linesApart + line.programs.figuresApart === 0, funds: Object.fromEntries(Object.entries(line.check.funds).map(([f, x]) => [f, round(x.corr)])), cells, monthEndOnFund: round(fund.parts[0].after.mean), rise };
  return `// Generated from the stored runs of register ${run.registerId} (scripts/strat2-pages.mjs write). Do not edit by hand.\nexport type BondCell = { id: "Q1" | "Q2" | "Q3" | "Q4"; verdict: "passed" | "cannot tell" | "did not pass"; calls: number; from: string; to: string; leads: Record<string, { before: number; after: number; t: number; halves: number[] }> };\nexport const strat2: { registerId: string; lineId: string; tests: number; days: number; lineHolds: boolean; funds: Record<string, number>; cells: BondCell[]; monthEndOnFund: number; rise: { day: string; points: number; lengths: { years: number; yield: number; change: number }[] } } = ${JSON.stringify(out, null, 1)};\n`;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv[2] === "rise") {
    const { readLines } = await import("./strat2-lib.mjs"), q = readLines().rows.at(-1), points = 1;
    writeFileSync(here("../research/strat2/rise.json"), `${JSON.stringify({ day: q.day, points, lengths: [2, 5, 10, 30].map((n) => ({ years: n, yield: q.y[n], change: round(worth(n, q.y[n] / 100, (q.y[n] + points) / 100, 0) - 1) })) }, null, 1)}\n`);
  } else if (process.argv[2] === "write") writeFileSync(here("../src/lib/strat2/results.ts"), pagesFile());
  else throw new Error("rise or write");
}
