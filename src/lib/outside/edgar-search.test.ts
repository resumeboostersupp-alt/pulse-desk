import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanName, companyIn, edgarReads, filingIndexUrl, itemWords, ownFiling, parseEfts, summarise } from "./edgar-search.ts";

// Trimmed from a real full-text search response for "Nvidia", 8-K, November 2026 (one hit per document).
const SAMPLE = {
  hits: {
    total: { value: 6, relation: "eq" },
    hits: [
      { _source: { ciks: ["0001045810"], display_names: ["NVIDIA CORP  (NVDA)  (CIK 0001045810)"], file_date: "2026-11-17", form: "8-K", adsh: "0001045810-26-000088", items: ["2.02", "9.01"] } },
      { _source: { ciks: ["0001045810"], display_names: ["NVIDIA CORP  (NVDA)  (CIK 0001045810)"], file_date: "2026-11-12", form: "8-K", adsh: "0001045810-26-000082", items: ["5.02", "9.01"] } },
      { _source: { ciks: ["0001045810"], display_names: ["NVIDIA CORP  (NVDA)  (CIK 0001045810)"], file_date: "2026-11-17", form: "8-K", adsh: "0001045810-26-000088", items: ["2.02", "9.01"] } },
      { _source: { ciks: ["0001045810"], display_names: ["NVIDIA CORP  (NVDA)  (CIK 0001045810)"], file_date: "2026-11-23", form: "8-K", adsh: "0001045810-26-000090", items: ["5.02", "9.01"] } },
      { _source: { ciks: ["0002109869"], display_names: ["Exascale Labs Holdings Inc.  (XLAB, XLABW)  (CIK 0002109869)"], file_date: "2026-11-09", form: "8-K", adsh: "0001829126-26-012120", items: ["1.01", "9.01"] } },
      { _source: { ciks: ["0001879403"], display_names: ["Stratum Holdings Corp.  (SRTM)  (CIK 0001879403)"], file_date: "2026-12-01", form: "8-K", adsh: "0001213900-26-125205", items: ["2.02", "9.01"] } },
    ],
  },
};
const NOW = Date.parse("2026-12-01T20:00:00Z");

test("companyIn finds a company before a company word", () => {
  assert.deepEqual(companyIn("Will Nvidia beat earnings estimates in Q4?"), { name: "Nvidia", ticker: null });
  assert.deepEqual(companyIn("Will Tesla stock close above $500 on Dec 31?"), { name: "Tesla", ticker: null });
  assert.deepEqual(companyIn("Will Stripe IPO in 2027?"), { name: "Stripe", ticker: null });
  assert.deepEqual(companyIn("Who will be the next CEO of Intel?"), { name: "Intel", ticker: null });
  assert.deepEqual(companyIn("Will Microsoft acquire Activision?"), { name: "Microsoft", ticker: null });
  assert.deepEqual(companyIn("Apple (AAPL) above $300 by year end?"), { name: "Apple", ticker: "AAPL" });
});

test("companyIn does not take people, places, indexes or plain questions", () => {
  assert.equal(companyIn("Will Trump acquire Greenland in 2027?"), null);
  assert.equal(companyIn("Will the S&P 500 stock index close up?"), null);
  assert.equal(companyIn("Who will win the 2028 Democratic nomination?"), null);
  assert.equal(companyIn("Will Bitcoin hit $150k?"), null);
  assert.equal(companyIn("Will the Fed cut rates in December?"), null);
});

test("cleanName strips question words and suffixes", () => {
  assert.equal(cleanName("Will Apple Inc."), "Apple");
  assert.equal(cleanName("Will The"), null);
});

test("filingIndexUrl builds the archive index page", () => {
  assert.equal(filingIndexUrl("0001045810", "0001045810-26-000088"), "https://www.sec.gov/Archives/edgar/data/1045810/000104581026000088/0001045810-26-000088-index.htm");
});

test("parseEfts collapses documents into filings, newest first", () => {
  const p = parseEfts(SAMPLE)!;
  assert.equal(p.documents, 6);
  assert.equal(p.filings.length, 5);
  assert.equal(p.filings[0].date, "2026-12-01");
  assert.equal(p.filings[1].filer, "NVIDIA CORP");
  assert.deepEqual(p.filings[1].tickers, ["NVDA"]);
  assert.equal(parseEfts({ error: "x" }), null);
});

test("ownFiling tells the company's filings from mentions", () => {
  const p = parseEfts(SAMPLE)!;
  assert.equal(p.filings.filter((f) => ownFiling(f, "Nvidia", null)).length, 3);
  assert.equal(ownFiling(p.filings[0], "Nvidia", null), false);
  const f = (filer: string) => ({ ...p.filings[1], filer, tickers: [] });
  // A different company whose name only starts with the same word is not the company.
  assert.equal(ownFiling(f("Apple Hospitality REIT, Inc."), "Apple", null), false);
  assert.equal(ownFiling(f("Target Hospitality Corp."), "Target", null), false);
  assert.equal(ownFiling(f("Apple Inc."), "Apple", null), true);
  assert.equal(ownFiling(f("Meta Platforms, Inc."), "Meta", null), true);
  assert.equal(ownFiling(f("AMAZON COM INC"), "Amazon", null), true);
  assert.equal(ownFiling(f("NEW YORK TIMES CO"), "New York Times", null), true);
});

test("companyIn keeps a name that starts with New", () => {
  assert.deepEqual(companyIn("Will New York Times stock rise?"), { name: "New York Times", ticker: null });
});

test("summarise and edgarReads report the count and the company's newest three", () => {
  const s = summarise("Nvidia", null, parseEfts(SAMPLE)!, 100, NOW);
  assert.equal(s.mentions, 5);
  assert.equal(s.own, 3);
  assert.equal(s.capped, false);
  const reads = edgarReads(s, false, NOW);
  assert.equal(reads.length, 4);
  assert.equal(reads[0].value, "5 filings, 3 by Nvidia itself");
  assert.equal(reads[1].label, "8-K filed 2026-11-23 by NVIDIA CORP");
  assert.equal(reads[1].value, "a director or top officer change");
  assert.ok(reads[0].url.startsWith("https://www.sec.gov/edgar/search/"));
  assert.ok(reads.every((r) => r.chance === undefined));
});

test("edgarReads says nothing when the name never filed itself and no ticker was given", () => {
  const s = summarise("Stripe", null, parseEfts(SAMPLE)!, 100, NOW);
  assert.deepEqual(edgarReads(s, false, NOW), []);
});

test("itemWords glosses item numbers", () => {
  assert.equal(itemWords(["2.02", "9.01"]), "quarterly results");
  assert.equal(itemWords(["9.01"]), "an event report");
});
