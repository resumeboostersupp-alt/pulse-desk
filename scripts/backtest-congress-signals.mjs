// Four new tests of politicians' disclosed trades, each registered in research/register.json before this script
// existed: 2026-12-07-congress-clusters-history (a), -fast-filers-history (b), -sells-history (c) and
// -member-persistence-history (d). Writes src/lib/congress-signals-results.ts. Reads only caches (no host is
// contacted): the House reports kept by scripts/congress-history-fetch.mjs under <cache>/congress/ (and their parsed
// copies written by scripts/backtest-congress-trades.mjs), the cheap-stock study's daily bars and the exploder study's
// SPY series. The parser, matcher and calendar are the site's own, imported. The history entry
// (2026-12-07-congress-trades-history) is NOT re-run or re-tuned here.
//
//   PULSE_CACHE=/path/to/data/cache/ node --max-old-space-size=4096 --experimental-strip-types scripts/backtest-congress-signals.mjs
//
// Choices the entries left to the script, fixed here before any outcome was computed:
// - The member key of an unmatched filer is "last|first|stateDst" upper-cased, as written in the index.
// - A cluster's members are listed in the results for the last 12 months of data only, with no outcome attached.
// - Monthly means use calendar months of the entry day; a year's figure is the mean of its monthly means.
// - The register-hash files live in CONGRESS_STATE (default: <cache>/congress/state/), one per entry.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseBars, parseCloses } from "../src/lib/exploder-forward.ts";
import { nextSession } from "../src/lib/nyse-calendar.ts";
import { extractPdfText } from "../src/lib/pdf-text.ts";
import { parseHouseIndex, parsePtr, daysBetween } from "../src/lib/congress-trades.ts";
import { unzipEntry } from "../src/lib/zip-entry.ts";
import { legislatorsFrom, matchFiler, partyLetter, partyOn } from "../src/lib/congress-committees.ts";
import { CLUSTERS_ID, FAST_ID, SELLS_ID, PERSIST_ID, clusterEvents, nwT, monthly, meanOf, median, quantile, spearman } from "../src/lib/congress-signals.ts";

