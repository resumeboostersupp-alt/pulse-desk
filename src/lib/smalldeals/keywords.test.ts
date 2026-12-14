// Small-company deals, keyword discovery (owneryes, owner 2026-12-14: "There must be deals use strategic investments
// and partnerships as example key words"). Pure parts: the full-text query builder, the band join, the news match and
// the news row giving way to the filing row. SYNTHETIC filings and headlines (made-up names and symbols); no request.
//   node --experimental-strip-types --test src/lib/smalldeals/keywords.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEAL_PHRASES, KEYWORD_FORMS, joinBand, keywordQueryUrl, mergeLeads, monthSlices, newsMatch, nextQuery, type Lead } from "./keywords.ts";

test("the keyword query builder: a quoted phrase, the deal forms, a custom date range and the page offset", () => {
  const u = new URL(keywordQueryUrl({ phrase: "strategic investment", start: "2026-11-01", end: "2026-11-30", from: 200 }));
  assert.equal(u.origin, "https://efts.sec.gov");
  assert.equal(u.pathname, "/LATEST/search-index");
  assert.equal(u.searchParams.get("q"), '"strategic investment"');
  assert.equal(u.searchParams.get("dateRange"), "custom");
  assert.equal(u.searchParams.get("startdt"), "2026-11-01");
  assert.equal(u.searchParams.get("enddt"), "2026-11-30");
  assert.equal(u.searchParams.get("from"), "200");
  const forms = u.searchParams.get("forms")!.split(",");
  for (const f of ["8-K", "6-K", "SC 13D", "S-1", "424B4", "424B5"]) assert.ok(forms.includes(f), f);
  assert.deepEqual([...KEYWORD_FORMS], forms);
  // The first page carries no offset.
  assert.equal(new URL(keywordQueryUrl({ phrase: "joint venture", start: "2026-11-01", end: "2026-11-30", from: 0 })).searchParams.get("from"), null);
  // Every phrase the owner's examples lead to is asked.
  for (const p of ["strategic investment", "strategic partnership", "strategic alliance", "equity investment", "securities purchase agreement", "collaboration agreement", "joint venture", "license agreement", "distribution agreement", "memorandum of understanding"]) assert.ok(DEAL_PHRASES.includes(p), p);
});

test("the 12 months are asked newest month first, one phrase at a time, and the current month is asked again each day", () => {
  const now = Date.parse("2026-12-14T12:00:00Z");
  const s = monthSlices(now);
  assert.equal(s.length, 13);
  assert.deepEqual(s[0], { start: "2026-12-01", end: "2026-12-14" });
  assert.deepEqual(s[1], { start: "2026-11-01", end: "2026-11-30" });
  assert.deepEqual(s.at(-1), { start: "2025-12-14", end: "2025-12-31" });
  const first = nextQuery({}, now);
  assert.deepEqual(first, { phrase: DEAL_PHRASES[0], start: "2026-12-01", end: "2026-12-14", from: 0, key: `${DEAL_PHRASES[0]}|2026-12-01` });
  // A page left: same slice, next offset.
  assert.equal(nextQuery({ cursor: { key: first!.key, from: 100 } }, now)!.from, 100);
  // A slice done: the next phrase.
  assert.equal(nextQuery({ done: { [first!.key]: "2026-12-14" } }, now)!.phrase, DEAL_PHRASES[1]);
  // Every slice done today: nothing to ask. Tomorrow the current month is asked again; the older months are not.
  const all: Record<string, string> = {};
  for (const sl of s) for (const p of DEAL_PHRASES) all[`${p}|${sl.start.slice(0, 8)}01`] = "2026-12-14";
  assert.equal(nextQuery({ done: all }, now), null);
  const tomorrow = nextQuery({ done: all }, now + 86_400_000);
  assert.equal(tomorrow!.start, "2026-12-01");
});

const filing = (o: Partial<{ adsh: string; date: string; filer: string; tickers: string[]; cik: string; ciks: string[]; items: string[] }> = {}) => ({
  adsh: "0000000001-26-000001", date: "2026-12-10", filer: "Zeta Example Corp", tickers: [] as string[], cik: "1234", items: [] as string[], url: "", ...o,
});

