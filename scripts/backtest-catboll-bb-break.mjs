// Scores 2026-12-19-catboll-squeeze-volume-break-history (research/register.json), registered before this script and
// its scorer (src/lib/catboll/bb-break-test.ts, imported, never copied) existed. For the GitHub Actions job
// .github/workflows/catboll-backtest.yml, NOT the builders' Mac:
//
//   BB_CACHE=<dir holding cheap-stocks-yahoo-*.json and exploder/yahoo-SPY.json> \
//   node --max-old-space-size=6144 --experimental-strip-types scripts/backtest-catboll-bb-break.mjs <out.json>
//
// Reads files only; asks no host. The output carries the SHA-256 of the register entry, of the file list with sizes,
// and the commit, so a re-run from the same commit and files gives the same numbers. Run once; never re-run with
// other settings (the entry's kill clause).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseYahooBars } from "../src/lib/breakout-rules.ts";
import { CUTOFF } from "../src/lib/bb-squeeze-tests.ts";
import { BREAK_ID, HOLD, HOLD_REPORTED, breakVerdict, prepareV, volumeBreak } from "../src/lib/catboll/bb-break-test.ts";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = (process.env.BB_CACHE ?? at("../data/cache")).replace(/\/?$/, "/");
const OUT = process.argv[2] ?? "catboll-bb-break-results.json";
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const entry = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries.find((e) => e.id === BREAK_ID);
if (!entry) throw new Error("the register entry is missing; refusing to score");
const registerHash = createHash("sha256").update(JSON.stringify(entry)).digest("hex");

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
  const p = prepareV(s, bars);
  if (p.eligible.some(Boolean)) stocks.push(p);
}
log(`${stocks.length} stocks with at least one eligible session (${unreadable} unreadable or short)`);

const judged = volumeBreak(stocks, spyBars.days, spyBars.close, HOLD);
const reported20 = volumeBreak(stocks, spyBars.days, spyBars.close, HOLD_REPORTED, 0);
const verdict = breakVerdict(judged);
let commit = null;
try {
  commit = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
} catch {
  commit = null;
}
const out = { registerId: BREAK_ID, registerHash, data: { files: files.length, dataHash, used: stocks.length, unreadable, cutoff: CUTOFF }, commit, ranAt: new Date().toISOString(), verdict, judged, reported20 };
writeFileSync(OUT, JSON.stringify(out, null, 1));
const h = judged.held.filtered;
log(`${BREAK_ID}: held ${h.trades} trades, weekly mean ${h.weeklyMean}, t ${h.t}; dev t ${judged.dev.filtered.t}; diff t ${judged.held.diff.t} -> ${verdict}`);
log(`wrote ${OUT}`);
