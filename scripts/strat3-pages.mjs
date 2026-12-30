// strat3: the few stored figures the pages and the ledger say, made from the stored runs.
//   node --experimental-strip-types scripts/strat3-pages.mjs     writes src/lib/strat3/results.ts
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url)), read = (p) => JSON.parse(readFileSync(here(`../research/strat3/${p}.json`), "utf8")), round = (x) => Number(x.toPrecision(5));
export function pagesFile(line = read("line-check"), why = read("why")) {
  const i = line.check.interest, out = { registerId: line.registerId, holds: line.bars.filter((b) => b.point <= 5).every((b) => b.ok) && line.programs.linesApart + line.programs.figuresApart === 0, missed: line.bars.filter((b) => !b.ok).map((b) => b.what), days: line.days, months: line.check.fund.months, fundCorr: round(line.check.fund.corr), interest: { from: why.years[0].year, to: why.years.at(-1).year, rms: round(100 * i.rms), bar: round(50 * i.rmsWithout), mean: why.noonAgainstPolicy.mean }, yen: { corr: round(line.check.yahoo.JPY.corr), bar: 0.97 } };
  return `// Generated from the stored runs of register ${line.registerId} (scripts/strat3-pages.mjs). Do not edit by hand.\n/** interest: how far the fund's interest part was from the policy rates' by year (points), the most allowed, and the mean difference. */\nexport const strat3: { registerId: string; holds: boolean; missed: string[]; days: number; months: number; fundCorr: number; interest: { from: number; to: number; rms: number; bar: number; mean: number }; yen: { corr: number; bar: number } } = ${JSON.stringify(out, null, 1)};\n`;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) writeFileSync(here("../src/lib/strat3/results.ts"), pagesFile());
