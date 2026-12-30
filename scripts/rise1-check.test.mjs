// rise1: the field check's arithmetic on made-up bars (scripts/rise1-check.mjs), and the fetcher's resume and stop.
import assert from "node:assert/strict";
import { test } from "node:test";
import { compareListing, sampleOf, verdictOf, yahooDays, sizeOf } from "./rise1-check.mjs";
import { reader } from "./rise1-fetch.mjs";

const y = (bars) => new Map(Object.entries(bars));
test("a day counts only where the closes agree; bands by price; volume within a tenth; splits after the read are undone", () => {
  const x = { d: ["2026-11-02", "2026-11-03", "2026-11-04", "2026-12-02"], c: [100, 100, 4, 100], high: [101, 102, 4.07, 1], volume: [1000, 1000, null, 5] };
  const other = y({ "2026-11-02": { h: 202, c: 200, v: 545 }, "2026-11-03": { h: 204, c: 220, v: 500 }, "2026-11-04": { h: 8.0, c: 8, v: 9 }, "2026-12-02": { h: 9, c: 200, v: 1 } });
  const r = compareListing(x, other, ["high", "volume"], 2);
  assert.deepEqual([r.days, r.closeApart], [3, 1]);
  assert.deepEqual([r.by.high.n, r.by.high.apart, r.by.high.under5], [2, 0, { n: 1, apart: 0 }]);
  assert.deepEqual([r.by.volume.n, r.by.volume.apart], [1, 0]);
});
test("the lines: enough days and listings, the share, and the share of bad listings", () => {
  const row = (n, apart) => ({ size: "x", by: { high: { n, apart, years: {}, under5: { n: 0, apart: 0 }, over5: { n, apart } } } });
  assert.equal(verdictOf(Array(150).fill(row(200, 4)), "high").verdict, "passed");
  assert.equal(verdictOf(Array(150).fill(row(200, 5)), "high").verdict, "failed");
  assert.equal(verdictOf(Array(149).fill(row(200, 0)), "high").verdict, "too few to tell");
  assert.equal(verdictOf([...Array(170).fill(row(1000, 0)), ...Array(30).fill(row(10, 5))], "high").verdict, "failed", "15% of listings are bad");
});
test("the sample is fixed by name and never holds a listing twice", () => {
  const five = Array.from({ length: 400 }, (_, i) => `A${i}`), long = five.slice(0, 150), held = new Set(five.slice(0, 390));
  const s = sampleOf(long, five, held);
  assert.deepEqual([s.long.length, s.five.length, new Set([...s.long, ...s.five]).size], [100, 200, 300]);
  assert.deepEqual(sampleOf(long.slice().reverse(), five.slice().reverse(), held), s);
});
test("Yahoo's stamp is read as the New York day; an empty close is no day", () => {
  const t = Date.parse("2026-11-02T14:30:00Z") / 1000;
  const m = yahooDays({ chart: { result: [{ timestamp: [t, t + 86400], indicators: { quote: [{ open: [1, 1], high: [1, 1], low: [1, 1], close: [1, null], volume: [1, 1] }] } }] } });
  assert.deepEqual([...m.keys()], ["2026-11-02"]);
  assert.deepEqual([999_999, 1e6, 1e8, null].map(sizeOf), ["under $1M", "$1M-10M", "over $100M", "no volume"]);
});
test("the fetcher waits for the window, and a refusal ends the run at once", async () => {
  let now = Date.parse("2026-12-30T04:15:00Z");
  const waits = [], base = { site: "https://x", secret: "s", now: () => now, log: () => {}, wait: async (ms) => { waits.push(ms); now += ms; } };
  const good = reader({ ...base, fetchFn: async () => new Response("ok") });
  assert.equal((await good.get("a=1")).toString(), "ok");
  assert.deepEqual([waits.length, new Date(now).toISOString().slice(11, 16)], [1, "04:30"]);
  let asked = 0;
  await assert.rejects(reader({ ...base, fetchFn: async () => { asked++; return new Response("", { status: 429 }); } }).get("a=1"), /the run stops/);
  assert.equal(asked, 1);
});
