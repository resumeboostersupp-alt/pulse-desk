// Feeds round 4 (2026-12-08): the refused-host gate, SEC company figures, Alpha Vantage's earnings calendar, the listing
// flags and daily diff, the further exchanges' coins, the price check, splits on stored closes, macro vintages, the
// always-live monitor's words and the tick-to-screen delay. Fixtures in feeds4-fixtures/ are trimmed copies of the
// answers read on 2026-12-08 (venue tickers and candles, CoinPaprika, the two Nasdaq Trader symbol files); the Alpha
// Vantage calendar and the FRED vintages are written from their documentation (both need the owner's key).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { REFUSED_HOSTS, gatedHost, refusedHost } from "./ingest/refused-hosts.ts";
import { GATE_HEADER, NetMeter, meteredFetch } from "./net-meter.ts";
import { judgeSources, readPauses } from "./source-watch.ts";
import { CONNECTIONS } from "./connections.ts";
import { DIVIDEND_SHARE_EVERY, figuresFromFundamentals, newestQuarter, pickFigures, secFigsOrder, storedFromKept, withDividendShare } from "./sec-figures.ts";
import { collectSecFigures } from "./sec-figures.server.ts";
import { computeFacts } from "./cheap-growth.ts";
import type { Fundamentals, FundPeriod } from "./outside/sec-facts.ts";
import { parseEarningsCalendar } from "./outside/alpha-vantage.ts";
import { CALENDAR_SOURCE_AV, applyCalendarHit, calendarFromAlphaVantage, calendarHits, calendarThrough } from "./catalysts.server.ts";
import { emptyRecord } from "./catalysts.ts";
import { diffListings, diffNote, listingFlags } from "./listing-history.ts";
import { buildDirectory, storedDirectory, type ListedRow } from "./symbol-master.ts";
import { MIN_VENUE_USD, VENUE_ORDER, canonicalCoin, leveragedTicker, listVenueCoins, parsePaprika, parseVenueCandles, parseVenueTickers, pegged, venueCandlesUrl, type CoinVenue, type VenueTick } from "./venue-coins.ts";
import { makeVenueReader } from "./venue-coins.server.ts";
import { VENUE_COINS } from "./venue-coins-data.ts";
import { BOARD_COIN_IDS, MORE_COIN_ITEMS, VENUE_PAIRS, isKrakenCoin, isPolledCoin } from "./market-lists.ts";
import { bandFor, checkRows, consolidate, type SourcePrint } from "./price-consensus.ts";
import { coinbasePrint, krakenPrint, readPriceCheck, yahooPrint } from "./price-consensus.server.ts";
import { adjustCloses, confirmSplit, ratioText, splitSuspects } from "./price-adjustments.ts";
import { alfredToObservations } from "./store/pit.ts";
import { VINTAGE_SERIES, parseVintages, vintageSpecs, vintageUrl } from "./store/alfred.server.ts";
import { judgeFeed } from "./feed-cadence.ts";
import { addTick, cleanReport, delayText, emptyHist, quantile, summarise } from "./stream-delay.ts";

const fx = (name: string) => readFileSync(new URL(`./feeds4-fixtures/${name}`, import.meta.url), "utf8");
const json = (name: string) => JSON.parse(fx(name));

// ------------------------------------------------------------------ the refused-host gate

test("api.nasdaq.com is refused everywhere and gated; nasdaqtrader.com is neither", () => {
  assert.equal(refusedHost("api.nasdaq.com")?.scope, "everywhere");
  assert.ok(gatedHost("api.nasdaq.com"));
  assert.equal(gatedHost("www.nasdaqtrader.com"), null);
  assert.equal(refusedHost("www.nasdaqtrader.com"), null);
  assert.equal(gatedHost("www.nasdaq.com"), null, "only the API host refused; the RSS host is a different host");
  // Hosts with live readers and an open owner decision are listed but not gated. The Iowa mesonet is gated since the
  // weather switch (2026-12-14, owner D7).
  assert.ok(gatedHost("mesonet.agron.iastate.edu"));
  for (const h of ["cdn.cboe.com", "marketdata.theocc.com", "data.sec.gov", "api.elections.kalshi.com"]) assert.equal(gatedHost(h), null, h);
  for (const h of ["en.wikipedia.org", "api.binance.com", "data-api.binance.vision", "api.bybit.com", "www.bls.gov"]) assert.ok(gatedHost(h), h);
  assert.ok(REFUSED_HOSTS.filter((r) => r.gate).every((r) => r.scope === "everywhere"));
});

test("the metered fetch never sends a request to a gated host", async () => {
  const calls: string[] = [];
  const inner = (async (u: RequestInfo | URL) => { calls.push(String(u)); return new Response("{}", { status: 200 }); }) as typeof fetch;
  const meter = new NetMeter();
  const f = meteredFetch(inner, meter);
  const res = await f("https://api.nasdaq.com/api/analyst/AAPL/earnings-date");
  assert.equal(res.status, 403);
  assert.equal(res.headers.get(GATE_HEADER), "refused-host");
  assert.deepEqual(calls, []);
  assert.equal(meter.gated.get("api.nasdaq.com"), 1);
  assert.equal(meter.pending.size, 0, "a stopped request is not counted as a request");
  assert.equal((await f("https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt")).status, 200);
  assert.equal(calls.length, 1);
});

