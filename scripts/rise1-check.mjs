// rise1: the registered check of the history's fields against Yahoo's cached daily bars (register
// 2026-12-30-rise1-bar-fields-against-yahoo). No host is asked: the history comes from scripts/rise1-fetch.mjs, Yahoo's
// bars from the project's own cache of 2 December 2026. Counts only are written.
//
//   node --experimental-strip-types scripts/rise1-check.mjs closes <dir of closes parts> <yahoo cache dir> <out.json>   volume, and closes beside it
//   node --experimental-strip-types scripts/rise1-check.mjs bars <dir of bars pages> <yahoo cache dir> <out.json>       open, high, low
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { sampleKey } from "../src/lib/tiingo-research.ts";
import { fromExport } from "../src/lib/rise/bars.ts";

export const SEED = "rise1 bar fields 2026-12-30";
export const LAST_DAY = "2026-12-01", READ_DAY = "2026-12-02";
export const BARS = { minDays: 20_000, minListings: 150, open: 0.02, high: 0.02, low: 0.02, volume: 0.05, listingApart: 0.1, listings: 0.1 };
export const band = (close) => (close < 5 ? 0.02 : 0.005);
const dayOf = (n) => new Date(n * 86_400_000).toISOString().slice(0, 10);

/** Yahoo's cached chart as a map of New York day to its bar. */
export function yahooDays(json) {
  const r = json?.chart?.result?.[0], out = new Map();
  if (!r?.timestamp) return out;
  const q = r.indicators.quote[0];
  r.timestamp.forEach((t, i) => { if (q.close[i] > 0) out.set(new Date((t - 5 * 3600) * 1000).toISOString().slice(0, 10), { o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] }); });
  return out;
}

/** The sample: the first 100 long files and the first 200 five-year files not among them, in the fixed order. */
export function sampleOf(long, five, held) {
  const pick = (names, n, not) => names.filter((s) => held.has(s) && !not.has(s)).sort((a, b) => sampleKey(a, SEED) - sampleKey(b, SEED) || (a < b ? -1 : 1)).slice(0, n);
  const a = pick(long, 100, new Set());
  return { long: a, five: pick(five, 200, new Set(a)) };
}

const tally = () => ({ n: 0, apart: 0 });
/** One listing's days compared. `x`: {d, c, and the fields}; `after`: product of the splits dated after Yahoo's read. */
export function compareListing(x, y, fields, after = 1) {
  const out = { days: 0, closeApart: 0, closeApartByYear: {}, by: {} };
  for (const f of fields) out.by[f] = { ...tally(), years: {}, under5: tally(), over5: tally() };
  x.d.forEach((day, i) => {
    const b = day <= LAST_DAY ? y.get(day) : null;
    if (!b) return;
    out.days++;
    const c = x.c[i], yr = day.slice(0, 4), yc = b.c / after;
    const cy = (out.closeApartByYear[yr] ??= tally());
    cy.n++;
    if (Math.abs(c / yc - 1) > band(c)) { out.closeApart++; cy.apart++; return; }
    for (const f of fields) {
      const mine = x[f][i], theirs = f === "volume" ? (b.v > 0 ? b.v * after : null) : b[f[0]] > 0 ? b[f[0]] / after : null;
      if (mine == null || theirs == null) continue;
      const bad = Math.abs(mine / theirs - 1) > (f === "volume" ? 0.1 : band(c)) ? 1 : 0;
      const t = out.by[f];
      for (const z of [t, (t.years[yr] ??= tally()), c < 5 ? t.under5 : t.over5]) { z.n++; z.apart += bad; }
    }
  });
  return out;
}

/** The registered lines on the whole sample. */
export function verdictOf(rows, f) {
  const t = { ...tally(), years: {}, under5: tally(), over5: tally(), size: {} };
  let listings = 0, badListings = 0;
  const add = (a, b) => { a.n += b.n; a.apart += b.apart; };
  for (const r of rows) {
    const x = r.by[f];
    if (!x?.n) continue;
    listings++;
    if (x.apart / x.n > BARS.listingApart) badListings++;
    add(t, x); add(t.under5, x.under5); add(t.over5, x.over5); add((t.size[r.size] ??= tally()), x);
    for (const [y, z] of Object.entries(x.years)) add((t.years[y] ??= tally()), z);
  }
  const share = t.n ? t.apart / t.n : null, badShare = listings ? badListings / listings : null;
  const enough = t.n >= BARS.minDays && listings >= BARS.minListings;
  return { field: f, days: t.n, listings, apart: t.apart, share, line: BARS[f], badListings, badShare, verdict: !enough ? "too few to tell" : share <= BARS[f] && badShare <= BARS.listings ? "passed" : "failed", byYear: t.years, under5: t.under5, over5: t.over5, bySize: t.size };
}

