// The identifier over a seeded in-memory database: stored headlines, the kept 8-K and offering forms, and halts become
// folded, typed events; a law-firm notice is counted apart; the event belongs to the stock the release itself names.
//
//   node --experimental-strip-types --test src/lib/catalyst-id.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import type { Sql } from "./db.ts";
import { kvSet } from "./company-fundamentals.server.ts";
import { catalystEvents, catalystIndex, eventSymbol, stockCatalystIds } from "./catalyst-id.server.ts";

const NOW = Date.parse("2026-12-11T20:00:00Z");

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  const news = (id: string, at: string, title: string, snippet: string, tickers: string[], high: string[], lane = "press") =>
    sql`insert into news_items (id, source, lane, url, title, title_norm, snippet, published, fetched, tickers, tags, coins, kinds, cluster) values (${id}, 'prnewswire', ${lane}, ${`https://news.test/${id}`}, ${title}, ${title.toLowerCase()}, ${snippet}, ${at}::timestamptz, ${at}::timestamptz, ${tickers}::text[], ${JSON.stringify(tickers.map((s) => ({ symbol: s, confidence: high.includes(s) ? "high" : "medium", how: "test" })))}::jsonb, '{}'::text[], '{}'::text[], ${id})`;
  await news("a1", "2026-12-10T21:30:00Z", "ABC Announces $40 Million Registered Direct Offering", "ABC Inc. (NASDAQ: ABC) today announced...", ["ABC"], ["ABC"]);
  await news("a2", "2026-12-11T13:00:00Z", "Why Is ABC Stock Falling Friday?", "ABC Inc. (NASDAQ:ABC) stock fell after the company announced a $40 million registered direct offering. More follows.", ["ABC"], ["ABC"], "markets");
  await news("a3", "2026-12-09T14:00:00Z", "ABC SHAREHOLDER ALERT: Smith LLP Reminds Investors of Lead Plaintiff Deadline", "ABC lowered its guidance.", ["ABC"], ["ABC"]);
  await news("a4", "2026-12-09T15:00:00Z", "ABC SHAREHOLDER ALERT: Jones LLP Reminds Investors of Lead Plaintiff Deadline", "", ["ABC"], ["ABC"]);
  await news("d1", "2026-12-09T15:00:00Z", "DEF Set to Join S&P SmallCap 600", "DEF Inc. (NYSE: DEF) will replace GHI Co. (NYSE: GHI).", ["DEF", "GHI"], ["DEF", "GHI"]);
  await news("z1", "2026-12-09T15:00:00Z", "Acme vs. Globex: Which Stock Is a Better Buy?", "", ["JKL", "MNO"], []);
  await news("old", "2026-11-01T15:00:00Z", "ABC Files for Chapter 11 Bankruptcy Protection", "", ["ABC"], ["ABC"]);
  await kvSet(sql, "cheap-context", { symbols: { ABC: { filings: { at: 1, data: { exchange: "Nasdaq", eightK90: 2, lastEightK: { form: "8-K", date: "2026-12-10", url: "https://www.sec.gov/x", items: ["8.01", "9.01"] }, listingNotice: null, offerings: [{ form: "424B5", date: "2026-12-10", url: "https://www.sec.gov/y" }, { form: "S-3", date: "2026-03-02", url: null }], offerings365: 2, form4s91: 0 } } }, PQR: { filings: { at: 1, data: { lastEightK: { form: "8-K", date: "2026-12-08", url: null, items: ["2.02", "9.01"] }, offerings: [] } } } } });
  await sql`insert into estimates (kind, subject, slot, due_at, detail) values ('halt', 'ABC', '2026-12-11T09:45:00', now(), ${JSON.stringify({ symbol: "ABC", code: "LUDP", haltDate: "2026-12-11", haltTime: "09:45:00" })}::jsonb)`;
  return sql;
}

test("the event belongs to the first stock the release itself names", () => {
  assert.equal(eventSymbol(["CIEN", "NOK"], [{ symbol: "CIEN", confidence: "medium" }, { symbol: "NOK", confidence: "high" }]), "NOK");
  assert.equal(eventSymbol(["CIEN"], [{ symbol: "CIEN", confidence: "medium" }]), null);
});

test("headlines, kept filings and halts fold into typed events; the offering is one event read from the filing", async () => {
  const sql = await seeded();
  const { events } = await catalystEvents(sql, { nowMs: NOW });
  const abc = events.filter((e) => e.symbol === "ABC");
  const offering = abc.filter((e) => e.type === "offering");
  assert.equal(offering.length, 1, "the prospectus, the release and the reaction story are one offering");
  assert.equal(offering[0].sourceKind, "filing");
  assert.equal(offering[0].sources.length, 3);
  assert.equal(offering[0].magnitude.dollars, 40e6);
  assert.ok(!abc.some((e) => e.type === "distress"), "a headline older than the window is not read");
  assert.equal(abc.filter((e) => e.type === "halt").length, 1);
  assert.deepEqual(events.filter((e) => e.symbol === "PQR").map((e) => [e.type, e.subtype, e.confidence]), [["earnings", "report", "firm"]]);
  assert.ok(!events.some((e) => e.symbol === "JKL"), "commentary is not an event");
  assert.ok(!events.some((e) => e.symbol === "GHI"), "the index headline belongs to the first named stock");
});

test("the list index: one lead chip per stock; notices are counted and never lead", async () => {
  const sql = await seeded();
  const index = await catalystIndex(sql, NOW);
  assert.equal(index.bySymbol.ABC.type, "offering", "a volatility pause and law-firm notices give way to the offering");
  assert.equal(index.bySymbol.ABC.basis, "code");
  assert.equal(index.bySymbol.ABC.title, "ABC Announces $40 Million Registered Direct Offering");
  assert.equal(index.bySymbol.DEF.word, "Possible: Index change: added");
  assert.equal(index.bySymbol.DEF.matched, "Set to Join");
  assert.equal(index.notices, 1, "two notices on consecutive days fold into one counted notice event");
  const one = await stockCatalystIds(sql, "abc", NOW);
  assert.equal(one.notices, 2);
  assert.deepEqual(one.events.map((e) => e.type).sort(), ["halt", "offering"]);
  assert.ok(one.measured.fixtureItems >= 400);
});