test("a hold on a gated host is never lifted for one more try and is not an alarm", () => {
  const now = Date.parse("2026-12-20T00:00:00Z");
  const hostOf = (id: string) => CONNECTIONS.find((c) => c.id === id)?.host;
  const rows = [
    { key: "catalysts-refusal", value: { host: "api.nasdaq.com", status: 403, at: "2026-12-08T19:00:00Z" }, at: "2026-12-08T19:00:00Z" },
    { key: "short-interest-pause", value: { at: "2026-12-08T19:00:00Z" }, at: "2026-12-08T19:00:00Z" },
  ];
  const pauses = readPauses(rows, now, hostOf);
  const nasdaq = pauses.find((p) => p.key === "catalysts-refusal")!;
  assert.equal(nasdaq.gated, true);
  assert.equal(nasdaq.retry, false, "11 days on, a gated hold is not lifted");
  assert.equal(pauses.find((p) => p.key === "short-interest-pause")!.retry, true, "an ungated manual hold still gets its weekly try");
  const verdict = judgeSources({}, pauses.filter((p) => !p.retry), now, [], [], {});
  assert.ok(verdict.watch.some((w) => w.id === "catalysts-refusal" && /held: api\.nasdaq\.com refused since 12-08/.test(w.text) /* dataaudit8 H1: was "paused by us"; audit18: held, not "retired by rule" */));
  assert.ok(!verdict.alarms.some((a) => a.id === "catalysts-refusal"));
  assert.ok(CONNECTIONS.filter((c) => c.host === "api.nasdaq.com").every((c) => c.noProbe), "no probe of the refused host");
});

// ------------------------------------------------------------------ SEC company figures

const period = (end: string, revenue: number | null, extra: Partial<FundPeriod> = {}): FundPeriod => ({ end, form: "10-Q", revenue, grossProfit: null, operatingIncome: null, netIncome: null, epsDiluted: null, operatingCashFlow: null, capex: null, freeCashFlow: null, cash: null, totalDebt: null, netDebt: null, totalAssets: null, equity: null, sharesOutstanding: null, dilutedShares: null, grossMargin: null, operatingMargin: null, netMargin: null, derived: [], ...extra });
const fund = (quarters: FundPeriod[]): Fundamentals => ({ entity: "Test Co", quarters, years: [], ttm: { end: null, basis: null, revenue: null, netIncome: null, eps: null, operatingCashFlow: null, freeCashFlow: null }, shares: null, latest: null, filed: "2026-11-05", tags: {} });

test("SEC quarters become stored figures the growth facts read the same way", () => {
  const f = fund([period("2025-09-30", 100e6), period("2025-12-31", 110e6), period("2026-03-31", 120e6), period("2026-06-30", 130e6, { cash: 50e6, operatingCashFlow: -5e6, totalDebt: 10e6 }), period("2026-09-30", 150e6, { cash: 44e6, operatingCashFlow: -6e6 })]);
  const figs = figuresFromFundamentals(f)!;
  assert.equal(figs.quarters.length, 5);
  assert.deepEqual(figs.quarters[4], { end: "2026-09-30", revenue: { lo: 150e6, hi: 150e6 }, exact: true });
  assert.deepEqual(figs.balance, { end: "2026-09-30", cash: 44e6, shortTerm: null, ocf: -6e6 });
  assert.equal(figs.flows!.length, 5);
  const facts = computeFacts(figs, "2026-12-08")!;
  assert.ok(Math.abs(facts.yoy! - 0.5) < 1e-9, "150 against 100 a year before");
  assert.equal(newestQuarter(figs), "2026-09-30");
  assert.equal(figuresFromFundamentals(fund([])), null);
  assert.equal(figuresFromFundamentals(fund([period("2026-09-30", -5)]))?.quarters[0].revenue ?? null, null, "a negative revenue is not a figure");
  assert.equal(storedFromKept({ at: 1_796_000_000_000, ok: true, cik: null, data: null })?.status, "none");
  assert.equal(storedFromKept({ at: 1_796_000_000_000, ok: true, cik: "0000000001", data: f })?.status, "ok");
});

test("a page shows the read holding the newest quarter; a tie keeps the stored Nasdaq read", () => {
  type Stored = { readAt: string; figures: ReturnType<typeof figuresFromFundamentals> };
  const older: Stored = { readAt: "2026-12-01T00:00:00Z", figures: figuresFromFundamentals(fund([period("2026-06-30", 10)]))! };
  const newer: Stored = { readAt: "2026-12-08T00:00:00Z", figures: figuresFromFundamentals(fund([period("2026-06-30", 10), period("2026-09-30", 12)]))! };
  assert.equal(pickFigures({ stored: older, from: "under-10" }, newer)!.from, "sec-filings");
  assert.equal(pickFigures({ stored: newer, from: "any-price" }, older)!.from, "any-price");
  assert.equal(pickFigures({ stored: older, from: "under-10" }, { ...older })!.from, "under-10");
  assert.equal(pickFigures(null, newer)!.from, "sec-filings");
  assert.equal(pickFigures({ stored: { readAt: "x", figures: null }, from: "under-10" }, newer)!.from, "sec-filings");
  assert.equal(pickFigures({ stored: older, from: "under-10" }, { readAt: "y", figures: null })!.from, "under-10");
});

