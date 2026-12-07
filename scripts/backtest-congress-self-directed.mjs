// The self-directed buys test, registered as research/register.json entry 2026-12-07-congress-self-directed-history
// before this script existed. Writes src/lib/congress-self-directed-results.ts. Reads only caches (no host is
// contacted): the House reports kept by scripts/congress-history-fetch.mjs under <cache>/congress/ (and their parsed
// copies), the cheap-stock study's daily bars and the exploder study's SPY series. The parser, matcher, seats, map,
// calendar, statistics and the who-chose classifier are the site's own, imported, never copied.
//
//   PULSE_CACHE=/path/to/data/cache/ node --max-old-space-size=4096 --experimental-strip-types scripts/backtest-congress-self-directed.mjs
//
// Choices the entry left to the script, fixed here before any outcome was computed:
// - A part's per-year table: each full year's figure is the mean of its monthly means (as the history script).
// - The managed-label check (the entry's second kill rule) draws 50 managed rows with the seeded generator below and
//   counts how many have none of the classifier's phrases in their own text; by construction that is 0, so the check
//   also prints each drawn row's reason and the first 120 characters of its text for a person to read.
// - The register-hash file is <CONGRESS_STATE>/register-hash-<id>.json (default <cache>/congress/state/).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseBars, parseCloses } from "../src/lib/exploder-forward.ts";
import { nextSession } from "../src/lib/nyse-calendar.ts";
import { parseHouseIndex } from "../src/lib/congress-trades.ts";
import { unzipEntry } from "../src/lib/zip-entry.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import { congressOf, legislatorsFrom, matchFiler, overlapSeats, seatsFrom, tagsFor } from "../src/lib/congress-committees.ts";
import { nwT, monthly, meanOf, median } from "../src/lib/congress-signals.ts";
import { isSelfDirected, whoChose, WHO_ORDER } from "../src/lib/congress-who.ts";

