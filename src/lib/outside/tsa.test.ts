import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTsaRead, countLevel, levelFit, matchTsa, parseTsaHtml, periodOf, type Day } from "./tsa.ts";
import type { OutsideQuestion } from "./types.ts";

const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({
  venue: "kalshi",
  title: "TSA check-ins Nov 23 - Nov 29, 2026: average above 2.6 million?",
  category: "Economics",
  closesAt: "2026-12-05T17:00:00Z",
  rules: "Resolves on the average daily TSA checkpoint numbers for Monday Nov 23 through Sunday Nov 29, 2026.",
  outcomes: [{ label: "Yes", price: 0.1 }],
  ...over,
});

const row = (d: string, n: string) => `<tr><td class="text-align-center">${d}</td><td class="text-align-center">${n}</td></tr>`;
// Trimmed from www.tsa.gov/travel/passenger-volumes (newest first) and /travel/passenger-volumes/2025 (oldest
// first), 2026-12-01.
const PAGE_2026 = `<p>Passenger travel numbers are updated Monday through Friday by 9 a.m.</p><table class="table"><thead><tr><th style="text-align:center;">Date</th><th style="text-align:center;">Numbers</th></tr></thead><tbody>${[
  ["11/30/2026", "2,726,902"], ["11/29/2026", "3,043,874"], ["11/28/2026", "2,739,418"], ["11/27/2026", "2,370,651"], ["11/26/2026", "1,394,436"], ["11/25/2026", "2,818,714"], ["11/24/2026", "2,727,681"], ["11/23/2026", "2,563,673"],
].map(([d, n]) => row(d, n)).join("")}</tbody></table>`;
const PAGE_2025 = `<table class="table"><tbody>${[
  ["11/24/2025", "2,563,877"], ["11/25/2025", "2,675,261"], ["11/26/2025", "2,753,036"], ["11/27/2025", "1,559,165"], ["11/28/2025", "2,392,036"], ["11/29/2025", "2,696,816"], ["11/30/2025", "3,134,613"], ["12/1/2025", "2,893,451"],
].map(([d, n]) => row(d, n)).join("")}</tbody></table>`;

const DAYS: Day[] = [...parseTsaHtml(PAGE_2025), ...parseTsaHtml(PAGE_2026)].sort((a, b) => (a.date < b.date ? -1 : 1));
const NOW = Date.parse("2026-12-01T15:00:00Z");

test("the TSA table parses in either order; other pages give nothing", () => {
  const d = parseTsaHtml(PAGE_2026);
  assert.equal(d.length, 8);
  assert.deepEqual(d[0], { date: "2026-11-23", count: 2563673 });
  assert.deepEqual(parseTsaHtml(PAGE_2025)[7], { date: "2025-12-01", count: 2893451 });
  assert.deepEqual(parseTsaHtml("<html><body>Access Denied</body></html>"), []);
});

test("TSA matching is strict", () => {
  const m = matchTsa(q({}), NOW)!;
  assert.equal(m.kind, "week");
  assert.equal(m.measure, "average");
  assert.deepEqual(m.period, { start: "2026-11-23", end: "2026-11-29", explicit: true });
  assert.deepEqual(matchTsa(q({ title: "How many people will TSA screen on Dec 6, 2026?", rules: "" }), NOW), { kind: "day", measure: "total", period: { start: "2026-12-06", end: "2026-12-06", explicit: true } });
  for (const title of [
    "TSA PreCheck wait times above 10 minutes?",
    "Will TSA officers strike before 2027?",
    "TSA administrator nominee confirmed by January?",
    "How many firearms will TSA find in 2026?",
    "Airline passengers above 2.5 million on Dec 6?",
    "Will the Fed cut rates in December?",
    "Will TSA throughput hit a record by Dec 31?",
    "Will TSA screen 3 million people on a single day in 2026?",
    "Busiest TSA travel day this year above 3.1 million?",
  ]) {
    assert.equal(matchTsa(q({ title, rules: "" }), NOW), null, title);
  }
  // A one-day title keeps its day even when the rules name a span (here, the publication window).
  const day = matchTsa(q({ title: "TSA screen on Dec 6?", rules: "TSA checkpoint numbers for Dec 6, 2026, as published between Dec 7 and Dec 9." }), NOW)!;
  assert.equal(day.kind, "day");
  assert.deepEqual(day.period, { start: "2026-12-06", end: "2026-12-06", explicit: true });
});