test("jobs1: a company that reported a quarter its SEC copy lacks is re-read daily, right after the asks and cards", () => {
  const now = Date.parse("2026-12-20T00:00:00Z");
  const day = 86_400_000;
  const readAt = new Map([["ADBE", { at: now - 2 * day, ok: true }], ["COST", { at: now - 0.5 * day, ok: true }], ["LISTED", { at: now - 30 * day, ok: true }]]);
  const chase = new Set(["ADBE", "COST"]);
  assert.deepEqual(secFigsOrder(["LISTED"], ["ADBE", "COST"], readAt, now, null, null, null, chase), ["ADBE", "LISTED"], "ADBE read 2 days ago is due and first; COST read 12 hours ago waits a day");
  assert.deepEqual(secFigsOrder(["LISTED"], ["ADBE", "COST"], readAt, now), ["LISTED"], "without the chase both wait for the weekly re-read");
});

test("the SEC refresh reads listed stocks first, then never read, then oldest; nothing without a contact", async () => {
  const now = Date.parse("2026-12-08T00:00:00Z");
  const day = 86_400_000;
  const readAt = new Map([["OLD", { at: now - 30 * day, ok: true }], ["FRESH", { at: now - day, ok: true }], ["FAILED", { at: now - 2 * day, ok: false }], ["OLDER", { at: now - 40 * day, ok: true }]]);
  assert.deepEqual(secFigsOrder(["LISTED", "FRESH"], ["NEW", "OLD", "OLDER", "FAILED", "LISTED"], readAt, now), ["LISTED", "NEW", "OLDER", "OLD", "FAILED"]);
  const sql = (async () => []) as never;
  assert.match(await collectSecFigures(sql, { now, deps: { contact: false } }), /no SEC contact/);
  const asked: string[] = [];
  const note = await collectSecFigures(sql, { now, deps: { contact: true, onLists: ["AAA"], universe: ["BBB", "CCC"], pauseMs: 0, read: async (s) => { asked.push(s); return { paused: s === "CCC", status: "ok" }; } } });
  assert.deepEqual(asked, ["AAA", "BBB", "CCC"]);
  assert.match(note, /stopped: the SEC turned a request down after 2 read/);
});

test("tabs3 leftover: dividend payers get at least one slot in every five of an SEC pass, after the asks", async () => {
  assert.equal(DIVIDEND_SHARE_EVERY, 5);
  const order = ["ASK", "U1", "U2", "U3", "U4", "U5", "U6", "U7", "U8", "U9", "D1", "D2"];
  // D3 is not due (not in the order) and is never added; the payers keep the order given (D2 had no SEC figures).
  const out = withDividendShare(order, ["D2", "D3", "D1"], 1);
  assert.deepEqual(out, ["ASK", "U1", "U2", "U3", "U4", "D2", "U5", "U6", "U7", "U8", "D1", "U9"]);
  assert.deepEqual([...out].sort(), [...order].sort());
  // A payer already early fills its own slot; no payers due: the order unchanged.
  assert.deepEqual(withDividendShare(["D1", "U1", "U2", "U3", "U4", "U5", "D2"], ["D1", "D2"]), ["D1", "U1", "U2", "U3", "U4", "U5", "D2"]);
  assert.deepEqual(withDividendShare(["U1", "U2"], ["X"]), ["U1", "U2"]);
  // The pass reads payers from the stored table (funds left out), in the share's order.
  const now = Date.parse("2026-12-08T00:00:00Z");
  const asked: string[] = [];
  const sql = (async () => []) as never;
  const note = await collectSecFigures(sql, { now, deps: { contact: true, onLists: [], cheap: [], asked: [], wide: null, universe: ["U1", "U2", "U3", "U4", "U5", "U6"], payers: ["ZDIV"], pauseMs: 0, read: async (s) => { asked.push(s); return { paused: false, status: "ok" }; } } });
  assert.deepEqual(asked, ["U1", "U2", "U3", "U4", "ZDIV", "U5", "U6"]);
  assert.match(note, /1 dividend payer read/);
});

// ------------------------------------------------------------------ Alpha Vantage's earnings calendar

const AV_CSV = ["symbol,name,reportDate,fiscalDateEnding,estimate,currency,timeOfTheDay", "AAPL,Apple Inc,2026-12-10,2026-09-30,1.62,USD,post-market", "BRK-B,Berkshire Hathaway Inc,2026-12-11,2026-09-30,,USD,", "SHOP,\"Shopify, Inc.\",2026-12-10,2026-09-30,0.31,USD,pre-market", "RY,Royal Bank of Canada,2026-12-10,2026-10-31,3.4,CAD,pre-market", "AAPL,Apple Inc,2027-01-28,2026-12-31,2.4,USD,post-market", "BAD,Bad Row,not-a-day,2026-09-30,1,USD,"].join("\n");

