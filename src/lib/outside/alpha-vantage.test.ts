import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALPHA_VANTAGE_ENV,
  DAILY,
  buildRecordRead,
  delistedAsOf,
  earningsHistory,
  parseListing,
  parseQuarters,
  readAlphaVantageEarnings,
  resetAlphaVantage,
} from "./alpha-vantage.ts";
import type { OutsideQuestion } from "./types.ts";

// The documentation's own example (https://www.alphavantage.co/query?function=EARNINGS&symbol=IBM&apikey=demo),
// opened 2026-12-02: the first 14 quarters and the oldest one kept, everything else dropped.
const IBM = {"symbol": "IBM", "annualEarnings": [{"fiscalDateEnding": "2026-09-30", "reportedEPS": "7.79"}], "quarterlyEarnings": [{"fiscalDateEnding": "2026-09-30", "reportedDate": "2026-10-21", "reportedEPS": "2.95", "estimatedEPS": "2.88", "surprise": "0.07", "surprisePercentage": "2.4306", "reportTime": "post-market"}, {"fiscalDateEnding": "2026-06-30", "reportedDate": "2026-07-22", "reportedEPS": "2.93", "estimatedEPS": "2.93", "surprise": "0", "surprisePercentage": "0", "reportTime": "post-market"}, {"fiscalDateEnding": "2026-03-31", "reportedDate": "2026-04-22", "reportedEPS": "1.91", "estimatedEPS": "1.81", "surprise": "0.1", "surprisePercentage": "5.5249", "reportTime": "post-market"}, {"fiscalDateEnding": "2025-12-31", "reportedDate": "2026-01-28", "reportedEPS": "4.52", "estimatedEPS": "4.29", "surprise": "0.23", "surprisePercentage": "5.3613", "reportTime": "post-market"}, {"fiscalDateEnding": "2025-09-30", "reportedDate": "2025-10-22", "reportedEPS": "2.65", "estimatedEPS": "2.45", "surprise": "0.2", "surprisePercentage": "8.1633", "reportTime": "post-market"}, {"fiscalDateEnding": "2025-06-30", "reportedDate": "2025-07-23", "reportedEPS": "2.8", "estimatedEPS": "2.65", "surprise": "0.15", "surprisePercentage": "5.6604", "reportTime": "post-market"}, {"fiscalDateEnding": "2025-03-31", "reportedDate": "2025-04-23", "reportedEPS": "1.6", "estimatedEPS": "1.43", "surprise": "0.17", "surprisePercentage": "11.8881", "reportTime": "post-market"}, {"fiscalDateEnding": "2024-12-31", "reportedDate": "2025-01-29", "reportedEPS": "3.92", "estimatedEPS": "3.78", "surprise": "0.14", "surprisePercentage": "3.7037", "reportTime": "post-market"}, {"fiscalDateEnding": "2024-09-30", "reportedDate": "2024-10-23", "reportedEPS": "2.3", "estimatedEPS": "2.23", "surprise": "0.07", "surprisePercentage": "3.139", "reportTime": "post-market"}, {"fiscalDateEnding": "2024-06-30", "reportedDate": "2024-07-24", "reportedEPS": "2.43", "estimatedEPS": "2.17", "surprise": "0.26", "surprisePercentage": "11.9816", "reportTime": "post-market"}, {"fiscalDateEnding": "2024-03-31", "reportedDate": "2024-04-24", "reportedEPS": "1.68", "estimatedEPS": "1.6", "surprise": "0.08", "surprisePercentage": "5", "reportTime": "post-market"}, {"fiscalDateEnding": "2023-12-31", "reportedDate": "2024-01-24", "reportedEPS": "3.87", "estimatedEPS": "3.78", "surprise": "0.09", "surprisePercentage": "2.381", "reportTime": "post-market"}, {"fiscalDateEnding": "2023-09-30", "reportedDate": "2023-10-25", "reportedEPS": "2.2", "estimatedEPS": "2.13", "surprise": "0.07", "surprisePercentage": "3.2864", "reportTime": "post-market"}, {"fiscalDateEnding": "2023-06-30", "reportedDate": "2023-07-19", "reportedEPS": "2.18", "estimatedEPS": "2", "surprise": "0.18", "surprisePercentage": "9", "reportTime": "post-market"}, {"fiscalDateEnding": "1996-03-31", "reportedDate": "1996-04-17", "reportedEPS": "0.55", "estimatedEPS": "0.6", "surprise": "-0.05", "surprisePercentage": "-8.3333", "reportTime": "pre-market"}]};
// The documentation's delisted example (function=LISTING_STATUS&date=2014-07-10&state=delisted&apikey=demo), first rows.
const CSV = "symbol,name,exchange,assetType,ipoDate,delistingDate,status\r\nAACC,Asset Acceptance Capital Corp,NASDAQ,Stock,2004-02-05,2013-10-17,Delisted\r\nAAI,AIRTRAN HOLDINGS INC,NYSE,Stock,2001-09-17,2011-11-30,Delisted\r\nAAMRQ,Amr Corp,NYSE,Stock,2001-01-02,2013-12-17,Delisted\r\nXYZ,\"Foo, Inc\",NYSE,Stock,null,2012-01-01,Delisted\r\n";
const NOW = Date.parse("2026-12-02T15:00:00Z");
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "Will IBM (IBM) beat quarterly earnings?", category: "Business", closesAt: "2027-01-28T00:00:00Z",
  rules: "Resolves Yes if IBM reports non-GAAP EPS greater than $4.30.", outcomes: [{ label: "Yes", price: 0.8 }], ...over,
});

