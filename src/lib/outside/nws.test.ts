import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dateInText, dayInRules, durationHours, gridTemp, localDate, matchTempQuestion, observedDetail, parseClimateReport, parseRange, rangeHolding,
} from "./nws.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from api.weather.gov/gridpoints/OKX/34,45 (2026-12-01).
const GRID = `{"properties": {"updateTime": "2026-12-01T18:20:27+00:00", "maxTemperature": {"uom": "wmoUnit:degC", "values": [{"validTime": "2026-12-01T12:00:00+00:00/PT13H", "value": 8.88888888888889}, {"validTime": "2026-12-02T12:00:00+00:00/PT13H", "value": 9.444444444444445}, {"validTime": "2026-12-03T12:00:00+00:00/PT13H", "value": 12.777777777777779}]}, "minTemperature": {"uom": "wmoUnit:degC", "values": [{"validTime": "2026-12-01T12:00:00+00:00/PT2H", "value": 4.444444444444445}, {"validTime": "2026-12-02T00:00:00+00:00/PT14H", "value": 2.7777777777777777}, {"validTime": "2026-12-03T00:00:00+00:00/PT14H", "value": 3.3333333333333335}]}}}`;

// Trimmed from api.weather.gov/products (CLINYC, 4:36 PM, same-day report).
const CLI_TODAY = `CDUS41 KOKX 012136
CLINYC

CLIMATE REPORT
NATIONAL WEATHER SERVICE NEW YORK, NY
436 PM EST TUE DEC 01 2026

...THE CENTRAL PARK NY CLIMATE SUMMARY FOR DECEMBER 1 2026...
VALID TODAY AS OF 0400 PM LOCAL TIME.

WEATHER ITEM   OBSERVED TIME   RECORD YEAR NORMAL DEPARTURE LAST
TEMPERATURE (F)
 TODAY
  MAXIMUM         49    259 PM  70    2006  49      0       43
  MINIMUM         42    806 AM   8    1875  38      4       34
  AVERAGE         46                        43      3       39

PRECIPITATION (IN)
  TODAY            0.00          1.72 1920   0.14  -0.14     0.00
`;

// Trimmed from CLIMDW issued 12:35 AM for the day before (final).
const CLI_FINAL = `CLIMDW

CLIMATE REPORT
NATIONAL WEATHER SERVICE CHICAGO IL
1235 AM CST TUE DEC 01 2026

...THE CHICAGO-MIDWAY CLIMATE SUMMARY FOR NOVEMBER 30 2026...

TEMPERATURE (F)
 YESTERDAY
  MAXIMUM         42   2:53 PM  66    1962  43     -1       34
  MINIMUM         31   6:06 AM  -1    1929  30      1       20

PRECIPITATION (IN)
`;

const NOW = Date.parse("2026-12-01T22:00:00Z");
const OUTCOMES = [
  { label: "46° or below", price: 0.05 }, { label: "47° to 48°", price: 0.3 }, { label: "49° to 50°", price: 0.4 }, { label: "51° or above", price: 0.25 },
];
const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({
  venue: "kalshi", title: "Highest temperature in NYC on Dec 2, 2026?", category: "Climate and Weather", closesAt: "2026-12-03T04:59:00Z",
  rules: "If the highest temperature recorded in Central Park, New York for December 2, 2026 as reported by the National Weather Service's Climatological Report (Daily), is between 47-48°, then the market resolves to Yes.",
  outcomes: OUTCOMES, ...over,
});

test("temperature ranges parse from Kalshi and Polymarket wording", () => {
  assert.deepEqual(parseRange("47° to 48°"), { lo: 47, hi: 48 });
  assert.deepEqual(parseRange("48-49°F"), { lo: 48, hi: 49 });
  assert.deepEqual(parseRange("52° or above"), { lo: 52, hi: Infinity });
  assert.deepEqual(parseRange("47°F or below"), { lo: -Infinity, hi: 47 });
  assert.deepEqual(parseRange("-5° to -3°"), { lo: -5, hi: -3 });
  assert.deepEqual(parseRange("<45°"), { lo: -Infinity, hi: 44 });
  assert.equal(parseRange("12°C"), null);
  assert.equal(parseRange("Yes"), null);
  assert.equal(rangeHolding(OUTCOMES, 48.6), "49° to 50°");
  assert.equal(rangeHolding(OUTCOMES, 44), "46° or below");
  assert.equal(rangeHolding([{ label: "Yes" }, { label: "No" }], 48), null);
});

