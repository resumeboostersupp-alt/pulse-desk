// Register entry 2026-12-07-catalyst-size-history: does the catalyst size score rank realised earnings-report moves
// better than 20-day volatility alone and the stock's median past report move alone? OFFLINE: reads only the pinned
// files in data/cache (the Nasdaq earnings archive and the Yahoo daily files), no network.
//
//   node --experimental-strip-types scripts/backtest-catalyst-size.mjs
//
// Writes src/lib/catalyst-size-results.ts (the verdict and every figure the register asks to be reported) and
// src/lib/catalyst-size-data.ts (each stock's last up to 8 report moves, for the site's live size rows).
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SIZE_HISTORY_ID, judge, verdictOf } from "../src/lib/catalyst-size.ts";
import { cByYear, scoreEvents, stockEvents, FIRST_DAY, LAST_DAY, PLACEBO_SHIFT } from "./catalyst-size-lib.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const CACHE = `${ROOT}data/cache/`;
const ARCHIVE = `${CACHE}earnings-swing-nasdaq/`;
const PRICE_LAST = "2026-11-29";

function loadPrices(file) {
  const res = JSON.parse(readFileSync(CACHE + file, "utf8")).chart?.result?.[0];
  if (!res || res.meta?.instrumentType !== "EQUITY" || !Array.isArray(res.timestamp)) return null;
  const off = res.meta.gmtoffset ?? 0;
  const q = res.indicators.quote[0];
  const dates = [];
  const close = [];
  for (let k = 0; k < res.timestamp.length; k++) {
    const date = new Date((res.timestamp[k] + off) * 1000).toISOString().slice(0, 10);
    if (date > PRICE_LAST) continue;
    const c = q.close[k];
    if (dates.length && dates[dates.length - 1] === date) {
      if (c != null && c > 0) close[close.length - 1] = c;
      continue;
    }
    // A missing close is kept as null so a window across it is refused, not stitched.
    dates.push(date);
    close.push(c != null && c > 0 ? c : null);
  }
  return { symbol: String(res.meta.symbol).toUpperCase(), dates, close };
}

const t0 = Date.now();
// Prices: the longest equity file per symbol.
const families = [["levels", /^levels-yahoo-(?!idx)(.+)\.json$/], ["entry-oc", /^entry-oc-yahoo-(.+)\.json$/], ["cheap", /^cheap-stocks-yahoo-(.+)\.json$/]];
const prices = new Map();
const familyOf = new Map();
const fileCounts = { levels: 0, "entry-oc": 0, cheap: 0, notEquity: 0 };
for (const f of readdirSync(CACHE).sort()) {
  const fam = families.find(([, re]) => re.test(f));
  if (!fam) continue;
  const p = loadPrices(f);
  if (!p) { fileCounts.notEquity++; continue; }
  fileCounts[fam[0]]++;
  const old = prices.get(p.symbol);
  if (!old || p.dates.length > old.dates.length) {
    prices.set(p.symbol, p);
    familyOf.set(p.symbol, fam[0]);
  }
}
// Listings.
const listings = new Map();
let archiveDays = 0;
for (const f of readdirSync(ARCHIVE).filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort()) {
  const j = JSON.parse(readFileSync(ARCHIVE + f, "utf8"));
  archiveDays++;
  for (const r of j.rows ?? []) {
    const s = typeof r.symbol === "string" ? r.symbol.trim().toUpperCase() : "";
    if (!s) continue;
    const l = listings.get(s) ?? [];
    l.push(j.date);
    listings.set(s, l);
  }
}

const counts = { listed: 0, repeat: 0, noRow: 0, noPriceFile: 0 };
const all = [];
for (const [s, dates] of listings) {
  const p = prices.get(s);
  if (!p) { counts.noPriceFile += new Set(dates).size; continue; }
  const { events, counts: c } = stockEvents(s, dates, p);
  counts.listed += c.listed;
  counts.repeat += c.repeat;
  counts.noRow += c.noRow;
  all.push(...events);
}
const years = Array.from({ length: 2026 - 2009 + 1 }, (_, i) => 2009 + i);
const c = cByYear(all, years);
const { scored, drop } = scoreEvents(all, c);
const rows = (list, pick = (e) => e.move) => list.map((e) => ({ group: e.group, move: pick(e), score: e.score, vol: e.vol, m8: e.m8 }));
const main = judge(rows(scored));
const placeboList = scored.filter((e) => e.placebo != null);
const placebo = judge(rows(placeboList, (e) => e.placebo));
const under10 = judge(rows(scored.filter((e) => e.before < 10)));
const over10 = judge(rows(scored.filter((e) => e.before >= 10)));
const byFamily = Object.fromEntries(["levels", "entry-oc", "cheap"].map((f) => [f, judge(rows(scored.filter((e) => familyOf.get(e.symbol) === f)))]));
const verdict = verdictOf(main.partA, main.partB);

