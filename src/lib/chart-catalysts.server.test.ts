// chartCatalysts() against an in-memory database seeded the way the collectors leave the stores: what each asset type
// gets, which chips are live or disabled and why, and that no outside request is ever made. No network.
//
//   node --experimental-strip-types --test src/lib/chart-catalysts.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import type { Sql } from "./db.ts";
import { kvSet } from "./company-fundamentals.server.ts";
import { useHistory } from "./congress-trades.server.ts";
import { insertObservation } from "./store/pit.server.ts";
import { bigFlowDays, chartCatalysts, currenciesOf, extremeDays, itemWords, rangeExtremes, type EventSource } from "./chart-catalysts.server.ts";
import { groupsFor, type CatalystGroup, type ChartCatalystsLoad } from "./chart-catalysts.ts";

// A counting stand-in for the network, put in place before the loader's guard first wraps fetch: anything that got
// past the guard would be counted here (and no test in this file ever reaches a real host).
let sent = 0;
globalThis.fetch = (async () => {
  sent++;
  return new Response("{}");
}) as typeof fetch;

const NOW = Date.parse("2026-12-09T15:00:00Z");
const FROM = "2016-12-09";
const TO = "2027-12-09";
const byGroup = (load: ChartCatalystsLoad, g: CatalystGroup) => load.events.filter((e) => e.group === g);
const status = (load: ChartCatalystsLoad, g: CatalystGroup) => load.groups.find((x) => x.group === g);
const estimate = (sql: Sql, kind: string, subject: string, slot: string, detail: unknown) => sql`insert into estimates (kind, subject, slot, due_at, detail) values (${kind}, ${subject}, ${slot}, now(), ${JSON.stringify(detail)}::jsonb)`;
const obs = (sql: Sql, seriesId: string, day: string, value: number) => insertObservation(sql, { seriesId, periodStart: day, periodEnd: day, revision: 0, value, prevValue: null, knownAt: `${day}T23:00:00Z`, knownBasis: "live", fetchedAt: `${day}T23:00:00Z`, readerId: "test" } as never);

