// tests3, register 2026-12-31-tests3-older-buy-and-swing-on-traded-prices, part 3: the published swing script
// (scripts/backtest-swing.mjs) run as it was, then with its $5 line read on the price as it traded. A scratch copy of the
// code is changed on the lines below, each found exactly once; nothing in the repository is. Only totals are written.
//   node --experimental-strip-types research/tests/round3-swing.mjs <chart cache> <export parts> <scratch> <out.json> <plain|traded>
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { patched, splitsOf } from "./round2-traded-band.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const EDITS = [
  ["src/lib/swing-rules.ts", "if (!(bars.close[t] >= RULES.minPrice)) return", "if (!(bars.close[t] * ((bars as { factor?: number[] }).factor?.[t] ?? 1) >= RULES.minPrice)) return"],
  ["scripts/backtest-swing.mjs", "    const idx = stocks.length;\n", "    addFactor(bars, f);\n    const idx = stocks.length;\n"],
  ["scripts/backtest-swing.mjs", "export const SEED = 2026120801;", "import { addFactor } from \"./tests2-factor.mjs\";\nexport const SEED = 2026120801;"],
];

async function main([cache, parts, scratch, outFile, mode]) {
  mkdirSync(scratch, { recursive: true });
  const factors = `${scratch}/factors.json`;
  if (!existsSync(factors)) {
    const all = {};
    for (const f of readdirSync(parts).filter((x) => /^c5-\d+\.json\.gz$/.test(x)).sort()) Object.assign(all, splitsOf(JSON.parse(gunzipSync(readFileSync(`${parts}/${f}`)).toString("utf8")).symbols));
    writeFileSync(factors, JSON.stringify(all));
  }
  const dir = `${scratch}/${mode}`;
  rmSync(dir, { recursive: true, force: true });
  for (const d of ["src/lib", "src/components/ui", "scripts"]) cpSync(`${REPO}/${d}`, `${dir}/${d}`, { recursive: true });
  mkdirSync(`${dir}/research`); cpSync(`${REPO}/research/register.json`, `${dir}/research/register.json`);
  mkdirSync(`${dir}/data/cache`, { recursive: true }); mkdirSync(`${dir}/public/swing-past`, { recursive: true });
  for (const f of readdirSync(cache)) symlinkSync(`${cache}/${f}`, `${dir}/data/cache/${f}`);
  if (mode === "traded") patched(dir, EDITS);
  execFileSync(process.execPath, ["--max-old-space-size=3000", "--experimental-strip-types", `${dir}/scripts/backtest-swing.mjs`], { env: { ...process.env, TESTS2_FACTORS: factors }, stdio: "inherit" });
  const { swingHistory } = await import(`${dir}/src/lib/swing-results.ts`), F = JSON.parse(readFileSync(factors, "utf8"));
  const names = readdirSync(cache).filter((f) => /^cheap-stocks-yahoo-.+\.json$/.test(f)).map((f) => f.slice(19, -5).toUpperCase().replace(/[./ ]/g, "-"));
  writeFileSync(outFile, JSON.stringify({ mode, charts: names.length, notInStore: names.filter((s) => !F[s]).length, withASplit: names.filter((s) => F[s]?.length).length, results: swingHistory }, null, 1));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await main(process.argv.slice(2));
