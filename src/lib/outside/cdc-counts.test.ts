import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCdcRead, matchCdcQuestion, mmwrWeekEnd, mmwrWeeksIn, parseNndss } from "./cdc-counts.ts";
import type { OutsideQuestion } from "./types.ts";

// From https://data.cdc.gov/resource/x9gk-5huc.json (2026-12-02), measles, pertussis and mpox rows for the US,
// weeks 42 to 46 of 2026, fields as served.
const ROWS = [
  { states: "U.S. Residents", year: "2026", week: "46", label: "Pertussis", m1: "116.0", m2: "1236.0", m3: "12860.0", m4: "30839.0", location2: "U.S. Residents", sort_order: "20264605321" },
  { states: "U.S. Residents", year: "2026", week: "46", label: "Mpox", m1: "17.0", m2: "88.0", m3: "1636.0", m4: "2309.0", location2: "U.S. Residents", sort_order: "20264604901" },
  { states: "U.S. Residents", year: "2026", week: "46", label: "Measles, Indigenous", m1: "257.0", m2: "299.0", m3: "5647.0", m4: "1638.0", location2: "U.S. Residents", sort_order: "20264604411" },
  { states: "U.S. Residents", year: "2026", week: "46", label: "Measles, Imported", m1: "1.0", m2: "8.0", m3: "85.0", m4: "130.0", location2: "U.S. Residents", sort_order: "20264604341" },
  { states: "U.S. Residents", year: "2026", week: "45", label: "Measles, Indigenous", m1: "90.0", m2: "288.0", m3: "5211.0", m4: "1613.0", location2: "U.S. Residents", sort_order: "20264504411" },
  { states: "U.S. Residents", year: "2026", week: "45", label: "Measles, Imported", m1_flag: "-", m2: "8.0", m3: "83.0", m4: "128.0", location2: "U.S. Residents", sort_order: "20264504341" },
  { states: "U.S. Residents", year: "2026", week: "44", label: "Measles, Indigenous", m1: "196.0", m2: "289.0", m3: "4991.0", m4: "1561.0", location2: "U.S. Residents", sort_order: "20264404411" },
  { states: "U.S. Residents", year: "2026", week: "44", label: "Measles, Imported", m1: "2.0", m2: "8.0", m3: "82.0", m4: "127.0", location2: "U.S. Residents", sort_order: "20264404341" },
  { states: "U.S. Residents", year: "2026", week: "43", label: "Measles, Indigenous", m1: "146.0", m2: "289.0", m3: "4628.0", m4: "1544.0", location2: "U.S. Residents", sort_order: "20264304411" },
  { states: "U.S. Residents", year: "2026", week: "43", label: "Measles, Imported", m1_flag: "-", m2: "8.0", m3: "77.0", m4: "126.0", location2: "U.S. Residents", sort_order: "20264304341" },
  { states: "U.S. Residents", year: "2026", week: "42", label: "Measles, Indigenous", m1: "119.0", m2: "289.0", m3: "4384.0", m4: "1508.0", location2: "U.S. Residents", sort_order: "20264204411" },
  { states: "U.S. Residents", year: "2026", week: "42", label: "Measles, Imported", m1_flag: "-", m2: "8.0", m3: "77.0", m4: "125.0", location2: "U.S. Residents", sort_order: "20264204341" },
  { states: "U.S. Residents", year: "2026", week: "42", label: "Pertussis", m1: "81.0", m2: "1236.0", m3: "11811.0", m4: "28766.0", location2: "U.S. Residents", sort_order: "20264205321" },
];

const NOW = Date.parse("2026-12-02T15:00:00Z");
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "kalshi", title: "Will there be more than 8000 measles cases in 2026?", category: "Health", closesAt: "2027-01-07T15:00:00Z",
  rules: "If CDC reports more than 8000 measles cases in 2026, then the market resolves to Yes.", outcomes: [{ label: "Yes", price: 0.12 }],
  ...over,
});

test("MMWR weeks", () => {
  assert.equal(mmwrWeekEnd(2026, 1), "2026-01-10");
  assert.equal(mmwrWeekEnd(2026, 46), "2026-11-21");
  assert.equal(mmwrWeekEnd(2025, 1), "2025-01-04");
  assert.equal(mmwrWeeksIn(2026), 52);
  assert.equal(mmwrWeeksIn(2020), 53);
});

