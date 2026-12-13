// Register entries 2026-12-13-catalysts4-event-study and 2026-12-13-catalysts4-after-the-news: which catalysts move
// stocks the most, by size bucket, and whether a stock keeps going after one. OFFLINE: reads only the pinned files in
// data/cache (the Nasdaq earnings archive, the surprise file and the Yahoo daily files), no network.
//
//   nice node --max-old-space-size=6144 --experimental-strip-types scripts/catalyst-study.mjs
//
// Writes src/lib/catalyst-study-results.ts. The data/cache folder is git-ignored and lives in the main checkout;
// CATALYST_STUDY_CACHE=<dir> points the script at it from a worktree.
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  AFTER, DV_BUCKETS, FIRST_DAY, LAST_DAY, PRICE_BUCKETS, addBase, afterNet, afterPart, cellFigures, eventAt, h1Cell, judgeCells, judgeParts, listingRows, matchSurprise, quarterOf,
} from "./catalyst-study-lib.mjs";
import { CATALYST_TYPES } from "../src/lib/catalyst-id/types.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const CACHE = (process.env.CATALYST_STUDY_CACHE ?? `${ROOT}data/cache`).replace(/\/?$/, "/");
const ARCHIVE = `${CACHE}earnings-swing-nasdaq/`;
const PRICE_LAST = "2026-11-29";
if (!existsSync(ARCHIVE)) throw new Error(`no earnings archive at ${ARCHIVE}: set CATALYST_STUDY_CACHE`);

function loadPrices(file, kind = "EQUITY") {
  const res = JSON.parse(readFileSync(CACHE + file, "utf8")).chart?.result?.[0];
  if (!res || res.meta?.instrumentType !== kind || !Array.isArray(res.timestamp)) return null;
  const off = res.meta.gmtoffset ?? 0;
  const q = res.indicators.quote[0];
  const dates = [], close = [], volume = [];
  for (let k = 0; k < res.timestamp.length; k++) {
    const date = new Date((res.timestamp[k] + off) * 1000).toISOString().slice(0, 10);
    if (date > PRICE_LAST) continue;
    const c = q.close?.[k], v = q.volume?.[k];
    if (dates.length && dates[dates.length - 1] === date) {
      if (c != null && c > 0) { close[close.length - 1] = c; volume[volume.length - 1] = v ?? null; }
      continue;
    }
    dates.push(date);
    close.push(c != null && c > 0 ? c : null);
    volume.push(v != null && v > 0 ? v : null);
  }
  return { symbol: String(res.meta.symbol).toUpperCase(), dates, close, volume };
}

const t0 = Date.now();
const families = [["levels", /^levels-yahoo-(?!idx)(.+)\.json$/], ["entry-oc", /^entry-oc-yahoo-(.+)\.json$/], ["cheap", /^cheap-stocks-yahoo-(.+)\.json$/]];
const prices = new Map();
const fileCounts = { levels: 0, "entry-oc": 0, cheap: 0, notEquity: 0 };
for (const f of readdirSync(CACHE).sort()) {
  const fam = families.find(([, re]) => re.test(f));
  if (!fam) continue;
  const p = loadPrices(f);
  if (!p) { fileCounts.notEquity++; continue; }
  fileCounts[fam[0]]++;
  const old = prices.get(p.symbol);
  if (!old || p.dates.length > old.dates.length) prices.set(p.symbol, p);
}
const spyFile = loadPrices("entry-oc-yahoo-SPY.json", "ETF");
const spyAt = new Map(spyFile.dates.map((d, i) => [d, spyFile.close[i]]));