test("a 'week of' question gets an assumed Monday-to-Sunday span, never explicit", () => {
  const p = periodOf(q({ title: "TSA check-ins week of Dec 2, 2026?", rules: "" }), true, NOW)!;
  assert.deepEqual(p, { start: "2026-11-30", end: "2026-12-06", explicit: false });
  assert.equal(periodOf(q({ title: "TSA check-ins this week?", rules: "" }), true, NOW), null);
});

test("count levels and fits", () => {
  assert.deepEqual(countLevel("Yes", "TSA check-ins: average above 2.6 million?"), { kind: "above", lo: 2600000 });
  assert.deepEqual(countLevel("Above 2,500,000", ""), { kind: "above", lo: 2500000 });
  assert.deepEqual(countLevel("17M to 18M", ""), { kind: "between", lo: 17000000, hi: 18000000 });
  const fit = levelFit(2523000, { kind: "above", lo: 2600000 });
  assert.equal(fit.inside, false);
  assert.ok(fit.margin > 0.03);
});

test("a fully published week with explicit dates gets a 99-in-100 chance", () => {
  const match = matchTsa(q({}), NOW)!;
  const read = buildTsaRead({ question: q({}), match, days: DAYS, now: NOW })!;
  // Nov 23 to 29, 2026: 17,658,447 in all, 2,522,635 a day: below 2.6 million.
  assert.equal(read.chance, 0.01);
  assert.equal(read.chanceFor, "Yes");
  assert.match(read.value, /17\.7 million over 7 of 7 days \(average 2\.52 million a day\)/);
  assert.match(read.method!, /already published/);
  const total = buildTsaRead({ question: q({ title: "TSA check-ins Nov 23 - Nov 29, 2026", rules: "Total TSA checkpoint numbers.", outcomes: [{ label: "17M to 18M", price: 0.5 }] }), match: { ...match, measure: "total" }, days: DAYS, now: NOW })!;
  assert.equal(total.chance, 0.99);
  // Wording that names neither a total nor an average: the outcome's size decides, through the real matcher.
  const plain = q({ title: "TSA check-ins Nov 23 - Nov 29, 2026?", rules: "", outcomes: [{ label: "Above 17.5 million", price: 0.5 }] });
  assert.equal(matchTsa(plain, NOW)!.measure, null);
  const weekly = buildTsaRead({ question: plain, match: matchTsa(plain, NOW)!, days: DAYS, now: NOW })!;
  assert.equal(weekly.chance, 0.99);
  assert.match(weekly.method!, /week's total of 17\.7 million/);
  const perDay = q({ title: "TSA check-ins Nov 23 - Nov 29, 2026?", rules: "", outcomes: [{ label: "2.5M to 2.6M", price: 0.5 }] });
  const daily = buildTsaRead({ question: perDay, match: matchTsa(perDay, NOW)!, days: DAYS, now: NOW })!;
  assert.equal(daily.chance, 0.99);
  assert.match(daily.method!, /daily average of 2\.52 million/);
});

test("no chance for a partly published week, a near boundary, an assumed week, a scale mismatch or near the close", () => {
  const partial = q({ title: "TSA check-ins Nov 30 - Dec 6, 2026: average above 2.5 million?", rules: "" });
  const r1 = buildTsaRead({ question: partial, match: matchTsa(partial, NOW)!, days: DAYS, now: NOW })!;
  assert.equal(r1.chance, undefined);
  assert.match(r1.detail, /until every day/);
  assert.match(r1.value, /over 1 of 7 days/);
  const edge = q({ title: "TSA check-ins Nov 23 - Nov 29, 2026: average above 2.52 million?" });
  assert.equal(buildTsaRead({ question: edge, match: matchTsa(edge, NOW)!, days: DAYS, now: NOW })!.chance, undefined);
  const assumed = q({ title: "TSA check-ins week of Nov 23, 2026: average above 2.6 million?", rules: "" });
  assert.equal(buildTsaRead({ question: assumed, match: matchTsa(assumed, NOW)!, days: DAYS, now: NOW })!.chance, undefined);
  const scale = q({ outcomes: [{ label: "Above 17 million", price: 0.5 }] });
  assert.equal(buildTsaRead({ question: scale, match: matchTsa(scale, NOW)!, days: DAYS, now: NOW })!.chance, undefined);
  const near = q({ closesAt: "2026-12-01T18:00:00Z" });
  assert.equal(buildTsaRead({ question: near, match: matchTsa(near, NOW)!, days: DAYS, now: NOW })!.chance, undefined);
});
