// rise1 item c: makes the registered list of big rises (2026-12-30-rise1-big-rises-list) from the parts that
// scripts/rise1-fetch.mjs kept. The list goes to a folder outside the repository; the counts go where the third argument says.
//   node --max-old-space-size=8000 --experimental-strip-types scripts/rise1-list.mjs <closes dir> <list dir> <counts.json>
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { fromExport } from "../src/lib/rise/bars.ts";
import { sampleKey } from "../src/lib/tiingo-research.ts";
import * as R from "../src/lib/rise/rises.ts";
import { universe } from "../src/lib/universe-data.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";

export const HAND_SEED = "rise1 hand check 2026-12-30";
/** The site's own lists of stocks: symbol (class shares with a dot) to today's sector. */
export function siteStocks() {
  const out = new Map();
  for (const m of [...universe.markets, ...cheapUniverse.markets]) { const s = m.s.toUpperCase().replace(/[-/]/g, "."); if (!out.has(s)) out.set(s, m.sec || "not stated"); }
  return out;
}
/** 40 rises of each window in the fixed order. */
export const handSample = (rises, each = 40) => R.WINDOWS.flatMap((w) => rises.filter((r) => r.w === w).map((r) => [sampleKey(`${r.s}|${r.w}|${r.to}`, HAND_SEED), r]).sort((a, b) => a[0] - b[0]).slice(0, each).map((x) => x[1]));

export function load(dir) {
  const known = siteStocks(), stocks = new Map(), left = { foreign: 0, noVolumeHistory: 0, kindNotKnown: 0 }, hash = createHash("sha256");
  let spy = null, versions = new Set();
  for (const f of readdirSync(dir).filter((x) => /^c5-\d+\.json\.gz$/.test(x)).sort()) {
    const buf = readFileSync(`${dir}/${f}`);
    hash.update(buf);
    const j = JSON.parse(gunzipSync(buf).toString("utf8"));
    versions.add(j.v);
    for (const x of j.symbols) {
      if (x.s === "SPY") { spy = fromExport(x); continue; }
      if (x.foreign) { left.foreign++; continue; }
      if (x.src !== "ms") { left.noVolumeHistory++; continue; }
      if (!known.has(x.s)) { left.kindNotKnown++; continue; }
      if (!stocks.has(x.s)) stocks.set(x.s, { ...fromExport(x), s: x.s, sector: known.get(x.s) });
    }
  }
  if (!spy) throw new Error("no SPY in the parts");
  return { spy, stocks: [...stocks.values()].sort((a, b) => (a.s < b.s ? -1 : 1)), left, siteList: known.size, versions: [...versions], hash: hash.digest("hex") };
}

function main([dir, listDir, countsFile]) {
  mkdirSync(listDir, { recursive: true });
  const x = load(dir);
  console.log(`${x.stocks.length} stocks, SPY ${x.spy.d[0]} to ${x.spy.d.at(-1)} (${x.spy.d.length} sessions); left out ${JSON.stringify(x.left)}`);
  const r = R.findRises(x.spy, x.stocks, console.log);
  const files = {};
  for (const [name, rows] of [["main", r.rises.main], ["small", r.rises.small], ["suspect-main", r.suspects.main], ["suspect-small", r.suspects.small], ["hand-200", handSample(r.rises.main)]]) {
    const text = rows.map((y) => JSON.stringify(y)).join("\n") + "\n";
    writeFileSync(`${listDir}/${name}.jsonl`, text);
    files[name] = { rows: rows.length, sha256: createHash("sha256").update(text).digest("hex") };
  }
  const by = (f) => ({ main: R.tableBy(r.rises.main, f), small: R.tableBy(r.rises.small, f) });
  const stocksIn = (rows) => Object.fromEntries(R.WINDOWS.map((w) => [w, new Set(rows.filter((y) => y.w === w).map((y) => y.s)).size]));
  const res = {
    registerId: "2026-12-30-rise1-big-rises-list", sessions: { from: x.spy.d[0], to: x.spy.d.at(-1), n: x.spy.d.length }, stocks: x.stocks.length, siteList: x.siteList, leftOut: x.left, exportVersion: x.versions, dataSha256: x.hash,
    counts: r.counts, stocksWithARise: { main: stocksIn(r.rises.main), small: stocksIn(r.rises.small) }, byYear: by((y) => y.to.slice(0, 4)), bySize: by((y) => R.sizeOf(y.dollars)), bySector: by((y) => y.sector ?? "not stated"), files,
  };
  writeFileSync(countsFile, `${JSON.stringify(res, null, 1)}\n`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
