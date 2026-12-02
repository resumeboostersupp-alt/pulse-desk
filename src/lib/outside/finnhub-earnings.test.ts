import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FINNHUB_ENV,
  buildFinnhubReads,
  nextReport,
  parseCalendar,
  parsePastReports,
  parseRatings,
  readFinnhubEarnings,
  resetFinnhub,
} from "./finnhub-earnings.ts";
import type { OutsideQuestion } from "./types.ts";

// Fixtures shaped exactly as Finnhub's documented sample answers (https://finnhub.io/static/swagger.json,
// "sampleResponse" of /calendar/earnings, /stock/earnings and /stock/recommendation), with the symbol and dates
// changed. No key was available, so none of this was captured from a live answer.
const CAL = { earningsCalendar: [
  { date: "2026-12-04", epsActual: null, epsEstimate: 1.0213, hour: "bmo", quarter: 3, revenueActual: null, revenueEstimate: 34500000000, symbol: "KR", year: 2026 },
  { date: "2027-03-05", epsActual: null, epsEstimate: 1.2, hour: "bmo", quarter: 4, revenueActual: null, revenueEstimate: 1, symbol: "KR", year: 2026 },
  { date: "nope", symbol: "KR" },
  { date: "2026-12-04", epsEstimate: 9, hour: "amc", symbol: "OTHER" },
] };
const PAST = [
  { actual: 1.04, estimate: 0.9983, period: "2026-08-31", quarter: 2, surprise: 0.0417, surprisePercent: 4.177, symbol: "KR", year: 2026 },
  { actual: 1.49, estimate: 1.4531, period: "2026-05-31", quarter: 1, surprise: 0.0369, surprisePercent: 2.5394, symbol: "KR", year: 2026 },
  { actual: 1.12, estimate: 1.1345, period: "2026-02-28", quarter: 4, surprise: -0.0145, surprisePercent: -1.278, symbol: "KR", year: 2025 },
  { actual: 0.98, estimate: 0.9741, period: "2025-11-30", quarter: 3, surprise: 0.0059, surprisePercent: 0.6057, symbol: "KR", year: 2025 },
];
const REC = [
  { buy: 12, hold: 9, period: "2026-12-01", sell: 1, strongBuy: 5, strongSell: 0, symbol: "KR" },
  { buy: 11, hold: 10, period: "2026-11-01", sell: 1, strongBuy: 5, strongSell: 0, symbol: "KR" },
  { buy: 10, hold: 11, period: "2026-09-01", sell: 2, strongBuy: 4, strongSell: 0, symbol: "KR" },
];
const NOW = Date.parse("2026-12-02T15:00:00Z");
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket",
  title: "Will Kroger (KR) beat quarterly earnings?",
  category: "Business",
  closesAt: "2026-12-05T00:00:00Z",
  rules: "This market resolves to Yes if Kroger reports non-GAAP EPS greater than $1.02 for the relevant quarter.",
  outcomes: [{ label: "Yes", price: 0.8 }],
  ...over,
});

test("documented shapes parse; anything else gives nothing", () => {
  const cal = parseCalendar(CAL, "KR");
  assert.deepEqual(cal.map((r) => r.date), ["2026-12-04", "2027-03-05"]);
  assert.equal(cal[0].hour, "bmo");
  assert.deepEqual(parseCalendar({ error: "You don't have access to this resource." }, "KR"), []);
  assert.deepEqual(parseCalendar("<html>", "KR"), []);
  const past = parsePastReports(PAST);
  assert.equal(past.length, 4);
  assert.equal(past[0].period, "2026-08-31");
  assert.deepEqual(parsePastReports({ error: "x" }), []);
  assert.deepEqual(parsePastReports([{ actual: null, estimate: 1, period: "2026-01-01" }]), []);
  assert.equal(parseRatings(REC)[0].period, "2026-12-01");
  assert.deepEqual(parseRatings([{ period: "2026-12-01", buy: -1, hold: 0, sell: 0, strongBuy: 0, strongSell: 0 }]), []);
  assert.deepEqual(parseRatings(null), []);
});

test("the next report is the one this question is about", () => {
  const cal = parseCalendar(CAL, "KR");
  assert.equal(nextReport(cal, NOW, "2026-12-05T00:00:00Z")?.date, "2026-12-04");
  // A question closing before December 4 minus three days of slack: none.
  assert.equal(nextReport(cal.slice(1), NOW, "2026-12-05T00:00:00Z"), null);
});