test("NNDSS rows sum to a running total per week", () => {
  const w = parseNndss(ROWS, "measles");
  assert.equal(w.length, 5);
  assert.deepEqual(w[0], { year: 2026, week: 46, total: 5732, parts: { "Measles, Indigenous": 5647, "Measles, Imported": 85 } });
  assert.equal(w[4].total, 4461);
  const p = parseNndss(ROWS, "pertussis");
  assert.deepEqual(p.map((x) => [x.week, x.total]), [[46, 12860], [42, 11811]]);
  assert.deepEqual(parseNndss({ error: true }, "measles"), []);
  // A week with only one of the two measles labels is not a total.
  assert.equal(parseNndss(ROWS.filter((r) => !(r.week === "46" && r.label === "Measles, Imported")), "measles")[0].week, 45);
});

test("matching Kalshi's yearly count questions", () => {
  assert.deepEqual(matchCdcQuestion(q(), NOW), { disease: "measles", year: 2026, line: 8000 });
  assert.deepEqual(matchCdcQuestion({ title: "How many whooping cough cases this year?", rules: "", closesAt: "2027-01-10T15:00:00Z" }, NOW), { disease: "pertussis", year: 2026, line: null });
  // "This year" is the year now (a yearly question can close a few weeks into the next); a question closing far off is refused.
  assert.equal(matchCdcQuestion({ title: "How many whooping cough cases this year?", rules: "", closesAt: "2027-06-30T15:00:00Z" }, NOW), null);
  // A line that looks like a year is not the year.
  assert.deepEqual(matchCdcQuestion({ title: "Will measles cases exceed 2000 in 2025?", rules: "", closesAt: null }, NOW), { disease: "measles", year: 2025, line: 2000 });
  assert.deepEqual(matchCdcQuestion({ title: "Will there be more than 2,000 mpox cases in the US in 2026?", rules: "", closesAt: null }, NOW), { disease: "mpox", year: 2026, line: 2000 });
});

test("read: total, parts, pace, the line, the measure caution; no chance", () => {
  const read = buildCdcRead(q(), matchCdcQuestion(q(), NOW)!, parseNndss(ROWS, "measles"), NOW)!;
  assert.equal(read.id, "cdc-nndss-measles");
  assert.equal(read.chance, undefined);
  assert.equal(read.value, "5,732 through week 46 (ending 2026-11-21) (5,647 indigenous, 85 imported); about 318 a week over the last four weeks");
  assert.match(read.detail, /line is 8,000: 2,268 more cases to go/);
  assert.match(read.detail, /6 weeks left in the year, the year would end near 7,639/);
  assert.match(read.detail, /not the count on CDC's measles page/);
  assert.equal(buildCdcRead(q(), { disease: "measles", year: 2025, line: null }, parseNndss(ROWS, "measles"), NOW), null);
  const ranged = q({ title: "How many measles cases in 2026?", outcomes: [{ label: "5,000-5,999", price: 0.01 }, { label: "6,000-7,999", price: 0.6 }, { label: "8,000+", price: 0.39 }] });
  assert.match(buildCdcRead(ranged, matchCdcQuestion(ranged, NOW)!, parseNndss(ROWS, "measles"), NOW)!.detail, /in "5,000-5,999"/);
});

test("titles that must NOT match", () => {
  for (const t of [
    "What will the average number of measles cases be during the Trump Administration?",
    "Will Texas have more than 1000 measles cases in 2026?",
    "Measles outbreak declared in Canada by June?",
    "Will there be more than 25 bird flu cases in 2024?",
    "Will the US lose measles elimination status in 2026?",
    "New measles death in the US in 2026?",
    "Will there be over 125,000 new COVID-19 cases on Friday in the US?",
    "Measles cases in the week ending Dec 5, 2026?",
    "How many measles cases in March?",
    "Measles cases in January 2026?",
    "US measles cases by June 30?",
    "Will there be more than 10k mpox cases?",
    "Measles cases in 2025 vs 2026?",
  ]) assert.equal(matchCdcQuestion({ title: t, rules: "", closesAt: "2027-01-01T00:00:00Z" }, NOW), null, t);
});
