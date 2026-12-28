// The symbol master (every US listing, ADRs labelled), the wider scan's paging plan, quotes for any listing, and the
// search box finding a warrant, an ETF and an ADR. Pure parts with fixtures in the files' own layout, and the two
// collector steps against an in-memory Postgres (PGlite) with a fake fetch. No network.
//
//   node --experimental-strip-types --test src/lib/symbol-master.test.ts
import { previousSession } from "./nyse-calendar.ts";
import { closeAfter } from "./test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import {
  buildDirectory,
  emptyWideState,
  isAdrName,
  kindOf,
  measureOn,
  mergeWide,
  nextSlice,
  parseNasdaqListed,
  parseOtherListed,
  parseSparkQuotes,
  quoteSymbols,
  readInRounds,
  runsForPass,
  storedDirectory,
  symbolAnswer,
  WIDE_REQUEST_MS,
  WIDE_SLICE,
  wideScanCandidates,
  wideStateFor,
  yahooSymbol,
  type ListedRow,
} from "./symbol-master.ts";
import { HEAVY_STEPS, planStep } from "./collector-budget.ts";
import { queryDirectory, searchEverything } from "./listed-directory.ts";
import { migratedDb } from "./test-pglite.ts";
import { collectListings, collectWideScan, readDirectory, readWideScan } from "./symbol-master.server.ts";

const NASDAQ = [
  "Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares",
  "AAPL|Apple Inc. - Common Stock|Q|N|N|100|N|N",
  "QQQ|Invesco QQQ Trust, Series 1|G|N|N|100|Y|N",
  "ADAG|Adagene Inc. - ADS, each representing 1.25 ordinary shares|G|N|N|100|N|N",
  "ABVX|Abivax SA - American Depositary Shares|G|N|N|100|N|N",
  "ADSE|ADS-TEC ENERGY PLC - Ordinary Shares|S|N|N|100|N|N",
  "AACOW|Abony Acquisition Corp. I - Warrant|S|N|N|100|N|N",
  "ZAZZT|Tick Pilot Test Stock Class A Common Stock|G|Y|N|100|N|N",
  "File Creation Time: 1204202621:32|||||||",
].join("\n");
const OTHER = [
  "ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol",
  "BRK.B|Berkshire Hathaway Inc. New Common Stock|N|BRK.B|N|100|N|BRK.B",
  "ITUB|Itau Unibanco Banco Holding SA American Depositary Shares (Each repstg 1 Non-Voting Preferred Share)|N|ITUB|N|100|N|ITUB",
  "AVAL|Grupo Aval Acciones y Valores S.A. ADR (Each representing 20 preferred shares)|N|AVAL|N|100|N|AVAL",
  "ABR$D|Arbor Realty Trust 6.375% Series D Cumulative Redeemable Preferred Stock|N|ABRpD|N|100|N|ABR-D",
  "AAC.W|Ares Acquisition Corporation III Redeemable warrants, each whole warrant exercisable for one Class A ordinary share|N|AAC.WS|N|100|N|AAC+",
  "SPY|SPDR S&P 500 ETF Trust|P|SPY|Y|100|N|SPY",
  "File Creation Time: 1204202621:32|||||||",
].join("\n");

test("ADRs are their own kind, by name; a company called ADS-TEC is not one; preferred-share ADSs are ADRs", () => {
  const rows = [...parseNasdaqListed(NASDAQ), ...parseOtherListed(OTHER)];
  const kind = Object.fromEntries(rows.map((r) => [r[0], r[3]]));
  assert.equal(kind.ADAG, "a");
  assert.equal(kind.ABVX, "a");
  assert.equal(kind.ITUB, "a");
  assert.equal(kind.AVAL, "a");
  assert.equal(kind.ADSE, "s");
  assert.equal(kind.AAPL, "s");
  assert.equal(kind["ABR$D"], "p");
  assert.equal(kind.QQQ, "f");
  assert.equal(kind.AACOW, "w");
  assert.equal(kind["AAC.W"], "w");
  assert.equal(kind.ZAZZT, undefined, "test issues are dropped");
  const names = Object.fromEntries(rows.map((r) => [r[0], r[1]]));
  assert.equal(names.ABVX, "Abivax SA");
  assert.equal(names.AVAL, "Grupo Aval Acciones y Valores S.A.");
  assert.equal(names.ITUB, "Itau Unibanco Banco Holding SA");
  assert.equal(isAdrName("Ads Holdings Inc"), false, "the abbreviation counts only in capitals");
  assert.equal(kindOf("XYZ", "Something Corp ADR", false), "adr");
});