const YEARS = [2022, 2023, 2024, 2025, 2026];
const FULL_YEARS = [2022, 2023, 2024, 2025];
const HORIZONS = [20, 60, 120];
const COST = 0.002;
const CUTOFF = "2026-12-01";
const LATER_FROM = "2024-07-01";
const PARSER_VERSION = 1;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.PULSE_CACHE ?? at("../data/cache/");
const DIR = `${CACHE}congress/`;
const STATE = process.env.CONGRESS_STATE ?? `${DIR}state/`;
const OUT = at("../src/lib/congress-signals-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const norm = (s) => String(s).trim().toUpperCase().replace(/[./ ]/g, "-");

function guard(id) {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === id);
  if (!e) throw new Error(`the register entry ${id} is missing`);
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(STATE, { recursive: true });
  const f = `${STATE}register-hash-${id}.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${id} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id, hash }));
  return hash.slice(0, 16);
}

// ------------------------------------------------------------------ reports (the history script's reader)

function readReports() {
  mkdirSync(`${DIR}parsed`, { recursive: true });
  const reports = [];
  for (const year of YEARS) {
    const zipPath = `${DIR}index/${year}FD.zip`;
    if (!existsSync(zipPath)) throw new Error(`missing ${zipPath}: run scripts/congress-history-fetch.mjs first`);
    const txt = unzipEntry(new Uint8Array(readFileSync(zipPath)), `${year}FD.txt`);
    const filings = parseHouseIndex(new TextDecoder("utf-8").decode(txt)).filter((f) => f.filingType === "P");
    for (const f of filings) {
      const pdf = `${DIR}ptr/${year}/${f.docId}.pdf`;
      if (!existsSync(pdf)) continue;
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
      reports.push({ ...f, parsed });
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

/** Entry at the first close after `filingDate`; per horizon the raw return, SPY's and the exit day. */
function price(ticker, filingDate) {
  const s = stockSeries(ticker);
  if (!s) return { why: "no series" };
  const i0 = barOnOrAfter(s, nextSession(filingDate));
  if (i0 < 0) return { why: "no entry bar" };
  const entryDay = s.days[i0];
  const out = { entryDay, raw: {}, spy: {}, exit: {} };
  for (const h of HORIZONS) {
    const i1 = i0 + h;
    if (i1 >= s.days.length) continue;
    const a = spyIdx.get(entryDay);
    const b = spyIdx.get(s.days[i1]);
    if (a == null || b == null) continue;
    out.raw[h] = s.closes[i1] / s.closes[i0] - 1;
    out.spy[h] = spy.closes[b] / spy.closes[a] - 1;
    out.exit[h] = s.days[i1];
  }
  return out;
}

// ------------------------------------------------------------------ verdict rules (as registered)

/** (a), (b) main: >=100 events, >=24 months, NW t >= 2, more than half of full years with >=10 events positive (>=2 such years), later half > 0. */
function smallMain(evs, h, value, label) {
  const xs = evs.filter((e) => value(e, h) != null);
  const months = monthly(xs, (e) => value(e, h));
  const mean = meanOf(months.map((m) => m.mean));
  const t = nwT(months.map((m) => m.mean), Math.ceil(h / 21));
  const years = YEARS.map((y) => {
    const ms = months.filter((m) => m.month.startsWith(String(y)));
    return { year: y, events: ms.reduce((a, m) => a + m.n, 0), months: ms.length, mean: r4(meanOf(ms.map((m) => m.mean))) };
  });
  const full = years.filter((y) => FULL_YEARS.includes(y.year) && y.events >= 10);
  const pos = full.filter((y) => (y.mean ?? 0) > 0).length;
  const later = meanOf(months.filter((m) => m.month >= LATER_FROM.slice(0, 7)).map((m) => m.mean));
  let verdict;
  if (xs.length < 100 || months.length < 24) verdict = "TOO FEW TO TELL";
  else if (mean > 0 && t != null && t >= 2 && full.length >= 2 && pos > full.length / 2 && later != null && later > 0) verdict = "PASSED";
  else verdict = "NO EDGE";
  const raw = xs.map((e) => e.p.raw[h]);
  return { label: `${label}, ${h} sessions`, h, events: xs.length, months: months.length, mean: r4(mean), t: r2(t), meanRaw: r4(meanOf(raw)), medianRaw: r4(median(raw)), meanSpy: r4(meanOf(xs.map((e) => e.p.spy[h]))), median: r4(median(xs.map((e) => value(e, h)))), later: r4(later), positiveYears: pos, fullYearsCounted: full.length, years, verdict, ok: verdict === "PASSED" };
}

/** (c) as the history main rule: >=300 events, >=24 months, 3 of 4 full years with >=30 events positive, later half > 0. */
function bigMain(evs, h, value, label) {
  const xs = evs.filter((e) => value(e, h) != null);
  const months = monthly(xs, (e) => value(e, h));
  const mean = meanOf(months.map((m) => m.mean));
  const t = nwT(months.map((m) => m.mean), Math.ceil(h / 21));
  const years = YEARS.map((y) => {
    const ms = months.filter((m) => m.month.startsWith(String(y)));
    return { year: y, events: ms.reduce((a, m) => a + m.n, 0), months: ms.length, mean: r4(meanOf(ms.map((m) => m.mean))) };
  });
  const full = years.filter((y) => FULL_YEARS.includes(y.year) && y.events >= 30);
  const pos = full.filter((y) => (y.mean ?? 0) > 0).length;
  const later = meanOf(months.filter((m) => m.month >= LATER_FROM.slice(0, 7)).map((m) => m.mean));
  let verdict;
  if (xs.length < 300 || months.length < 24) verdict = "TOO FEW TO TELL";
  else if (mean > 0 && t != null && t >= 2 && pos >= 3 && later != null && later > 0) verdict = "PASSED";
  else verdict = "NO EDGE";
  const raw = xs.map((e) => e.p.raw[h]);
  return { label: `${label}, ${h} sessions`, h, events: xs.length, months: months.length, mean: r4(mean), t: r2(t), meanRaw: r4(meanOf(raw)), medianRaw: r4(median(raw)), meanSpy: r4(meanOf(xs.map((e) => e.p.spy[h]))), median: r4(median(xs.map((e) => value(e, h)))), later: r4(later), positiveYears: pos, fullYearsCounted: full.length, years, verdict, ok: verdict === "PASSED" };
}

/** (b) versus: monthly group mean minus other mean, >=24 months, t >= 2, group mean > 0, group >= 100 events. */
function versus(group, other, h, value, label) {
  const g = group.filter((e) => value(e, h) != null);
  const o = other.filter((e) => value(e, h) != null);
  const gm = monthly(g, (e) => value(e, h));
  const om = new Map(monthly(o, (e) => value(e, h)).map((m) => [m.month, m.mean]));
  const diffs = gm.filter((m) => om.has(m.month)).map((m) => m.mean - om.get(m.month));
  const mean = meanOf(diffs);
  const t = nwT(diffs, Math.ceil(h / 21));
  const groupMean = meanOf(gm.map((m) => m.mean));
  let verdict;
  if (g.length < 100 || diffs.length < 24) verdict = "TOO FEW TO TELL";
  else if (mean > 0 && t != null && t >= 2 && groupMean != null && groupMean > 0) verdict = "PASSED";
  else verdict = "NO EDGE";
  return { label: `${label}, ${h} sessions`, h, group: g.length, other: o.length, months: diffs.length, meanDiff: r4(mean), t: r2(t), groupMean: r4(groupMean), otherMean: r4(meanOf([...om.values()])), verdict, ok: verdict === "PASSED" };
}

const wholeVerdict = (parts) => (parts.every((p) => p.ok) ? "passed" : parts.some((p) => p.ok) ? "passed in part" : "did not pass");
const pctS = (x) => (x == null ? "–" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(2)}%`);

