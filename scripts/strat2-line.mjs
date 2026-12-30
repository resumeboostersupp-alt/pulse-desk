// strat2: the registered check of the bond lines (2026-12-30-strat2-bond-line-check). Run once: it will not write over a result.
//   PULSE_CACHE=<cache folder> node --experimental-strip-types scripts/strat2-line.mjs <result file>
import { existsSync, writeFileSync } from "node:fs";
import { barsOf } from "../src/lib/strat2/check.ts";
import { apart, checkOf, readLines, second } from "./strat2-lib.mjs";

const out = process.argv[2];
if (!out) throw new Error("name the result file");
if (existsSync(out)) throw new Error("scored once already");
const read = readLines(), one = checkOf(read), days = Object.fromEntries(Object.entries(one.yields).map(([n, x]) => [n, x.apart]));
for (const x of Object.values(one.yields)) delete x.apart;
const lines = apart({ days: read.lines.days, gain: read.lines.gain, cash: read.cash }, second("lines")), figures = apart(one, second("check")), bars = barsOf(one);
writeFileSync(out, `${JSON.stringify({ registerId: "2026-12-30-strat2-bond-line-check", days: read.lines.days.length, from: read.lines.days[0], to: read.lines.days.at(-1), programs: { linesApart: lines.length, figuresApart: figures.length, first: [...lines, ...figures].slice(0, 20) }, check: one, yieldDaysApart: days, bars }, (_k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(7)) : v), 1)}\n`);
console.log(bars.map((b) => `${b.point} ${b.what}: ${b.ok ? "holds" : "FAILS"}`).join("\n"), "\nprograms apart:", lines.length, figures.length);
