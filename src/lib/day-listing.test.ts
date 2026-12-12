// The day's listing built without api.nasdaq.com: the spark parser on a recorded answer, the merge into the shape the
// Nasdaq row had, the wait-and-coverage rule, the Alpaca (IEX) cross-check, the kept earnings days, and the server
// side against an in-memory Postgres with fake hosts. No network.
//
//   node --experimental-strip-types --test src/lib/day-listing.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DAY_QUOTES_KEY,
  MIN_LIST_COVER,
  alpacaSymbol,
  buildDayListing,
  earningsFromKept,
  iexCheck,
  iexCheckText,
  keepEarnings,
  listingSymbol,
  parseDailySnapshots,
  readiness,
  sparkDayQuotes,
  storedQuotes,
  type DayQuotes,
  type ListingName,
} from "./day-listing.ts";
import { IEX_CHECK_KEY, ALPACA_PAUSE_KEY, checkAgainstIex, collectQuotes, dayListing, noteDayQuotes } from "./day-listing.server.ts";
import { eligible, parseListing, type UniverseMarket } from "./explosive-board.ts";
import { gatedHost } from "./ingest/refused-hosts.ts";
import { migratedDb } from "./test-pglite.ts";

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./day-listing-fixtures/${name}`, import.meta.url), "utf8"));
/** Recorded 2026-12-08 after the close: query1.finance.yahoo.com/v7/finance/spark?symbols=A,AAP,AA,AACG&range=5d&interval=1d (header trimmed to the fields read). */
const SPARK = fixture("spark-2026-12-08.json");
/** Alpaca's documented snapshots shape; not a recorded answer (the builders' machine holds no key). */
const SNAPS = fixture("alpaca-snapshots-shape.json");
const DAY = "2026-12-08";

test("the spark parser: close, the close before it and the header's all-exchange volume, only for the session asked", () => {
  const q = sparkDayQuotes(SPARK, DAY);
  assert.deepEqual([...q.keys()].sort(), ["A", "AA", "AACG", "AAP"]);
  assert.deepEqual(q.get("A"), [184.04, 184.95, 1460319]);
  assert.deepEqual(q.get("AAP"), [40.75, 43.81, 1614659]);
  // The day before: the bar is found, but the header describes 2026-12-08, so its volume is NOT taken for 2026-12-07.
  assert.deepEqual(sparkDayQuotes(SPARK, "2026-12-07").get("A"), [184.95, 184.37, null]);
  // A session the answer has no bar for (a holiday, or the stock did not trade): no row, never the nearest day's.
  assert.equal(sparkDayQuotes(SPARK, "2026-12-06").size, 0);
  assert.equal(sparkDayQuotes(SPARK, "2026-12-09").size, 0);
  assert.equal(sparkDayQuotes(null, DAY).size, 0);
  assert.equal(sparkDayQuotes({ spark: { result: [{ symbol: "X", response: [{ timestamp: [1], indicators: { quote: [{ close: [null] }] } }] }] } }, DAY).size, 0);
});

test("a first-day listing has no close before it: the change is unknown, not zero", () => {
  const one = { spark: { result: [{ symbol: "NEWCO", response: [{ meta: { regularMarketTime: Date.parse("2026-12-08T21:00:02Z") / 1000, regularMarketVolume: 5_000_000 }, timestamp: [Date.parse("2026-12-08T14:30:00Z") / 1000], indicators: { quote: [{ close: [12.5] }] } }] }] } };
  assert.deepEqual(sparkDayQuotes(one, DAY).get("NEWCO"), [12.5, null, 5_000_000]);
  const names = new Map<string, ListingName>([["NEWCO", { name: "NewCo Inc. Common Stock", kind: "s", etf: false }]]);
  const row = buildDayListing({ day: DAY, rows: { NEWCO: [12.5, null, 5_000_000] } }, names, new Map()).get("NEWCO")!;
  assert.equal(row.chg, null);
  assert.equal(row.cap, null, "outside the site's lists: no stored market value, shown as unknown");
  assert.equal(row.name, "NewCo Inc. Common Stock");
  assert.equal(eligible(row), true);
});

test("the listing has the Nasdaq row's shape, takes sector and market value from the site's lists, and leaves funds out", () => {
  const quotes: DayQuotes = { day: DAY, rows: Object.fromEntries(sparkDayQuotes(SPARK, DAY)) };
  quotes.rows["BRK-B"] = [502.5, 500, 4_100_000];
  quotes.rows.SPY = [600, 598, 60_000_000];
  quotes.rows.XYZW = [9, 8.9, 1000];
  quotes.rows.ARCC = [21, 20.9, 3_000_000];
  const names = new Map<string, ListingName>([
    ["A", { name: "Agilent Technologies, Inc. Common Stock", kind: "s", etf: false }],
    ["AA", { name: "Alcoa Corporation Common Stock", kind: "s", etf: false }],
    ["AAP", { name: "Advance Auto Parts Inc.", kind: "s", etf: false }],
    ["AACG", { name: "ATA Creativity Global American Depositary Shares", kind: "a", etf: false }],
    ["BRK-B", { name: "Berkshire Hathaway Inc.", kind: "s", etf: false }],
    ["SPY", { name: "SPDR S&P 500", kind: "f", etf: true }],
    ["XYZW", { name: "Xyz Warrants", kind: "w", etf: false }],
    ["ARCC", { name: "Ares Capital Corporation", kind: "f", etf: false }],
  ]);
  const markets = new Map<string, UniverseMarket>([
    ["A", { s: "A", n: "Agilent Technologies Inc.", sec: "Industrials", ind: "Biotechnology: Laboratory Analytical Instruments", cap: 52000 }],
    ["ARCC", { s: "ARCC", n: "Ares Capital Corporation", sec: "Finance", ind: "Finance/Investors Services", cap: 15000 }],
  ]);
  const rows = buildDayListing(quotes, names, markets);
  assert.deepEqual([...rows.keys()].sort(), ["A", "AA", "AACG", "AAP", "ARCC", "BRK-B"], "funds, warrants and unknown symbols are out; a list stock the master calls a fund stays (never shrink the lists)");
  const a = rows.get("A")!;
  assert.deepEqual(Object.keys(a).sort(), ["cap", "chg", "ind", "name", "price", "s", "sec", "vol"], "the same fields the Nasdaq row gave");
  assert.equal(a.price, 184.04);
  assert.ok(Math.abs(a.chg! - (184.04 / 184.95 - 1)) < 1e-12);
  assert.equal(a.vol, 1460319);
  assert.equal(a.cap, 52000e6, "the lists keep $ millions; the row carries dollars as Nasdaq's did");
  assert.equal(a.sec, "Industrials");
  assert.equal(a.name, "Agilent Technologies Inc.");
  assert.equal(rows.get("AA")!.sec, "", "a listed stock outside the lists has no stored sector");
  assert.equal(eligible(rows.get("AACG")), false, "under $1");
  // The old parser's row for the same stock has the same keys (the board's other code cannot tell them apart).
  const old = parseListing({ data: { rows: [{ symbol: "A", name: "Agilent", lastsale: "$184.04", pctchange: "-0.49%", volume: "1460319", marketCap: "52000000000", sector: "Industrials", industry: "x" }] } }, 1)!.get("A")!;
  assert.deepEqual(Object.keys(old).sort(), Object.keys(a).sort());
});

test("readiness: waits for the scans, then needs 90% of the site's lists with a close and a volume", () => {
  const base = { want: 3950, wideDone: false, widePaused: null, pastDeadline: false };
  let r = readiness({ ...base, have: 2488 });
  assert.equal(r.ready, false);
  assert.match(r.note!, /waits for the nightly scans \(2,488 of 3,950/);
  r = readiness({ ...base, have: 3900, wideDone: true });
  assert.deepEqual([r.ready, r.ok, r.whole, r.note], [true, true, true, null]);
  // The list stocks are in before the rest of the master: built now, topped up later.
  r = readiness({ ...base, have: 3900 });
  assert.deepEqual([r.ready, r.ok, r.whole], [true, true, false]);
  assert.equal(readiness({ ...base, have: 3800 }).ready, false, "96% of the lists: keep waiting for the scan");
  r = readiness({ ...base, have: Math.ceil(3950 * MIN_LIST_COVER) - 1, wideDone: true });
  assert.deepEqual([r.ready, r.ok], [true, false]);
  assert.match(r.note!, /not whole: the scans finished/);
  r = readiness({ ...base, have: 2488, widePaused: "query1.finance.yahoo.com answered 429" });
  assert.deepEqual([r.ready, r.ok], [true, false]);
  assert.match(r.note!, /wider scan is paused \(query1.finance.yahoo.com answered 429\)/);
  r = readiness({ ...base, have: 3700, pastDeadline: true });
  assert.deepEqual([r.ready, r.ok], [true, true]);
  assert.match(r.note!, /before the wider scan finished \(94%/);
  assert.equal(readiness({ ...base, want: 0, have: 0, wideDone: true }).ok, false);
});

test("Alpaca's snapshots: the IEX daily bar's own day is kept, class shares are respelled, no daily bar means no row", () => {
  const iex = parseDailySnapshots(SNAPS);
  assert.deepEqual([...iex.keys()].sort(), ["A", "AA", "AACG", "AAP", "BRK-B"]);
  assert.deepEqual(iex.get("A"), { day: DAY, close: 184.01, prevClose: 184.9, vol: 36508 });
  assert.equal(iex.get("AACG")!.day, "2026-12-04", "no IEX trade on the session: the bar is an older day's");
  assert.equal(parseDailySnapshots([]).size, 0);
  assert.equal(alpacaSymbol("BRK-B"), "BRK.B");
  assert.equal(alpacaSymbol("AAPL"), "AAPL");
  assert.equal(alpacaSymbol("ABC-WS"), null);
  assert.equal(listingSymbol("brk.b"), "BRK-B");
});

test("the IEX scale test: a description of how thin IEX volume is; a stale IEX bar is not compared", () => {
  const quotes: DayQuotes = { day: DAY, rows: { ...Object.fromEntries(sparkDayQuotes(SPARK, DAY)), "BRK-B": [502.5, 500, 4_100_000] } };
  const names = new Map<string, ListingName>(["A", "AA", "AAP", "AACG", "BRK-B"].map((s) => [s, { name: s, kind: "s", etf: false }]));
  const listing = buildDayListing(quotes, names, new Map());
  const c = iexCheck(listing, parseDailySnapshots(SNAPS), DAY, "2026-12-08T22:00:00Z", 5);
  assert.equal(c.answered, 4, "AACG's IEX bar is an older day's and is left out");
  assert.equal(c.price.n, 4);
  assert.equal(c.price.within1, 1);
  assert.equal(c.volShare.n, 4);
  // 36,508 / 1,460,319 = 2.5%; 80,733 / 1,614,659 = 5.0%; 63,733 / 3,186,651 = 2.0%; 90,000 / 4,100,000 = 2.2%.
  assert.ok(Math.abs(c.volShare.median! - (0.022 + 0.025) / 2) < 0.0005, String(c.volShare.median));
  assert.ok(c.volShare.p95! > 0.045 && c.volShare.p5! < 0.0205);
  assert.deepEqual(c.eligible, { listing: 4, onIexAlone: 4 });
  assert.match(iexCheckText(c), /IEX volume is 2\.\d% of all-exchange volume at the median .* not used for any volume rule/);
  assert.match(iexCheckText(iexCheck(listing, new Map(), DAY, "x", 0, 1e6, "Alpaca's keys are not set on this server")), /Alpaca's keys are not set/);
  assert.match(iexCheckText(null), /not run yet/);
  // The $1 million line on IEX volume alone would shrink the universe: a $3M-a-day stock trades about $75k on IEX.
  const thin = new Map(listing);
  thin.set("THIN", { s: "THIN", price: 3, chg: 0, vol: 1_000_000, cap: null, sec: "", ind: "", name: "" });
  const iex = parseDailySnapshots(SNAPS);
  iex.set("THIN", { day: DAY, close: 3, prevClose: 3, vol: 25_000 });
  assert.deepEqual(iexCheck(thin, iex, DAY, "x", 6).eligible, { listing: 5, onIexAlone: 4 });
});

test("earnings days are kept after the calendar store moves on, and a day never read is named", () => {
  const store = { source: "Alpha Vantage earnings calendar", days: { "2026-12-08": { ok: true, rows: [["BRK.B", "a", null, null]] }, "2026-12-09": { ok: true, rows: [["AAA", "-", null, 1.2]] }, "2026-12-10": { ok: false, rows: [] } } };
  let kept = keepEarnings(null, store, "2026-12-08", "t1");
  assert.deepEqual(kept.days, { "2026-12-08": ["BRK-B"], "2026-12-09": ["AAA"] }, "a day that did not parse is not kept as an empty day");
  // The next day the store only holds today onward: 12-08 stays as it was last seen.
  kept = keepEarnings(kept, { source: "Alpha Vantage earnings calendar", days: { "2026-12-09": { ok: true, rows: [["AAA", "-", null, 1.2], ["CCC", "b", null, null]] } } }, "2026-12-09", "t2");
  assert.deepEqual(kept.days["2026-12-08"], ["BRK-B"]);
  assert.deepEqual(kept.days["2026-12-09"], ["AAA", "CCC"]);
  const got = earningsFromKept(kept, ["2026-12-08", "2026-12-09", "2026-12-10"], "2026-12-09");
  assert.deepEqual(got.dates, { "BRK-B": "2026-12-08", AAA: "2026-12-09", CCC: "2026-12-09" });
  assert.deepEqual(got.missing, ["2026-12-10"]);
  assert.equal(keepEarnings(kept, null, "2026-12-25", "t3").days["2026-12-08"], undefined, "old days are dropped");
});

const MARKETS: UniverseMarket[] = ["A", "AA", "AAP", "AACG", "ARCC"].map((s) => ({ s, n: `${s} Co`, sec: "Technology", ind: "x", cap: 900 }));
const DIRECTORY = [["A", "A Co Common Stock", "N", "s", 0], ["AA", "AA Co", "N", "s", 0], ["AAP", "AAP Co", "N", "s", 0], ["AACG", "AACG ADS", "Q", "a", 0], ["ARCC", "Ares Capital", "Q", "f", 0], ["ZED", "Zed Inc. Common Stock", "Q", "s", 0]] as const;

test("the store: one session only, merged across the scans, a kept volume never erased", async () => {
  const sql = await migratedDb();
  const first = new Map<string, [number, number | null, number | null]>();
  collectQuotes(first, SPARK, DAY);
  assert.equal(await noteDayQuotes(sql, DAY, first, "t1"), 4);
  await noteDayQuotes(sql, DAY, new Map([["ZED", [7, 6.5, 900_000]], ["A", [184.04, 184.95, null]]]), "t2");
  let [row] = await sql<{ value: DayQuotes }>`select value from kv where key = ${DAY_QUOTES_KEY}`;
  assert.equal(Object.keys(row.value.rows).length, 5);
  assert.deepEqual(row.value.rows.A, [184.04, 184.95, 1460319], "a later read without a volume does not erase the one kept");
  assert.deepEqual(row.value.rows.ZED, [7, 6.5, 900_000]);
  assert.equal(storedQuotes(row.value, "2026-12-09"), null);
  await noteDayQuotes(sql, "2026-12-09", new Map([["A", [185, 184.04, 1_000_000]]]), "t3");
  [row] = await sql<{ value: DayQuotes }>`select value from kv where key = ${DAY_QUOTES_KEY}`;
  assert.deepEqual(row.value, { day: "2026-12-09", at: "t3", rows: { A: [185, 184.04, 1_000_000] } }, "a new session replaces the old one whole");
  collectQuotes(first, "not json", DAY);
});

test("dayListing: built from the store with no listing request; the gap read asks only for list symbols no scan reads", async () => {
  const sql = await migratedDb();
  const q = new Map<string, [number, number | null, number | null]>();
  collectQuotes(q, SPARK, DAY);
  await noteDayQuotes(sql, DAY, q);
  const urls: string[] = [];
  const fetcher = async (url: string) => {
    urls.push(url);
    const syms = new URL(url).searchParams.get("symbols")!.split(",");
    return new Response(JSON.stringify({ spark: { result: syms.map((s) => ({ symbol: s, response: [{ meta: { regularMarketTime: Date.parse("2026-12-08T21:00:01Z") / 1000, regularMarketVolume: 3_000_000 }, timestamp: [Date.parse("2026-12-07T14:30:00Z") / 1000, Date.parse("2026-12-08T14:30:00Z") / 1000], indicators: { quote: [{ close: [20.9, 21] }] } }] })) } }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const deps = { fetch: fetcher, pauseMs: 0, markets: MARKETS, directory: DIRECTORY, mainScan: new Set(["A"]), minRows: 2 };
  // Only the nightly scan's part is kept so far (2 of 5 list stocks): wait, ask nobody.
  await sql`update kv set value = ${JSON.stringify({ day: DAY, rows: { A: q.get("A"), AA: q.get("AA") } })}::jsonb where key = ${DAY_QUOTES_KEY}`;
  let got = await dayListing(sql, DAY, new Date("2026-12-08T21:40:00Z"), deps);
  assert.deepEqual([got.ok, got.ready, got.whole], [false, false, false]);
  assert.match(got.note!, /waits for the nightly scans \(2 of 5/);
  assert.equal(urls.length, 0);
  // The wider scan has read the list stocks (it reads them first) but not the rest of the master: the gap read
  // runs, the lists are whole, and the listing is built without waiting for the rest.
  await noteDayQuotes(sql, DAY, q);
  got = await dayListing(sql, DAY, new Date("2026-12-08T22:40:00Z"), deps);
  assert.equal(got.ok, true, got.note ?? "");
  assert.equal(got.whole, false);
  assert.match(got.note!, /stocks outside the lists are added when the wider scan finishes/);
  assert.equal(urls.length, 1, "one gap request");
  assert.equal(new URL(urls[0]).host, "query1.finance.yahoo.com");
  assert.equal(new URL(urls[0]).searchParams.get("symbols"), "ARCC", "ARCC is on a list but the master calls it a fund, so no scan reads it");
  assert.equal(got.rows!.get("ARCC")!.vol, 3_000_000);
  assert.deepEqual(got.counts, { quotes: 5, rows: 5, listHave: 5, listWant: 5, withVolume: 5, gapRead: 1 });
  assert.match(got.source, /listing master \(6 US listings, Nasdaq Trader\) \+ the nightly Yahoo scans/);
  assert.ok(urls.every((u) => !gatedHost(new URL(u).host)), "no gated host is asked");
  // The wider scan finishes with one more stock outside the lists: the listing is whole, and the gap is not asked twice.
  await noteDayQuotes(sql, DAY, new Map([["ZED", [7, 6.5, 900_000]]]));
  await sql`insert into kv (key, value) values ('screen-wide', ${JSON.stringify({ day: DAY, done: true })}::jsonb)`;
  got = await dayListing(sql, DAY, new Date("2026-12-08T23:40:00Z"), deps);
  assert.deepEqual([got.ok, got.whole, got.note, got.rows!.size], [true, true, null, 6]);
  assert.equal(urls.length, 1);
  // With a Yahoo refusal on record the gap read is skipped: 4 of 5 list stocks is 80%, under the 90% a finished
  // listing needs, so it is not used.
  const sql2 = await migratedDb();
  await noteDayQuotes(sql2, DAY, q);
  await sql2`insert into kv (key, value) values ('screen-wide', ${JSON.stringify({ day: DAY, done: true })}::jsonb)`;
  urls.length = 0;
  got = await dayListing(sql2, DAY, new Date("2026-12-08T23:40:00Z"), { ...deps, yahooStop: "refused" });
  assert.equal(urls.length, 0);
  assert.deepEqual([got.ok, got.ready, got.whole], [false, true, true]);
  assert.match(got.note!, /not whole/);
});

test("the Alpaca cross-check: once a session, never without keys, a refusal pauses it and is not retried", async () => {
  const sql = await migratedDb();
  const quotes: DayQuotes = { day: DAY, rows: Object.fromEntries(sparkDayQuotes(SPARK, DAY)) };
  const names = new Map<string, ListingName>(["A", "AA", "AAP", "AACG"].map((s) => [s, { name: s, kind: "s", etf: false }]));
  const listing = buildDayListing(quotes, names, new Map());
  const now = new Date("2026-12-08T23:40:00Z");
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const ok = (async (url: string, init: { headers: Record<string, string> }) => {
    calls.push({ url, headers: init.headers });
    return new Response(JSON.stringify(SNAPS), { status: 200 });
  }) as unknown as typeof fetch;
  // No keys: nothing is asked, and the session's check says why.
  let c = await checkAgainstIex(sql, listing, DAY, now, { fetch: ok, keys: null });
  assert.equal(calls.length, 0);
  assert.match(c!.note!, /keys are not set/);
  await sql`delete from kv where key = ${IEX_CHECK_KEY}`;
  c = await checkAgainstIex(sql, listing, DAY, now, { fetch: ok, keys: { id: "test-id", secret: "test-secret" } });
  assert.equal(calls.length, 1, "four symbols: one request");
  const u = new URL(calls[0].url);
  assert.equal(u.host, "data.alpaca.markets");
  assert.equal(u.searchParams.get("feed"), "iex");
  assert.equal(u.searchParams.get("symbols"), "A,AAP,AA,AACG");
  assert.equal(calls[0].headers["APCA-API-KEY-ID"], "test-id");
  assert.equal(c!.answered, 3);
  assert.equal(c!.asked, 4);
  // The same session again: the stored check, no request.
  await checkAgainstIex(sql, listing, DAY, now, { fetch: ok, keys: { id: "test-id", secret: "test-secret" } });
  assert.equal(calls.length, 1);
  // A refusal: paused for both Alpaca pause records, stored for the session.
  const sql2 = await migratedDb();
  let asked = 0;
  const refuse = (async () => {
    asked++;
    return new Response("", { status: 429 });
  }) as unknown as typeof fetch;
  c = await checkAgainstIex(sql2, listing, DAY, now, { fetch: refuse, keys: { id: "i", secret: "s" } });
  assert.equal(asked, 1);
  assert.match(c!.note!, /Alpaca answered 429; paused until 00:40 UTC/);
  const pauses = await sql2<{ key: string }>`select key from kv where key in (${ALPACA_PAUSE_KEY}, 'options-alpaca-pause') order by key`;
  assert.equal(pauses.length, 2);
  await sql2`delete from kv where key = ${IEX_CHECK_KEY}`;
  c = await checkAgainstIex(sql2, listing, "2026-12-09", new Date("2026-12-09T00:10:00Z"), { fetch: refuse, keys: { id: "i", secret: "s" } });
  assert.equal(asked, 1, "paused: not asked again");
  assert.match(c!.note!, /paused until 00:40 UTC after a 429/);
});

test("the wider scan keeps what its spark answers held: the listing costs no extra request", async () => {
  const { collectWideScan } = await import("./symbol-master.server.ts");
  const sql = await migratedDb();
  let requests = 0;
  const fetcher = (async (url: string) => {
    requests++;
    const syms = new URL(url).searchParams.get("symbols")!.split(",");
    return new Response(JSON.stringify({ spark: { result: syms.map((s) => ({ symbol: s, response: [{ meta: { regularMarketTime: Date.parse("2026-12-08T21:00:01Z") / 1000, regularMarketVolume: 123_456 }, timestamp: [Date.parse("2026-12-07T14:30:00Z") / 1000, Date.parse("2026-12-08T14:30:00Z") / 1000], indicators: { quote: [{ close: [10, 11] }] } }] })) } }), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  const note = await collectWideScan(sql, Infinity, { day: DAY, open: false, afterClose: true, mainDone: true, mainSymbols: new Set(), fetcher, now: () => Date.parse("2026-12-08T22:00:00Z") });
  assert.match(note, /scan wide 400 of/);
  assert.equal(requests, 20, "the scan's own 20 requests and no more");
  const [row] = await sql<{ value: DayQuotes }>`select value from kv where key = ${DAY_QUOTES_KEY}`;
  assert.equal(row.value.day, DAY);
  assert.equal(Object.keys(row.value.rows).length, 400);
  assert.deepEqual(Object.values(row.value.rows)[0], [11, 10, 123_456]);
});

// dataaudit W1 (2026-12-12): HPAI's 1-for-20 reverse split read "+1995.2%" on Stocks under $10 and in "Flagged in the wide scan".
import { dayChange, splitLikeMove } from "./day-listing.ts";
test("a split-like close (five times the close before it, or a fifth) gives no day change", () => {
  assert.equal(splitLikeMove(19.952), true);
  assert.equal(splitLikeMove(-0.95), true);
  assert.equal(splitLikeMove(3.2), false, "a real +320% day is kept");
  assert.equal(splitLikeMove(-0.6), false);
  assert.equal(splitLikeMove(null), false);
  assert.equal(dayChange(8.59, 0.41), null);
  assert.ok(Math.abs((dayChange(10.1, 10) as number) - 0.01) < 1e-9);
  const names = new Map<string, ListingName>([["HPAI", { name: "Helport AI Ordinary Shares", kind: "s", etf: false }]]);
  const row = buildDayListing({ day: DAY, rows: { HPAI: [8.59, 0.41, 900_000] } }, names, new Map()).get("HPAI")!;
  assert.equal(row.chg, null, "was +1995.2%");
});
