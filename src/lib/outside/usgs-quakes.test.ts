import { test } from "node:test";
import assert from "node:assert/strict";
import { buildQuakeRead, deadline, magnitudes, matchQuakeQuestion, parseCount, parseQuakes, poissonAtLeastOne, rulesWindow, yesLabel } from "./usgs-quakes.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=2026-11-01&minmagnitude=6 (2026-12-01).
const QUERY = { type: "FeatureCollection", metadata: { generated: 1796175714000, status: 200, api: "2.8.4", count: 2 }, features: [
  { type: "Feature", properties: { mag: 6, place: "287 km ESE of Attu Station, Alaska", time: 1796008370907, url: "https://earthquake.usgs.gov/earthquakes/eventpage/us6000uee7" }, id: "us6000uee7" },
  { type: "Feature", properties: { mag: 6.8, place: "4 km ESE of Nueva Palestina, Mexico", time: 1796045761024, url: "https://earthquake.usgs.gov/earthquakes/eventpage/us6000uei4" }, id: "us6000uei4" },
] };
// From the count endpoint, minmagnitude=7, 1995-01-01 to 2025-01-01.
const COUNT = { count: 452, maxAllowed: 20000 };

const RULES = "This market will resolve to \"Yes\" if an earthquake of magnitude 7.0 or higher occurs anywhere in the world between December 1, 2026, 12:00 PM ET and December 31, 2026, 11:59 PM ET, as reported by the United States Geological Survey (USGS). Otherwise, this market will resolve to \"No\".";
const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({
  venue: "polymarket", title: "7.0+ earthquake by December 31?", category: "Science", closesAt: "2027-01-01T04:59:00Z", rules: RULES, outcomes: [{ label: "7.0+ earthquake by December 31?", price: 0.6 }], ...over,
});
const NOW = Date.parse("2026-12-01T20:00:00Z");

test("USGS bodies parse", () => {
  assert.equal(parseCount(COUNT), 452);
  assert.equal(parseCount({ error: "bad" }), null);
  assert.equal(parseCount("<html>"), null);
  const quakes = parseQuakes(QUERY);
  assert.equal(quakes.length, 2);
  assert.equal(quakes[0].mag, 6.8);
  assert.equal(parseQuakes({}).length, 0);
});

test("windows, deadlines and magnitudes read from rules", () => {
  const w = rulesWindow(RULES);
  assert.ok(w);
  assert.equal(new Date(w.start).toISOString(), "2026-12-01T17:00:00.000Z");
  assert.equal(new Date(w.end).toISOString(), "2027-01-01T04:59:00.000Z");
  assert.equal(rulesWindow("resolves Yes if one happens by December 31, 2026."), null);
  assert.equal(new Date(deadline("happens by June 30, 2026")!).toISOString(), "2026-07-01T03:59:59.000Z");
  assert.deepEqual(magnitudes("magnitude 7.0 or higher"), [7]);
  assert.deepEqual(magnitudes("Megaquake (8.0+) by June?"), [8]);
  assert.deepEqual(magnitudes("Bitcoin above $1.5+ by June"), []);
});

test("a worldwide magnitude question matches", () => {
  const m = matchQuakeQuestion(q({}));
  assert.ok(m);
  assert.equal(m.minMag, 7);
  assert.equal(m.kind, "any");
  assert.equal(new Date(m.start!).toISOString(), "2026-12-01T17:00:00.000Z");
  const count = matchQuakeQuestion(q({ title: "How many 7.0+ earthquakes in 2026?", rules: "Resolves to the number of earthquakes of magnitude 7.0 or higher anywhere in the world in 2026 per the USGS.", outcomes: [{ label: "10-14", price: 0.4 }, { label: "15+", price: 0.3 }] }));
  assert.ok(count);
  assert.equal(count.kind, "count");
});

test("questions that must not match", () => {
  for (const over of [
    { title: "7.0+ earthquake in Japan by December 31?" },
    { title: "Will California have a 6.5+ earthquake in 2026?", rules: RULES.replace("anywhere in the world", "in California") },
    { title: "Earthquake death toll above 1,000 in 2026?" },
    { title: "San Jose Earthquakes vs. LA Galaxy", category: "Sports" },
    { title: "7.0+ earthquake by December 31?", rules: RULES.replace("United States Geological Survey (USGS)", "the Japan Meteorological Agency") },
    { title: "7.0+ earthquake by December 31?", rules: RULES.replace("7.0", "6.5") },
    { title: "Megaquake by December 31?" },
    { title: "Tsunami warning issued for Hawaii in December?" },
    { title: "Will Bitcoin crash like an earthquake?" },
  ]) assert.equal(matchQuakeQuestion(q(over)), null, over.title);
});

