// rise1 item b: what the kept parts of the export hold, year by year. Counts only.
//   node --max-old-space-size=6000 --experimental-strip-types scripts/rise1-held.mjs <closes dir> <out.json>
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { siteStocks } from "./rise1-list.mjs";
const [dir, out] = process.argv.slice(2);
const known = siteStocks(), years = {}, stop = {}, kinds = {};
const row = (y) => (years[y] ??= { usListings: 0, siteStocks: 0, days: 0, filings: 0, namesWithFilings: 0, insiderDays: 0, shortInterest: 0 });
const yr = (n) => new Date(n * 86_400_000).getUTCFullYear();
let first = null, last = 0, n = 0;
const all = [];
for (const f of readdirSync(dir).filter((x) => /^c5-\d+\.json\.gz$/.test(x)).sort()) for (const x of JSON.parse(gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8")).symbols) {
  if (x.foreign || x.src !== "ms") continue;
  n++;
  const seen = new Set(), filed = new Set();
  for (const d of x.d) { const y = yr(d); row(y).days++; seen.add(y); first = first == null ? d : Math.min(first, d); last = Math.max(last, d); }
  for (const y of seen) { row(y).usListings++; if (known.has(x.s)) row(y).siteStocks++; }
  const dayOf = (e) => (Array.isArray(e) ? e[0] : e);
  for (const e of x.ev ?? []) { const y = yr(dayOf(e)); if (!(y >= 2011)) continue; row(y).filings++; filed.add(y); const k = (kinds[e[1]] ??= {}); k[y] = (k[y] ?? 0) + 1; }
  for (const y of filed) row(y).namesWithFilings++;
  for (const e of x.f4 ?? []) if (yr(dayOf(e)) >= 2011) row(yr(dayOf(e))).insiderDays++;
  for (const e of x.si ?? []) if (yr(dayOf(e)) >= 2011) row(yr(dayOf(e))).shortInterest++;
  all.push(x.d.at(-1));
}
for (const d of all) if (last - d > 30) stop[yr(d)] = (stop[yr(d)] ?? 0) + 1;
const res = { listings: n, from: new Date(first * 86_400_000).toISOString().slice(0, 10), to: new Date(last * 86_400_000).toISOString().slice(0, 10), years, eventKinds: kinds, lastBarOver30DaysOld: { total: Object.values(stop).reduce((a, b) => a + b, 0), byYear: stop } };
writeFileSync(out, `${JSON.stringify(res, null, 1)}\n`);
console.log(JSON.stringify(res.eventKinds));
