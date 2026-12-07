// The history test of politicians' disclosed stock buys, registered as research/register.json entry
// 2026-12-07-congress-trades-history. Writes src/lib/congress-trades-results.ts. Reads only caches (no host is
// contacted): the House reports kept by scripts/congress-history-fetch.mjs under <cache>/congress/, the cheap-stock
// study's daily bars, and the exploder study's SPY and sector-fund series. Every rule is in the register entry; the
// parser, matcher, seats and map are the site's own (src/lib/congress-trades.ts, src/lib/congress-committees.ts),
// imported, never copied.
//
//   PULSE_CACHE=/path/to/data/cache/ node --max-old-space-size=4096 --experimental-strip-types scripts/backtest-congress-trades.mjs
//
// Choices the entry left to the script, fixed here before any outcome was computed:
// - "Largest amount range kept" for an event with several lots = the lot with the highest low end; the event's
//   committee overlap and leadership are the member's (they do not differ by lot).
// - An event whose member is unmatched sits out the OVERLAP and LEADERSHIP sub-tests (in neither group) and stays in
//   the main test and the AMOUNT sub-test.
// - Monthly means use calendar months of the entry day. A year's figure is the mean of its monthly means.
// - The register-hash file lives in CONGRESS_STATE (default: <cache>/congress/state/).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseBars, parseCloses } from "../src/lib/exploder-forward.ts";
import { SECTOR_FUND } from "./exploder-lib.mjs";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import { nextSession } from "../src/lib/nyse-calendar.ts";
import { extractPdfText } from "../src/lib/pdf-text.ts";
import { HISTORY_ID, parseHouseIndex, parsePtr } from "../src/lib/congress-trades.ts";
import { unzipEntry } from "../src/lib/zip-entry.ts";
import { congressOf, isLeadSeat, leadershipOn, legislatorsFrom, matchFiler, overlapSeats, seatsFrom, tagsFor } from "../src/lib/congress-committees.ts";