test("Alpha Vantage's calendar fills the day-keyed store and dates a stock, labelled as its source", () => {
  const rows = parseEarningsCalendar(AV_CSV);
  assert.deepEqual(rows.map((r) => r.symbol), ["AAPL", "RY", "SHOP", "BRK-B"]);
  assert.deepEqual(rows.find((r) => r.symbol === "SHOP"), { symbol: "SHOP", reportDate: "2026-12-10", fiscalDateEnding: "2026-09-30", estimate: 0.31, currency: "USD", timing: "b" });
  assert.equal(rows.find((r) => r.symbol === "BRK-B")!.estimate, null);
  assert.deepEqual(parseEarningsCalendar("symbol,name,reportDate,fiscalDateEnding,estimate,currency\nIBM,IBM,2026-12-09,2026-09-30,2.1,USD")[0].timing, "-");
  assert.deepEqual(parseEarningsCalendar("{\"Information\":\"rate limit\"}"), []);
  const now = Date.parse("2026-12-08T22:00:00Z");
  const store = calendarFromAlphaVantage(rows, "2026-12-08", new Date(now).toISOString());
  assert.equal(store.source, CALENDAR_SOURCE_AV);
  assert.deepEqual(store.days["2026-12-10"].rows, [["AAPL", "a", "Sep 2026", 1.62], ["SHOP", "b", "Sep 2026", 0.31]], "the Canadian-dollar reporter is left out");
  assert.deepEqual(store.days["2026-12-11"].rows, [["BRK.B", "-", "Sep 2026", null]]);
  assert.equal(store.days["2026-12-12"], undefined, "a Saturday is not a store day");
  assert.ok(calendarThrough(store, "2026-12-08", now)! >= "2027-01-07", "every weekday in the window has a parsed read");
  const hit = calendarHits(store, "2026-12-08").get("AAPL")!;
  const rec = applyCalendarHit(emptyRecord("AAPL"), hit, now, "2026-12-08", CALENDAR_SOURCE_AV)!;
  assert.deepEqual(rec.earnings, { date: "2026-12-10", timing: "after the close", fiscalQuarter: "Sep 2026", consensus: 1.62, confirmed: false, sources: [CALENDAR_SOURCE_AV] });
  assert.equal(applyCalendarHit(rec, hit, now + 1000, "2026-12-08", CALENDAR_SOURCE_AV), null, "an unchanged fresh date writes nothing");
});

// ------------------------------------------------------------------ listings: flags and the daily diff

test("the symbol files give flags without another request, and the stored list keeps them", () => {
  const a = fx("nasdaqlisted.txt");
  const b = fx("otherlisted.txt");
  const fl = listingFlags(a, b);
  assert.equal(fl.testIssues, 4);
  assert.equal(fl.flags.AACG, "D");
  assert.ok(fl.deficient >= 1 && fl.whenIssued >= 1);
  assert.ok(Object.values(fl.flags).every((f) => /^[wDEQ]+$/.test(f)));
  const dir = buildDirectory(a, b, "2026-12-08T23:00:00Z");
  assert.ok(dir.rows.every((r) => !fl.flags[r[0]] || typeof fl.flags[r[0]] === "string"));
  const many: ListedRow[] = Array.from({ length: 6000 }, (_, i) => [`S${i}`, `Name ${i}`, "Q", "s", 0]);
  const kept = storedDirectory({ builtAt: "2026-12-08T23:00:00Z", rows: many, flags: { S1: "w" }, testIssues: 38 })!;
  assert.deepEqual(kept.flags, { S1: "w" });
  assert.equal(kept.testIssues, 38);
  assert.equal(storedDirectory({ builtAt: "2026-12-08T23:00:00Z", rows: many })!.flags, undefined, "an older stored list still reads");
});

test("the daily diff names listings, delistings and ticker changes, and refuses a bad file", () => {
  const base: ListedRow[] = Array.from({ length: 400 }, (_, i) => [`S${String(i).padStart(3, "0")}`, `Company ${i}`, "Q", "s", 0]);
  const next = base.filter((r) => r[0] !== "S001" && r[0] !== "S002").map((r) => (r[0] === "S003" ? ([r[0], "Renamed Corp", r[2], r[3], r[4]] as ListedRow) : r[0] === "S004" ? ([r[0], r[1], "N", r[3], r[4]] as ListedRow) : r));
  next.push(["NEWT", "Company 1", "Q", "s", 0], ["IPO", "Fresh Listing Inc", "N", "s", 0]);
  const d = diffListings(base, next);
  assert.equal(d.tooMany, false);
  const by = (e: string) => d.events.filter((x) => x.event === e).map((x) => x.symbol);
  assert.deepEqual(by("ticker-change"), ["NEWT", "S001"]);
  assert.equal(d.events.find((x) => x.symbol === "NEWT")!.detail.from, "S001");
  assert.deepEqual(by("listed"), ["IPO"]);
  assert.deepEqual(by("delisted"), ["S002"]);
  assert.deepEqual(by("renamed"), ["S003"]);
  assert.deepEqual(by("moved"), ["S004"]);
  assert.match(diffNote(d), /1 listed, 1 delisted, 1 ticker changes, 1 renamed, 1 moved exchange/);
  const cut = diffListings(base, base.slice(0, 300));
  assert.equal(cut.tooMany, true);
  assert.deepEqual(cut.events, []);
  assert.equal(diffListings([], base).events.length, 0, "a first read is not 400 listings");
});

// ------------------------------------------------------------------ coins from further exchanges