test("the directory: one row a symbol, counts by kind, and a stored copy is checked before use", () => {
  const dir = buildDirectory(NASDAQ, OTHER, "2026-12-06T12:00:00.000Z");
  assert.equal(dir.byKind.a, 4);
  assert.equal(dir.total, dir.rows.length);
  assert.equal(storedDirectory(dir), null, "a cut-off list (under 5,000 rows) is not used");
  const big = { ...dir, rows: Array.from({ length: 5200 }, (_, i): ListedRow => [`S${i}`, `Name ${i}`, "Q", "s", 0]) };
  assert.equal(storedDirectory(big)?.total, 5200);
  assert.equal(storedDirectory({ ...big, builtAt: "yesterday" }), null);
  assert.equal(storedDirectory(null), null);
});

test("a refusal, a redirect or a web page in place of the file pauses the host", () => {
  assert.equal(symbolAnswer(200, "text/plain", NASDAQ), "file");
  for (const s of [403, 418, 429, 451, 302]) assert.equal(symbolAnswer(s, "text/plain", ""), "refused", String(s));
  assert.equal(symbolAnswer(200, "text/html", "<html>Just a moment...</html>"), "refused");
  assert.equal(symbolAnswer(500, "text/plain", ""), "failed");
  assert.equal(symbolAnswer(200, "text/plain", "garbage"), "failed");
});

test("search finds a warrant, an ETF and an ADR by symbol and by name; the directory filters ADRs", () => {
  const rows = buildDirectory(NASDAQ, OTHER, "2026-12-06T12:00:00.000Z").rows;
  const find = (q: string) => searchEverything(q, [], [], rows, 15);
  assert.equal(find("AAC.W")[0]?.s, "AAC-WT", "the warrant by its exchange symbol, opened under Yahoo's form");
  assert.equal(find("AAC.W")[0]?.sec, "Warrant");
  assert.ok(find("ares acq").some((h) => h.s === "AAC-WT" && h.sec === "Warrant"), "the warrant by name");
  assert.equal(find("SPY")[0]?.sec, "Fund");
  assert.ok(find("spdr s&p").some((h) => h.s === "SPY"), "the ETF by name");
  assert.equal(find("ITUB")[0]?.s, "ITUB");
  assert.match(find("ITUB")[0]?.sec ?? "", /^ADR/);
  assert.ok(find("abivax").some((h) => h.s === "ABVX" && /^ADR/.test(h.sec)), "the ADR by name");
  const adrs = queryDirectory(rows, { kind: "adr" });
  assert.deepEqual(adrs.rows.map((r) => r.symbol).sort(), ["ABVX", "ADAG", "AVAL", "ITUB"]);
  assert.ok(adrs.rows.every((r) => r.wide), "ADRs outside the $1B+ list are in the wider scan");
});

// ------------------------------------------------------------------ the wider scan's plan

test("candidates: listed common stocks and ADRs outside the main scan, in Yahoo's form, once each", () => {
  const rows = buildDirectory(NASDAQ, OTHER, "2026-12-06T12:00:00.000Z").rows;
  assert.deepEqual(wideScanCandidates(rows, new Set(["AAPL"])), ["ABVX", "ADAG", "ADSE", "AVAL", "BRK-B", "ITUB"]);
  assert.equal(yahooSymbol("BRK.B"), "BRK-B");
  assert.equal(runsForPass(3137), 8);
  assert.equal(runsForPass(WIDE_SLICE), 1);
  assert.equal(runsForPass(0), 0);
});