test("the band join: by CIK first, then by ticker; a company outside the band is dropped", () => {
  const byCik = new Map([["1234", { symbol: "ZEXA" }]]);
  const symbols = new Set(["ZEXA", "QQRB", "BRK.Z"]);
  const hits = joinBand(
    [
      filing({ adsh: "a-1", cik: "0000001234" }),
      filing({ adsh: "a-2", cik: "999", tickers: ["QQRB"] }),
      filing({ adsh: "a-3", cik: "998", tickers: ["BRK-Z"] }),
      filing({ adsh: "a-4", cik: "997", tickers: ["BIGCO"] }),
      filing({ adsh: "a-5", cik: "555", ciks: ["555", "1234"], filer: "A Holder Fund LP" }),
    ],
    { byCik, symbols },
  );
  assert.deepEqual(hits.map((h) => [h.adsh, h.symbol, h.joinedBy]), [["a-1", "ZEXA", "cik"], ["a-2", "QQRB", "ticker"], ["a-3", "BRK.Z", "ticker"], ["a-5", "ZEXA", "cik"]]);
  // A 13D filed by a holder: the company's CIK on the filing joins it, and the lead keeps the company's CIK.
  assert.equal(hits[3].cik, "1234");
});

test("a news item counts when its text holds a phrase and it names a band company by ticker or by its full name", () => {
  const band = { symbols: new Set(["ZEXA", "QQRB"]), names: new Map([["Zeta Example Robotics", "ZEXA"], ["Quill", "QQRB"]]) };
  const a = newsMatch({ title: "Zeta Example Robotics signs strategic partnership with a carmaker", snippet: "", tickers: [] }, band);
  assert.deepEqual(a, { symbol: "ZEXA", phrase: "strategic partnership" });
  const b = newsMatch({ title: "QQRB lands a Strategic Investment", snippet: "", tickers: ["QQRB"] }, band);
  assert.deepEqual(b, { symbol: "QQRB", phrase: "strategic investment" });
  // No phrase: no hit. A phrase with no band company: no hit. A one-word name alone is too loose.
  assert.equal(newsMatch({ title: "Zeta Example Robotics posts results", snippet: "", tickers: [] }, band), null);
  assert.equal(newsMatch({ title: "Big Co forms joint venture", snippet: "", tickers: ["BIGCO"] }, band), null);
  assert.equal(newsMatch({ title: "Quill forms joint venture", snippet: "", tickers: [] }, band), null);
});

test("a news row gives way to the filing row once the filing is found; until then it waits under its own heading", () => {
  const news: Lead = { id: "n:1", kind: "news", symbol: "ZEXA", day: "2026-12-10", phrase: "strategic partnership", url: "https://example.com/a", title: "Zeta signs", source: "prnewswire", accession: null, form: null };
  const otherNews: Lead = { ...news, id: "n:2", symbol: "QQRB", url: "https://example.com/b" };
  const oldNews: Lead = { ...news, id: "n:3", day: "2026-09-01", url: "https://example.com/c" };
  const fil: Lead = { id: "f:x", kind: "filing", symbol: "ZEXA", day: "2026-12-11", phrase: "strategic partnership", url: "https://www.sec.gov/x", title: null, source: "sec-efts", accession: "x", form: "8-K" };
  const before = mergeLeads([news, otherNews, oldNews], []);
  assert.deepEqual(before.awaiting.map((l) => l.id), ["n:1", "n:2", "n:3"]);
  const after = mergeLeads([news, otherNews, oldNews], [{ symbol: "ZEXA", day: fil.day }]);
  assert.deepEqual(after.awaiting.map((l) => l.id), ["n:2", "n:3"]);
  assert.equal(after.replaced, 1);
  // A filing on the day before the news counts too (the release and the 8-K often share a day).
  assert.equal(mergeLeads([news], [{ symbol: "ZEXA", day: "2026-12-09" }]).replaced, 1);
});

test("the empty tab reads as counts: keyword hits, news hits, filings confirmed", async () => {
  const { leadCountsLine } = await import("./deals-view.ts");
  assert.equal(leadCountsLine({ keywordHits: 0, keywordCompanies: 0, newsHits: 0, filingsConfirmed: 0, waitingForReader: 0 }), "Keyword hits: 0 filings at 0 companies. News hits: 0. Filings confirmed as deals: 0.");
  assert.equal(leadCountsLine({ keywordHits: 1204, keywordCompanies: 1, newsHits: 7, filingsConfirmed: 3, waitingForReader: 0 }), "Keyword hits: 1,204 filings at 1 company. News hits: 7. Filings confirmed as deals: 3.");
});
