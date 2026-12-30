// strat3: the registered check of the currency lines (2026-12-30-strat3-currency-line-check). Run once: it will not write over a result.
//   PULSE_CACHE=<cache folder> node --experimental-strip-types scripts/strat3-line.mjs <result file>
import { existsSync, writeFileSync } from "node:fs";
import { barsOf, gainsOf } from "../src/lib/strat3/line.ts";
import { apart } from "./strat2-lib.mjs";
import { readPolicy, readPrices, runCheck, second } from "./strat3-lib.mjs";

const out = process.argv[2];
if (!out) throw new Error("name the result file");
if (existsSync(out)) throw new Error("scored once already");
const p = readPrices(), one = runCheck(), lines = apart({ days: p.days, gain: gainsOf(p, readPolicy()) }, second("line", "lines")), figures = apart(one, second("line", "check")), bars = barsOf(one);
writeFileSync(out, `${JSON.stringify({ registerId: "2026-12-30-strat3-currency-line-check", days: p.days.length, from: p.days[0], to: p.days.at(-1), programs: { linesApart: lines.length, figuresApart: figures.length, first: [...lines, ...figures].slice(0, 20) }, check: one, bars }, (_k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(7)) : v), 1)}\n`);
console.log(JSON.stringify(one, null, 1), "\n", bars.map((b) => `${b.point} ${b.what}: ${b.ok ? "holds" : "FAILS"}`).join("\n"), "\nprograms apart:", lines.length, figures.length, [...lines, ...figures].slice(0, 5));
