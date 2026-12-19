// The Marketstack explorer (msx1): pure helpers and the store queries on an in-memory database with every migration.
// Made-up rows shaped as the collector stores them; no outside host is contacted.
import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { migratedDb } from "./test-pglite.ts";
import type { Bar } from "./marketstack.ts";
import { packBars } from "./marketstack.ts";
import { CSV_MAX_ROWS, cleanMsxQuery, droppedNote, historyView, namePrefixQuery, nextAsk, toCsv, typeOf, uncheckedLabel } from "./ms-explorer.ts";
import { COUNT_CAP, bodyRows, coveragePage, csvAllowed, exchangesPage, explorerCsv, forgetCoverage, forgetFacets, fundsPage, marketSeries, marketsPage, searchTickers, tickerPage } from "./ms-explorer.server.ts";

const NOW = Date.parse("2026-12-18T23:00:00Z");
const bar = (day: string, close: number, extra: Partial<Bar> = {}): Bar => ({ symbol: "X", day, open: close, high: close, low: close, close, volume: 1000, adjClose: null, splitFactor: 1, dividend: 0, exchange: null, currency: null, ...extra });
const days = (n: number, from = "2026-01-02") => {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); out.length < n; t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
};

test("a search as typed is bounded; name words become a prefix query; types by venue and fund flag", () => {
  assert.deepEqual(cleanMsxQuery({ q: "  apple\u0000 ", mic: "xnas", country: "us", type: "etf", price: "yes", history: "0", page: "3", pageSize: "100" }), { q: "apple", mic: "XNAS", country: "US", type: "etf", price: true, history: false, page: 3, pageSize: 100 });
  assert.deepEqual(cleanMsxQuery({ mic: "x'; drop", country: "USA", type: "bond", pageSize: 7, page: -4 }), { q: "", mic: null, country: null, type: null, price: null, history: null, page: 1, pageSize: 50 });
  assert.equal(namePrefixQuery("Apple Inc."), "apple:* & inc:*");
  assert.equal(namePrefixQuery("Nestlé & co:*"), "nestle:* & co:*", "accents folded, operators dropped");
  assert.equal(namePrefixQuery("'&|!"), null);
  assert.equal(typeOf("INDX", false), "index");
  assert.equal(typeOf("ARCX", true), "etf");
  assert.equal(typeOf("XNAS", null), "stock");
});

