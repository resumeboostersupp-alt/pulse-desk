// tests3-d, register 2026-12-31-tests3d-bollinger-squeeze-tests-on-traded-prices: the Bollinger squeeze studies run again
// as published (plain) and with their $5 line read on prices as they traded (traded). The site's own scripts in a scratch
// copy; the changed lines are below. Asks nobody; only totals leave it.
//   node research/tests/round3d-bands.mjs <plain|traded> copy | squeeze | break   with TESTS3_PARTS, TESTS3C_KEPT and
//   TESTS3C_WORK as in round3d-squeeze.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { codeCopy, factorFile } from "./round3c-copy.mjs";
import { patched } from "./round2-traded-band.mjs";

const SCRIPTS = ["scripts/backtest-bb-squeeze.mjs", "scripts/backtest-catboll-bb-break.mjs"];
const PARSED = `    bars = parseYahooBars(JSON.parse(readFileSync(CACHE + f, "utf8")), "equity", CUTOFF);\n`;
/** In both runs: one copy of each date's text (memory), and the list of stock-days, to say who leaves and who joins. */
const BOTH = [
  ...SCRIPTS.map((f) => [f, PARSED, `${PARSED}    if (bars) bars.days = bars.days.map(sameText);\n`]),
  ...SCRIPTS.map((f) => [f, "const stocks = [];\n", "const TEXT = new Map(), sameText = (d) => TEXT.get(d) ?? (TEXT.set(d, d), d);\nconst stocks = [];\n"]),
  [SCRIPTS[0], "const exp = HORIZONS.map(", "writeFileSync(process.env.TESTS3D_ROWS, stocks.flatMap((p) => p.days.filter((_, i) => p.eligible[i]).map((d) => `${p.s}|${d}`)).sort().join(\"\\n\"));\nconst exp = HORIZONS.map("],
];
export const TRADED = [
  ...SCRIPTS.map((f) => [f, `    if (bars) bars.days = bars.days.map(sameText);\n`, `    if (bars) { bars.days = bars.days.map(sameText); addFactor(bars, f); }\n`]),
  ...SCRIPTS.map((f) => [f, `import { parseYahooBars } from "../src/lib/breakout-rules.ts";`, `import { parseYahooBars } from "../src/lib/breakout-rules.ts";\nimport { addFactor } from "./tests2-factor.mjs";`]),
  ["src/lib/bb-squeeze-tests.ts", "c[i] >= 5 &&", "c[i] * ((bars as any).factor?.[i] ?? 1) >= 5 &&"],
];

const [mode, step] = process.argv.slice(2), WORK = process.env.TESTS3C_WORK;
if (/^(plain|traded)$/.test(mode ?? "") && WORK) {
  mkdirSync(WORK, { recursive: true });
  const dir = `${WORK}/bands-${mode}`, factors = factorFile(process.env.TESTS3_PARTS, WORK);
  if (step === "copy") {
    codeCopy(dir, [], process.env.TESTS3C_KEPT, /^(cheap-stocks-yahoo-.*|exploder)$/);
    patched(dir, [...BOTH, ...(mode === "traded" ? TRADED : [])]);
  } else if (step === "squeeze" || step === "break") {
    const env = { ...process.env, TESTS2_FACTORS: factors, TESTS3D_ROWS: `${WORK}/bands-rows-${mode}.txt`, BB_CACHE: `${dir}/data/cache` }; delete env.PULSE_CACHE;
    execFileSync(process.execPath, ["--max-old-space-size=4500", "--experimental-strip-types", SCRIPTS[step === "squeeze" ? 0 : 1], `${WORK}/bands-${mode}-${step}.json`], { cwd: dir, env, stdio: "inherit" });
  }
}