const ID = "2026-12-07-congress-self-directed-history";
const YEARS = [2022, 2023, 2024, 2025, 2026];
const FULL_YEARS = [2022, 2023, 2024, 2025];
const H = 60;
const LAGS = Math.ceil(H / 21);
const COST = 0.002;
const CUTOFF = "2026-12-01";
const LATER_FROM = "2024-07";
const PARSER_VERSION = 1;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.PULSE_CACHE ?? at("../data/cache/");
const DIR = `${CACHE}congress/`;
const STATE = process.env.CONGRESS_STATE ?? `${DIR}state/`;
const OUT = at("../src/lib/congress-self-directed-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const norm = (s) => String(s).trim().toUpperCase().replace(/[./ ]/g, "-");

function guard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === ID);
  if (!e) throw new Error(`the register entry ${ID} is missing`);
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(STATE, { recursive: true });
  const f = `${STATE}register-hash-${ID}.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${ID} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id: ID, hash }));
  return hash.slice(0, 16);
}

// ------------------------------------------------------------------ reports (parsed copies only)

function readReports() {
  const reports = [];
  for (const year of YEARS) {
    const zipPath = `${DIR}index/${year}FD.zip`;
    if (!existsSync(zipPath)) throw new Error(`missing ${zipPath}: run scripts/congress-history-fetch.mjs first`);
    const txt = unzipEntry(new Uint8Array(readFileSync(zipPath)), `${year}FD.txt`);
    for (const f of parseHouseIndex(new TextDecoder("utf-8").decode(txt)).filter((x) => x.filingType === "P")) {
      const cached = `${DIR}parsed/${f.docId}.v${PARSER_VERSION}.json`;
      if (!existsSync(cached)) continue;
      reports.push({ ...f, parsed: JSON.parse(readFileSync(cached, "utf8")) });
    }
  }
  return reports;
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
function barOnOrAfter(s, day) {
  let lim = day;
  for (let k = 0; k < 5; k++) lim = nextSession(lim);
  for (let i = 0; i < s.days.length; i++) if (s.days[i] >= day) return s.days[i] <= lim ? i : -1;
  return -1;
}
const spy = cut(parseCloses(JSON.parse(readFileSync(`${CACHE}exploder/yahoo-SPY.json`, "utf8"))), CUTOFF);
const spyIdx = new Map(spy.days.map((d, i) => [d, i]));

// ------------------------------------------------------------------ main

const hash = guard();
const reports = readReports();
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

/** Buy rows (ST, ticker from the report) by who-chose label; events per group as the entry defines them. */
const rowsByWho = Object.fromEntries(WHO_ORDER.map((w) => [w, 0]));
const selfMap = new Map();
const managedMap = new Map();
const managedRows = [];
for (const r of reports) {
  if (r.parsed.status !== "text") continue;
  const leg = matchFiler({ last: r.last, first: r.first, stateDst: r.stateDst }, legs, r.filingDate);
  for (const row of r.parsed.rows) {
    if (row.tx !== "buy" || row.code !== "ST" || !row.ticker) continue;
    const w = whoChose(row);
    rowsByWho[w.who]++;
    if (w.who === "managed") managedRows.push({ docId: r.docId, row, why: w.why });
    const map = isSelfDirected(w.who) ? selfMap : w.who === "managed" ? managedMap : null;
    if (!map) continue;
    const key = `${r.docId}|${row.ticker}`;
    const cur = map.get(key);
    if (cur && (cur.amountLo ?? 0) >= (row.amountLo ?? 0)) continue;
    map.set(key, { docId: r.docId, filingDate: r.filingDate, ticker: row.ticker, txDate: row.txDate, amountLo: row.amountLo, leg, who: w.who });
  }
}
log(`buy rows by who: ${JSON.stringify(rowsByWho)}; self-directed events ${selfMap.size}; managed events ${managedMap.size}`);

// The managed-label check: 50 seeded draws.
const rng = (() => {
  let s = 20261207;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
})();
const drawn = [];
for (let k = 0; k < 50 && managedRows.length; k++) drawn.push(managedRows[Math.floor(rng() * managedRows.length)]);
const unsupported = drawn.filter((d) => whoChose(d.row).who !== "managed").length;
for (const d of drawn.slice(0, 12)) log(`managed sample ${d.docId} ${d.row.ticker}: ${d.why} :: ${[d.row.description, d.row.comments, d.row.subholdingOf].filter(Boolean).join(" | ").slice(0, 120)}`);

let noSeries = 0;
function priced(map) {
  const out = [];
  for (const e of map.values()) {
    const s = stockSeries(e.ticker);
    if (!s) {
      noSeries++;
      continue;
    }
    const i0 = barOnOrAfter(s, nextSession(e.filingDate));
    if (i0 < 0) continue;
    const entryDay = s.days[i0];
    const i1 = i0 + H;
    if (i1 >= s.days.length) continue;
    const a = spyIdx.get(entryDay);
    const b = spyIdx.get(s.days[i1]);
    if (a == null || b == null) continue;
    const raw = s.closes[i1] / s.closes[i0] - 1;
    const m = spy.closes[b] / spy.closes[a] - 1;
    const tradeDay = e.txDate ?? e.filingDate;
    const sec = sectorOf.get(e.ticker.toUpperCase()) ?? null;
    const seats = e.leg ? seatsBy[congressOf(tradeDay)]?.get(e.leg.bioguide) ?? [] : null;
    const overlap = seats ? overlapSeats(seats, tagsFor(e.ticker, sec?.sec ?? null, sec?.ind ?? null), "stock").length > 0 : null;
    out.push({ ...e, entryDay, raw, spy: m, ex: raw - COST - m, overlap });
  }
  return out;
}
const selfEvents = priced(selfMap);
const noSeriesSelf = noSeries;
const managedEvents = priced(managedMap);
log(`priced: self ${selfEvents.length}, managed ${managedEvents.length}; no cached series ${noSeries}`);

function stat(evs, rule) {
  const months = monthly(evs, (e) => e.ex);
  const mean = meanOf(months.map((m) => m.mean));
  const t = nwT(months.map((m) => m.mean), LAGS);
  const years = YEARS.map((y) => {
    const ms = months.filter((m) => m.month.startsWith(String(y)));
    return { year: y, events: ms.reduce((a, m) => a + m.n, 0), months: ms.length, mean: r4(meanOf(ms.map((m) => m.mean))) };
  });
  const full = years.filter((y) => FULL_YEARS.includes(y.year) && y.events >= rule.yearEvents);
  const posYears = full.filter((y) => (y.mean ?? 0) > 0).length;
  const later = meanOf(months.filter((m) => m.month >= LATER_FROM).map((m) => m.mean));
  let verdict;
  if (evs.length < rule.minEvents || months.length < 24) verdict = "TOO FEW TO TELL";
  else if (mean > 0 && t != null && t >= 2 && rule.yearsOk(posYears, full.length) && later != null && later > 0) verdict = "PASSED";
  else verdict = "NO EDGE";
  return {
    events: evs.length,
    months: months.length,
    mean: r4(mean),
    t: r2(t),
    medianExcess: r4(median(evs.map((e) => e.ex))),
    meanRaw: r4(meanOf(evs.map((e) => e.raw))),
    medianRaw: r4(median(evs.map((e) => e.raw))),
    meanSpy: r4(meanOf(evs.map((e) => e.spy))),
    beatShare: r4(evs.length ? evs.filter((e) => e.ex > 0).length / evs.length : null),
    later: r4(later),
    positiveYears: posYears,
    fullYearsCounted: full.length,
    years,
    verdict,
  };
}

const RULE_A = { minEvents: 300, yearEvents: 30, yearsOk: (pos) => pos >= 3 };
const RULE_B = { minEvents: 100, yearEvents: 10, yearsOk: (pos, n) => n >= 2 && pos > n / 2 };

function part(label, evs, placeboEvs, rule) {
  const own = stat(evs, rule);
  const placebo = stat(placeboEvs, rule);
  let verdict = own.verdict;
  let placeboNote;
  if (own.verdict === "PASSED") {
    if (placebo.events < 100) placeboNote = `the managed-account placebo has ${placebo.events} events (under 100), so it cannot check; the part stands on its own rule`;
    else if (placebo.mean != null && own.mean != null && placebo.mean >= own.mean) {
      verdict = "NOT CONFIRMED";
      placeboNote = `the managed-account placebo did as well (${placebo.mean} vs ${own.mean}), so the part is not confirmed`;
    } else placeboNote = `the managed-account placebo did worse (${placebo.mean} vs ${own.mean})`;
  } else placeboNote = "decides nothing: the part did not pass on its own rule";
  return { label, ...own, verdict, ok: verdict === "PASSED", placebo, placeboNote };
}

const partA = part(`self-directed buys vs SPY, ${H} sessions`, selfEvents, managedEvents, RULE_A);
const partB = part(
  `self-directed buys with committee overlap vs SPY, ${H} sessions`,
  selfEvents.filter((e) => e.overlap === true),
  managedEvents.filter((e) => e.overlap === true),
  RULE_B,
);
const parts = [partA, partB];
const passed = parts.filter((p) => p.ok);
const verdict = unsupported > 5 ? "void" : passed.length === 2 ? "passed" : passed.length ? "passed in part" : "did not pass";
const pct = (x) => (x == null ? "–" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(2)}%`);
const headline =
  verdict === "void"
    ? `VOID: ${unsupported} of 50 checked "managed" rows did not say someone else chose the trade.`
    : verdict === "did not pass"
      ? `No edge: ${partA.events.toLocaleString("en-US")} House stock buys the members chose themselves (not managed accounts), bought at the first close after the disclosure, averaged ${pct(partA.mean)} against SPY over 60 sessions after costs (t ${partA.t ?? "–"}); with committee overlap (${partB.events.toLocaleString("en-US")} buys) ${pct(partB.mean)} (t ${partB.t ?? "–"}). Neither part passed.`
      : `${passed.length} of 2 parts passed: ${passed.map((p) => p.label).join("; ")}. Self-directed buys averaged ${pct(partA.mean)} against SPY over 60 sessions after costs (t ${partA.t ?? "–"}).`;

