import { test } from "node:test";
import assert from "node:assert/strict";
import { buildClimateRead, climateShares, daysBetween, parseStnData, sameSeason } from "./climatology.ts";
import climatologyReader from "./climatology.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from POST data.rcc-acis.org/StnData {"sid":"KNYC","elems":[{"name":"maxt"}]} (2026-12-01): Central Park
// highs for December 8–22 of 2023–2025, plus a missing and a flagged value.
const BODY = { meta: { name: "NY CITY CENTRAL PARK", state: "NY" }, data: [
  ["2023-12-08", "51"], ["2023-12-09", "59"], ["2023-12-10", "61"], ["2023-12-11", "50"], ["2023-12-12", "44"], ["2023-12-13", "47"], ["2023-12-14", "41"], ["2023-12-15", "58"], ["2023-12-16", "54"], ["2023-12-17", "59"], ["2023-12-18", "62"], ["2023-12-19", "44"], ["2023-12-20", "46"], ["2023-12-21", "42"], ["2023-12-22", "37"],
  ["2024-12-08", "55"], ["2024-12-09", "51"], ["2024-12-10", "50"], ["2024-12-11", "60"], ["2024-12-12", "41"], ["2024-12-13", "33"], ["2024-12-14", "34"], ["2024-12-15", "41"], ["2024-12-16", "52"], ["2024-12-17", "59"], ["2024-12-18", "53"], ["2024-12-19", "45"], ["2024-12-20", "37"], ["2024-12-21", "33"], ["2024-12-22", "21"],
  ["2025-12-08", "38"], ["2025-12-09", "35"], ["2025-12-10", "47"], ["2025-12-11", "41"], ["2025-12-12", "35"], ["2025-12-13", "41"], ["2025-12-14", "33"], ["2025-12-15", "29"], ["2025-12-16", "32"], ["2025-12-17", "47"], ["2025-12-18", "50"], ["2025-12-19", "58"], ["2025-12-20", "38"], ["2025-12-21", "46"], ["2025-12-22", "39"],
  ["2025-12-23", "M"], ["2025-12-24", "45A"],
] };

const NOW = Date.parse("2026-12-01T20:00:00Z");
const OUTCOMES = [{ label: "39° or below", price: 0.2 }, { label: "40° to 41°", price: 0.1 }, { label: "42° to 49°", price: 0.4 }, { label: "50° or above", price: 0.3 }];
const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({
  venue: "kalshi", title: "Highest temperature in NYC on Dec 15, 2026?", category: "Climate and Weather", closesAt: "2026-12-16T04:59:00Z",
  rules: "If the highest temperature recorded in Central Park, New York for December 15, 2026 as reported by the National Weather Service's Climatological Report (Daily), is 50° or above, then the market resolves to Yes.",
  outcomes: OUTCOMES, ...over,
});

test("station data parses, dropping missing and flagged values", () => {
  const r = parseStnData(BODY);
  assert.equal(r.size, 45);
  assert.equal(r.get("2024-12-22"), 21);
  assert.equal(r.has("2025-12-23"), false);
  assert.equal(r.has("2025-12-24"), false);
  assert.equal(parseStnData({ error: "Unknown sid" }).size, 0);
});

test("same-season readings and range shares", () => {
  const values = sameSeason(parseStnData(BODY), "2026-12-15", 2025, 3, 7);
  assert.equal(values.length, 45);
  assert.equal(sameSeason(parseStnData(BODY), "2026-12-15", 2025, 3, 1).length, 9);
  const shares = climateShares(OUTCOMES, values)!;
  assert.deepEqual(shares.map((s) => s.count), [14, 5, 9, 17]);
  assert.equal(shares.reduce((a, s) => a + s.count, 0), 45);
  assert.equal(climateShares([{ label: "Yes" }], values), null);
  assert.equal(daysBetween("2026-12-01", "2026-12-15"), 14);
  // February 29 falls back to February 28 in other years.
  assert.equal(sameSeason(new Map([["2025-02-28", 40]]), "2028-02-29", 2025, 1, 0).length, 1);
});

const values450 = Array.from({ length: 450 }, (_, i) => 30 + (i % 30));
const input = (date: string) => ({ question: q({}), kind: "high" as const, stationName: "Central Park, New York", stationId: "KNYC", date, today: "2026-12-01", note: null, values: values450, firstYear: 1996, lastYear: 2025, now: NOW });

test("a chance only for a day more than a week ahead, on the most common range", () => {
  const far = buildClimateRead(input("2026-12-15"))!;
  // 30..59 evenly: 39 or below has 10 of 30 values, 42-49 has 8, 50+ has 10, 40-41 has 2. Ties go to the first listed.
  assert.equal(far.chanceFor, "39° or below");
  assert.ok(Math.abs(far.chance! - 10 / 30) < 1e-9);
  assert.match(far.method!, /historical frequency for this time of year/);
  const near = buildClimateRead(input("2026-12-06"))!;
  assert.equal(near.chance, undefined);
  assert.match(near.detail, /no chance is given/);
  assert.equal(buildClimateRead({ ...input("2026-12-15"), values: values450.slice(0, 100) }), null);
});

test("questions the reader must leave alone", async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { calls++; throw new Error("no network in tests"); }) as typeof fetch;
  try {
    for (const over of [
      { title: "Highest temperature in NYC on Dec 3, 2026?" }, // two days ahead: forecasts' business
      { title: "Highest temperature in London on Dec 20, 2026?" },
      { title: "Will December 2026 be the hottest on record?" },
      { title: "Highest temperature in NYC in December?" },
    ]) assert.deepEqual(await climatologyReader(q(over), NOW), [], over.title);
    assert.equal(calls, 0);
    // A matching question with a failing fetch returns nothing rather than throwing.
    assert.deepEqual(await climatologyReader(q({}), NOW), []);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});