test("documented shapes parse; 'None' and odd shapes are left out", () => {
  const qs = parseQuarters(IBM, "IBM");
  assert.equal(qs.length, 15);
  assert.equal(qs[0].fiscalDateEnding, "2026-09-30");
  assert.equal(qs[14].fiscalDateEnding, "1996-03-31");
  assert.equal(parseQuarters({ ...IBM, quarterlyEarnings: [{ fiscalDateEnding: "2026-09-30", reportedEPS: "None", estimatedEPS: "2" }] }, "IBM").length, 0);
  assert.deepEqual(parseQuarters({ Information: "rate limit" }, "IBM"), []);
  assert.deepEqual(parseQuarters(IBM, "MSFT"), []);
  const rows = parseListing(CSV);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[0], { symbol: "AACC", name: "Asset Acceptance Capital Corp", exchange: "NASDAQ", assetType: "Stock", ipoDate: "2004-02-05", delistingDate: "2013-10-17" });
  assert.equal(rows[3].name, "Foo, Inc");
  assert.equal(rows[3].ipoDate, null);
  assert.deepEqual(parseListing("{\"Information\":\"x\"}"), []);
});

test("the record read counts beats; no chance", () => {
  const r = buildRecordRead("IBM", parseQuarters(IBM, "IBM"), NOW)!;
  assert.equal(r.value, "beat 13 of 15 quarters since 1996; 11 of the last 12");
  assert.match(r.detail, /above it 13 times, below it once/);
  assert.equal(r.chance, undefined);
  assert.equal(r.url, "https://www.alphavantage.co/documentation/#earnings");
  assert.equal(buildRecordRead("IBM", parseQuarters(IBM, "IBM").slice(0, 7), NOW), null);
});

function stubFetch(body: (url: string) => Response) {
  const real = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => { const u = String(input); urls.push(u); return body(u); }) as typeof fetch;
  return { urls, restore: () => { globalThis.fetch = real; } };
}