const YEARS = [2022, 2023, 2024, 2025, 2026];
const FULL_YEARS = [2022, 2023, 2024, 2025];
const HORIZONS = [20, 60, 120];
const COST = 0.002;
const CUTOFF = "2026-12-01";
const LATER_FROM = "2024-07-01";
const MIN_EVENTS = 300;
const MIN_MONTHS = 24;
const MIN_YEAR_EVENTS = 30;
const SUB_MIN_GROUP = 100;
const PARSER_VERSION = 1;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.PULSE_CACHE ?? at("../data/cache/");
const DIR = `${CACHE}congress/`;
const STATE = process.env.CONGRESS_STATE ?? `${DIR}state/`;
const OUT = at("../src/lib/congress-trades-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const norm = (s) => String(s).trim().toUpperCase().replace(/[./ ]/g, "-");

function guard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === HISTORY_ID);
  if (!e) throw new Error("the register entry is missing");
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(STATE, { recursive: true });
  const f = `${STATE}register-hash.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${HISTORY_ID} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id: HISTORY_ID, hash }));
  return hash;
}

// ------------------------------------------------------------------ reports

function readReports() {
  mkdirSync(`${DIR}parsed`, { recursive: true });
  const perYear = {};
  const reports = [];
  for (const year of YEARS) {
    const zipPath = `${DIR}index/${year}FD.zip`;
    if (!existsSync(zipPath)) throw new Error(`missing ${zipPath}: run scripts/congress-history-fetch.mjs first`);
    const txt = unzipEntry(new Uint8Array(readFileSync(zipPath)), `${year}FD.txt`);
    const filings = parseHouseIndex(new TextDecoder("utf-8").decode(txt)).filter((f) => f.filingType === "P");
    const c = { listed: filings.length, read: 0, text: 0, scanned: 0, unreadable: 0, notKept: 0, rows: 0 };
    for (const f of filings) {
      const pdf = `${DIR}ptr/${year}/${f.docId}.pdf`;
      if (!existsSync(pdf)) {
        c.notKept++;
        continue;
      }
      const cached = `${DIR}parsed/${f.docId}.v${PARSER_VERSION}.json`;
      let parsed;
      if (existsSync(cached)) parsed = JSON.parse(readFileSync(cached, "utf8"));
      else {
        try {
          const pages = extractPdfText(new Uint8Array(readFileSync(pdf)));
          parsed = parsePtr(pages);
          parsed.lines = pages.flatMap((p) => p.runs.map((r) => r.text)).join(" ");
        } catch (e) {
          parsed = { status: "unreadable", rows: [], error: String(e?.message ?? e) };
        }
        writeFileSync(cached, JSON.stringify(parsed));
      }
      c.read++;
      c[parsed.status === "text" ? "text" : parsed.status === "scanned" ? "scanned" : "unreadable"]++;
      c.rows += parsed.rows.length;
      reports.push({ ...f, parsed });
    }
    perYear[year] = c;
    log(`${year}: ${JSON.stringify(c)}`);
  }
  return { reports, perYear };
}

// ------------------------------------------------------------------ prices

function cut(b, day) {
  let n = b.days.length;
  while (n > 0 && b.days[n - 1] > day) n--;
  return { days: b.days.slice(0, n), closes: b.closes.slice(0, n) };
}

const stockCache = new Map();
function stockSeries(ticker) {
  const sym = norm(ticker);
  if (stockCache.has(sym)) return stockCache.get(sym);
  const f = `${CACHE}cheap-stocks-yahoo-${sym}.json`;
  let s = null;
  if (existsSync(f)) {
    try {
      s = cut(parseBars(JSON.parse(readFileSync(f, "utf8"))), CUTOFF);
      if (!s.days.length) s = null;
    } catch {
      s = null;
    }
  }
  stockCache.set(sym, s);
  return s;
}

function marketSeries(sym) {
  const f = `${CACHE}exploder/yahoo-${sym}.json`;
  return existsSync(f) ? cut(parseCloses(JSON.parse(readFileSync(f, "utf8"))), CUTOFF) : null;
}

/** Index of the first bar on or after `day`, if within 5 sessions of it. */
function barOnOrAfter(s, day) {
  let lim = day;
  for (let k = 0; k < 5; k++) lim = nextSession(lim);
  for (let i = 0; i < s.days.length; i++) if (s.days[i] >= day) return s.days[i] <= lim ? i : -1;
  return -1;
}

// ------------------------------------------------------------------ statistics

function nwT(xs, lags) {
  const n = xs.length;
  if (n < 3) return null;
  const m = xs.reduce((a, b) => a + b, 0) / n;
  const d = xs.map((x) => x - m);
  const g = (l) => d.slice(l).reduce((a, x, i) => a + x * d[i], 0) / n;
  let v = g(0);
  for (let l = 1; l <= lags; l++) v += 2 * (1 - l / (lags + 1)) * g(l);
  const se = Math.sqrt(Math.max(v, 0) / n);
  return se > 0 ? m / se : null;
}

/** Monthly means of `value(e)` over events: [{ month, mean, n }]. */
function monthly(events, value) {
  const by = new Map();
  for (const e of events) {
    const v = value(e);
    if (v == null || !Number.isFinite(v)) continue;
    const m = e.entryDay.slice(0, 7);
    const a = by.get(m) ?? [];
    a.push(v);
    by.set(m, a);
  }
  return [...by].sort(([a], [b]) => (a < b ? -1 : 1)).map(([month, xs]) => ({ month, mean: xs.reduce((a, b) => a + b, 0) / xs.length, n: xs.length }));
}
const meanOf = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const median = (xs) => {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

// ------------------------------------------------------------------ main

const hash = guard();
const { reports, perYear } = readReports();

const legs = [
  ...legislatorsFrom(JSON.parse(readFileSync(`${DIR}legislators/legislators-current.json`, "utf8"))),
  ...legislatorsFrom(JSON.parse(readFileSync(`${DIR}legislators/legislators-historical.json`, "utf8"))),
];
const committees = JSON.parse(readFileSync(`${DIR}legislators/committees-current.json`, "utf8"));
const seatsBy = {
  117: seatsFrom(committees, JSON.parse(readFileSync(`${DIR}legislators/committee-membership-117.json`, "utf8")).membership),
  118: seatsFrom(committees, JSON.parse(readFileSync(`${DIR}legislators/committee-membership-118.json`, "utf8")).membership),
  119: seatsFrom(committees, JSON.parse(readFileSync(`${DIR}legislators/committee-membership-current.json`, "utf8"))),
};
const sectorOf = new Map(cheapUniverse.markets.map((m) => [m.s.toUpperCase(), { sec: m.sec, ind: m.ind }]));

// Rows -> buy events.
let buyRows = 0;
let stRows = 0;
let stWithTicker = 0;
let matchedReports = 0;
let textReports = 0;
const evMap = new Map();
for (const r of reports) {
  if (r.parsed.status !== "text") continue;
  textReports++;
  const leg = matchFiler({ last: r.last, first: r.first, stateDst: r.stateDst }, legs, r.filingDate);
  if (leg) matchedReports++;
  for (const row of r.parsed.rows) {
    if (row.code === "ST") {
      stRows++;
      if (row.ticker) stWithTicker++;
    }
    if (row.tx !== "buy") continue;
    buyRows++;
    if (row.code !== "ST" || !row.ticker) continue;
    const key = `${r.docId}|${row.ticker}`;
    const cur = evMap.get(key);
    if (cur && (cur.amountLo ?? 0) >= (row.amountLo ?? 0)) continue;
    evMap.set(key, { docId: r.docId, filingDate: r.filingDate, ticker: row.ticker, txDate: row.txDate, amountLo: row.amountLo, amount: row.amount, leg, year: r.year });
  }
}
log(`text reports ${textReports}, matched ${matchedReports}; buy rows ${buyRows}; ST rows ${stRows} with ticker ${stWithTicker}; events ${evMap.size}`);

// Parse self-check (the entry's kill rule, automated part): 50 random rows, their ticker and dates must appear in the report's own text.
const rng = (() => {
  let s = 20261207;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
})();
const allRows = reports.filter((r) => r.parsed.status === "text").flatMap((r) => r.parsed.rows.map((row) => ({ r, row })));
let checked = 0;
let wrong = 0;
for (let k = 0; k < 50 && allRows.length; k++) {
  const { r, row } = allRows[Math.floor(rng() * allRows.length)];
  const text = r.parsed.lines ?? "";
  const mdY = (d) => (d ? `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}` : null);
  const ok = (!row.ticker || text.includes(`(${row.ticker}`)) && (!row.txDate || text.includes(mdY(row.txDate))) && (!row.notifiedDate || text.includes(mdY(row.notifiedDate)));
  checked++;
  if (!ok) wrong++;
}

const spy = marketSeries("SPY");
const funds = {};
for (const f of new Set(Object.values(SECTOR_FUND))) funds[f] = marketSeries(f);
const spyIdx = new Map(spy.days.map((d, i) => [d, i]));

const events = [];
let noSeries = 0;
let noEntry = 0;
for (const e of evMap.values()) {
  const s = stockSeries(e.ticker);
  if (!s) {
    noSeries++;
    continue;
  }
  const entryWant = nextSession(e.filingDate);
  const i0 = barOnOrAfter(s, entryWant);
  if (i0 < 0) {
    noEntry++;
    continue;
  }
  const entryDay = s.days[i0];
  const sec = sectorOf.get(e.ticker.toUpperCase()) ?? null;
  const fundSym = sec ? SECTOR_FUND[sec.sec] ?? null : null;
  const fund = fundSym ? funds[fundSym] : null;
  const fundIdx = fund ? new Map(fund.days.map((d, i) => [d, i])) : null;
  const tradeDay = e.txDate ?? e.filingDate;
  const congress = congressOf(tradeDay);
  const seats = e.leg ? seatsBy[congress]?.get(e.leg.bioguide) ?? [] : null;
  const tags = tagsFor(e.ticker, sec?.sec ?? null, sec?.ind ?? null);
  const overlap = seats ? overlapSeats(seats, tags, "stock").length > 0 : null;
  const lead = e.leg ? seats.some(isLeadSeat) || leadershipOn(e.leg, tradeDay) != null : null;
  const out = { ...e, entryDay, congress, overlap, lead, big: (e.amountLo ?? 0) >= 15001, small: e.amountLo === 1001, fundSym, ret: {}, spy: {}, ex: {}, exFund: {} };
  for (const h of HORIZONS) {
    const i1 = i0 + h;
    if (i1 >= s.days.length) continue;
    const exitDay = s.days[i1];
    const ret = s.closes[i1] / s.closes[i0] - 1 - COST;
    const a = spyIdx.get(entryDay);
    const b = spyIdx.get(exitDay);
    if (a == null || b == null) continue;
    const m = spy.closes[b] / spy.closes[a] - 1;
    out.ret[h] = ret;
    out.spy[h] = m;
    out.ex[h] = ret - m;
    if (fund && fundIdx.has(entryDay) && fundIdx.has(exitDay)) out.exFund[h] = ret - (fund.closes[fundIdx.get(exitDay)] / fund.closes[fundIdx.get(entryDay)] - 1);
  }
  events.push(out);
}
log(`events priced ${events.length}; no cached series ${noSeries}; no entry bar ${noEntry}`);

function mainPart(h, bench) {
  const key = bench === "SPY" ? "ex" : "exFund";
  const evs = events.filter((e) => e[key][h] != null);
  const months = monthly(evs, (e) => e[key][h]);
  const mean = meanOf(months.map((m) => m.mean));
  const t = nwT(months.map((m) => m.mean), Math.ceil(h / 21));
  const years = YEARS.map((y) => {
    const ms = months.filter((m) => m.month.startsWith(String(y)));
    return { year: y, events: ms.reduce((a, m) => a + m.n, 0), months: ms.length, mean: r4(meanOf(ms.map((m) => m.mean))) };
  });
  const full = years.filter((y) => FULL_YEARS.includes(y.year) && y.events >= MIN_YEAR_EVENTS);
  const posYears = full.filter((y) => (y.mean ?? 0) > 0).length;
  const later = meanOf(months.filter((m) => m.month >= LATER_FROM.slice(0, 7)).map((m) => m.mean));
  let verdict;
  if (evs.length < MIN_EVENTS || months.length < MIN_MONTHS) verdict = "TOO FEW TO TELL";
  else if (mean > 0 && t != null && t >= 2 && posYears >= 3 && later != null && later > 0) verdict = "PASSED";
  else verdict = "NO EDGE";
  const raw = evs.map((e) => e.ret[h]);
  const mk = evs.map((e) => e.spy[h]);
  return {
    label: `buys vs ${bench === "SPY" ? "SPY" : "sector fund"}, ${h} sessions`,
    h,
    bench,
    events: evs.length,
    months: months.length,
    mean: r4(mean),
    t: r2(t),
    meanRaw: r4(meanOf(raw)),
    medianRaw: r4(median(raw)),
    meanSpy: r4(meanOf(mk)),
    medianExcess: r4(median(evs.map((e) => e[key][h]))),
    later: r4(later),
    positiveYears: posYears,
    fullYearsCounted: full.length,
    years,
    verdict,
    ok: verdict === "PASSED",
  };
}

function subPart(h, name, inGroup, inOther) {
  const evs = events.filter((e) => e.ex[h] != null);
  const g = evs.filter(inGroup);
  const o = evs.filter(inOther);
  const gm = monthly(g, (e) => e.ex[h]);
  const om = new Map(monthly(o, (e) => e.ex[h]).map((m) => [m.month, m.mean]));
  const diffs = gm.filter((m) => om.has(m.month)).map((m) => m.mean - om.get(m.month));
  const mean = meanOf(diffs);
  const t = nwT(diffs, Math.ceil(h / 21));
  const groupMean = meanOf(gm.map((m) => m.mean));
  let verdict;
  if (g.length < SUB_MIN_GROUP || diffs.length < MIN_MONTHS) verdict = "TOO FEW TO TELL";
  else if (mean > 0 && t != null && t >= 2 && groupMean != null && groupMean > 0) verdict = "PASSED";
  else verdict = "NO EDGE";
  return { label: `${name}, ${h} sessions`, h, name, group: g.length, other: o.length, months: diffs.length, meanDiff: r4(mean), t: r2(t), groupMean: r4(groupMean), otherMean: r4(meanOf([...om.values()])), verdict, ok: verdict === "PASSED" };
}

const main = [];
for (const bench of ["SPY", "sector"]) for (const h of HORIZONS) main.push(mainPart(h, bench));
const subs = [];
for (const h of HORIZONS) {
  subs.push(subPart(h, "committee overlap vs other buys", (e) => e.overlap === true, (e) => e.overlap === false));
  subs.push(subPart(h, "amount $15,001 and up vs $1,001-$15,000", (e) => e.big, (e) => e.small));
  subs.push(subPart(h, "leadership vs other members", (e) => e.lead === true, (e) => e.lead === false));
}
const parts = [...main, ...subs];
const passedParts = parts.filter((p) => p.ok);
const verdict = main.every((p) => p.ok) ? "passed" : passedParts.length ? "passed in part" : "did not pass";
const m60 = main.find((p) => p.h === 60 && p.bench === "SPY");
const headline =
  verdict === "did not pass"
    ? `No edge: ${events.length.toLocaleString("en-US")} disclosed House stock buys (2022-2026), bought at the first close after disclosure, averaged ${m60?.mean == null ? "–" : `${(m60.mean * 100).toFixed(2)}%`} against SPY over 60 sessions after costs (t ${m60?.t ?? "–"}); no horizon, benchmark or sub-test passed.`
    : `${passedParts.length} of ${parts.length} parts passed: ${passedParts.map((p) => p.label).join("; ")}. Over 60 sessions vs SPY the mean was ${m60?.mean == null ? "–" : `${(m60.mean * 100).toFixed(2)}%`} (t ${m60?.t ?? "–"}).`;

const results = {
  registerId: HISTORY_ID,
  status: "scored",
  verdict,
  headline,
  scoredAt: new Date().toISOString().slice(0, 10),
  registerHash: hash.slice(0, 16),
  counts: {
    perYear,
    textReports,
    matchedReports,
    bioguideRate: r4(matchedReports / Math.max(1, textReports)),
    buyRows,
    stockRows: stRows,
    stockTickerRate: r4(stWithTicker / Math.max(1, stRows)),
    events: evMap.size,
    priced: events.length,
    noCachedSeries: noSeries,
    survivorshipShare: r4(noSeries / Math.max(1, evMap.size)),
    noEntryBar: noEntry,
    overlapEvents: events.filter((e) => e.overlap === true).length,
    leadershipEvents: events.filter((e) => e.lead === true).length,
    bigEvents: events.filter((e) => e.big).length,
    parseCheck: { checked, wrong },
  },
  parts: parts.map((p) => ({ label: p.label, ok: p.ok, verdict: p.verdict })),
  main,
  subs,
  caveats: [
    "Today's listings only: buys of stocks no longer listed (or never in the cheap-stock cache) are missing, which flatters or hurts in unknown ways.",
    "Committee seats come from one mid-Congress snapshot per Congress (117th: 2022-06-30, 118th: 2024-06-30, 119th: the current file), not the exact seat on each trade date.",
    "Sector labels are as of 2026-12-02; the committee-to-sector map is the site's own, not an official one.",
    "Closes are split-adjusted, not dividend-adjusted; SPY and sector funds likewise, so dividends roughly cancel in the excess.",
    "Scanned paper filings have no text and are not in the test.",
  ],
};

writeFileSync(
  OUT,
  `// Generated by scripts/backtest-congress-trades.mjs for register entry ${HISTORY_ID}. Do not edit by hand.\n// ${headline}\nexport const congressTradesResults = ${JSON.stringify(results, null, 1)};\n`,
);
log(`wrote ${OUT}: ${verdict}`);
log(headline);