test("reads: forecast and day, beat count, ratings; never a chance", () => {
  const reads = buildFinnhubReads({ symbol: "KR", question: q(), calendar: parseCalendar(CAL, "KR"), past: parsePastReports(PAST), ratings: parseRatings(REC), now: NOW });
  assert.equal(reads.length, 3);
  for (const r of reads) {
    assert.equal(r.chance, undefined);
    assert.equal(r.chanceFor, undefined);
    assert.equal(r.id, "finnhub-earnings");
    assert.ok(r.url.startsWith("https://widget.finnhub.io/widgets/"));
    assert.ok(!/api\/v1|token/i.test(r.url));
  }
  assert.match(reads[0].value, /Friday, December 4, 2026, before the market opens; forecast \$1\.02 a share/);
  assert.match(reads[0].detail, /question's own bar is \$1\.02, the same as Finnhub's forecast/);
  assert.equal(reads[1].value, "beat 3 of 4");
  assert.match(reads[2].value, /^63% buy of 27/);
  assert.match(reads[2].detail, /September 2026\) 52% said buy/);
});

test("no key: nothing is asked; with a key the key is sent only in the header", async () => {
  const real = globalThis.fetch;
  const seen: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    seen.push({ url, init });
    const body = url.includes("/calendar/") ? CAL : url.includes("/stock/earnings") ? PAST : REC;
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  try {
    resetFinnhub();
    delete process.env[FINNHUB_ENV];
    assert.deepEqual(await readFinnhubEarnings(q(), NOW), []);
    assert.equal(seen.length, 0);
    process.env[FINNHUB_ENV] = "fake-key-for-test";
    const reads = await readFinnhubEarnings(q(), NOW);
    assert.equal(reads.length, 3);
    assert.equal(seen.length, 3);
    for (const s of seen) {
      assert.ok(!s.url.includes("fake-key-for-test"));
      assert.equal((s.init?.headers as Record<string, string>)["X-Finnhub-Token"], "fake-key-for-test");
    }
    assert.ok(!JSON.stringify(reads).includes("fake-key-for-test"));
    // Cached: a second read asks nothing more.
    await readFinnhubEarnings(q(), NOW + 60_000);
    assert.equal(seen.length, 3);
    // Not an earnings question, a ticker-less title or a closed question: nothing.
    assert.deepEqual(await readFinnhubEarnings(q({ title: "Will Kroger (KR) mention tariffs on the earnings call?" }), NOW), []);
    assert.deepEqual(await readFinnhubEarnings(q({ title: "Will Kroger beat earnings?" }), NOW), []);
    assert.deepEqual(await readFinnhubEarnings(q({ closesAt: "2026-12-01T00:00:00Z" }), NOW), []);
    // Must NOT match: revenue questions, two tickers, or a company name the rules do not carry.
    assert.deepEqual(await readFinnhubEarnings(q({ title: "Will Kroger (KR) beat revenue in quarterly earnings?" }), NOW), []);
    assert.deepEqual(await readFinnhubEarnings(q({ title: "Will Kroger (KR) or Albertsons (ACI) beat earnings?" }), NOW), []);
    assert.deepEqual(await readFinnhubEarnings(q({ title: "Will Walmart (KR) beat quarterly earnings?" }), NOW), []);
    assert.equal(seen.length, 3, "none of these asked Finnhub anything");
  } finally {
    globalThis.fetch = real;
    delete process.env[FINNHUB_ENV];
    resetFinnhub();
  }
});

test("a 429 stops the reader; a thrown fetch gives []", async () => {
  const real = globalThis.fetch;
  let n = 0;
  globalThis.fetch = (async () => { n++; return new Response("limit", { status: 429 }); }) as typeof fetch;
  try {
    resetFinnhub();
    process.env[FINNHUB_ENV] = "fake";
    assert.deepEqual(await readFinnhubEarnings(q(), NOW), []);
    const after = n;
    assert.deepEqual(await readFinnhubEarnings(q({ title: "Will Costco (COST) beat quarterly earnings?", rules: "Costco non-GAAP EPS" }), NOW), []);
    assert.equal(n, after);
    resetFinnhub();
    globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;
    assert.deepEqual(await readFinnhubEarnings(q(), NOW), []);
  } finally {
    globalThis.fetch = real;
    delete process.env[FINNHUB_ENV];
    resetFinnhub();
  }
});
