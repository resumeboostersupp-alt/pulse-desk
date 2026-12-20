// Catalyst dates read from stored headlines (media7): PDUFA dates from a company's own release, S&P index changes
// with their effective day. Every date here is relative to the `today` each call is given, so no clock is read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dateIn, indexChangeOf, newsDates, pdufaOf, type DatedStory } from "./news-dates.ts";

const story = (o: Partial<DatedStory>): DatedStory => ({ title: "", snippet: null, url: "https://www.globenewswire.com/x", at: "2026-12-01T13:00:00.000Z", source: "globenewswire", tickers: ["ABCD"], ...o });

test("dates: written out, the year inferred forward, numeric, invalid dropped", () => {
  assert.equal(dateIn("of March 15, 2027 for", "2026-12-01"), "2027-03-15");
  assert.equal(dateIn("on Monday, December 22", "2026-12-15"), "2026-12-22");
  assert.equal(dateIn("on January 5", "2026-12-15"), "2027-01-05", "a month before today's means next year");
  assert.equal(dateIn("of 6/30/2027", "2026-12-01"), "2027-06-30");
  assert.equal(dateIn("February 30, 2027", "2026-12-01"), null);
  assert.equal(dateIn("the first quarter of 2027", "2026-12-01"), null);
});

test("PDUFA: the company's own release with a written-out date", () => {
  const d = pdufaOf(story({ title: "Acme Bio Announces FDA Acceptance of NDA for ACM-101", snippet: "The FDA has assigned a Prescription Drug User Fee Act (PDUFA) target action date of March 15, 2027." }));
  assert.equal(d?.kind, "fda-decision");
  assert.equal(d?.date, "2027-03-15");
  assert.equal(d?.asOf, "2026-12-01T13:00:00.000Z");
  assert.equal(pdufaOf(story({ title: "FDA sets PDUFA goal date of June 30, 2027 for Acme's drug" }))?.date, "2027-06-30");
  // loose dates and other voices are not taken
  assert.equal(pdufaOf(story({ title: "Acme expects a PDUFA date in the first half of 2027" })), null);
  assert.equal(pdufaOf(story({ title: "PDUFA target action date of March 15, 2027 for Acme", source: "benzinga" })), null, "a third party's report is not the company's word");
  assert.equal(pdufaOf(story({ title: "PDUFA target action date of March 15, 2027", tickers: [] })), null);
});

test("S&P index changes: title names the index and the move; the effective day from the summary", () => {
  const d = indexChangeOf(story({ source: "prnewswire", url: "https://www.prnewswire.com/news-releases/x.html", title: "Acme Set to Join S&P 500; Others to Join S&P MidCap 400", snippet: "S&P Dow Jones Indices will make the following changes, effective prior to the open of trading on Monday, December 22, to coincide with the quarterly rebalance." }));
  assert.equal(d?.kind, "index-change");
  assert.equal(d?.date, "2026-12-22");
  assert.equal(indexChangeOf(story({ source: "prnewswire", title: "Acme Set to Join S&P 500", snippet: "No date here." })), null);
  assert.equal(indexChangeOf(story({ source: "prnewswire", title: "Acme beats the S&P 500 this year", snippet: "effective prior to the open of trading on Monday, December 22" })), null, "a comparison is not a change");
});

test("one row per kind, symbol and date; past dates dropped; the earliest story stands", () => {
  const a = story({ title: "PDUFA target action date of March 15, 2027", at: "2026-11-01T00:00:00.000Z", tickers: ["ABCD", "EFGH"] });
  const b = story({ title: "Reminder: PDUFA target action date of March 15, 2027", at: "2026-12-01T00:00:00.000Z" });
  const old = story({ title: "PDUFA target action date of March 15, 2026", at: "2025-12-01T00:00:00.000Z" });
  const out = newsDates([b, a, old], "2026-12-15");
  assert.deepEqual(out.map((x) => `${x.symbols[0]} ${x.date} ${x.asOf.slice(0, 10)}`), ["ABCD 2027-03-15 2026-11-01", "EFGH 2027-03-15 2026-11-01"]);
});
