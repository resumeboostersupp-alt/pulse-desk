// card13: takes the city highs' contracts and the trades of one evening window out of the archive on disk. No network.
//   node research/card13/take.mjs <cache folder> <out folder>
// Writes contracts.tsv (words only), results.tsv (how each ended: opened by `judge` alone) and trades.tsv.
import { readdirSync, writeFileSync } from "node:fs";
import { asyncBufferFromFile, parquetMetadataAsync, parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";
const [cache, out] = process.argv.slice(2), ROOT = `${cache}/becker/data/kalshi/`;
const ms = (v) => (v instanceof Date ? v.getTime() : typeof v === "bigint" ? Number(v / 1000000n) : Number(v));
const MON = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" "), CITY = /^(?:KX)?HIGH(NY|CHI|MIA|AUS|DEN|PHIL|LAX)-(\d\d)([A-Z]{3})(\d\d)-/;
const FROM = "2024-03-01", TO = "2025-11-24", H = 3600e3;
const list = (d) => readdirSync(ROOT + d).filter((f) => f.endsWith(".parquet")).sort();
const contracts = new Map(), results = [], odd = {};
for (const f of list("markets")) for (const m of await parquetReadObjects({ file: await asyncBufferFromFile(`${ROOT}markets/${f}`), compressors, columns: ["ticker", "title", "result"] })) {
  const c = CITY.exec(m.ticker); if (!c || contracts.has(m.ticker)) continue;
  const day = `20${c[2]}-${String(MON.indexOf(c[3]) + 1).padStart(2, "0")}-${c[4]}`; if (day < FROM || day > TO) continue;
  const w = /be (?:>(-?\d+)|<(-?\d+)|(-?\d+)-(-?\d+))°/.exec(m.title.replace(/\*/g, "")); // above, below, from-to in whole degrees
  if (!w) { odd["words not read"] = (odd["words not read"] ?? 0) + 1; continue; }
  const [lo, hi] = w[1] != null ? [+w[1] + 1, "inf"] : w[2] != null ? ["-inf", +w[2] - 1] : [+w[3], +w[4]];
  contracts.set(m.ticker, { city: c[1], day, lo, hi });
  if (m.result === "yes" || m.result === "no") results.push(`${m.ticker}\t${m.result}`); else odd["no yes or no"] = (odd["no yes or no"] ?? 0) + 1;
}
writeFileSync(`${out}/contracts.tsv`, [...contracts].map(([t, c]) => [t, c.city, c.day, c.lo, c.hi].join("\t")).sort().join("\n") + "\n");
writeFileSync(`${out}/results.tsv`, results.sort().join("\n") + "\n");
const rows = []; let read = 0; const files = list("trades"), low = Date.parse(`${FROM}T01:00:00Z`), high = Date.parse(`${TO}T06:00:00Z`);
for (const f of files) {
  const file = await asyncBufferFromFile(`${ROOT}trades/${f}`), md = await parquetMetadataAsync(file), st = (n) => md.row_groups.flatMap((g) => g.columns).filter((c) => c.meta_data.path_in_schema[0] === n).map((c) => c.meta_data.statistics ?? {});
  const t = st("created_time"), k = st("ticker"), known = (x) => (x == null ? null : ms(x));
  if (t.every((s) => (known(s.max_value) ?? Infinity) < low || (known(s.min_value) ?? -Infinity) > high)) continue;
  if (k.every((s) => s.min_value != null && s.max_value != null && !(String(s.max_value) >= "HIGH" && String(s.min_value) < "KXHIGI"))) continue;
  read++;
  for (const r of await parquetReadObjects({ file, compressors, columns: ["trade_id", "ticker", "count", "yes_price", "no_price", "taker_side", "created_time"] })) {
    const c = contracts.get(r.ticker); if (!c) continue;
    const at = ms(r.created_time), start = Date.parse(`${c.day}T01:00:00Z`);
    if (at < start || at >= start + 5 * H) continue; // 01:00 to 06:00 UTC: the window and an hour for the second buyer
    if (r.taker_side !== "yes" && r.taker_side !== "no") { odd["no buyer's side"] = (odd["no buyer's side"] ?? 0) + 1; continue; }
    rows.push([r.ticker, r.taker_side, Number(r.taker_side === "yes" ? r.yes_price : r.no_price), Number(r.count), at, r.trade_id].join("\t"));
  }
}
writeFileSync(`${out}/trades.tsv`, [...new Set(rows)].sort().join("\n") + "\n");
console.log(JSON.stringify({ contracts: contracts.size, results: results.length, trades: rows.length, tradeFiles: files.length, read, odd }));