async function seeded(): Promise<Sql> {
  useHistory(null);
  const sql = await migratedDb();
  await kvSet(sql, "catalysts-next", { at: "2026-12-09T10:00:00Z", day: "2026-12-09", recs: { ABC: { e: ["2026-12-17", "a", 1], s: ["2026-12-21", "1 : 10"] } }, read: ["ABC"], refused: false });
  await kvSet(sql, "catalysts-macro", { at: "2026-12-09T10:00:00Z", releases: [], splits: {}, ipos: {}, ipoMonths: {}, fda: [], paused: {}, notes: [] });
  await kvSet(sql, "earnings-outlook:ABC", { at: 1, quarters: [{ fiscalQuarter: "Sep 2026", reported: "2026-10-28", eps: 0.42, consensus: 0.4, surprisePct: 5 }, { fiscalQuarter: "Jun 2026", reported: "2026-07-29", eps: 0.3, consensus: 0.35, surprisePct: -14.29 }], next: null });
  await kvSet(sql, "earnings-reported", { ABC: ["2026-10-28", "Sep 2026"], DEF: ["2026-11-05", "Sep 2026"] });
  await kvSet(sql, "cheap-context", { symbols: { ABC: { filings: { at: 1, data: { exchange: "Nasdaq", eightK90: 3, lastEightK: { form: "8-K", date: "2026-11-20", url: "https://www.sec.gov/x", items: ["1.01", "3.02", "9.01"] }, listingNotice: null, offerings: [{ form: "424B5", date: "2026-11-21", url: null }], offerings365: 1, form4s91: 2 } } } }, finra: null, ranAt: 1, note: "" });
  await kvSet(sql, "sec-history:ABC", { facts: { revenue: [["2026-06-30", "2026-08-07", 10], ["2026-09-30", "2026-11-06", 12]], cash: [["2026-09-30", "2026-11-06", 5]], sti: [], ocf: [], shares: [] }, factsAt: 1 });
  await sql`insert into price_adjustments (symbol, effective, factor, kind, ratio, source) values ('ABC', '2026-11-10', 10, 'split', '1:10', 'yahoo')`;
  await sql`insert into listing_events (day, symbol, event, detail) values ('2026-12-08', 'ABC', 'ticker-change', '{"from":"ABCD","to":"ABC"}'::jsonb)`;
  await kvSet(sql, "sec-form4:ABC", { at: 1, ok: true, cik: "0000012345", windowAt: 1, requests: 1, form4Days: ["2026-11-12"], refs: [{ accession: "0000012345-26-000001", filed: "2026-11-12", reportDate: "2026-11-10", doc: "a.xml", styled: null }, { accession: "0000012345-26-000002", filed: "2026-11-12", reportDate: "2026-11-10", doc: "b.xml", styled: null }], docs: { "0000012345-26-000001": { owners: [{ name: "Jane Roe" }], plan: false, periodOfReport: "2026-11-10", transactions: [{ date: "2026-11-10", code: "P", shares: 12000, price: 3.1 }] }, "0000012345-26-000002": null } });
  await estimate(sql, "halt", "ABC", "2026-11-24T10:15:00", { key: "ABC|2026-11-24T10:15:00", symbol: "ABC", code: "LUDP", haltDate: "2026-11-24", haltTime: "10:15:00", resumption: { tradeTime: "10:25:00", quoteTime: "10:20:00" } });
  await estimate(sql, "coverage-spike-day", "all", "2026-12-03", { day: "2026-12-03", spikes: [{ symbol: "ABC", z: 4.2, n24: 9 }, { symbol: "ZZZ", z: 3.1, n24: 4 }], judged: ["ABC", "ZZZ"] });
  await estimate(sql, "analyst-insider", "ABC", "2026-12-01", { newTrades: [["John Doe", "Director", "2026-11-30", "Sell", 5000, 3.4, "2026-12-01T12:00:00Z"]] });
  const news = (id: string, at: string, title: string, kinds: string[], tickers: string[], coins: string[] = []) => sql`insert into news_items (id, source, lane, url, title, title_norm, published, fetched, tickers, coins, kinds, cluster) values (${id}, 'prnewswire', 'press', ${`https://news.test/${id}`}, ${title}, ${title.toLowerCase()}, ${at}::timestamptz, ${at}::timestamptz, ${tickers}::text[], ${coins}::text[], ${kinds}::text[], ${id})`;
  await news("n1", "2026-12-03T14:00:00Z", "ABC wins $40M Army contract", ["contract"], ["ABC"]);
  await news("n2", "2026-12-03T22:30:00Z", "ABC prices $20M public offering", ["offering"], ["ABC"]);
  await news("n3", "2026-12-02T15:00:00Z", "ABC names new chief executive", ["exec"], ["ABC"]);
  await news("n4", "2026-12-02T15:00:00Z", "Untagged chatter about ABC", [], ["ABC"]);
  await news("n6", "2026-12-07T15:00:00Z", "ABC Set to Join S&P SmallCap 600", [], ["ABC"]);
  await news("n7", "2026-12-07T16:00:00Z", "ABC SHAREHOLDER ALERT: Law Firm Reminds Investors of Lead Plaintiff Deadline", ["legal"], ["ABC"]);
  await news("n5", "2026-12-04T09:00:00Z", "Bitcoin core developers ship release", ["launch"], [], ["BTC"]);
  // The shape the feed cache really stores (feed-cache.server.ts Store<T>): the awards sit under `data`.
  await kvSet(sql, "strategic:usaspending", { at: 1, data: { byTicker: { ABC: [{ id: "W911", recipient: "ABC CORP", amount: 40_000_000, agency: "Department of Defense", date: "2026-12-02", description: "Rare earth magnets", link: "https://www.usaspending.gov/award/W911" }] }, asked: 1 } });
  await kvSet(sql, "short-interest-index", { dates: [{ date: "2026-11-13" }, { date: "2026-10-30" }], probes: {} });
  await kvSet(sql, "short-interest:2026-11-13", { ABC: [1_500_000, 1_000_000, 300_000, 5, Date.parse("2026-11-24T22:00:00Z") / 1000, ""], ZZZ: [1, null, null, null, 0, ""] });
  await kvSet(sql, "short-interest:2026-10-30", { ZZZ: [1, null, null, null, 0, ""] });
  // Coins: 40 quiet funding days, then one far above them; 12 ETF flow days with one large.
  for (let i = 0; i < 40; i++) await obs(sql, "deribit:BTC-PERPETUAL:funding-8h-1d", new Date(Date.parse("2026-10-20T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10), 0.0001 + (i % 2 ? 0.00001 : -0.00001));
  await obs(sql, "deribit:BTC-PERPETUAL:funding-8h-1d", "2026-11-29", 0.0009);
  await kvSet(sql, "feed:tftc-etf-flows", { at: 1, data: { days: Array.from({ length: 12 }, (_, i) => ({ date: `2026-11-${String(10 + i).padStart(2, "0")}`, net: i === 5 ? -900e6 : (i % 2 ? 1 : -1) * 100e6, assets: null, btc: null, funds: [] })) } });
  // Futures and currencies: a weekly positioning series with a new high at the end, a policy rate that changed, supply headlines.
  for (let i = 0; i < 60; i++) await obs(sql, "cftc:067651:prod-net-1w", new Date(Date.parse("2025-10-07T00:00:00Z") + i * 7 * 86_400_000).toISOString().slice(0, 10), i === 59 ? 99_000 : 10_000 + (i % 5) * 1000);
  await obs(sql, "bis:XM:policy-rate-1d", "2026-10-01", 2.0);
  await obs(sql, "bis:XM:policy-rate-1d", "2026-10-30", 1.75);
  await kvSet(sql, "supply-shock-store", { items: [{ key: "k", title: "OPEC+ agrees surprise output cut", outlet: "Reuters", url: "https://news.test/opec", at: "2026-12-01T13:00:00Z", day: "2026-12-01", via: "google-news", ids: ["CL", "BZ"] }], counts: {}, topics: {}, searches: {}, since: null, lastRun: null, lastNote: null });
  await sql`insert into bet_media (venue, event_id, at, read) values ('kalshi', 'KXFED-26DEC', now(), ${JSON.stringify({ shown: [{ title: "Fed officials signal a hold", outlet: "Reuters", url: "https://news.test/fed", at: "2026-12-05T12:00:00Z", tier: "wire" }], more: [] })}::jsonb)`;
  // charts-d: the site lists' own records for ABC (and a day whose panel, not its list, names ABC: no mark).
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, detail) values ('picks-buy', 'ABC', '2026-11', '2026-11-02T22:00:00Z', now(), ${JSON.stringify({ month: "2026-11" })}::jsonb)`;
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, detail) values ('exploder-pick', 'ABC', '2026-12-03', '2026-12-03T21:00:00Z', now(), ${JSON.stringify({ rank: 2 })}::jsonb)`;
  await estimate(sql, "swing-setups-day", "day", "2026-12-04", { day: "2026-12-04", rows: [["ZZZ", "P", 3, 0.1, "Tech"], ["ABC", "V", 10, 0.4, "Tech"]] });
  await estimate(sql, "explosive-board-day", "day", "2026-12-05", { day: "2026-12-05", arm: [], panel: [["ABC", "under10", 4.2]] });
  await sql`insert into small_deals (accession, symbol, cik, form, filed, cls, confidence, counterparty, rules) values ('0000012345-26-000009', 'ABC', '0000012345', '8-K', '2026-11-25', 'strategic', 'high', 'Big Co', 'v1')`;
  return sql;
}

let dbPromise: Promise<Sql> | null = null;
const db = () => (dbPromise ??= seeded());

test("a stock: every stored type becomes dated events on the right chip, with the stored figures in the words", async () => {
  const load = await chartCatalysts(await db(), "abc", FROM, TO, { kind: "equity", now: NOW });
  assert.equal(load.unavailable, null);
  assert.equal(load.symbol, "ABC");
  assert.equal(load.outsideRefused, 0);
  const earn = byGroup(load, "earnings");
  assert.deepEqual(earn.map((e) => e.date), ["2026-07-29", "2026-10-28", "2026-12-17"]);
  assert.match(earn[0].title, /Reported Jun 2026: EPS 0\.3 against a consensus of 0\.35 \(miss by 14\.3%\)/);
  assert.deepEqual(earn.map((e) => e.sign), [-1, 1, null]);
  assert.equal(earn[2].afterClose, true, "the next report is after the close, as the calendar stores it");
  const filings = byGroup(load, "filings");
  assert.deepEqual(filings.map((e) => [e.date, e.type]), [["2026-08-07", "10-Q/10-K"], ["2026-11-06", "10-Q/10-K"], ["2026-11-20", "8-K 1.01, 3.02"]]);
  assert.match(filings[2].title, /1\.01 material agreement signed; 3\.02 unregistered sale of shares$/);
  assert.match(filings[1].title, /period ending 2026-09-30/);
  const sharesEv = byGroup(load, "shares");
  assert.deepEqual(sharesEv.map((e) => e.id), ["split:2026-11-10", "offering:2026-11-21:424B5", "headline:shares:2026-12-03", "split:2026-12-21"]);
  assert.match(sharesEv[0].title, /^Reverse split 1:10 took effect/);
  assert.equal(sharesEv[2].afterClose, true, "a 5:30 PM headline reacts next session");
  const ins = byGroup(load, "insiders");
  assert.deepEqual(ins.map((e) => e.id), ["form-4:2026-11-12", "insider-trade:2026-11-30"]);
  assert.match(ins[0].title, /^2 Form 4 filings \(Jane Roe\): open-market buys of 12\.0K shares/);
  assert.equal(ins[0].type, "form-4 cluster");
  assert.equal(ins[0].sign, 1);
  assert.equal(ins[0].url, "https://www.sec.gov/Archives/edgar/data/12345/000001234526000001/a.xml");
  assert.equal(ins[1].sign, -1);
  const halt = byGroup(load, "halts");
  assert.deepEqual(halt.map((e) => [e.date, e.time]), [["2026-11-24", "10:15 ET"]]);
  assert.match(halt[0].detail ?? "", /Restart posted for 10:25 ET/);
  const news = byGroup(load, "news");
  assert.deepEqual(news.map((e) => e.id), ["headline:news:2026-12-02", "spike:2026-12-03", "headline:news:2026-12-07"]);
  assert.match(news[1].title, /9 stories in 24 hours, 4\.2 standard deviations/);
  assert.match(news[1].detail ?? "", /ABC prices \$20M public offering \| ABC wins \$40M Army contract/);
  const contracts = byGroup(load, "contracts");
  assert.deepEqual(contracts.map((e) => e.id), ["award:W911", "headline:contracts:2026-12-03"]);
  assert.match(contracts[0].title, /\$40\.0M from Department of Defense to ABC CORP/);
  const short = byGroup(load, "short");
  assert.equal(short.length, 1);
  assert.equal(short[0].date, "2026-11-24", "drawn the day the report was first read, not its settlement date");
  assert.match(short[0].title, /2026-11-13 settlement: 1\.50M shares \(up 50\.0% on the report before\), 5\.0 days to cover/);
  assert.deepEqual(byGroup(load, "index").map((e) => e.id).filter((id) => id.startsWith("listing")), ["listing:2026-12-08:ticker-change"]);
  assert.ok(byGroup(load, "macro").some((e) => e.type === "fomc" && e.date > "2026-12-09" && !e.own), "the Fed days ahead are market-wide flags");
  assert.ok(byGroup(load, "macro").some((e) => e.type === "fomc" && e.date < "2026-12-09"), "and the stored table's past Fed days are drawn too");
  assert.ok(load.events.every((e) => e.date >= FROM && e.date <= TO));
  assert.ok(load.events.every((e) => groupsFor("equity").includes(e.group)));
  assert.equal(new Set(load.events.map((e) => e.id)).size, load.events.length, "ids are unique");
  // Live chips say what the record covers; FDA has nothing stored for this stock and says why.
  assert.equal(status(load, "fda")?.count, 0);
  assert.match(status(load, "fda")?.reason ?? "", /no per-company decision \(PDUFA\) or trial-status history is stored/);
  assert.match(status(load, "filings")?.covers ?? "", /newest 8-K/);
  assert.ok(!load.groups.some((g) => g.group === "bigmove" || g.group === "dividends"), "the browser fills those from the bars it holds");
});

test("a stock with nothing stored: every chip the server owns is disabled and says why", async () => {
  const load = await chartCatalysts(await db(), "QQQQ", FROM, TO, { kind: "equity", now: NOW });
  const off = load.groups.filter((g) => g.count === 0);
  assert.deepEqual(off.map((g) => g.group), ["earnings", "filings", "shares", "insiders", "fda", "contracts", "halts", "news", "short", "signals"]);
  for (const g of off) assert.ok((g.reason ?? "").length > 20, g.group);
  assert.match(status(load, "earnings")?.reason ?? "", /No earnings dates read yet for QQQQ \(queued/);
  assert.match(status(load, "filings")?.reason ?? "", /No filings read yet for QQQQ \(queued/);
  assert.match(status(load, "halts")?.reason ?? "", /last 60 days/);
  assert.match(status(load, "short")?.reason ?? "", /None of the 2 stored FINRA reports lists QQQQ/);
  assert.ok((status(load, "macro")?.count ?? 0) > 0 && (status(load, "index")?.count ?? 0) > 0, "market-wide days need no per-stock store");
});

test("site lists (charts-d): the days a list named the stock, each with its tested status; a panel-only day is no mark", async () => {
  const load = await chartCatalysts(await db(), "ABC", FROM, TO, { kind: "equity", now: NOW });
  const marks = byGroup(load, "signals");
  assert.deepEqual(marks.map((e) => [e.date, e.type]), [["2026-11-02", "Picks: buy list"], ["2026-11-25", "Deal filing"], ["2026-12-03", "Exploder score"], ["2026-12-04", "Swing setup"]]);
  assert.match(marks[0].detail ?? "", /2026-12-02-picks-engine/);
  assert.match(marks[3].detail ?? "", /2026-12-08-swing-setups-history/);
  assert.equal(status(load, "signals")?.count, 4);
  const other = await chartCatalysts(await db(), "ZZZ", FROM, TO, { kind: "equity", now: NOW });
  assert.deepEqual(byGroup(other, "signals").map((e) => e.date), ["2026-12-04"]);
});

test("the window is honoured: a narrow range returns only its own days", async () => {
  const load = await chartCatalysts(await db(), "ABC", "2026-11-01", "2026-11-15", { kind: "equity", now: NOW });
  assert.ok(load.events.length > 0);
  assert.ok(load.events.every((e) => e.date >= "2026-11-01" && e.date <= "2026-11-15"));
  assert.deepEqual(byGroup(load, "shares").map((e) => e.id), ["split:2026-11-10"]);
});

test("a coin: its own chips, no earnings; funding extremes and ETF flow days from stored series; the rest disabled with reasons", async () => {
  const load = await chartCatalysts(await db(), "BTC-USD", FROM, TO, { kind: "crypto", now: NOW });
  assert.deepEqual(load.groups.map((g) => g.group), ["network", "expiries", "listings", "unlocks", "funding", "liquidations", "etf", "news", "macro"]);
  assert.ok(!load.events.some((e) => e.group === "earnings" || e.group === "filings"));
  const funding = byGroup(load, "funding");
  assert.deepEqual(funding.map((e) => e.date), ["2026-11-29"]);
  assert.match(funding[0].title, /^Funding 0\.0900% per 8 hours, .* standard deviations above its prior 40 days/);
  const etf = byGroup(load, "etf");
  assert.deepEqual(etf.map((e) => [e.date, e.sign]), [["2026-11-15", -1]]);
  assert.match(etf[0].title, /net outflow of \$900\.0M, 9\.0 times the median day of the stored 12/);
  assert.ok(byGroup(load, "expiries").some((e) => e.type === "deribit-quarterly"));
  assert.deepEqual(byGroup(load, "news").map((e) => e.id), ["headline:news:2026-12-04"]);
  assert.match(status(load, "unlocks")?.reason ?? "", /paid data only/);
  assert.match(status(load, "listings")?.reason ?? "", /No exchange listing or delisting history/);
  assert.match(status(load, "liquidations")?.reason ?? "", /no daily history is stored/);
  const sol = await chartCatalysts(await db(), "SOL-USD", FROM, TO, { kind: "crypto", now: NOW });
  assert.match(status(sol, "etf")?.reason ?? "", /Bitcoin only/);
  assert.match(status(sol, "funding")?.reason ?? "", /Only 0 days of funding are stored for SOL/);
  assert.match(status(sol, "expiries")?.reason ?? "", /BTC and ETH only/);
  assert.ok(byGroup(sol, "network").some((e) => /Alpenglow/.test(e.title)), "the cited upgrade table's past row is drawn");
});

test("a commodity future and a currency pair: inventory days, bank decisions, positioning extremes, supply headlines", async () => {
  const oil = await chartCatalysts(await db(), "CL=F", "2026-06-01", TO, { kind: "futures", now: NOW });
  assert.deepEqual(oil.groups.map((g) => g.group), ["inventory", "opec", "banks", "cot", "chokepoints", "supply", "macro"]);
  const inv = byGroup(oil, "inventory");
  assert.ok(inv.length > 20 && inv.every((e) => e.type === "eia-petroleum"), "weekly EIA petroleum days, not the gas report");
  assert.deepEqual(byGroup(oil, "cot").map((e) => e.date), ["2026-11-24"]);
  assert.match(byGroup(oil, "cot")[0].title, /highest in 59 weeks: \+99\.0K contracts/);
  assert.match(byGroup(oil, "supply")[0].title, /OPEC\+ agrees surprise output cut/);
  assert.match(status(oil, "opec")?.reason ?? "", /No OPEC meeting calendar is stored/);
  assert.match(status(oil, "chokepoints")?.reason ?? "", /no dated disruption events/);
  assert.ok(byGroup(oil, "banks").every((e) => e.type === "fomc"));
  const gas = await chartCatalysts(await db(), "NG=F", "2026-06-01", TO, { kind: "futures", now: NOW });
  assert.ok(byGroup(gas, "inventory").every((e) => e.type === "eia-gas"));
  const gold = await chartCatalysts(await db(), "GC=F", "2026-06-01", TO, { kind: "futures", now: NOW });
  assert.match(status(gold, "inventory")?.reason ?? "", /No scheduled inventory report is tied to Gold/);
  const eur = await chartCatalysts(await db(), "EURUSD=X", "2026-06-01", TO, { kind: "fx", now: NOW });
  assert.deepEqual(eur.groups.map((g) => g.group), ["banks", "cot", "macro"]);
  const cut = byGroup(eur, "banks").find((e) => e.type === "policy rate change");
  assert.match(cut?.title ?? "", /European Central Bank policy rate cut from 2% to 1\.75%/);
  assert.equal(cut?.date, "2026-10-30");
  assert.match(status(eur, "banks")?.covers ?? "", /no meeting calendar is stored for the European Central Bank/);
  assert.match(status(eur, "cot")?.reason ?? "", /commodity futures only/);
  const gbp = await chartCatalysts(await db(), "GBPUSD=X", "2026-06-01", TO, { kind: "fx", now: NOW });
  assert.ok(byGroup(gbp, "banks").some((e) => e.type === "boe" && e.date === "2026-12-17"));
});

test("a bet: matched articles by day, the macro days, and reasons for what is not stored", async () => {
  const load = await chartCatalysts(await db(), "kalshi:KXFED-26DEC", "2026-11-01", TO, { kind: "bet", now: NOW });
  assert.deepEqual(byGroup(load, "betnews").map((e) => e.date), ["2026-12-05"]);
  assert.match(byGroup(load, "betnews")[0].source, /Reuters \(matched by the site's bet-media reader\)/);
  assert.ok(byGroup(load, "macro").length > 0);
  assert.match(status(load, "othervenue")?.reason ?? "", /not stored day by day/);
  const none = await chartCatalysts(await db(), "kalshi:NOPE", "2026-11-01", TO, { kind: "bet", now: NOW });
  assert.match(status(none, "betnews")?.reason ?? "", /No reliable coverage of this event is stored/);
});

test("no outside request: a source that tries one is refused and counted, and its chip is left disabled", async () => {
  try {
    const rogue: EventSource = { name: "rogue", kinds: ["equity"], read: async () => ((await fetch("https://example.test/")), { events: [{ id: "x", group: "halts", type: "x", date: "2026-11-02", title: "x", source: "x", own: true }] }) };
    const quiet: EventSource = { name: "quiet", kinds: ["equity"], read: async () => ({ events: [{ id: "y", group: "earnings", type: "earnings", date: "2026-11-03", title: "y", source: "y", own: true }] }) };
    const load = await chartCatalysts(await db(), "ABC", FROM, TO, { kind: "equity", now: NOW, sources: [rogue, quiet] });
    assert.equal(sent, 0, "nothing left the machine");
    assert.equal(load.outsideRefused, 1);
    assert.deepEqual(load.events.map((e) => e.id), ["y"], "the other sources still answer");
    assert.equal(status(load, "halts")?.count, 0);
    const all = await chartCatalysts(await db(), "ABC", FROM, TO, { kind: "equity", now: NOW });
    assert.equal(sent, 0);
    assert.equal(all.outsideRefused, 0, "the real sources never try");
  } finally {
    /* the counting fetch stays: every test in this file runs under it */
  }
});

test("a later study's events slot in as one more source", async () => {
  const study: EventSource = { name: "catalysts3", kinds: ["equity"], read: async (c) => ({ events: [{ id: "8-K:2026-11-20", group: "filings", type: "8-K 1.01", date: "2026-11-20", title: "duplicate of a stored filing", source: "study", own: true, studyId: "catalysts3-x" }, { id: "adcomm:2026-11-18", group: "fda", type: "adcomm", date: "2026-11-18", title: `${c.symbol} advisory committee`, source: "study", own: true, studyId: "catalysts3-x" }] }) };
  const { SOURCES } = await import("./chart-catalysts.server.ts");
  const load = await chartCatalysts(await db(), "ABC", FROM, TO, { kind: "equity", now: NOW, sources: [...SOURCES, study] });
  assert.equal(status(load, "fda")?.count, 1);
  assert.equal(status(load, "fda")?.reason, null);
  assert.equal(load.events.filter((e) => e.id === "8-K:2026-11-20").length, 1, "the same event from two sources is one flag");
});

test("pure helpers: 8-K item words, extremes, flow days, a symbol's currencies", () => {
  assert.equal(itemWords(["2.02", "9.01"]), "2.02 results of operations");
  assert.equal(itemWords(["9.01"]), "items not listed");
  assert.equal(itemWords(["6.66"]), "6.66 (item)");
  const flat: Array<[string, number]> = Array.from({ length: 35 }, (_, i) => [`d${i}`, 1]);
  assert.deepEqual(extremeDays(flat), [], "no spread: nothing is extreme");
  assert.deepEqual(extremeDays(flat.slice(0, 10)), []);
  assert.deepEqual(rangeExtremes(Array.from({ length: 53 }, (_, i): [string, number] => [`w${i}`, i === 52 ? -5 : i % 3])).map((x) => [x.day, x.high]), [["w52", false]]);
  assert.deepEqual(bigFlowDays([{ date: "a", net: 5 }]), [], "under ten days: none is called large");
  assert.deepEqual(bigFlowDays(Array.from({ length: 10 }, (_, i) => ({ date: `d${i}`, net: 0 }))), []);
  assert.deepEqual(currenciesOf("EURUSD=X", "fx"), ["EUR", "USD"]);
  assert.deepEqual(currenciesOf("JPY=X", "fx"), ["USD", "JPY"]);
  assert.deepEqual(currenciesOf("CL=F", "futures"), ["USD"]);
});

test("the typed identifier's reading rides on headline markers: an index add with no old kind gets a marker, the matched words are shown", async () => {
  const sql = await seeded();
  const load = await chartCatalysts(sql, "ABC", FROM, TO, { kind: "equity", now: NOW });
  const index = byGroup(load, "index").find((e) => e.id === "headline:index:2026-12-07");
  assert.ok(index, "the S&P SmallCap 600 headline has no word-rule kind but is identified as an index change");
  assert.match(index.type, /index change/);
  assert.match(index.detail ?? "", /Identified as: Possible: Index change: added \(matched "Set to Join"\)/);
  const contract = byGroup(load, "contracts").find((e) => e.id === "headline:contracts:2026-12-03");
  assert.match(contract?.detail ?? "", /Identified as: Possible: Contract or award/);
  assert.ok(!load.events.some((e) => /Untagged chatter/.test(e.title)), "a headline with neither reading stays off the chart");
  const notice = load.events.find((e) => /SHAREHOLDER ALERT/.test(e.title));
  assert.ok(notice && !/Identified as/.test(notice.detail ?? ""), "a law-firm notice is not given a company-event reading");
});
