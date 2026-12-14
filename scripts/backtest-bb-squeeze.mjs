// Scores the two Bollinger squeeze tests registered 2026-12-14 before any outcome (research/register.json
// 2026-12-14-bb-squeeze-expansion-history and 2026-12-14-bb-squeeze-direction-history). Rules and choices are in
// src/lib/bb-squeeze-tests.ts (imported, never copied). Meant for a GitHub Actions job, NOT the builders' Mac:
//
//   BB_CACHE=<dir holding cheap-stocks-yahoo-*.json and exploder/yahoo-SPY.json> \
//   node --max-old-space-size=6144 --experimental-strip-types scripts/backtest-bb-squeeze.mjs <out.json>
//
// The cache is the one 2026-12-08-swing-setups-history read (Yahoo v8 range 5y, today's listings). The script reads
// files only; it asks no host. Its output carries the SHA-256 of both register entries, of the file list with sizes,
// and the commit, so a re-run from the same commit and files gives the same numbers.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseYahooBars } from "../src/lib/breakout-rules.ts";
import { CUTOFF, DIRECTION_ID, EXPANSION_ID, HOLD, HOLD_REPORTED, HORIZONS, direction, expansion, prepare, verdicts } from "../src/lib/bb-squeeze-tests.ts";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = (process.env.BB_CACHE ?? at("../data/cache")).replace(/\/?$/, "/");
const OUT = process.argv[2] ?? "bb-squeeze-results.json";
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const register = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
const entries = [EXPANSION_ID, DIRECTION_ID].map((id) => register.find((e) => e.id === id));
if (entries.some((e) => !e)) throw new Error("a register entry is missing; refusing to score");
const registerHash = createHash("sha256").update(JSON.stringify(entries)).digest("hex");

const files = readdirSync(CACHE).filter((f) => /^cheap-stocks-yahoo-.+\.json$/.test(f)).sort();
const dataHash = createHash("sha256").update(files.map((f) => `${f}:${statSync(CACHE + f).size}`).join("\n")).digest("hex");
const spyBars = parseYahooBars(JSON.parse(readFileSync(`${CACHE}exploder/yahoo-SPY.json`, "utf8")), "equity", CUTOFF);
if (!spyBars) throw new Error("SPY's cached chart could not be read");
log(`${files.length} stock files; SPY ${spyBars.days.length} sessions ${spyBars.days[0]} to ${spyBars.days.at(-1)}`);

const stocks = [];
let unreadable = 0;
for (const f of files) {
  const s = f.slice("cheap-stocks-yahoo-".length, -".json".length);
  let bars = null;
  try {
    bars = parseYahooBars(JSON.parse(readFileSync(CACHE + f, "utf8")), "equity", CUTOFF);
  } catch {
    bars = null;
  }
  if (!bars || bars.days.length < 271) {
    unreadable++;
    continue;
  }
  const p = prepare(s, bars);
  if (p.eligible.some(Boolean)) stocks.push(p);
}
log(`${stocks.length} stocks with at least one eligible session (${unreadable} unreadable or short)`);

const exp = HORIZONS.map((h) => {
  const r = expansion(stocks, spyBars.days, h);
  log(`expansion h=${h}: dev ${r.dev.dates} dates, held ${r.held.dates} dates`);
  return r;
});
const dir = direction(stocks, spyBars.days, spyBars.close, HOLD);
const dir20 = direction(stocks, spyBars.days, spyBars.close, HOLD_REPORTED, 0);
const judged = verdicts(exp, dir);
let commit = null;
try {
  commit = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
} catch {
  commit = null;
}
const out = { registered: [EXPANSION_ID, DIRECTION_ID], registerHash, data: { files: files.length, dataHash, used: stocks.length, unreadable, cutoff: CUTOFF }, commit, ranAt: new Date().toISOString(), expansion: exp, direction: dir, directionReported20: dir20, verdicts: judged };
writeFileSync(OUT, JSON.stringify(out, null, 1));
for (const v of judged) log(`${v.id} ${v.member}: clears ${v.clears}, p ${v.pHeld.toFixed(4)}, BH ${v.pAdj.toFixed(4)} -> ${v.pass ? "PASS" : "did not pass"}`);
log(`wrote ${OUT}`);