test("the paging plan never starts a round that could pass the step's ceiling", async () => {
  // A heavy step's deadline is its ceiling; the first round only starts when a whole request still fits.
  const start = 1_000_000;
  const plan = planStep("scan wide", start, start + 10 * 60_000);
  assert.ok(plan.run);
  const until = plan.run ? plan.until : 0;
  assert.equal(until, start + HEAVY_STEPS["scan wide"].ceilingMs);
  assert.ok(HEAVY_STEPS["scan wide"].floorMs >= WIDE_REQUEST_MS, "the floor leaves room for at least one round");
  const symbols = Array.from({ length: WIDE_SLICE }, (_, i) => `S${i}`);
  // Each round takes the whole request timeout (the worst case): the clock moves by that much per round.
  let clock = start;
  let latestEnd = 0;
  const { asked } = await readInRounds(symbols, until, async (batch) => {
    const m = new Map<string, number>();
    for (const s of batch) m.set(s, 1);
    return m;
  }, () => {
    const t = clock;
    return t;
  });
  // Re-run with a clock that advances one full timeout per round to measure the end of the last round.
  clock = start;
  let rounds = 0;
  const slow = await readInRounds(symbols, until, async (batch) => {
    rounds += 1;
    if (rounds % 5 === 1) clock += WIDE_REQUEST_MS;
    latestEnd = Math.max(latestEnd, clock);
    return new Map(batch.map((s) => [s, 1]));
  }, () => clock);
  assert.equal(asked, WIDE_SLICE, "with time to spare, the whole slice is read");
  assert.ok(slow.asked < WIDE_SLICE && slow.asked > 0, `a slow host stops early (${slow.asked})`);
  assert.ok(latestEnd <= until, `no round ends after the ceiling (${latestEnd - until} ms over)`);
});

function closesFor(n: number, last: number, dayOfLast = "2026-12-04"): { closes: number[]; days: string[] } {
  const closes: number[] = [];
  // NYSE sessions, as in Yahoo's answer: the scan counts sessions, not bars (pipeline9).
  const days: string[] = [];
  for (let d = dayOfLast; days.length < n; d = previousSession(d)) days.unshift(d);
  for (let i = 0; i < n; i++) {
    // A gentle zig-zag, then the last close set by the caller.
    closes.push(i === n - 1 ? last : 10 + (i % 2 ? 0.05 : -0.05));
  }
  return { closes, days };
}

test("merge: counts measured and $1+ names, lists only flagged ones at $1+, moves the cursor, ends the pass", () => {
  const day = "2026-12-04";
  const s0 = emptyWideState(day, 4, "2026-12-04T22:00:00.000Z");
  const bars = new Map([
    ["UP", closesFor(80, 12)], // a big up day: flagged
    ["FLAT", closesFor(80, 10)],
    ["PENNY", { closes: closesFor(80, 12).closes.map((c) => c / 20), days: closesFor(80, 12).days }], // flagged but under $1
    // NOBAR has no bar for the session
  ]);
  const s1 = mergeWide(s0, ["UP", "FLAT", "PENNY", "NOBAR"], bars, "2026-12-04T22:10:00.000Z", 4);
  assert.equal(s1.measured, 3);
  assert.equal(s1.atOrAboveOne, 2);
  assert.equal(s1.noBar, 1);
  assert.deepEqual(s1.flagged.map((f) => f.symbol), ["UP"]);
  assert.ok(s1.flagged[0].flags.includes("surge"));
  assert.equal(s1.cursor, 4);
  assert.equal(s1.done, true);
  assert.deepEqual(nextSlice(s1, ["A", "B"]), []);
  assert.equal(measureOn([1, 2], ["2026-12-03", "2026-12-05"], "2026-12-04"), null, "no bar dated the session: not measured");
  // A stored state from an earlier session starts over.
  assert.equal(wideStateFor(s1, "2026-12-07", 10, "x").cursor, 0);
  assert.equal(wideStateFor(s1, day, 10, "x").cursor, 4);
});

// ------------------------------------------------------------------ quotes for any listing