test("history view: on today's share basis, another listing's stretch left out and named, a real move kept", () => {
  const d = days(40);
  // A 4-for-1 split on day 10 (factor on its effective day); days 20-24 read as another listing at 30x; day 35 on a real 6x rise that stays.
  const bars = d.map((day, i) => bar(day, i < 10 ? 400 : i >= 20 && i < 25 ? 3000 : i >= 35 ? 600 : 100, { splitFactor: i === 10 ? 4 : 1, dividend: i === 15 ? 0.5 : 0 }));
  const h = historyView(bars);
  assert.equal(h.rows.length, 35, "five sessions left out");
  assert.equal(h.rows[0].c, 100, "before the split, on today's basis");
  assert.equal(h.rows[0].raw, 400, "the close as traded is kept beside it");
  assert.equal(h.rows.find((r) => r.day === d[15])?.dv, 0.5);
  assert.deepEqual(h.dropped, [{ from: d[20], to: d[24], sessions: 5, level: 3000, around: 100 }]);
  assert.equal(h.rows[h.rows.length - 1].c, 600, "a move that does not come back stays");
  assert.match(droppedNote(h.dropped), /^5 sessions in 1 stretch left out as another listing's prices: \d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2} \(near 3000 against 100\)\. The table and CSV leave them out too\.$/);
  assert.equal(droppedNote([]), "");
});

test("splits and dividends carry the share that disagreed with Yahoo", () => {
  const acc = { at: "2026-12-18", window: { from: "2025-12-01", to: "2026-12-01" }, tickers: 300, alpaca: { n: 0, disagree: 0, rate: null, note: "" }, fields: {
    close: { n: 1000, tickers: 300, disagree: 8, rate: 0.0078, pass: true, why: "", examples: [] },
    split: { n: 110, tickers: 90, disagree: 20, rate: 0.182, pass: false, why: "18.2% disagree", examples: [] },
    dividend: { n: 900, tickers: 200, disagree: 49, rate: 0.054, pass: false, why: "5.4% disagree", examples: [] },
  } };
  assert.equal(uncheckedLabel("split", acc), "Marketstack's figure, not cross-checked (18.2% disagree with Yahoo)");
  assert.equal(uncheckedLabel("dividend", acc), "Marketstack's figure, not cross-checked (5.4% disagree with Yahoo)");
  assert.equal(uncheckedLabel("split", null), "Marketstack's figure, not cross-checked (not compared with Yahoo yet)");
});

test("next ask: every session for the most traded, in turn for the rest, never for a free-priced or dropped listing", () => {
  const rot = { dailyNames: 500, every: 12, target: "2026-12-18" };
  const q = { symbol: "A", scope: "us", rank: 10, free_daily: false, eod_day: "2026-12-18", eod_asked: "2026-12-18", hist_status: "stored", hist_first: "2011-12-19", hist_at: null };
  assert.deepEqual([nextAsk(q, rot).lane, nextAsk(q, rot).next], ["daily", "2026-12-21"], "asked for today's: the next session");
  assert.equal(nextAsk({ ...q, eod_asked: "2026-12-17" }, rot).next, "2026-12-18");
  const r = nextAsk({ ...q, rank: 9000, eod_asked: "2026-12-10" }, rot);
  assert.equal(r.lane, "rotation");
  assert.equal(r.next, "2026-12-29", "12 sessions after 12-10 (the 24th afternoon and the 25th are holidays-aware)");
  assert.equal(nextAsk({ ...q, rank: 9000, eod_asked: "2026-10-01" }, rot).next, "2026-12-18", "overdue: the next run");
  assert.equal(nextAsk({ ...q, rank: 9000, free_daily: true }, rot).lane, "free");
  assert.equal(nextAsk({ ...q, rank: 1_000_123 }, rot).lane, "left");
  assert.equal(nextAsk(null, rot).lane, "none");
  assert.equal(nextAsk({ ...q, scope: "world", rank: 0 }, rot).lane, "daily", "the 60 foreign listings");
});

test("CSV: quoted cells, no formula injection, a file at most CSV_MAX_ROWS rows", () => {
  assert.equal(toCsv(["a", "b"], [{ a: 'x,"y"', b: 1.5 }, { a: "=HYPERLINK(1)", b: -2 }, { a: null, b: Number.NaN }]), 'a,b\r\n"x,""y""",1.5\r\n\'=HYPERLINK(1),-2\r\n,\r\n');
  assert.equal(CSV_MAX_ROWS, 20_000);
  assert.deepEqual(csvAllowed({ NODE_ENV: "production" }, false).ok, false);
  assert.deepEqual(csvAllowed({ NODE_ENV: "production" }, true).ok, true);
  assert.deepEqual(csvAllowed({ NODE_ENV: "development" }, false).ok, true);
});

test("stored bodies made plain: a row holding a list gives one row per element", () => {
  assert.deepEqual(bodyRows([{ basics: { fund_name: "F" }, name: "F", holdings: [{ symbol: "A", weight: 0.5 }, { symbol: "B", weight: 0.25 }] }]), [{ name: "F", symbol: "A", weight: "0.5" }, { name: "F", symbol: "B", weight: "0.25" }]);
  assert.deepEqual(bodyRows([{ code: "USD", symbol: "$" }]), [{ code: "USD", symbol: "$" }]);
});

async function seeded() {
  const sql = await migratedDb();
  forgetFacets();
  forgetCoverage();
  await sql`insert into marketstack_exchanges (mic, name, acronym, country, country_code, city) values ('XNAS', 'NASDAQ Stock Exchange', 'NASDAQ', 'USA', 'US', 'New York'), ('XLON', 'London Stock Exchange', 'LSE', 'United Kingdom', 'GB', 'London'), ('ARCX', 'NYSE Arca', 'NYSEARCA', 'USA', 'US', 'New York')`;
  await sql`insert into marketstack_tickers (symbol, mic, name, country_code, has_eod, has_intraday, us) values
    ('AAPL', 'XNAS', 'Apple Inc', 'US', true, true, true), ('AAPLX', 'XNAS', 'Aaplx Fund', 'US', true, false, true), ('BRK.B', 'XNYS', 'Berkshire Hathaway Inc', 'US', true, true, true),
    ('SHEL.XLON', 'XLON', 'Shell plc', 'GB', true, false, false), ('SPY', 'ARCX', 'SPDR S&P 500 ETF Trust', 'US', true, true, true), ('DJI.INDX', 'INDX', 'Dow Jones Industrial Average', 'US', true, false, false),
    ('NOPE', 'XNAS', 'Not Asked Corp', 'US', true, false, true)`;
  await sql`insert into marketstack_queue (symbol, ms_symbol, scope, kind, etf, site, rank, eod_day, eod_asked, hist_status, hist_first, free_daily) values
    ('AAPL', 'AAPL', 'us', 's', false, true, 1, '2026-12-15', '2026-12-18', 'stored', '2011-12-19', false),
    ('BRK.B', 'BRK-B', 'us', 's', false, true, 2, '2026-12-17', '2026-12-17', 'todo', null, false),
    ('SHEL.L', 'SHEL.XLON', 'world', 's', false, true, 0, '2026-12-18', '2026-12-18', 'stored', '2011-12-19', false),
    ('SPY', 'SPY', 'us', 'e', true, true, 3, null, null, 'todo', null, false),
    ('AAPLX', 'AAPLX', 'us', 's', false, false, 90000, '2026-12-01', '2026-12-01', 'empty', null, false)`;
  const d = days(30, "2026-11-04");
  const bars = d.map((day, i) => bar(day, i >= 10 && i < 13 ? 5000 : 150 + i, { symbol: "AAPL" }));
  const packed = gzipSync(JSON.stringify(packBars("AAPL", bars.slice(0, 25))));
  await sql`insert into marketstack_bars (symbol, first_day, last_day, n, body) values ('AAPL', ${d[0]}::date, ${d[24]}::date, 25, ${packed})`;
  for (const b of bars.slice(25)) await sql`insert into marketstack_eod (symbol, day, open, high, low, close, volume) values ('AAPL', ${b.day}::date, ${b.open}, ${b.high}, ${b.low}, ${b.close}, ${b.volume})`;
  await sql`insert into marketstack_eod (symbol, day, close) values ('SHEL.L', '2026-12-18', 25.5), ('AAPLX', '2026-12-01', 3)`;
  await sql`insert into marketstack_dividends (symbol, ex_day, amount, pay_day) values ('AAPL', '2026-11-10', 0.26, '2026-11-13')`;
  await sql`insert into marketstack_splits (symbol, day, factor, ratio) values ('AAPL', '2020-08-31', 4, '4:1')`;
  await sql`insert into marketstack_misc (kind, id, day, body) values
    ('ticker-info', 'AAPL', '2026-12-10', ${JSON.stringify([{ name: "Apple Inc", sector: "Technology", stock_exchange: { currency_code: "USD" } }])}::jsonb),
    ('etf-holdings', 'SPY', '2026-12-01', ${JSON.stringify([{ basics: { fund_name: "SPDR" }, holdings: [{ symbol: "AAPL", weight: 7.1 }, { symbol: "MSFT", weight: 6.5 }] }])}::jsonb),
    ('etf-list', 'all', '2026-12-01', ${JSON.stringify([{ ticker: "SPY" }, { ticker: "QQQ" }])}::jsonb),
    ('index', 'dow_jones', '2026-12-18', ${JSON.stringify([{ benchmark: "dow_jones", price: 44000 }])}::jsonb),
    ('commodity', 'gold', '2026-12-18', ${JSON.stringify([{ commodity_name: "gold", commodity_price: 2650 }])}::jsonb),
    ('commodity-history', 'gold:2025', '2026-12-12', ${JSON.stringify([{ commodity_name: "gold", history: [{ date: "2025-01-02", price: 2600 }, { date: "2025-01-03", price: 2610 }] }])}::jsonb),
    ('currencies', 'all', '2026-12-01', ${JSON.stringify([{ code: "USD", symbol: "$", name: "US Dollar" }])}::jsonb),
    ('timezones', 'all', '2026-12-01', ${JSON.stringify([{ timezone: "America/New_York", abbr: "EST" }])}::jsonb)`;
  await sql`insert into marketstack_asof (series, id, as_of, known_at, value) values ('index', 'dow_jones', '2026-12-17T21:00:00Z', '2026-12-17T22:00:00Z', 43900), ('index', 'dow_jones', '2026-12-18T21:00:00Z', '2026-12-18T22:00:00Z', 44000), ('intraday-1min', 'AAPL', '2026-12-18T15:31:00Z', '2026-12-18T15:32:00Z', 171.5)`;
  await sql`insert into kv (key, value, at) values (${"ms-15m:AAPL:2026-12-18"}, ${JSON.stringify([{ t: Date.parse("2026-12-18T14:30:00Z"), o: 170, h: 171, l: 169.5, c: 170.5, v: 1000 }])}::jsonb, now())`;
  return { sql, d };
}

test("search: symbol, name words and exchange names; filters by exchange, country, type, price and history; paged", async () => {
  const { sql } = await seeded();
  const s = await searchTickers(sql, { q: "aapl" }, NOW);
  assert.deepEqual(s.rows.map((r) => r.symbol), ["AAPL", "AAPLX"], "the exact symbol first, then prefixes");
  assert.equal(s.rows[0].close, 179, "the stored close of its newest session");
  assert.equal(s.rows[0].closeDay, "2026-12-15");
  assert.equal(s.rows[1].lane, "rotation", "with no stored plan, no listing is in the daily lane but the 60 foreign ones");
  assert.deepEqual((await searchTickers(sql, { q: "berkshire hath" }, NOW)).rows.map((r) => [r.symbol, r.store, r.history]), [["BRK.B", "BRK.B", "todo"]], "a name's words, prefix-matched");
  assert.deepEqual((await searchTickers(sql, { q: "london" }, NOW)).rows.map((r) => [r.symbol, r.store, r.close]), [["SHEL.XLON", "SHEL.L", 25.5]], "an exchange's name; the foreign row joins its work-list row by Marketstack's spelling");
  assert.deepEqual((await searchTickers(sql, { type: "etf" }, NOW)).rows.map((r) => r.symbol), ["SPY"]);
  assert.deepEqual((await searchTickers(sql, { type: "index" }, NOW)).rows.map((r) => r.symbol), ["DJI.INDX"]);
  assert.deepEqual((await searchTickers(sql, { country: "GB" }, NOW)).rows.map((r) => r.symbol), ["SHEL.XLON"]);
  assert.deepEqual((await searchTickers(sql, { mic: "XNAS", price: "no" }, NOW)).rows.map((r) => r.symbol), ["NOPE"]);
  assert.deepEqual((await searchTickers(sql, { history: "yes" }, NOW)).rows.map((r) => r.symbol), ["AAPL", "SHEL.XLON"]);
  const p = await searchTickers(sql, { pageSize: 25, page: 9 }, NOW);
  assert.deepEqual([p.total, p.page, p.pages, p.directory], [7, 1, 1, 7], "a page past the end is the last page");
  assert.equal(s.exchanges.find((e) => e.mic === "XNAS")?.n, 3);
  assert.ok(COUNT_CAP >= 10_000);
});

test("ticker page: every stored field, the cleaned history with its note, events labelled, intraday and as-of rows; store only", async () => {
  const { sql, d } = await seeded();
  const p = await tickerPage(sql, { symbol: "AAPL" }, NOW);
  assert.ok(p);
  assert.equal(p.ticker?.mic, "XNAS");
  assert.equal(p.exchange?.name, "NASDAQ Stock Exchange");
  assert.equal(p.currency, "stock exchange currency code: USD");
  assert.equal(p.history.stored, 30, "the pack and the daily rows, one series");
  assert.equal(p.history.rows.length, 27, "the three-session stretch at 5,000 is left out");
  assert.deepEqual(p.history.dropped.map((x) => [x.from, x.to, x.sessions]), [[d[10], d[12], 3]]);
  assert.match(p.history.note, /3 sessions in 1 stretch left out/);
  assert.deepEqual(p.latest, { day: "2026-12-15", close: 179, closeAdj: 179 });
  assert.match(p.dividends.label, /not cross-checked/);
  assert.equal(p.dividends.rows[0].amount, 0.26);
  assert.equal(p.splits.rows[0].ratio, "4:1");
  assert.equal(p.info?.row.sector, "Technology");
  assert.equal(p.asof[0].series, "intraday-1min");
  assert.equal(p.intraday.sessions[0].day, "2026-12-18");
  assert.equal(p.next.lane, "rotation");
  const shel = await tickerPage(sql, { symbol: "SHEL.L" }, NOW);
  assert.equal(shel?.symbol, "SHEL.XLON", "the site's spelling finds the listing");
  assert.equal(shel?.next.lane, "daily", "one of the foreign listings asked every session");
  assert.equal((await tickerPage(sql, { symbol: "BRK-B" }, NOW))?.store, "BRK.B");
  assert.equal(await tickerPage(sql, { symbol: "ZZZZ" }, NOW), null);
});

test("lists: exchanges with counts, time zones and currencies, markets with their series, funds, coverage, CSV of each", async () => {
  const { sql } = await seeded();
  const e = await exchangesPage(sql, NOW);
  assert.deepEqual(e.exchanges.slice(0, 2).map((x) => [x.mic, x.tickers]), [["XNAS", "3"], ["ARCX", "1"]]);
  assert.ok(e.exchanges.some((x) => x.mic === "INDX" && x.name === "(not in the exchanges list)"), "a venue only the tickers name is listed too");
  assert.equal(e.timezones?.rows[0].abbr, "EST");
  assert.equal(e.currencies?.rows[0].code, "USD");
  const m = await marketsPage(sql, "index");
  assert.deepEqual(m.rows.map((r) => [r.id, r.read, r.series?.n, r.series?.value]), [["dow_jones", "2026-12-18", 2, 44000]]);
  const c = await marketsPage(sql, "commodity");
  assert.deepEqual(c.rows[0].historyYears, ["2025"]);
  const gold = await marketSeries(sql, "commodity", "gold");
  assert.deepEqual(gold.history.map((r) => [r.year, r.date, r.price]), [["2025", "2025-01-02", "2600"], ["2025", "2025-01-03", "2610"]]);
  const f = await fundsPage(sql);
  assert.deepEqual(f.held, [{ id: "SPY", read: "2026-12-01", holdings: 2 }]);
  assert.equal(f.list?.rows.length, 2);
  const cov = await coveragePage(sql, NOW);
  assert.equal(cov.directory.tickers, 7);
  assert.equal(cov.directory.notInWorkList, 2, "NOPE and the index have no work-list row");
  assert.equal(cov.workList.total, 5);
  assert.deepEqual(cov.workList.history.find((h) => h.status === "stored"), { status: "stored", n: 2, us: 1, world: 1 });
  assert.ok(cov.rotation.length >= 1);
  const csv = await explorerCsv(sql, { what: "history", symbol: "AAPL" }, NOW);
  assert.ok(csv.ok);
  if (csv.ok) {
    assert.equal(csv.rows, 27);
    assert.equal(csv.name, "marketstack-AAPL-daily.csv");
    assert.match(csv.csv.split("\r\n")[0], /^day,close,close_today_basis,open,high,low,volume,split_factor,dividend$/);
  }
  const all = await explorerCsv(sql, { what: "search", query: { country: "US" } }, NOW);
  assert.ok(all.ok && all.rows === 6);
  for (const what of ["dividends", "splits", "asof", "intraday", "info", "exchanges", "currencies", "timezones", "markets", "series", "history-years", "funds", "coverage"]) {
    const r = await explorerCsv(sql, { what, symbol: "AAPL", kind: what === "series" ? "index" : "commodity", id: what === "series" ? "dow_jones" : "gold" }, NOW);
    assert.ok(r.ok, what);
  }
  assert.deepEqual(await explorerCsv(sql, { what: "nope" }, NOW), { ok: false, why: "Unknown table." });
});