// ------------------------------------------------------------------ main

const hashes = { [CLUSTERS_ID]: guard(CLUSTERS_ID), [FAST_ID]: guard(FAST_ID), [SELLS_ID]: guard(SELLS_ID), [PERSIST_ID]: guard(PERSIST_ID) };
const reports = readReports();
const legs = [
  ...legislatorsFrom(JSON.parse(readFileSync(`${DIR}legislators/legislators-current.json`, "utf8"))),
  ...legislatorsFrom(JSON.parse(readFileSync(`${DIR}legislators/legislators-historical.json`, "utf8"))),
];

// Rows -> buy and sell events (one per report and ticker, the lot with the highest low end).
const buyMap = new Map();
const sellMap = new Map();
let sellRows = 0;
let fullSales = 0;
let partialSales = 0;
for (const r of reports) {
  if (r.parsed.status !== "text") continue;
  const leg = matchFiler({ last: r.last, first: r.first, stateDst: r.stateDst }, legs, r.filingDate);
  const member = leg ? leg.bioguide : `${r.last}|${r.first}|${r.stateDst}`.toUpperCase();
  for (const row of r.parsed.rows) {
    if (row.code !== "ST" || !row.ticker) continue;
    const isBuy = row.tx === "buy";
    const isSell = row.tx === "sell" || row.tx === "partial sale";
    if (!isBuy && !isSell) continue;
    if (isSell) {
      sellRows++;
      if (row.tx === "sell") fullSales++;
      else partialSales++;
    }
    const map = isBuy ? buyMap : sellMap;
    const key = `${r.docId}|${row.ticker}`;
    const cur = map.get(key);
    if (cur && (cur.amountLo ?? 0) >= (row.amountLo ?? 0)) continue;
    map.set(key, { docId: r.docId, filingDate: r.filingDate, ticker: row.ticker, txDate: row.txDate, amountLo: row.amountLo, amount: row.amount, tx: row.tx, member, leg, name: leg?.full ?? `${r.first} ${r.last}`, party: leg ? partyLetter(partyOn(leg, row.txDate ?? r.filingDate)) : "–", stateDst: r.stateDst });
  }
}
log(`buy events ${buyMap.size}; sell rows ${sellRows}, sell events ${sellMap.size}`);

function priced(map) {
  const out = [];
  let noSeries = 0;
  let noEntry = 0;
  for (const e of map.values()) {
    const p = price(e.ticker, e.filingDate);
    if (p.why === "no series") noSeries++;
    else if (p.why) noEntry++;
    else out.push({ ...e, entryDay: p.entryDay, p });
  }
  return { out, noSeries, noEntry };
}
const buys = priced(buyMap);
const sells = priced(sellMap);
const exBuy = (e, h) => (e.p.raw[h] == null ? null : e.p.raw[h] - COST - e.p.spy[h]);
const shortfall = (e, h) => (e.p.raw[h] == null ? null : e.p.spy[h] - e.p.raw[h] - COST);
log(`buys priced ${buys.out.length}; sells priced ${sells.out.length}`);