test("quotes: symbols cleaned and capped, Yahoo's spark meta read with its own trade time, odd prints left out", () => {
  assert.deepEqual(quoteSymbols(["brk.b", "AAPL", "AAPL", "", "bad symbol!", 7]), ["BRK-B", "AAPL"]);
  assert.equal(quoteSymbols(Array.from({ length: 80 }, (_, i) => `S${i}`)).length, 50);
  const json = {
    spark: {
      result: [
        { symbol: "AAPL", response: [{ meta: { regularMarketPrice: 200, chartPreviousClose: 196, regularMarketTime: 1765000000 } }] },
        { symbol: "ODD", response: [{ meta: { regularMarketPrice: 500, chartPreviousClose: 5, regularMarketTime: 1765000000 } }] },
        { symbol: "NOTIME", response: [{ meta: { regularMarketPrice: 4, chartPreviousClose: 4 } }] },
        { symbol: "NOPRICE", response: [{ meta: {} }] },
      ],
    },
  };
  const q = parseSparkQuotes(json);
  assert.equal(q.get("AAPL")?.price, 200);
  assert.ok(Math.abs((q.get("AAPL")?.change ?? 0) - (200 / 196 - 1)) < 1e-12);
  assert.equal(q.get("AAPL")?.asOf, 1765000000 * 1000);
  assert.equal(q.has("ODD"), false, "a print 100 times the close fails the quote check");
  assert.equal(q.get("NOTIME")?.asOf, null, "no trade time is shown as none, never as the read time");
  assert.equal(q.has("NOPRICE"), false);
  assert.equal(parseSparkQuotes(null).size, 0);
});

// ------------------------------------------------------------------ the collector steps

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

/** nasdaqlisted.txt with `n` made-up common stocks, so the list is long enough to be stored. */
const bigNasdaq = (n: number) =>
  ["Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares", ...Array.from({ length: n }, (_, i) => `Z${String(i).padStart(4, "0")}|Zed ${i} Inc. - Common Stock|S|N|N|100|N|N`), "File Creation Time: 1204202621:32|||||||"].join("\n");

function fakeFetch(answer: (url: string) => { status: number; type: string; body: string }) {
  const calls: string[] = [];
  const f = (async (url: string | URL) => {
    calls.push(String(url));
    const a = answer(String(url));
    return new Response(a.body, { status: a.status, headers: { "content-type": a.type } });
  }) as typeof fetch;
  return { f, calls };
}