test("each venue's recorded all-pairs answer parses to dollar and USDT ticks", () => {
  const all = json("venue-tickers.json") as Record<CoinVenue, unknown>;
  const by = (v: CoinVenue) => new Map(parseVenueTickers(v, all[v]).map((t) => [t.base, t]));
  for (const v of VENUE_ORDER) assert.ok(by(v).get("BTC")!.last > 1000, `${v} BTC`);
  assert.equal(by("bitstamp").get("BTC")!.pair, "btcusd");
  assert.equal(by("bitstamp").get("BTC")!.quote, "USD");
  assert.equal(by("okx").get("OKB")!.pair, "OKB-USDT");
  assert.equal(by("okx").get("BTC")!.quote, "USDT");
  assert.equal(by("gate").get("BTC")!.quote, "USD", "Gate lists BTC against both; the dollar pair is kept before the USDT one");
  assert.equal(by("kucoin").get("ASTER")!.quote, "USDT");
  for (const v of VENUE_ORDER) for (const t of by(v).values()) {
    assert.ok(t.last > 0 && (t.traded == null || t.traded > 0), `${v} ${t.base}`);
    if (t.open != null) assert.ok(Math.abs(t.last / t.open - 1) < 0.9, `${v} ${t.base} change is a day's move`);
  }
  for (const v of VENUE_ORDER) assert.deepEqual(parseVenueTickers(v, { error: "nope" }), []);
});

test("each venue's recorded daily candles parse oldest first with high >= close >= low", () => {
  const all = json("venue-candles.json") as Record<CoinVenue, unknown>;
  for (const v of VENUE_ORDER) {
    const bars = parseVenueCandles(v, all[v]);
    assert.equal(bars.length, 4, v);
    for (let i = 1; i < bars.length; i++) assert.equal(bars[i].t - bars[i - 1].t, 86_400_000, `${v} one bar a UTC day`);
    for (const b of bars) assert.ok(b.h >= b.c && b.c >= b.l && b.l > 0 && (b.o == null || (b.o <= b.h && b.o >= b.l)), `${v} bar`);
    assert.deepEqual(parseVenueCandles(v, null), []);
    assert.ok(venueCandlesUrl(v, "X").startsWith("https://"));
  }
});

test("listing rules: volume bar, pegs, leveraged tokens, one coin one venue, a ticker must match by price", () => {
  const paprika = parsePaprika(json("coinpaprika-tickers.json"));
  const bySymbol = new Map<string, typeof paprika>();
  for (const c of paprika) bySymbol.set(c.symbol, [...(bySymbol.get(c.symbol) ?? []), c]);
  const okb = paprika.find((c) => c.symbol === "OKB")!;
  assert.equal(canonicalCoin({ base: "OKB", last: okb.price * 1.01 }, bySymbol)!.id, okb.id);
  assert.equal(canonicalCoin({ base: "OKB", last: okb.price * 1.2 }, bySymbol), null, "a same-ticker token at another price is not that coin");
  assert.ok(pegged({ last: 1.001, high: 1.002, low: 0.999 }) && !pegged({ last: 1.001, high: 1.2, low: 0.9 }));
  assert.ok(leveragedTicker("BTC3L") && leveragedTicker("ETH5S") && !leveragedTicker("JUP") && !leveragedTicker("SYRUP") && !leveragedTicker("OKB"));
  const t = (base: string, last: number, traded: number, quote: "USD" | "USDT" = "USDT"): VenueTick => ({ base, quote, pair: `${base}-${quote}`, last, open: last, high: last * 1.05, low: last * 0.95, traded });
  const ticks = new Map<CoinVenue, VenueTick[]>([
    ["okx", [t("OKB", okb.price, 2_000_000), t("BTC", 47_000, 9e9), t("THIN", 1, 1000), t("USDC", 1, 9e8)]],
    ["kucoin", [t("OKB", okb.price, 5_000_000), t("BTC3L", 2, 3e6), t("OKB2", okb.price * 3, 3e6)]],
  ]);
  const { coins, left } = listVenueCoins(ticks, paprika, new Set(["BTC"]));
  assert.deepEqual(coins.map((c) => [c.id, c.venue, c.paprika]), [["OKB-USD", "okx", okb.id]], "OKX is before KuCoin in the order, so the coin is listed once, from OKX");
  assert.equal(left["on the site already"], 1);
  assert.equal(left["under the volume bar"], 1);
  assert.equal(left["a currency, peg, gold token or copy"], 1);
  assert.equal(left["leveraged or tokenised stock"], 1);
  assert.equal(left["listed from an earlier venue"], 1);
  assert.equal(left["no matching listed coin at that price"], 1);
});