// (a) clusters. Formed from every buy event (priced or not: a member's disclosure is a fact whatever the cache holds).
const clusters = clusterEvents([...buyMap.values()].map((e) => ({ ticker: e.ticker, member: e.member, filingDate: e.filingDate, txDate: e.txDate, name: e.name, party: e.party })));
const clusterEvs = [];
let clusterNoPrice = 0;
for (const c of clusters) {
  const p = price(c.ticker, c.day);
  if (p.why) {
    clusterNoPrice++;
    continue;
  }
  clusterEvs.push({ ...c, entryDay: p.entryDay, p });
}
const clusterParts = HORIZONS.map((h) => smallMain(clusterEvs, h, exBuy, "3+ members buying within 30 days vs SPY"));
const lastDay = spy.days[spy.days.length - 1];
const yearAgo = new Date(Date.parse(`${lastDay}T00:00:00Z`) - 365 * 86_400_000).toISOString().slice(0, 10);
const clustersResults = {
  registerId: CLUSTERS_ID,
  status: "scored",
  verdict: wholeVerdict(clusterParts),
  headline: "",
  scoredAt: new Date().toISOString().slice(0, 10),
  registerHash: hashes[CLUSTERS_ID],
  counts: { buyEvents: buyMap.size, clusters: clusters.length, priced: clusterEvs.length, noPrice: clusterNoPrice, membersMean: r2(meanOf(clusters.map((c) => c.members.length))), membersMax: Math.max(0, ...clusters.map((c) => c.members.length)) },
  parts: clusterParts,
  recent: clusters.filter((c) => c.day >= yearAgo).map((c) => ({ ticker: c.ticker, day: c.day, members: c.members.map((m) => `${m.name} (${m.party})`) })),
};
const m60c = clusterParts.find((p) => p.h === 60);
clustersResults.headline =
  clustersResults.verdict === "did not pass"
    ? `${clusterEvs.length} times 3 or more House members bought the same stock within 30 days (2022-2026); bought after the disclosure that completed the group, they averaged ${pctS(m60c.mean)} against SPY over 60 sessions after costs (t ${m60c.t ?? "–"}): ${m60c.verdict === "TOO FEW TO TELL" ? "too few to tell" : "no edge"}.`
    : `${clusterParts.filter((p) => p.ok).map((p) => p.label).join("; ")} passed. Over 60 sessions: ${pctS(m60c.mean)} against SPY (t ${m60c.t ?? "–"}, ${clusterEvs.length} clusters).`;

// (b) fast filers.
const lagOf = (e) => daysBetween(e.txDate, e.filingDate);
const fast = buys.out.filter((e) => e.txDate && lagOf(e) != null && lagOf(e) >= 0 && lagOf(e) <= 10);
const slow = buys.out.filter((e) => e.txDate && lagOf(e) != null && lagOf(e) > 10);
const lags = buys.out.map(lagOf).filter((x) => x != null && x >= 0);
const fastParts = [...HORIZONS.map((h) => smallMain(fast, h, exBuy, "buys disclosed within 10 days vs SPY")), ...HORIZONS.map((h) => versus(fast, slow, h, exBuy, "within 10 days vs later"))];
const m60f = fastParts[1];
const fastResults = {
  registerId: FAST_ID,
  status: "scored",
  verdict: wholeVerdict(fastParts),
  headline: "",
  scoredAt: new Date().toISOString().slice(0, 10),
  registerHash: hashes[FAST_ID],
  counts: { fast: fast.length, slow: slow.length, neither: buys.out.length - fast.length - slow.length, lagMedian: median(lags), lagQ1: quantile(lags, 0.25), lagQ3: quantile(lags, 0.75) },
  parts: fastParts,
};
fastResults.headline =
  fastResults.verdict === "did not pass"
    ? `${fast.length.toLocaleString("en-US")} House stock buys were disclosed within 10 days of the trade; bought after the disclosure they averaged ${pctS(m60f.mean)} against SPY over 60 sessions after costs (t ${m60f.t ?? "–"}): no part passed.`
    : `${fastParts.filter((p) => p.ok).map((p) => p.label).join("; ")} passed. Over 60 sessions: ${pctS(m60f.mean)} against SPY (t ${m60f.t ?? "–"}, ${fast.length} buys).`;