test("listings: stored once a day; a refusal pauses the shared Nasdaq Trader record and nothing else is asked", async () => {
  const sql = await memoryDb();
  const ok = fakeFetch((url) => ({ status: 200, type: "text/plain", body: url.includes("nasdaqlisted") ? bigNasdaq(5100) : OTHER }));
  const note = await collectListings(sql, new Date("2026-12-07T13:00:00Z"), ok.f);
  assert.match(note, /^listings stored 51\d\d \(/);
  assert.equal(ok.calls.length, 2);
  assert.match(await collectListings(sql, new Date("2026-12-07T15:00:00Z"), ok.f), /up to date/);
  assert.equal(ok.calls.length, 2, "not read again within the day");
  const dir = await readDirectory(sql);
  assert.equal(dir.source, "daily read");
  assert.ok(dir.rows.some((r) => r[0] === "ITUB" && r[3] === "a"));

  const sql2 = await memoryDb();
  const refused = fakeFetch(() => ({ status: 429, type: "text/plain", body: "" }));
  assert.match(await collectListings(sql2, new Date("2026-12-07T13:00:00Z"), refused.f), /answered 429.*paused/);
  assert.equal(refused.calls.length, 1, "the second file is not asked for");
  const [state] = await sql2<{ value: { paused?: { status: number } } }>`select value from kv where key = 'halts-state'`;
  assert.equal(state.value.paused?.status, 429);
  assert.match(await collectListings(sql2, new Date("2026-12-08T13:00:00Z"), refused.f), /paused since/);
  assert.equal(refused.calls.length, 1, "a paused host is never asked again by this step");
});

// buys8: a delisting is seen once, so a day whose changes cannot be stored must not replace the list they are read from.
test("listings: when the day's changes cannot be stored the kept list stays; a day with too many changes keeps the names that went", async () => {
  const sql = await migratedDb();
  const files = (n: number) => fakeFetch((url) => ({ status: 200, type: "text/plain", body: url.includes("nasdaqlisted") ? bigNasdaq(n) : OTHER })).f;
  // The kept list's age counts from the database's own clock, so the days here do too.
  const at = (n: number) => new Date(Date.now() + n * 86_400_000);
  await collectListings(sql, at(0), files(5100));
  const broken = Object.assign((s: TemplateStringsArray, ...v: unknown[]) => (s.join("").includes("insert into listing_events") ? Promise.reject(new Error("no space")) : sql(s, ...v)), sql) as typeof sql;
  assert.match(await collectListings(broken, at(2), files(5099)), /changes could not be stored \(no space\); the kept list stays/);
  assert.match(await collectListings(sql, at(2), files(5099)), /1 delisted/, "the next run still sees it");
  assert.equal((await sql`select 1 from listing_events where event = 'delisted'`).length, 1);
  assert.match(await collectListings(sql, at(4), files(6000)), /looks like a bad file/);
  assert.match(await collectListings(sql, at(6), files(5099)), /looks like a bad file/);
  const [gap] = await sql<{ n: number }>`select jsonb_array_length(body->'gone')::int as n from snapshots where dataset = 'listing-gap' and key = ${at(6).toISOString().slice(0, 10)}`;
  assert.equal(gap.n, 901);
});

test("wider scan: waits for the close and the main scan, reads one slice, stores one row, pauses on a refusal", async () => {
  const sql = await memoryDb();
  const ok = fakeFetch((url) => ({ status: 200, type: "text/plain", body: url.includes("nasdaqlisted") ? bigNasdaq(5100) : OTHER }));
  await collectListings(sql, new Date("2026-12-04T13:00:00Z"), ok.f);
  const base = { day: "2026-12-04", open: false, afterClose: true, mainDone: true, mainSymbols: new Set(["AAPL"]) };
  assert.match(await collectWideScan(sql, Infinity, { ...base, open: true }), /market is open/);
  assert.match(await collectWideScan(sql, Infinity, { ...base, afterClose: false }), /waits for the close/);
  assert.match(await collectWideScan(sql, Infinity, { ...base, mainDone: false }), /waits for the main scan/);

  const spark = (symbols: string[]) => ({
    spark: { result: symbols.map((s) => ({ symbol: s, response: [{ timestamp: closesFor(80, s === "Z0001" ? 12 : 10.05).days.map((d) => Date.parse(`${d}T21:00:00Z`) / 1000), indicators: { quote: [{ close: closesFor(80, s === "Z0001" ? 12 : 10.05).closes }] } }] })) },
  });
  const yahoo = fakeFetch((url) => {
    const symbols = decodeURIComponent(new URL(url).searchParams.get("symbols") ?? "").split(",");
    return { status: 200, type: "application/json", body: JSON.stringify(spark(symbols)) };
  });
  const note = await collectWideScan(sql, Infinity, { ...base, fetcher: yahoo.f, now: () => Date.parse("2026-12-04T22:00:00Z") });
  assert.match(note, new RegExp(`^scan wide ${WIDE_SLICE} of \\d+ for 2026-12-04`));
  assert.equal(yahoo.calls.length, WIDE_SLICE / 20);
  const wide = await readWideScan(sql);
  assert.equal(wide?.asked, WIDE_SLICE);
  assert.ok(wide?.flagged.some((f) => f.symbol === "Z0001"));

  const refused = fakeFetch(() => ({ status: 429, type: "text/plain", body: "" }));
  assert.match(await collectWideScan(sql, Infinity, { ...base, fetcher: refused.f, now: () => Date.parse("2026-12-04T22:30:00Z") }), /paused: .* 429/);
  const calls = refused.calls.length;
  assert.match(await collectWideScan(sql, Infinity, { ...base, fetcher: refused.f, now: () => Date.parse("2026-12-04T23:00:00Z") }), /paused today/);
  assert.equal(refused.calls.length, calls, "not asked again the same day");
  assert.equal((await readWideScan(sql))?.asked, WIDE_SLICE, "a refused run keeps the progress already made");
});

// dataaudit W1: a split-like bar is not a surge.
test("the wide scan raises no flag on a split-like bar", () => {
  const { days } = closesFor(80, 10);
  const flat = days.map((_, i) => 0.4 + (i % 2) * 0.01);
  const split = [...flat.slice(0, -1), 8.59];
  const m = measureOn(split, days, days[days.length - 1])!;
  assert.ok(m.ret1 > 4);
  assert.deepEqual(m.flags, [], "was flagged a surge at +1995%");
  const real = [...flat.slice(0, -1), 0.62];
  assert.ok(measureOn(real, days, days[days.length - 1])!.flags.includes("surge"), "a real +50% day is still flagged");
});