test("Poisson arithmetic", () => {
  assert.equal(poissonAtLeastOne(0, 1), 0);
  assert.ok(Math.abs(poissonAtLeastOne(15, 30 / 365.25) - (1 - Math.exp(-15 * 30 / 365.25))) < 1e-12);
  assert.ok(Math.abs(poissonAtLeastOne(1, 1) - 0.6321) < 1e-4);
});

test("a chance only when none has happened yet and a day or more is left", () => {
  const question = q({});
  const match = matchQuakeQuestion(question)!;
  const read = buildQuakeRead({ question, match, now: NOW, thirtyYearCount: 452, soFar: 0, largest: [] });
  assert.ok(read);
  assert.equal(read.chanceFor, "7.0+ earthquake by December 31?");
  const years = (match.end! - NOW) / (365.25 * 86400000);
  assert.ok(Math.abs(read.chance! - (1 - Math.exp(-(452 / 30) * years))) < 1e-9);
  assert.match(read.method!, /Poisson/);
  const done = buildQuakeRead({ question, match, now: NOW, thirtyYearCount: 452, soFar: 1, largest: parseQuakes(QUERY) });
  assert.equal(done?.chance, undefined);
  assert.match(done!.value, /M6\.8/);
  const late = buildQuakeRead({ question, match, now: match.end! - 3600000, thirtyYearCount: 452, soFar: 0, largest: [] });
  assert.equal(late?.chance, undefined);
  const unknownStart = buildQuakeRead({ question, match: { ...match, start: null }, now: NOW, thirtyYearCount: 452, soFar: null, largest: [] });
  assert.equal(unknownStart?.chance, undefined);
  const count = buildQuakeRead({ question, match: { ...match, kind: "count" }, now: NOW, thirtyYearCount: 452, soFar: 3, largest: [] });
  assert.equal(count?.chance, undefined);
  assert.match(count!.value, /3 so far/);
});

test("the chance goes to Yes of a yes/no pair, or the single outcome", () => {
  assert.equal(yesLabel(q({ outcomes: [{ label: "Yes", price: 0.5 }, { label: "No", price: 0.5 }] })), "Yes");
  assert.equal(yesLabel(q({ outcomes: [{ label: "10-14", price: 0.5 }, { label: "15+", price: 0.5 }, { label: "<10", price: 0 }] })), null);
});

test("a month after 'in' is a date, not a place; a place still is", () => {
  assert.equal(matchQuakeQuestion(q({ title: "7.0+ earthquake in December?" }))?.minMag, 7);
  assert.equal(matchQuakeQuestion(q({ title: "7.0+ earthquake in Chile in December?" })), null);
});

test("live title forms: 'X.X or above', a time with seconds in UTC, a place written first", () => {
  assert.deepEqual(magnitudes("How many 6.5 or above earthquakes worldwide November 30 - December 6?"), [6.5]);
  assert.deepEqual(magnitudes("10.0 or above earthquake before 2027?"), []);
  assert.equal(new Date(deadline("happens by December 31, 2026 11:59:59 PM UTC")!).toISOString(), "2026-12-31T23:59:00.000Z");
  const nine = "This market will resolve to “Yes” if 1 or more earthquakes with a magnitude of 9.0 or higher occur anywhere on Earth between December 8, 2025 12:00 PM ET, and December 31, 2026, 11:59PM ET. The resolution source is the United States Geological Survey (USGS).";
  const m = matchQuakeQuestion(q({ title: "9.0 or above earthquake before 2027?", rules: nine, outcomes: [{ label: "9.0 or above earthquake before 2027?", price: 0.01 }] }));
  assert.equal(m?.minMag, 9);
  assert.equal(new Date(m!.start!).toISOString(), "2025-12-08T17:00:00.000Z");
  const ca = "Resolves Yes if the United States Geological Survey (USGS) reports at least one earthquake of moment magnitude (Mw) 7.0 or greater with an epicenter located within the state of California by December 31, 2026. Anywhere in California counts.";
  assert.equal(matchQuakeQuestion(q({ title: "Will California experience a 7.0 or above magnitude earthquake in 2026?", rules: ca })), null);
  assert.equal(matchQuakeQuestion(q({ title: "Magnitude 6.5+ earthquake in LA before 2027?", rules: "magnitude of 6.5 or greater within 50 miles of Los Angeles anywhere in the radius, per the United States Geological Survey (USGS)" })), null);
  assert.equal(matchQuakeQuestion(q({ title: "Where will a 6.0+ magnitude earthquake occur by end of December?: Japan", rules: RULES })), null);
});