// (c) sells.
const sellParts = HORIZONS.map((h) => bigMain(sells.out, h, shortfall, "disclosed sells: SPY minus the stock"));
const m60s = sellParts[1];
const sellsResults = {
  registerId: SELLS_ID,
  status: "scored",
  verdict: wholeVerdict(sellParts),
  headline: "",
  scoredAt: new Date().toISOString().slice(0, 10),
  registerHash: hashes[SELLS_ID],
  counts: { sellRows, fullSales, partialSales, events: sellMap.size, priced: sells.out.length, noCachedSeries: sells.noSeries, noEntryBar: sells.noEntry },
  parts: sellParts,
};
sellsResults.headline =
  sellsResults.verdict === "did not pass"
    ? `${sells.out.length.toLocaleString("en-US")} disclosed House stock sales (2022-2026): someone who sold at the first close after the disclosure and held SPY instead came out ${pctS(m60s.mean)} on average over 60 sessions after costs (t ${m60s.t ?? "–"}); no horizon passed, so a disclosed sale is not a warning.`
    : `${sellParts.filter((p) => p.ok).map((p) => p.label).join("; ")} passed. Over 60 sessions the sold stocks trailed SPY by ${pctS(m60s.mean)} after costs (t ${m60s.t ?? "–"}).`;

// (d) member persistence (60 sessions, matched members only).
const H = 60;
const matched = buys.out.filter((e) => e.leg && exBuy(e, H) != null);
const rankEvs = matched.filter((e) => e.entryDay >= "2022-01-01" && e.entryDay <= "2024-03-31" && e.p.exit[H] <= "2024-06-30");
const testEvs = matched.filter((e) => e.entryDay >= LATER_FROM);
const byMember = (evs) => {
  const m = new Map();
  for (const e of evs) m.set(e.member, [...(m.get(e.member) ?? []), exBuy(e, H)]);
  return m;
};
const rankBy = byMember(rankEvs);
const testBy = byMember(testEvs);
const qualified = [...rankBy].filter(([b, xs]) => xs.length >= 5 && (testBy.get(b)?.length ?? 0) >= 1).map(([b, xs]) => ({ b, mean: meanOf(xs) }));
qualified.sort((a, c) => (c.mean - a.mean) || (a.b < c.b ? -1 : 1));
const top = new Set(qualified.slice(0, Math.ceil(qualified.length / 3)).map((q) => q.b));
const others = new Set(qualified.slice(Math.ceil(qualified.length / 3)).map((q) => q.b));
const tw = testEvs.filter((e) => top.has(e.member));
const to = testEvs.filter((e) => others.has(e.member));
const twm = monthly(tw, (e) => exBuy(e, H));
const tom = new Map(monthly(to, (e) => exBuy(e, H)).map((m) => [m.month, m.mean]));
const pdiffs = twm.filter((m) => tom.has(m.month)).map((m) => m.mean - tom.get(m.month));
const pMean = meanOf(pdiffs);
const pT = nwT(pdiffs, 3);
const winnersMean = meanOf(twm.map((m) => m.mean));
let pVerdict;
if (pdiffs.length < 12 || tw.length < 100 || qualified.length < 30) pVerdict = "TOO FEW TO TELL";
else if (pMean > 0 && pT != null && pT >= 2 && winnersMean != null && winnersMean > 0) pVerdict = "PASSED";
else pVerdict = "NO EDGE";
const both = [...rankBy].filter(([b, xs]) => xs.length >= 5 && (testBy.get(b)?.length ?? 0) >= 5).map(([b, xs]) => [meanOf(xs), meanOf(testBy.get(b))]);
const rho = both.length >= 3 ? spearman(both.map((x) => x[0]), both.map((x) => x[1])) : null;
let pPerm = null;
if (rho != null) {
  let s = 20261207;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const ys = both.map((x) => x[1]);
  let ge = 0;
  const N = 10_000;
  for (let k = 0; k < N; k++) {
    const sh = ys.slice();
    for (let i = sh.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [sh[i], sh[j]] = [sh[j], sh[i]];
    }
    if (spearman(both.map((x) => x[0]), sh) >= rho) ge++;
  }
  pPerm = (ge + 1) / (N + 1);
}
let rVerdict;
if (both.length < 30 || rho == null) rVerdict = "TOO FEW TO TELL";
else if (rho > 0 && pPerm < 0.05) rVerdict = "PASSED";
else rVerdict = "NO EDGE";
const persistParts = [
  { label: "past-winner members vs the rest, later period, 60 sessions", qualified: qualified.length, winners: top.size, winnerEvents: tw.length, otherEvents: to.length, months: pdiffs.length, meanDiff: r4(pMean), t: r2(pT), winnersMean: r4(winnersMean), othersMean: r4(meanOf([...tom.values()])), verdict: pVerdict, ok: pVerdict === "PASSED" },
  { label: "members' earlier and later records, rank correlation", members: both.length, rho: r4(rho), p: r4(pPerm), verdict: rVerdict, ok: rVerdict === "PASSED" },
];
// Descriptive: every matched member's whole 2022-2026 record at 60 sessions (judged by nothing).
const record = {};
for (const e of matched) {
  const k = e.member;
  (record[k] ??= { name: e.name, party: e.party, xs: [], beat: 0 }).xs.push(exBuy(e, H));
}
const members = Object.fromEntries(
  Object.entries(record)
    .map(([b, r]) => [b, { name: r.name, party: r.party, n: r.xs.length, mean: r4(meanOf(r.xs)), median: r4(median(r.xs)), q1: r4(quantile(r.xs, 0.25)), q3: r4(quantile(r.xs, 0.75)), beat: r4(r.xs.filter((x) => x > 0).length / r.xs.length) }])
    .sort(([a], [b]) => (a < b ? -1 : 1)),
);
const persistResults = {
  registerId: PERSIST_ID,
  status: "scored",
  verdict: wholeVerdict(persistParts),
  headline: "",
  scoredAt: new Date().toISOString().slice(0, 10),
  registerHash: hashes[PERSIST_ID],
  counts: { matchedEvents: matched.length, rankingEvents: rankEvs.length, testEvents: testEvs.length, qualified: qualified.length },
  parts: persistParts,
};
persistResults.headline = persistParts.every((p) => p.verdict === "TOO FEW TO TELL")
  ? `Too few to tell: only ${qualified.length} members had 5 or more priced buys in 2022 to early 2024 and a buy from mid-2024 (the test needs 30), and ${both.length} had 5 or more in both periods. In what there is, past winners did ${pctS(pMean)} against the other members later (t ${r2(pT) ?? "–"}); rank correlation ${r2(rho) ?? "–"} (p ${r2(pPerm) ?? "–"}).`
  : persistResults.verdict === "did not pass"
    ? `Members whose disclosed buys beat SPY in 2022 to early 2024 did not keep it up: from mid-2024 their buys did ${pctS(pMean)} against the other members' over 60 sessions (t ${r2(pT) ?? "–"}); earlier and later records had a rank correlation of ${r2(rho) ?? "–"} (p ${r2(pPerm) ?? "–"}). No part passed.`
    : `${persistParts.filter((p) => p.ok).map((p) => p.label).join("; ")} passed.`;