// pipeline6: a coin joins over the bar, then stays while its venue trades it (coin-keep.ts), so a kept coin may sit
// under the bar on a quiet read.
test("the built list: no duplicates with the board, coins over the bar or kept from earlier builds, venue named, polled not streamed", () => {
  const onBoard = new Set([...BOARD_COIN_IDS, ...MORE_COIN_ITEMS.filter((c) => c.venue === "coinbase" || c.venue === "kraken").map((c) => c.symbol)]);
  const ids = new Set<string>();
  const paprikaIds = new Set<string>();
  for (const [id, label, name, venue, pair, quote, paprika, rank, vol] of VENUE_COINS) {
    assert.ok(!onBoard.has(id), `${id} is already on the site`);
    assert.ok(!ids.has(id) && !paprikaIds.has(paprika), `${id} listed twice`);
    ids.add(id);
    paprikaIds.add(paprika);
    assert.equal(id, `${label}-USD`);
    assert.ok(name.length > 0 && VENUE_ORDER.includes(venue) && pair.length > 2 && (quote === "USD" || quote === "USDT") && rank > 0 && vol >= 0, id);
    assert.ok(isPolledCoin(id) && !isKrakenCoin(id));
    assert.deepEqual(VENUE_PAIRS.get(id), { venue, pair, quote });
  }
  assert.ok(VENUE_COINS.length >= 30);
  // 37 of 80 were over the bar on the 2026-12-21 rebuild (a Sunday's 24 hours): the rest were kept.
  assert.ok(VENUE_COINS.filter((c) => c[8] >= MIN_VENUE_USD).length >= 20, "coins over the bar");
  const item = MORE_COIN_ITEMS.find((c) => c.symbol === VENUE_COINS[0][0])!;
  assert.match(item.name, /\((Bitstamp|OKX|Crypto\.com|KuCoin|Gate\.io)(, in USDT)?\)$/, "the venue is named on screen");
});

test("the venue reader makes one all-pairs request a venue for two minutes and stops for a day on a refusal", async () => {
  const all = json("venue-tickers.json") as Record<CoinVenue, unknown>;
  let t = 1_796_800_000_000;
  const calls: string[] = [];
  let refuse = false;
  const f = (async (u: string) => {
    calls.push(u);
    if (refuse) return new Response("", { status: 429 });
    return new Response(JSON.stringify(u.includes("okx.com") ? all.okx : all.kucoin), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  const r = makeVenueReader(f, () => t);
  const ask = [{ id: "OKB-USD", venue: "okx" as const, pair: "OKB-USDT" }, { id: "ASTER-USD", venue: "kucoin" as const, pair: "ASTER-USDT" }, { id: "LIT-USD", venue: "okx" as const, pair: "WRONG-PAIR" }];
  const first = await r.venueDay(ask);
  assert.ok(first.get("OKB-USD")!.price > 0 && Number.isFinite(first.get("OKB-USD")!.change));
  assert.ok(first.get("ASTER-USD"));
  assert.equal(first.get("LIT-USD"), undefined, "a pair the build did not check is not priced");
  assert.equal(calls.length, 2);
  t += 60_000;
  await r.venueDay(ask);
  assert.equal(calls.length, 2, "within two minutes the kept answer serves");
  t += 120_000;
  refuse = true;
  const held = await r.venueDay(ask);
  assert.ok(held.get("OKB-USD"), "a refused read keeps the last answer for a few minutes");
  assert.equal(r.pausedVenues().length, 2);
  const n = calls.length;
  t += 15 * 60_000;
  assert.equal((await r.venueDay(ask)).size, 0, "then nothing is shown rather than a stale price");
  assert.equal(calls.length, n, "and a refusing venue is not asked again that day");
});

// ------------------------------------------------------------------ the price check

const now0 = Date.parse("2026-12-08T15:00:00Z");
const p = (source: string, price: number, ageS = 1): SourcePrint => ({ source, price, asOf: now0 - ageS * 1000, readAt: now0 });

test("three sources that agree: the first in the fixed order among the freshest is shown, as its own print", () => {
  const c = consolidate([p("Yahoo", 100.02, 3), p("Alpaca (IEX)", 100.0, 2), p("Pyth", 100.01, 1)], "stock", now0);
  assert.equal(c.source, "Alpaca (IEX)");
  assert.equal(c.price, 100.0, "one source's own print, never an average");
  assert.equal(c.status, "agree");
  assert.match(c.label, /agrees with 2 others/);
  assert.equal(bandFor("stock", 100), 0.005);
  assert.equal(bandFor("stock", 2), 0.02);
  assert.equal(bandFor("coin", 50_000), 0.01);
});

test("a print two other sources both contradict is rejected and can never be the price shown", () => {
  const c = consolidate([p("Alpaca (IEX)", 91.0), p("Yahoo", 100.0), p("Pyth", 100.05)], "stock", now0);
  assert.equal(c.prints.find((x) => x.source === "Alpaca (IEX)")!.verdict, "rejected");
  assert.equal(c.source, "Pyth");
  assert.match(c.why, /Alpaca \(IEX\) was left out/);
  const rows = checkRows("TEST", c);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].verdict, "rejected");
  assert.ok(Math.abs(rows[0].gap + 0.0902) < 0.001);
});

test("two sources that disagree: neither is called wrong; one source: it says so (IEX only)", () => {
  const two = consolidate([p("Alpaca (IEX)", 100), p("Yahoo", 103)], "stock", now0);
  assert.equal(two.status, "disagree");
  assert.equal(two.source, "Alpaca (IEX)");
  assert.equal(two.prints.filter((x) => x.verdict === "rejected").length, 0);
  assert.equal(checkRows("T", two).length, 2);
  const one = consolidate([p("Alpaca (IEX)", 100), p("Yahoo", 100, 3600)], "stock", now0);
  assert.equal(one.status, "single");
  assert.equal(one.label, "IEX only");
  assert.equal(one.prints.find((x) => x.source === "Yahoo")!.verdict, "stale");
  const closed = consolidate([p("Alpaca (IEX)", 100, 7200), p("Yahoo", 100.1, 7200)], "stock", now0, false);
  assert.equal(closed.status, "agree", "a closed market's last prints are not stale for age");
  assert.equal(consolidate([], "coin", now0).status, "none");
  assert.equal(consolidate([p("Coinbase", 0)], "coin", now0).status, "none");
  const fresher = consolidate([p("Coinbase", 100, 100), p("Kraken", 100.2, 1)], "coin", now0);
  assert.equal(fresher.source, "Kraken", "a print over 15 seconds newer wins over the order");
});

test("the server's prints parse from each source's own answer, and a stock check asks only Yahoo and Alpaca", async () => {
  assert.deepEqual(yahooPrint({ chart: { result: [{ meta: { regularMarketPrice: 349.41, regularMarketTime: 1_796_741_999 } }] } }, 5), { source: "Yahoo", price: 349.41, asOf: 1_796_741_999_000, readAt: 5 });
  assert.equal(yahooPrint({ chart: { result: [] } }, 5), null);
  assert.deepEqual(coinbasePrint({ price: "47418.6", time: "2026-12-08T23:38:36.000Z" }, 7), { source: "Coinbase", price: 47418.6, asOf: Date.parse("2026-12-08T23:38:36.000Z"), readAt: 7 });
  assert.deepEqual(krakenPrint({ error: [], result: { XXBTZUSD: { c: ["47420.1", "0.01"] } } }, 9), { source: "Kraken", price: 47420.1, asOf: null, readAt: 9 });
  assert.equal(krakenPrint({ error: ["EQuery:Unknown asset pair"] }, 9), null);
  const calls: string[] = [];
  const f = async (u: string) => { calls.push(u); return new Response(JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 10, regularMarketTime: 1_796_741_999 } }] } }), { status: 200 }); };
  const view = await readPriceCheck("ZZZT", "equity", { fetch: f, now: () => 1_796_742_000_000, alpaca: async () => ({ source: "Alpaca (IEX)", price: 10.01, asOf: 1_796_741_998_000, readAt: 1_796_742_000_000 }), open: true, sql: null });
  assert.deepEqual(view!.prints.map((x) => x.source), ["Alpaca (IEX)", "Yahoo"]);
  assert.deepEqual(calls.map((u) => new URL(u).host), ["query1.finance.yahoo.com"]);
  assert.equal(await readPriceCheck("EURUSD", "fx", { sql: null }), null, "only stocks and coins are checked");
  assert.equal(await readPriceCheck(VENUE_COINS[0][0], "crypto", { sql: null, fetch: f }), null, "a coin read from one further exchange has nothing to check against");
});