const listings = new Map();
let archiveDays = 0;
for (const f of readdirSync(ARCHIVE).filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort()) {
  const j = JSON.parse(readFileSync(ARCHIVE + f, "utf8"));
  if (j.date < FIRST_DAY || j.date > LAST_DAY) continue;
  archiveDays++;
  for (const r of j.rows ?? []) {
    const s = typeof r.symbol === "string" ? r.symbol.trim().toUpperCase() : "";
    if (!s) continue;
    const l = listings.get(s) ?? [];
    l.push(j.date);
    listings.set(s, l);
  }
}
const surprise = JSON.parse(readFileSync(`${CACHE}earnings-surprise.json`, "utf8"));
const surpriseBy = new Map();
let surpriseRows = 0;
for (const [s, v] of Object.entries(surprise.rows ?? {})) {
  const rows = [];
  for (const r of v?.rows ?? []) {
    const m = String(r.dateReported ?? "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    const pct = Number(r.percentageSurprise);
    if (!m || !Number.isFinite(pct)) continue;
    rows.push({ date: `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`, pct });
  }
  surpriseRows += rows.length;
  surpriseBy.set(s.toUpperCase(), rows);
}

const counts = { listed: 0, repeat: 0, noPriceFile: 0, noRow: 0, incomplete: 0, events: 0, surpriseMatched: 0, surpriseUnmatched: 0, surpriseNoPrice: 0 };
const base = { total: {}, byQ: {} };
const events = { any: [], beat: [], miss: [], inline: [] };
const symbolsUsed = new Set();
for (const [s, dates] of listings) {
  const p = prices.get(s);
  counts.listed += new Set(dates).size;
  if (!p) { counts.noPriceFile += new Set(dates).size; if (surpriseBy.has(s)) counts.surpriseNoPrice += surpriseBy.get(s).length; continue; }
  const lr = listingRows(p, dates);
  counts.repeat += lr.repeat;
  counts.noRow += lr.noRow;
  addBase(base, p, lr.rows);
  const byK = new Map();
  for (const k of lr.rows) {
    const e = eventAt(p, k);
    if (!e) { counts.incomplete++; continue; }
    e.symbol = s;
    e.after = {};
    for (const [sign, key] of [[1, "long"], [-1, "short"]]) {
      e.after[key] = { h20: afterNet(p, spyAt, k, sign, AFTER.hJudged), h5: afterNet(p, spyAt, k, sign, AFTER.hReported), placebo: afterNet(p, spyAt, k, sign, AFTER.hJudged, 10) };
    }
    events.any.push(e);
    byK.set(k, e);
    symbolsUsed.add(s);
  }
  const sr = surpriseBy.get(s);
  if (sr?.length) {
    const { out, unmatched } = matchSurprise(p, lr.kept, sr);
    counts.surpriseUnmatched += unmatched;
    for (const m of out) {
      const e = byK.get(m.k);
      if (!e) { counts.surpriseUnmatched++; continue; }
      counts.surpriseMatched++;
      events[m.kind].push(e);
    }
  }
}
for (const s of surpriseBy.keys()) if (!listings.has(s)) counts.surpriseNoPrice += surpriseBy.get(s).length;
counts.events = events.any.length;

// H1 cells.
const TYPES = [["any", "Earnings report (any)"], ["beat", "Earnings beat"], ["miss", "Earnings miss"]];
const cells = [];
for (const [type, label] of TYPES) {
  for (let b = 0; b < DV_BUCKETS.length; b++) {
    const list = events[type].filter((e) => e.dvb === b);
    cells.push({ type, label, bucketKind: "dollar volume", bucket: DV_BUCKETS[b], key: `dv${b}`, figures: cellFigures(list), h1: h1Cell(list, base, `dv${b}`), placebo: h1Cell(list, base, `dv${b}`, (e) => e.placebo) });
  }
  for (let b = 0; b < PRICE_BUCKETS.length; b++) {
    const list = events[type].filter((e) => e.pb === b);
    cells.push({ type, label, bucketKind: "price", bucket: PRICE_BUCKETS[b], key: `p${b}`, figures: cellFigures(list), h1: h1Cell(list, base, `p${b}`), placebo: h1Cell(list, base, `p${b}`, (e) => e.placebo) });
  }
}
judgeCells(cells);
// The placebo is judged by the same rule, reported only.
const placeboCells = cells.map((c) => ({ h1: c.placebo }));
judgeCells(placeboCells);
const inlineFigures = cellFigures(events.inline);
const allFigures = cellFigures(events.any);
const baseOut = Object.fromEntries(Object.entries(base.total).map(([k, v]) => [k, { windows: v.n, share25: Math.round((v.big / v.n) * 10000) / 10000 }]));
const passedCells = cells.filter((c) => c.h1.pass);
const testedCells = cells.filter((c) => c.h1.tested);
const studyVerdict = passedCells.length ? "passed in part" : testedCells.length ? "did not pass" : "too few to tell";
const pct = (x) => (x == null ? "–" : `${(x * 100).toFixed(1)}%`);
const studyHeadline = `${studyVerdict.toUpperCase()}: ${passedCells.length} of ${testedCells.length} tested cells (earnings report any/beat/miss x size bucket) moved 25%+ over two sessions at least 1.5 times as often as an ordinary two-session window of stocks the same size, after Benjamini-Hochberg. All ${events.any.length.toLocaleString("en-US")} reports ${allFigures.first}..${allFigures.last}: median |move| ${pct(allFigures.medianAbs)}, 25%+ in ${pct(allFigures.share25)}. Survivors only.`;

// After the news.
const partRows = (list, key, pick) => list.map((e) => ({ q: quarterOf(e.d), net: pick(e.after[key]), under10: e.before < 10 })).filter((r) => r.net != null);
const PARTS = [
  ["A", "long after a beat", events.beat, "long"],
  ["B", "short after a miss", events.miss, "short"],
  ["C", "long after a reaction of +10% or more", events.any.filter((e) => e.R >= AFTER.move), "long"],
  ["D", "short after a reaction of -10% or worse", events.any.filter((e) => e.R <= -AFTER.move), "short"],
];
const parts = PARTS.map(([id, label, list, key]) => {
  const r20 = afterPart(partRows(list, key, (a) => a.h20));
  return {
    id, label, r20,
    r5: afterPart(partRows(list, key, (a) => a.h5)),
    placebo: afterPart(partRows(list, key, (a) => a.placebo)),
    under10: afterPart(partRows(list, key, (a) => a.h20).filter((r) => r.under10)),
    over10: afterPart(partRows(list, key, (a) => a.h20).filter((r) => !r.under10)),
  };
});
const afterVerdict = judgeParts(parts);
const afterHeadline = `${afterVerdict.toUpperCase()}: ` + parts.map((x) => `${x.id} (${x.label}): ${x.verdict}, ${x.r20.events.toLocaleString("en-US")} events, ${x.r20.groups} quarters, mean net ${x.r20.mean == null ? "–" : `${(x.r20.mean * 100).toFixed(2)}%`} over 20 sessions`).join("; ") + ". Costs 0.5% at $10+, 2% under $10; no borrow cost.";

const STORED_TYPES = new Set(["earnings"]);
const noHistory = CATALYST_TYPES.filter((t) => !STORED_TYPES.has(t));
const results = {
  generatedAt: new Date().toISOString(),
  study: {
    registerId: "2026-12-13-catalysts4-event-study", registered: "2026-12-13", verdict: studyVerdict, pass: studyVerdict !== "did not pass" && studyVerdict !== "too few to tell", headline: studyHeadline,
    window: { first: FIRST_DAY, last: LAST_DAY, archiveDays, priceLast: PRICE_LAST },
    files: fileCounts, symbolsWithPrices: prices.size, symbolsWithEvents: symbolsUsed.size, surpriseRows, counts,
    base: baseOut, all: allFigures, inline: inlineFigures,
    cells: cells.map((c) => ({ type: c.type, label: c.label, bucketKind: c.bucketKind, bucket: c.bucket, figures: c.figures, h1: c.h1, placebo: { tested: c.placebo.tested, n: c.placebo.n, share25: c.placebo.share25, bhP: c.placebo.bhP ?? null, pass: c.placebo.pass ?? false } })),
    noHistory,
    notes: [
      "Survivors only: every price file is of a stock still listed in 2026; companies that failed or were bought are missing, which understates the share of big falls.",
      "Size is 20-session average dollar volume at the event, not market cap: market-cap history is not stored, and the archive's cap field is the cap on the download day.",
      "Beat and miss rows are about one year deep (the surprise file holds four reports per stock, nearly all in 2026); 'any report' covers 2010 to November 2026.",
      "SPY is read from entry-oc-yahoo-SPY.json (the Yahoo daily SPY file): the register names below-line-swing-yahoo-SPY.json, which turned out not to be a Yahoo chart file. Same source and series; noted as a deviation, found before any outcome was computed.",
      "The reaction window is the close before the report day to the close after it, because the archive mostly does not say whether a report came before the open or after the close.",
      `No dated history is stored for: ${noHistory.join(", ")}. Those rows of the table say so.`,
    ],
  },
  after: { registerId: "2026-12-13-catalysts4-after-the-news", registered: "2026-12-13", verdict: afterVerdict, pass: afterVerdict === "passed" || afterVerdict === "passed in part", headline: afterHeadline, parts },
};

const body = `// Generated by \`node --experimental-strip-types scripts/catalyst-study.mjs\`. Do not edit by hand.
// Register entries 2026-12-13-catalysts4-event-study (what moves stocks most: a size record and size tests) and
// 2026-12-13-catalysts4-after-the-news (does a stock keep going after an earnings event). Nothing here is a direction call
// unless a part of the second entry passed.
export const catalystStudy = ${JSON.stringify({ generatedAt: results.generatedAt, ...results.study }, null, 1)};
export type CatalystStudy = typeof catalystStudy;

export const catalystAfterNews = ${JSON.stringify({ generatedAt: results.generatedAt, ...results.after }, null, 1)};
`;
writeFileSync(`${ROOT}src/lib/catalyst-study-results.ts`, body);
console.log(studyHeadline);
for (const c of cells) console.log(`  ${c.label.padEnd(22)} ${c.bucket.padEnd(16)} N ${String(c.figures.n).padStart(6)}  med ${pct(c.figures.medianAbs).padStart(6)}  25%+ ${pct(c.h1.share25).padStart(6)} base ${pct(c.h1.base).padStart(6)}  bhP ${c.h1.bhP ?? "-"}  ${c.h1.verdict}  placebo ${c.placebo.pass ? "PASS" : "-"}`);
console.log(afterHeadline);
console.log(`counts ${JSON.stringify(counts)}  ${(Date.now() - t0) / 1000}s`);
