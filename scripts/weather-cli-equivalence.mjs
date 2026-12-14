// Weather switch (2026-12-14): does NOAA's daily record agree with what the contracts settled on, station-day by
// station-day? No network: it reads only the stored caches the weather-bias backtest already holds.
//
//   settled: data/cache/accuracy-kalshi.json 'picked', KXHIGH contracts with their recorded yes/no. Kalshi settles
//            these on the NWS daily climate report (CLI), so each series-date's outcomes pin the CLI high to a range.
//   record:  data/cache/weather-bias-acis-<STATION>.json, ACIS StnData maxt. ACIS threads the station's GHCN-Daily id
//            (USW..., listed in the file's meta.sids), the record NCEI's daily summaries serve.
// A series-date is consistent when the record's high satisfies every recorded outcome (the backtest's check step).
// 'picked' dropped one contract per day at random, so this is "inside the settled ranges", not always an exact match.
// Writes research/weather-cli-equivalence.json (small: counts and every differing day).
//
//   node scripts/weather-cli-equivalence.mjs
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = here("../data/cache/");
const OUT = here("../research/weather-cli-equivalence.json");
const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
// The weather desk's seven stations, by Kalshi series code (src/lib/weather-forward.ts). Lows (KNYC) are not in the cache.
const DESK = { CHI: "KMDW", MIA: "KMIA", AUS: "KAUS", TBOS: "KBOS", TDC: "KDCA", LAX: "KLAX", NY: "KNYC" };
const TICKER = /^KXHIGH([A-Z]+)-(\d\d)([A-Z]{3})(\d\d)-([BT])(\d+(?:\.\d+)?)$/;

if (!existsSync(`${CACHE}accuracy-kalshi.json`)) {
  console.log("data/cache/accuracy-kalshi.json is not here; nothing to compare (the caches live in the main checkout).");
  process.exit(0);
}
const picked = JSON.parse(readFileSync(`${CACHE}accuracy-kalshi.json`, "utf8")).picked.filter((c) => String(c.t).startsWith("KXHIGH"));
const groups = new Map();
for (const c of picked) {
  const m = String(c.t).match(TICKER);
  if (!m || !(m[1] in DESK) || !MONTHS[m[3]]) continue;
  const date = `20${m[2]}-${String(MONTHS[m[3]]).padStart(2, "0")}-${m[4]}`;
  const key = `${m[1]}|${date}`;
  const g = groups.get(key) ?? { code: m[1], date, b: [], t: [] };
  (m[5] === "B" ? g.b : g.t).push({ v: Number(m[6]), yes: !!c.yes, ticker: c.t });
  groups.set(key, g);
}
const ranges = (g) => {
  const out = g.b.map((x) => ({ lo: x.v - 0.5, hi: x.v + 0.5, yes: x.yes, ticker: x.ticker }));
  for (const x of g.t) {
    const below = g.b.every((b) => x.v < b.v);
    out.push(below ? { lo: -Infinity, hi: x.v - 1, yes: x.yes, ticker: x.ticker } : { lo: x.v + 1, hi: Infinity, yes: x.yes, ticker: x.ticker });
  }
  return out;
};
const ok = (r, R) => (R >= r.lo && R <= r.hi) === r.yes;

const stations = [];
const differing = [];
for (const [code, icao] of Object.entries(DESK)) {
  const path = `${CACHE}weather-bias-acis-${icao}.json`;
  const list = [...groups.values()].filter((g) => g.code === code).sort((a, b) => a.date.localeCompare(b.date));
  if (!existsSync(path)) { stations.push({ station: icao, series: `KXHIGH${code}`, seriesDates: list.length, judged: 0, consistent: 0, differ: 0, missingRecord: 0, note: "no stored GHCN record for this station (not in the backtest's cache); check on the deployed server" }); continue; }
  const acis = JSON.parse(readFileSync(path, "utf8"));
  const highs = new Map((acis.data ?? []).filter((r) => /^-?\d+$/.test(String(r[1]).trim())).map((r) => [r[0], Number(r[1])]));
  const ghcn = (acis.meta?.sids ?? []).find((s) => /^USW\d+ /.test(s))?.split(" ")[0] ?? null;
  let consistent = 0, differ = 0, missing = 0;
  for (const g of list) {
    const R = highs.get(g.date);
    if (R == null) { missing++; continue; }
    const rs = ranges(g);
    if (rs.every((r) => ok(r, R))) consistent++;
    else {
      differ++;
      const settled = rs.find((r) => r.yes);
      differing.push({ station: icao, date: g.date, ghcnHigh: R, settledRange: settled ? [settled.lo, settled.hi] : null, settledTicker: settled?.ticker ?? null, note: settled ? "the GHCN high is outside the range Kalshi settled on the climate report" : "the settled range was the contract 'picked' dropped; the GHCN high contradicts a recorded 'no'" });
    }
  }
  stations.push({ station: icao, series: `KXHIGH${code}`, ghcnd: ghcn, from: list[0]?.date ?? null, to: list.at(-1)?.date ?? null, seriesDates: list.length, judged: consistent + differ, consistent, differ, missingRecord: missing });
}
const judged = stations.reduce((s, x) => s + x.judged, 0);
const consistent = stations.reduce((s, x) => s + x.consistent, 0);
const result = {
  generatedBy: "scripts/weather-cli-equivalence.mjs",
  question: "On stored history, does NOAA's GHCN-Daily high (what NCEI daily summaries serve) agree with the range Kalshi settled on the NWS climate report, for the weather desk's stations?",
  settledSource: "data/cache/accuracy-kalshi.json 'picked' (KXHIGH, recorded outcomes)",
  recordSource: "data/cache/weather-bias-acis-<STATION>.json (ACIS maxt, GHCN-Daily threaded)",
  judged, consistent, share: judged ? Math.round((consistent / judged) * 10000) / 10000 : null,
  stations, differing,
  rule: "Where the record and the climate report differ, the climate report wins (it is what settles the contract); the card names a day taken from NOAA's daily summaries.",
  notChecked: ["daily lows (KNYC low series): the cache holds highs only", "rain totals against NCEI", "KBOS and KDCA: no stored record", "days after 2026-09-30 (end of the cache)"],
};
writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
for (const s of stations) console.log(`${s.station} ${s.series}: ${s.consistent}/${s.judged} consistent, ${s.differ} differ, ${s.missingRecord} without a record${s.note ? ` (${s.note})` : ""}`);
console.log(`All: ${consistent}/${judged} (${result.share}). Differing days: ${differing.map((d) => `${d.station} ${d.date} GHCN ${d.ghcnHigh} vs settled ${JSON.stringify(d.settledRange)}`).join("; ") || "none"}. Wrote ${OUT}.`);