const results = {
  registerId: ID,
  status: "scored",
  verdict,
  headline,
  scoredAt: new Date().toISOString().slice(0, 10),
  registerHash: hash,
  horizon: H,
  cost: COST,
  counts: {
    buyRowsByWho: rowsByWho,
    selfDirectedEvents: selfMap.size,
    managedEvents: managedMap.size,
    selfPriced: selfEvents.length,
    managedPriced: managedEvents.length,
    survivorshipShare: r4(noSeriesSelf / Math.max(1, selfMap.size)),
    overlapEvents: selfEvents.filter((e) => e.overlap === true).length,
    unmatchedEvents: selfEvents.filter((e) => e.overlap == null).length,
    managedCheck: { drawn: drawn.length, unsupported },
  },
  parts,
  caveats: [
    "Who chose a trade is read from the filing's own words; a managed account whose filing does not say so is counted as the member's.",
    "Today's listings only: buys of stocks no longer listed are missing (survivorship).",
    "Committee seats come from one mid-Congress snapshot per Congress, not the exact seat on each trade date.",
    "Closes are split-adjusted, not dividend-adjusted; SPY likewise.",
  ],
};
writeFileSync(
  OUT,
  `// Generated by scripts/backtest-congress-self-directed.mjs for register entry ${ID}. Do not edit by hand.\n// ${headline}\nexport const congressSelfDirectedResults = ${JSON.stringify(results, null, 1)};\n`,
);
log(`wrote ${OUT}: ${verdict}`);
log(headline);
for (const p of parts) log(`${p.label}: ${p.verdict}; events ${p.events}, months ${p.months}, mean ${p.mean}, t ${p.t}, years ${p.positiveYears}/${p.fullYearsCounted}, later ${p.later}; placebo ${p.placebo.events} events mean ${p.placebo.mean} t ${p.placebo.t}: ${p.placeboNote}`);