test("a Kalshi NYC high question matches Central Park on the stated date", () => {
  const m = matchTempQuestion(q({}), NOW);
  assert.ok(m);
  assert.equal(m.kind, "high");
  assert.equal(m.station.id, "KNYC");
  assert.equal(m.date, "2026-12-02");
  assert.equal(m.note, null);
  const low = matchTempQuestion(q({ title: "Lowest temperature in NYC today?", rules: "lowest temperature recorded in Central Park, New York for December 1, 2026" }), NOW);
  assert.equal(low?.kind, "low");
  assert.equal(low?.date, "2026-12-01");
});

test("questions that are not a named station's high or low are left alone", () => {
  assert.equal(matchTempQuestion(q({ title: "Will NYC see snow on Dec 2?" }), NOW), null);
  assert.equal(matchTempQuestion(q({ title: "Highest temperature in London on Dec 2?", rules: "Heathrow" }), NOW), null);
  assert.equal(matchTempQuestion(q({ title: "Highest temperature in NYC on Dec 2?", rules: "as measured at JFK Airport" }), NOW), null);
  // Chicago has two stations here; with neither named the question is skipped.
  assert.equal(matchTempQuestion(q({ title: "Highest temperature in Chicago on Dec 2?", rules: "per the NWS" }), NOW), null);
  assert.equal(matchTempQuestion(q({ title: "Highest temperature in Chicago on Dec 2?", rules: "recorded at Chicago Midway" }), NOW)?.station.id, "KMDW");
  assert.equal(matchTempQuestion(q({ title: "Highest temperature in NYC and Miami?" }), NOW), null);
  assert.equal(matchTempQuestion(q({ title: "Highest temperature in NYC on Dec 2? (°C)" }), NOW), null);
  // One-station city with no station named: matched, with a note saying so.
  assert.match(matchTempQuestion(q({ title: "Highest temperature in Denver on Dec 2?", rules: "per the NWS" }), NOW)?.note ?? "", /assumes Denver International/);
});

test("dates are read from text with the nearest year", () => {
  assert.equal(dateInText("for December 2, 2026", "2026-12-01"), "2026-12-02");
  assert.equal(dateInText("on Jan 3", "2026-12-30"), "2027-01-03");
  assert.equal(dateInText("on 2026-12-04 local", "2026-12-01"), "2026-12-04");
  assert.equal(dateInText("decided 5 times", "2026-12-01"), null);
  assert.equal(localDate("2026-12-03T04:59:00Z", "America/New_York"), "2026-12-02");
});

test("the grid forecast picks the period centred on the date", () => {
  assert.equal(durationHours("PT13H"), 13);
  assert.equal(durationHours("P1DT18H"), 42);
  const body = JSON.parse(GRID);
  const high = gridTemp(body, "high", "2026-12-02", "America/New_York");
  assert.ok(high);
  assert.equal(Math.round(high.f), 49);
  const low = gridTemp(body, "low", "2026-12-02", "America/New_York");
  assert.equal(Math.round(low?.f ?? 0), 37);
  assert.equal(gridTemp(body, "high", "2026-12-09", "America/New_York"), null);
  assert.equal(gridTemp({}, "high", "2026-12-02", "America/New_York"), null);
});

test("climate reports parse as same-day or final", () => {
  const today = parseClimateReport(CLI_TODAY);
  assert.deepEqual(today, { date: "2026-12-01", high: 49, low: 42, final: false, asOfTime: "4:00 PM" });
  const final = parseClimateReport(CLI_FINAL);
  assert.deepEqual(final, { date: "2026-11-30", high: 42, low: 31, final: true, asOfTime: null });
  assert.equal(parseClimateReport("no report here"), null);
  assert.match(observedDetail("high", OUTCOMES, 49, false), /below 49° are already out/);
  assert.match(observedDetail("high", OUTCOMES, 49, true), /"49° to 50°"/);
});

