// tests2, register 2026-12-29-tests2-under-ten-same-close-on-traded-prices: the first Under $10 script, run as published
// and then with the $1 / $10 lines read on prices as they traded. Same way as round2-traded-band.mjs: a scratch copy of
// the code with the lines named below changed, each found exactly once. No host is asked: a chart that is not saved is no
// history. Aggregates only are written, and none when the first run does not give back the published figures.
//
//   node --max-old-space-size=6144 --experimental-strip-types research/tests/round2-same-close.mjs <chart cache> <export parts> <scratch> <out.json>
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { EDITS, patched, splitsOf } from "./round2-traded-band.mjs";
import { cheapStocksResults as published } from "../../src/lib/cheap-stocks-results.ts";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const FILE = "scripts/backtest-cheap-stocks.mjs";
/** Both runs: nothing is fetched, the newest-day rule reads the published run's own time, and the 12 listings taken off the list since are put back. */
export const OFFLINE = [
  [FILE, "  const res = await fetch(`https://${HOST}/v8", "  if (HOST) return { failed: \"not saved\" };\n  const res = await fetch(`https://${HOST}/v8"],
  [FILE, "const now = new Date();", `const now = new Date("${published.generatedAt}");`],
  [FILE, "const symbols = cheapUniverse.markets.map((m) => m.s);", "const symbols = [...cheapUniverse.markets, ...cheapUniverse.pruned.dropped].map((m) => m.s);"],
];
export const BAND = [
  ...EDITS.filter(([f]) => f === "src/lib/cheap-screen.ts"),
  [FILE, "      if (usable(bars)) series.set(s, bars);", "      addFactor(bars, `${PREFIX}${s}.json`);\n      if (usable(bars)) series.set(s, bars);"],
  [FILE, "const UA =", "import { addFactor } from \"./tests2-factor.mjs\";\nconst UA ="],
];
/** Every published figure, but the time of the run. */
export const same = (a, b) => JSON.stringify({ ...a, generatedAt: null }) === JSON.stringify({ ...b, generatedAt: null });

async function main([cache, parts, scratch, outFile]) {
  const symbols = [];
  for (const f of readdirSync(parts).filter((x) => /^c5-\d+\.json\.gz$/.test(x)).sort()) symbols.push(...JSON.parse(gunzipSync(readFileSync(`${parts}/${f}`)).toString("utf8")).symbols);
  const factors = splitsOf(symbols);
  if (Object.keys(factors).length < 2000 && !process.env.TESTS2_PLAIN_ONLY) throw new Error(`only ${Object.keys(factors).length} stocks have dated splits: the run stops with no result`);
  mkdirSync(scratch, { recursive: true });
  writeFileSync(`${scratch}/same-close-factors.json`, JSON.stringify(factors));
  const run = async (name, edits) => {
    const dir = `${scratch}/${name}`;
    rmSync(dir, { recursive: true, force: true });
    for (const d of ["src/lib", "scripts"]) cpSync(`${REPO}/${d}`, `${dir}/${d}`, { recursive: true });
    mkdirSync(`${dir}/data`, { recursive: true });
    symlinkSync(resolve(cache), `${dir}/data/cache`);
    patched(dir, edits);
    execFileSync(process.execPath, ["--max-old-space-size=6144", "--experimental-strip-types", `${dir}/${FILE}`], { env: { ...process.env, TESTS2_FACTORS: `${scratch}/same-close-factors.json` }, stdio: "inherit" });
    return (await import(`${dir}/src/lib/cheap-stocks-results.ts`)).cheapStocksResults;
  };
  const first = await run("same-close-plain", OFFLINE);
  if (process.env.TESTS2_PLAIN_ONLY) return console.log("gives back the published figures:", same(first, published));
  if (!same(first, published)) {
    writeFileSync(outFile, JSON.stringify({ matchesPublished: false }));
    throw new Error("the first run does not give back the published figures: nothing is reported");
  }
  const traded = await run("same-close-band", [...OFFLINE, ...BAND]);
  writeFileSync(outFile, JSON.stringify({ registerId: "2026-12-29-tests2-under-ten-same-close-on-traded-prices", ranAt: new Date().toISOString(), matchesPublished: true, traded }, null, 1));
  console.log("The first run gives back every published figure.");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await main(process.argv.slice(2));