const median = (a) => { const s = a.slice().sort((p, q) => p - q); return s.length ? s[s.length >> 1] : null; };
export const sizeOf = (dv) => (dv == null ? "no volume" : dv < 1e6 ? "under $1M" : dv < 1e7 ? "$1M-10M" : dv < 1e8 ? "$10M-100M" : "over $100M");

function main([mode, dir, cache, out]) {
  const files = readdirSync(dir).filter((f) => (mode === "bars" ? /^bars-\d+\.json\.gz$/ : /^c5-\d+\.json\.gz$/).test(f)).sort();
  const names = (re) => readdirSync(cache).flatMap((f) => { const m = re.exec(f); return m ? [m[1].replace(/-/g, ".")] : []; });
  const long = names(/^entry-oc-yahoo-([A-Z0-9.-]+)\.json$/), five = names(/^cheap-stocks-yahoo-([A-Z0-9.-]+)\.json$/), want = new Set([...long, ...five]);
  const mine = new Map();
  for (const f of files) for (const x of JSON.parse(gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8")).symbols) {
    if (!want.has(x.s) || x.foreign || (mode !== "bars" && x.src !== "ms")) continue;
    if (mode === "bars") mine.set(x.s, { d: x.d.map(dayOf), c: x.c, open: x.o, high: x.h, low: x.l, volume: x.v, traded: x.t, doubts: x.doubts, dropped: x.dropped });
    else { const b = fromExport(x); mine.set(x.s, { d: b.d, c: b.c, volume: b.vol, traded: b.traded, doubts: b.doubts }); }
  }
  const s = sampleOf(long, five, new Set(mine.keys())), fields = mode === "bars" ? ["open", "high", "low"] : ["volume"];
  const rows = [], side = { listingYears: 0, otherSide: 0 };
  for (const [set, list] of Object.entries(s)) for (const sym of list) {
    const file = `${cache}/${set === "long" ? "entry-oc" : "cheap-stocks"}-yahoo-${sym.replace(/\./g, "-")}.json`;
    if (!existsSync(file)) continue;
    const x = mine.get(sym), y = yahooDays(JSON.parse(readFileSync(file, "utf8")));
    // Splits dated after Yahoo's read: traded over adjusted on the read day, still in force then.
    let k = -1; x.d.forEach((d, i) => { if (d <= READ_DAY) k = i; });
    const after = k < 0 ? 1 : x.traded[k] / x.c[k];
    const r = compareListing(x, y, fields, after);
    const years = {};
    x.d.forEach((d, i) => { const b = y.get(d); if (b && x.volume[i] != null && b.v > 0) (years[d.slice(0, 4)] ??= []).push([x.c[i] * x.volume[i], b.c * b.v]); });
    for (const v of Object.values(years)) if (v.length >= 60) { side.listingYears++; if (median(v.map((z) => z[0])) >= 1e6 !== median(v.map((z) => z[1])) >= 1e6) side.otherSide++; }
    rows.push({ s: sym, set, after, size: sizeOf(median(x.c.flatMap((c, i) => (x.volume[i] == null ? [] : [c * x.volume[i]])))), ...r });
  }
  const closes = { days: 0, apart: 0, byYear: {} };
  for (const r of rows) { closes.days += r.days; closes.apart += r.closeApart; for (const [y, z] of Object.entries(r.closeApartByYear)) { const t = (closes.byYear[y] ??= tally()); t.n += z.n; t.apart += z.apart; } }
  const worst = rows.filter((r) => r.closeApart / Math.max(1, r.days) > 0.05).map((r) => ({ s: r.s, days: r.days, apart: r.closeApart })).sort((a, b) => b.apart - a.apart);
  const res = { registerId: "2026-12-30-rise1-bar-fields-against-yahoo", sample: { long: s.long.length, five: s.five.length }, fields: fields.map((f) => verdictOf(rows, f)), closes: { ...closes, share: closes.apart / closes.days, listingsOver5pc: worst }, ...(mode === "bars" ? {} : { millionADay: side }) };
  writeFileSync(out, `${JSON.stringify(res, null, 1)}\n`);
  for (const f of res.fields) console.log(`${f.field}: ${f.apart} of ${f.days} days apart (${(100 * f.share).toFixed(2)}%, line ${100 * f.line}%), ${f.badListings} of ${f.listings} listings over a tenth: ${f.verdict}`);
  console.log(`closes: ${closes.apart} of ${closes.days} days apart (${((100 * closes.apart) / closes.days).toFixed(2)}%)`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
