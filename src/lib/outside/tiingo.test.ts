import { test } from "node:test";
import assert from "node:assert/strict";
import { LIMITS, TIINGO_ENV, cleanTicker, parseBars, parseMeta, resetTiingo, tiingoDaily, tiingoMeta, tiingoStopped } from "./tiingo.ts";

// Shaped as https://www.tiingo.com/documentation/end-of-day documents the meta and prices answers (no token was
// available, so these are built from the documented field names, not captured).
const META = { ticker: "lehmq", name: "Lehman Brothers Holdings Inc", exchangeCode: "PINK", description: "…", startDate: "1994-05-31", endDate: "2012-03-07" };
const BARS = [
  { date: "2008-09-12T00:00:00.000Z", close: 3.65, high: 4.22, low: 3.4, open: 4.07, volume: 222342000, adjClose: 3.65, adjHigh: 4.22, adjLow: 3.4, adjOpen: 4.07, adjVolume: 222342000, divCash: 0, splitFactor: 1 },
  { date: "2008-09-11T00:00:00.000Z", close: 4.22, high: 6, low: 3.17, open: 5.4, volume: 494124000, adjClose: 4.22, adjHigh: 6, adjLow: 3.17, adjOpen: 5.4, adjVolume: 494124000, divCash: 0, splitFactor: 1 },
  { date: "bad", close: 1 },
  { date: "2008-09-15T00:00:00.000Z", close: null },
];

const FAKE = "test-token-not-real";

function withFetch(fn: (url: string, init?: RequestInit) => Response) {
  const real = globalThis.fetch;
  const seen: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    seen.push({ url, init });
    return fn(url, init);
  }) as typeof fetch;
  return { seen, restore: () => { globalThis.fetch = real; } };
}

test("meta and bars parse; odd shapes give nothing", () => {
  assert.deepEqual(parseMeta(META), { ticker: "LEHMQ", name: "Lehman Brothers Holdings Inc", exchange: "PINK", startDate: "1994-05-31", endDate: "2012-03-07" });
  assert.equal(parseMeta({ detail: "Not found." }), null);
  assert.equal(parseMeta([]), null);
  assert.equal(parseMeta(null), null);
  const bars = parseBars(BARS);
  assert.deepEqual(bars.map((b) => b.date), ["2008-09-11", "2008-09-12"]);
  assert.equal(bars[1].close, 3.65);
  assert.deepEqual(parseBars({ detail: "Error" }), []);
  assert.equal(cleanTicker("brk.b"), "BRK.B");
  assert.equal(cleanTicker("A B"), null);
  assert.equal(cleanTicker("../x"), null);
});

test("no token: nothing is requested", async () => {
  resetTiingo();
  delete process.env[TIINGO_ENV];
  const f = withFetch(() => new Response("[]"));
  try {
    assert.equal(await tiingoMeta("AAPL"), null);
    assert.deepEqual(await tiingoDaily("AAPL", "2020-01-01", "2020-02-01"), []);
    assert.equal(f.seen.length, 0);
  } finally {
    f.restore();
  }
});

test("token goes in the header, never the URL; answers are cached", async () => {
  resetTiingo();
  process.env[TIINGO_ENV] = FAKE;
  const f = withFetch(() => new Response(JSON.stringify(BARS), { status: 200 }));
  try {
    const now = Date.parse("2026-12-02T12:00:00Z");
    const a = await tiingoDaily("LEHMQ", "2008-09-01", "2008-09-30", now);
    const b = await tiingoDaily("LEHMQ", "2008-09-01", "2008-09-30", now + 60_000);
    assert.equal(a.length, 2);
    assert.deepEqual(a, b);
    assert.equal(f.seen.length, 1);
    assert.ok(!f.seen[0].url.includes(FAKE));
    assert.equal((f.seen[0].init?.headers as Record<string, string>).Authorization, `Token ${FAKE}`);
    assert.ok(!JSON.stringify(a).includes(FAKE));
  } finally {
    f.restore();
    delete process.env[TIINGO_ENV];
  }
});

test("a 429 stops all further requests; the hourly budget is kept", async () => {
  resetTiingo();
  process.env[TIINGO_ENV] = FAKE;
  let f = withFetch(() => new Response("Too many", { status: 429 }));
  try {
    assert.equal(await tiingoMeta("AAPL"), null);
    assert.ok(tiingoStopped());
    assert.equal(await tiingoMeta("MSFT"), null);
    assert.equal(f.seen.length, 1);
  } finally {
    f.restore();
  }
  resetTiingo();
  f = withFetch(() => new Response(JSON.stringify(META), { status: 200 }));
  try {
    const now = Date.parse("2026-12-02T12:00:00Z");
    for (let i = 0; i < LIMITS.perHour + 5; i++) await tiingoMeta(`T${i}`, now);
    assert.equal(f.seen.length, LIMITS.perHour);
  } finally {
    f.restore();
    delete process.env[TIINGO_ENV];
  }
});