// ------------------------------------------------------------------ splits on stored closes

test("a split-sized jump in the stored closes is adjusted only when the source reports a matching split", () => {
  const rows = [
    { symbol: "SITM", day: "2026-12-04", close: 300 }, { symbol: "SITM", day: "2026-12-07", close: 92 }, { symbol: "SITM", day: "2026-12-08", close: 95 },
    { symbol: "RYDE", day: "2026-12-04", close: 0.28 }, { symbol: "RYDE", day: "2026-12-07", close: 38.94 },
    { symbol: "CRSH", day: "2026-12-04", close: 10 }, { symbol: "CRSH", day: "2026-12-07", close: 5 },
    { symbol: "CALM", day: "2026-12-04", close: 50 }, { symbol: "CALM", day: "2026-12-07", close: 51 },
  ];
  const suspects = splitSuspects(rows);
  assert.deepEqual(suspects.map((s) => s.symbol).sort(), ["CRSH", "RYDE", "SITM"]);
  const t = Date.parse("2026-12-07T14:30:00Z");
  const sitm = confirmSplit(suspects.find((s) => s.symbol === "SITM")!, [{ t, ratio: 3 }])!;
  assert.ok(Math.abs(sitm.factor - 1 / 3) < 1e-12);
  assert.equal(sitm.ratio, "3:1");
  assert.equal(sitm.effective, "2026-12-07");
  const ryde = confirmSplit(suspects.find((s) => s.symbol === "RYDE")!, [{ t, ratio: 1 / 150 }])!;
  assert.ok(Math.abs(ryde.factor - 150) < 1e-9);
  assert.equal(ryde.ratio, "1:150");
  assert.equal(confirmSplit(suspects.find((s) => s.symbol === "CRSH")!, []), null, "a halving with no split event is a real fall");
  assert.equal(confirmSplit(suspects.find((s) => s.symbol === "CRSH")!, [{ t: Date.parse("2026-10-01T00:00:00Z"), ratio: 2 }]), null, "an old split is not this jump");
  assert.equal(confirmSplit(suspects.find((s) => s.symbol === "SITM")!, [{ t, ratio: 10 }]), null, "a split of another size is not this jump");
  const adj = adjustCloses(rows, [sitm, ryde]);
  const of = (s: string, d: string) => adj.find((r) => r.symbol === s && r.day === d)!.closeAdj;
  assert.ok(Math.abs(of("SITM", "2026-12-04") - 100) < 1e-9, "the close before the split, on today's share basis");
  assert.equal(of("SITM", "2026-12-07"), 92);
  assert.ok(Math.abs(of("RYDE", "2026-12-04") - 42) < 1e-9);
  assert.equal(of("CALM", "2026-12-04"), 50);
  assert.ok(Math.abs(of("SITM", "2026-12-07") / of("SITM", "2026-12-04") - 0.92) < 1e-9, "the move across the split is the day's own -8%, not -69%");
  assert.equal(ratioText(1.5), "3:2");
  assert.equal(ratioText(2 / 15), "2:15");
});