const congressMemberRecord = { registerId: PERSIST_ID, horizon: H, cost: COST, from: "2022-01-01", to: CUTOFF, note: "Each matched member's disclosed House stock buys 2022-2026, bought at the first close after the disclosure, held 60 sessions, less a 0.2% cost, minus SPY. A record, not a test: judged by nothing. Fewer than 30 buys = too few to tell.", members };

const all = { clustersResults, fastResults, sellsResults, persistResults };
writeFileSync(
  OUT,
  `// Generated by scripts/backtest-congress-signals.mjs for register entries ${CLUSTERS_ID}, ${FAST_ID}, ${SELLS_ID} and ${PERSIST_ID}. Do not edit by hand.\n` +
    `// ${clustersResults.headline}\n// ${fastResults.headline}\n// ${sellsResults.headline}\n// ${persistResults.headline}\n` +
    `export const congressClustersResults = ${JSON.stringify(clustersResults, null, 1)};\n` +
    `export const congressFastFilersResults = ${JSON.stringify(fastResults, null, 1)};\n` +
    `export const congressSellsResults = ${JSON.stringify(sellsResults, null, 1)};\n` +
    `export const congressPersistenceResults = ${JSON.stringify(persistResults, null, 1)};\n` +
    `export const congressMemberRecord: { registerId: string; horizon: number; cost: number; from: string; to: string; note: string; members: Record<string, { name: string; party: string; n: number; mean: number | null; median: number | null; q1: number | null; q3: number | null; beat: number | null }> } = ${JSON.stringify(congressMemberRecord)};\n`,
);
for (const r of Object.values(all)) log(`${r.registerId}: ${r.verdict} — ${r.headline}`);