const r2 = (x) => (x == null ? "–" : x.toFixed(3));
const round = (x, d = 4) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const gainOut = (g) => ({ mean: round(g.mean), t: round(g.t, 2), groups: g.groups, halves: g.halves.map((h) => round(h)) });
const resOut = (r) => ({ groups: r.groups, events: r.events, rho: { score: round(r.rho.score), vol: round(r.rho.vol), m8: round(r.rho.m8) }, hit: { score: round(r.hit.score), vol: round(r.hit.vol), m8: round(r.hit.m8) }, vsVol: gainOut(r.vsVol), vsM8: gainOut(r.vsM8), partA: r.partA, partB: r.partB });
const partWord = (ok, g) => (ok ? "passed" : g.mean != null && g.mean > 0 && g.t != null && g.t >= 2 ? "did not pass (a half was not above zero)" : "did not pass");
const headline =
  `${verdict === "passed" ? "PASSED" : verdict === "passed in part" ? "PASSED IN PART" : "DID NOT PASS"}: over ${main.groups} quarters and ${main.events.toLocaleString("en-US")} earnings reports, the size score's rank correlation with the report move averaged ${r2(main.rho.score)}, against ${r2(main.rho.vol)} for 20-day volatility alone and ${r2(main.rho.m8)} for the median past report move alone ` +
  `(gain ${r2(main.vsVol.mean)}, t ${main.vsVol.t?.toFixed(1) ?? "–"}; gain ${r2(main.vsM8.mean)}, t ${main.vsM8.t?.toFixed(1) ?? "–"}). Top-tenth hit rate ${main.hit.score != null ? (main.hit.score * 100).toFixed(1) : "–"}% for the score (chance about 10%).`;

const results = {
  generatedAt: new Date().toISOString(),
  registerId: SIZE_HISTORY_ID,
  registered: "2026-12-07",
  verdict,
  pass: verdict !== "did not pass",
  headline,
  parts: [
    { id: "A", label: "the size score ranks report moves better than 20-day volatility alone", ok: main.partA, verdict: partWord(main.partA, main.vsVol) },
    { id: "B", label: "the size score ranks report moves better than the median past report move alone", ok: main.partB, verdict: partWord(main.partB, main.vsM8) },
  ],
  window: { first: FIRST_DAY, last: LAST_DAY, archiveDays, priceLast: PRICE_LAST },
  files: fileCounts,
  symbolsWithPrices: prices.size,
  counts: { ...counts, events: all.length, ...drop, scored: scored.length },
  cByYear: Object.fromEntries(Object.entries(c).map(([y, v]) => [y, round(v, 3)])),
  cFrozen: round(c[2026], 3),
  main: resOut(main),
  placebo: { shift: PLACEBO_SHIFT, ...resOut(placebo) },
  under10: resOut(under10),
  over10: resOut(over10),
  byFamily: Object.fromEntries(Object.entries(byFamily).map(([k, v]) => [k, resOut(v)])),
  disclosures: [
    "The price files are of stocks still trading in 2026 (survivors); companies that failed or were bought are missing.",
    "The dates are the archive's after-the-fact report dates. Most companies announce them weeks ahead, but this test cannot show what was known in advance; the forward record (2026-12-07-catalyst-size-forward) uses only dates the site knew beforehand.",
    "The options-implied part of the live score is not tested here: there is no stored history of option prices.",
    "Moves are measured from the close before the report day to the close after it (two sessions), so a report before the open and one after the close are measured alike.",
    "A listing counted as \"no row\" has no price row on the report day or the session after it; nearly all are listings from years before a stock's price file begins (the Under $10 files hold five years).",
  ],
};

const typed = (name, type, value) => `// Generated by \`node --experimental-strip-types scripts/backtest-catalyst-size.mjs\`. Do not edit by hand.\n${type}\nexport const ${name} = ${JSON.stringify(value, null, 2)} as const;\n`;
writeFileSync(`${ROOT}src/lib/catalyst-size-results.ts`, typed("catalystSizeResults", `/** Results of register entry ${SIZE_HISTORY_ID}: does a catalyst size score rank earnings-report moves better than its parts? */`, results));

// The live data: each stock's last up to 8 report moves (basis points of |log move|, oldest first) and the last report day.
const bySym = new Map();
for (const e of all) bySym.set(e.symbol, [...(bySym.get(e.symbol) ?? []), e]);
const moves = {};
for (const [s, list] of [...bySym].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
  const last = list.slice(-8);
  moves[s] = [last[last.length - 1].date, last.map((e) => Math.round(e.move * 10000))];
}
writeFileSync(
  `${ROOT}src/lib/catalyst-size-data.ts`,
  `// Generated by \`node --experimental-strip-types scripts/backtest-catalyst-size.mjs\`. Do not edit by hand.\n` +
    `// Each stock's last up to 8 earnings-report moves (|ln(close after / close before)| in basis points, oldest first) and\n` +
    `// its last report day, from the Nasdaq earnings archive and the pinned Yahoo daily files (register ${SIZE_HISTORY_ID}).\n` +
    `// Read only by src/lib/catalyst-size.server.ts; newer reports come from the forward record.\n` +
    `export const catalystSizeHistory: { asOf: string; c: number | null; moves: Record<string, [string, number[]]> } = ${JSON.stringify({ asOf: PRICE_LAST, c: round(c[2026], 3), moves })};\n`,
);
console.log(headline);
console.log(JSON.stringify({ counts: results.counts, files: fileCounts, c: results.cByYear, placebo: results.placebo.vsVol, under10: results.under10.rho, over10: results.over10.rho, symbols: Object.keys(moves).length, secs: (Date.now() - t0) / 1000 }));