test("no key: nothing asked; with a key: one call, cached, key never in what comes back", async () => {
  resetAlphaVantage();
  delete process.env[ALPHA_VANTAGE_ENV];
  const f = stubFetch((u) => new Response(u.includes("LISTING_STATUS") ? CSV : JSON.stringify(IBM), { status: 200 }));
  try {
    assert.deepEqual(await readAlphaVantageEarnings(q(), NOW), []);
    assert.deepEqual(await delistedAsOf("2014-07-10", NOW), []);
    assert.equal(f.urls.length, 0);
    process.env[ALPHA_VANTAGE_ENV] = "fake-av-key";
    const reads = await readAlphaVantageEarnings(q(), NOW);
    assert.equal(reads.length, 1);
    assert.ok(!JSON.stringify(reads).includes("fake-av-key"));
    await readAlphaVantageEarnings(q(), NOW + 3600_000);
    assert.equal(f.urls.length, 1);
    const list = await delistedAsOf("2014-07-10", NOW);
    assert.equal(list.length, 4);
    assert.deepEqual(await delistedAsOf("2009-01-01", NOW), []);
    assert.equal(f.urls.length, 2);
    // Not an earnings question: nothing.
    assert.deepEqual(await readAlphaVantageEarnings(q({ title: "Will IBM (IBM) close above $250?" }), NOW), []);
  } finally {
    f.restore();
    delete process.env[ALPHA_VANTAGE_ENV];
    resetAlphaVantage();
  }
});

test("must NOT match: other questions about the company, or a ticker whose name the rules do not carry", async () => {
  resetAlphaVantage();
  process.env[ALPHA_VANTAGE_ENV] = "fake";
  const f = stubFetch(() => new Response(JSON.stringify(IBM), { status: 200 }));
  try {
    assert.deepEqual(await readAlphaVantageEarnings(q({ title: "Will IBM (IBM) say 'AI' on its earnings call?" }), NOW), []);
    assert.deepEqual(await readAlphaVantageEarnings(q({ title: "Will IBM (IBM) beat revenue estimates in its earnings?" }), NOW), []);
    assert.deepEqual(await readAlphaVantageEarnings(q({ title: "Will Intel (IBM) beat quarterly earnings?" }), NOW), [], "name not in the rules");
    assert.deepEqual(await readAlphaVantageEarnings(q({ closesAt: "2026-11-01T00:00:00Z" }), NOW), [], "already closed");
    assert.equal(f.urls.length, 0);
  } finally {
    f.restore();
    delete process.env[ALPHA_VANTAGE_ENV];
    resetAlphaVantage();
  }
});

test("a failed answer is remembered for an hour, so one bad ticker cannot spend the day", async () => {
  resetAlphaVantage();
  process.env[ALPHA_VANTAGE_ENV] = "fake";
  const f = stubFetch(() => new Response(JSON.stringify({ "Error Message": "Invalid API call." }), { status: 200 }));
  try {
    for (let i = 0; i < 10; i++) assert.deepEqual(await earningsHistory("ZZZZ", NOW + i * 60_000, true), []);
    assert.equal(f.urls.length, 1);
    await earningsHistory("ZZZZ", NOW + 3601_000, true);
    assert.equal(f.urls.length, 2);
  } finally {
    f.restore();
    delete process.env[ALPHA_VANTAGE_ENV];
    resetAlphaVantage();
  }
});

test("the daily budget holds, and an 'Information' answer stops all requests", async () => {
  resetAlphaVantage();
  process.env[ALPHA_VANTAGE_ENV] = "fake";
  let f = stubFetch(() => new Response(JSON.stringify({ symbol: "X", quarterlyEarnings: [] }), { status: 200 }));
  try {
    for (let i = 0; i < 30; i++) await earningsHistory(`A${String.fromCharCode(65 + i % 26)}${i >= 26 ? "Z" : ""}`, NOW, true);
    assert.equal(f.urls.length, DAILY.reader);
  } finally {
    f.restore();
  }
  resetAlphaVantage();
  f = stubFetch(() => new Response(JSON.stringify({ Information: "We have detected your API key as ... 25 requests per day." }), { status: 200 }));
  try {
    assert.deepEqual(await earningsHistory("IBM", NOW), []);
    assert.deepEqual(await earningsHistory("MSFT", NOW), []);
    assert.equal(f.urls.length, 1);
  } finally {
    f.restore();
    delete process.env[ALPHA_VANTAGE_ENV];
    resetAlphaVantage();
  }
});