// ------------------------------------------------------------------ macro vintages

test("FRED's real-time observations become first prints and revisions with the day each was known", () => {
  const answer = { observations: [
    { realtime_start: "2026-11-06", realtime_end: "2026-12-03", date: "2026-10-01", value: "159800" },
    { realtime_start: "2026-12-04", realtime_end: "9999-12-31", date: "2026-10-01", value: "159836" },
    { realtime_start: "2026-12-04", realtime_end: "9999-12-31", date: "2026-11-01", value: "159990" },
    { realtime_start: "2026-12-04", realtime_end: "9999-12-31", date: "2026-11-01", value: "." },
    { realtime_start: "bad", realtime_end: "9999-12-31", date: "2026-11-01", value: "1" },
  ] };
  const rows = parseVintages(answer);
  assert.equal(rows.length, 4);
  const obs = alfredToObservations("fred:PAYEMS:vintages", rows, "2026-12-08T00:00:00.000Z", "alfred");
  assert.deepEqual(obs.map((o) => [o.periodStart, o.revision, o.value, o.prevValue, o.knownBasis]), [["2026-10-01", 0, 159800, null, "alfred"], ["2026-10-01", 1, 159836, 159800, "alfred"], ["2026-11-01", 0, 159990, null, "alfred"]]);
  assert.equal(obs[0].knownAt, "2026-11-07T00:00:00.000Z", "known from the end of the vintage day, never before it");
  assert.equal(obs[1].realtimeEnd, null);
  assert.deepEqual(parseVintages({ error_message: "Bad Request" }), []);
  const url = vintageUrl("PAYEMS", "k");
  assert.equal(new URL(url).host, "api.stlouisfed.org");
  assert.ok(url.includes("realtime_start=2015-01-01") && url.includes("realtime_end=9999-12-31"));
  assert.equal(vintageSpecs().length, VINTAGE_SERIES.length);
  assert.ok(vintageSpecs().every((s) => s.seriesId.startsWith("fred:") && s.readerId === "alfred"));
});

// ------------------------------------------------------------------ the always-live monitor's words

test("each feed says live, late, refused or paused by us, with a reason and the next try", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  const H = 3_600_000;
  const live = judgeFeed({ key: "feed:sweep-regsho", value: { at: now - H, every: 6 * H } }, now);
  assert.equal(live.status, "live");
  assert.ok(live.nextTry && Date.parse(live.nextTry) > now);
  const late = judgeFeed({ key: "feed:sweep-regsho", value: { at: now - 30 * H, every: 6 * H } }, now);
  assert.equal(late.status, "late");
  assert.match(late.reason!, /past twice its/);
  assert.equal(late.nextTry, null);
  const refused = judgeFeed({ key: "feed:sweep-regsho", value: { at: now - 2 * H, every: 6 * H, pausedAt: now - H } }, now);
  assert.equal(refused.status, "refused");
  assert.equal(refused.nextTry, new Date(now + 23 * H).toISOString());
  assert.equal(refused.state, "paused", "the stored state words are unchanged");
});

// ------------------------------------------------------------------ tick-to-screen delay

test("tick-to-screen delay: bucketed percentiles, replays and bad clocks left out, gaps counted, reports bounded", () => {
  const h = emptyHist();
  let t = 1_000_000;
  const at = () => (t += 1000);
  for (let i = 0; i < 90; i++) { const r = at(); assert.ok(addTick(h, r - 80, r)); }
  for (let i = 0; i < 10; i++) { const r = at(); addTick(h, r - 1800, r); }
  const r1 = at();
  assert.equal(addTick(h, r1 - 10 * 60_000, r1), false, "a replayed old trade is not a delay sample");
  const r2 = at();
  assert.equal(addTick(h, r2 + 60_000, r2), false, "a clock a minute ahead is not believed");
  t += 5 * 60_000;
  addTick(h, t - 100, t);
  assert.equal(h.n, 101);
  assert.equal(h.gaps, 1);
  assert.equal(quantile(h, 0.5), 100);
  assert.equal(quantile(h, 0.95), 2000);
  const s = summarise("pyth", h);
  assert.match(delayText([s, summarise("yahoo", emptyHist())]), /^Tick to screen: Pyth half under 100 ms, 95% under 2 s, 1 gap over a minute\.$/);
  assert.equal(delayText([summarise("yahoo", emptyHist())]), "");
  assert.deepEqual(cleanReport([s, { source: "evil", samples: 99, p50: 1, p95: 2 }, { source: "yahoo", samples: 5, p50: 1, p95: 2 }, { source: "kraken", samples: 50, p50: 900, p95: 100 }, { source: "coinbase", samples: 50, p50: 100, p95: 9e9 }]), [s]);
  assert.deepEqual(cleanReport("x"), []);
});