test("review: averages, records, months, years, same-named towns and undated titles are left alone", () => {
  const none = (title: string, rules = "per the NWS at Denver International Airport") => matchTempQuestion(q({ title, rules }), NOW);
  assert.equal(none("Average high temperature in Denver this month?"), null);
  assert.equal(none("Will the max temperature in Denver exceed 100° this year?"), null);
  assert.equal(none("Will Denver set a record high temperature on Dec 2?"), null);
  assert.equal(none("Highest temperature in Denver in December?"), null);
  assert.equal(none("Highest temperature in Philadelphia, Mississippi on Dec 2?", "per the NWS"), null);
  // No date in the title or rules: the close time is not trusted to name the day.
  assert.equal(none("Highest temperature in Denver today?", "per the NWS"), null);
  // Still matched: a dated title ending in the year, and "today" with the date in the rules.
  assert.equal(none("Highest temperature in Denver on Dec 2, 2026?")?.date, "2026-12-02");
  assert.equal(none("Highest temperature in Denver today?", "at Denver International Airport for December 1, 2026")?.date, "2026-12-01");
  assert.equal(none("Highest temperature in Denver, Colorado on Dec 2?")?.station.id, "KDEN");
});

test("review: a report for today is never marked final when its as-of line has another wording", () => {
  const odd = CLI_TODAY.replace("VALID TODAY AS OF 0400 PM LOCAL TIME.", "VALID AS OF 4 PM.");
  assert.equal(parseClimateReport(odd)?.final, false);
});

test("audit 2026-12-01: with no date in the title, rules naming two days are not read by their first date", () => {
  // The first date here is when the report is issued, not the day the question is about.
  const rules = "Settles on the climate report issued December 4, 2026 for the previous day, December 3, 2026, at Central Park.";
  assert.equal(matchTempQuestion(q({ title: "Highest temperature in NYC tomorrow?", rules }), NOW), null);
  // "for <date>" names the day when the other dates are the close or the report.
  const kalshi = "If the highest temperature recorded in Central Park, New York for December 3, 2026 as reported by the National Weather Service's Climatological Report (Daily) is between 47-48°, the market resolves to Yes. The market closes December 4, 2026 at 10:00 AM ET.";
  assert.equal(matchTempQuestion(q({ title: "Highest temperature in NYC tomorrow?", rules: kalshi }), NOW)?.date, "2026-12-03");
  assert.equal(dayInRules("for December 2, 2026", "2026-12-01"), "2026-12-02");
  assert.equal(dayInRules("issued December 4, 2026; closes December 5, 2026", "2026-12-01"), null);
  // Verifier 2026-12-01: "closes on <next day>" must not cancel "for <day>"; "on <day>" alone still counts.
  assert.equal(dayInRules("recorded for December 3, 2026 ... The market closes on December 4, 2026.", "2026-12-01"), "2026-12-03");
  assert.equal(dayInRules("The high at Central Park on Dec 3, 2026 per the report issued Dec 4, 2026.", "2026-12-01"), "2026-12-03");
  assert.equal(dayInRules("Opens on December 2, 2026 and closes on December 4, 2026.", "2026-12-01"), null);
  // A dated title still wins over the rules.
  assert.equal(matchTempQuestion(q({ title: "Highest temperature in NYC on Dec 2, 2026?", rules }), NOW)?.date, "2026-12-02");
});

test("audit 2026-12-01: live Polymarket temperature questions (METAR, tenths of a degree Celsius) are left alone", () => {
  // They settle on hourly airport observations converted from Celsius, not on the climate report these readers use.
  const rules = "This market will resolve to the temperature range that contains the highest temperature reported at LaGuardia Airport (KLGA) on 2 Dec '26. The qualifying value is the highest temperature reported in the hourly temperature remark of any routine (METAR) observation for LaGuardia Airport (KLGA) on that date, in tenths of a degree Celsius as reported.";
  assert.equal(matchTempQuestion(q({ venue: "polymarket", title: "Highest temperature in NYC on December 2?", rules, outcomes: [{ label: "48-49°F", price: 0.3 }, { label: "50-51°F", price: 0.67 }] }), NOW), null);
});
