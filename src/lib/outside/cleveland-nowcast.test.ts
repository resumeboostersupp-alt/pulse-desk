import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildReads,
  empiricalChance,
  fmt,
  findTarget,
  matchCpiQuestion,
  monthAndYear,
  meets,
  parseThreshold,
  readClevelandNowcast,
  round1,
  summariseNowcastFile,
  withoutMonthlyReport,
} from "./cleveland-nowcast.ts";
import type { OutsideQuestion } from "./types.ts";

const q = (title: string, outcomes: string[], rules = ""): OutsideQuestion => ({
  venue: "kalshi",
  title,
  category: "Economics",
  closesAt: null,
  rules,
  outcomes: outcomes.map((label) => ({ label, price: null })),
});

// Shape trimmed from nowcast_month.json (2026-12-01). Real files hold 162 entries; this fixture builds past months
// with a known miss so the arithmetic can be checked.
function entry(sub: string, cpi: string[], actualAt: number | null, actual = "") {
  const len = cpi.length + (actualAt === null ? 0 : 1);
  const act = Array.from({ length: len }, (_, i) => ({ value: i === actualAt ? actual : "" }));
  const now = Array.from({ length: len }, (_, i) => ({ value: cpi[i] ?? "" }));
  return {
    chart: { _comment: "2026-12-01 00:00", subcaption: sub },
    categories: [{ category: [{ label: "11/30" }, { label: "PCE Oct", vline: "true" }] }],
    dataset: [
      { seriesname: "CPI Inflation", data: now },
      { seriesname: "Core CPI Inflation", data: now },
      { seriesname: "Actual CPI Inflation", data: act },
      { seriesname: "Actual Core CPI Inflation", data: act },
    ],
  };
}
function fixture() {
  const past = [];
  for (let i = 0; i < 30; i++) {
    // Nowcast path 0.20 then 0.25 then 0.30; actual = 0.30 + small miss.
    const miss = ((i % 5) - 2) * 0.05; // -0.10..+0.10
    past.push(entry(`2024-${(i % 12) + 1}`, ["0.20", "0.25", "0.30"], 3, String(0.3 + miss)));
  }
  past.push(entry("2026-11", ["0.31", "0.33"], null));
  past.push(entry("2026-12", ["0.40"], null));
  return past;
}

test("summarises the file into open targets with horizon-matched misses", () => {
  const s = summariseNowcastFile(fixture(), "mom")!;
  assert.equal(s.targets.length, 2);
  const nov = s.targets.find((t) => t.month === 10)!;
  assert.equal(nov.year, 2026);
  assert.equal(nov.latest.cpi, 0.33);
  // Two updates in: past nowcasts at the 2nd update were 0.25, actuals 0.20..0.40 -> misses -0.05..+0.15.
  assert.equal(nov.errors.cpi!.length, 30);
  assert.ok(Math.abs(Math.min(...nov.errors.cpi!) - -0.05) < 1e-9);
  assert.ok(Math.abs(Math.max(...nov.errors.cpi!) - 0.15) < 1e-9);
  assert.equal(summariseNowcastFile({}, "mom"), null);
});

test("thresholds and rounding", () => {
  assert.deepEqual(parseThreshold("Above 0.3%"), { op: ">", x: 0.3 });
  assert.deepEqual(parseThreshold("0.3% or more"), { op: ">=", x: 0.3 });
  assert.deepEqual(parseThreshold("Between 0.2% and 0.3%"), { op: "range", lo: 0.2, hi: 0.3 });
  assert.deepEqual(parseThreshold("0.4%"), { op: "=", x: 0.4 });
  assert.equal(parseThreshold("Yes"), null);
  assert.equal(round1(0.349), 0.3);
  assert.equal(fmt(-0.00097), "0.00%");
  assert.equal(fmt(-0.123), "-0.12%");
  assert.equal(round1(0.35), 0.4);
  assert.equal(meets(0.31, { op: ">", x: 0.3 }), false); // published as 0.3, not above 0.3
  assert.equal(meets(0.36, { op: ">", x: 0.3 }), true);
});

test("empirical chance counts past misses", () => {
  const errs = Array.from({ length: 30 }, (_, i) => (i < 15 ? 0 : 0.1));
  const c = empiricalChance(0.3, errs, { op: ">", x: 0.3 })!;
  assert.equal(c.hits, 15);
  assert.ok(Math.abs(c.chance - 15.5 / 31) < 1e-9);
  assert.equal(empiricalChance(0.3, [0.1, 0.2], { op: ">", x: 0.3 }), null);
});

test("matches CPI questions and refuses others", () => {
  assert.deepEqual(
    matchCpiQuestion(q("CPI in November 2026?", ["Above 0.3%", "Above 0.2%"])),
    { series: "cpi", measure: "mom", year: 2026, month: 10 },
  );
  assert.deepEqual(
    matchCpiQuestion(q("Core CPI year-over-year in Nov 2026", ["Above 2.9%", "Above 3.0%"])),
    { series: "coreCpi", measure: "yoy", year: 2026, month: 10 },
  );
  assert.deepEqual(
    matchCpiQuestion(q("Inflation in December 2026?", ["Above 3.5%"], "the 12-month change in CPI-U")),
    { series: "cpi", measure: "yoy", year: 2026, month: 11 },
  );
  // Must NOT match.
  assert.equal(matchCpiQuestion(q("UK CPI in November 2026?", ["Above 3%"])), null);
  assert.equal(matchCpiQuestion(q("Will Bitcoin be above $100k in November?", ["Yes", "No"])), null);
  assert.equal(matchCpiQuestion(q("CPI in 2026?", ["Above 3%"])), null); // no month
  assert.equal(matchCpiQuestion(q("Inflation in November?", ["Above 3%"])), null); // no CPI/PCE named
  for (const t of [
    "Tokyo CPI in November 2026?",
    "Swiss CPI in November 2026?",
    "CPI shelter in November 2026?",
    "CPI gasoline index in November 2026?",
    "New York City CPI in November 2026?",
    "Chained CPI in November 2026?",
  ]) assert.equal(matchCpiQuestion(q(t, ["Above 0.3%"])), null, t);
  // "excluding food and energy" is core, not a component.
  assert.equal(matchCpiQuestion(q("CPI excluding food and energy in November 2026?", ["Above 0.3%"]))?.series, "coreCpi");
  // A release date in the rules is not the reference month (it used to read "December 10" as December 2010).
  assert.equal(matchCpiQuestion(q("CPI above 0.3%?", ["Yes", "No"], "CPI release on December 10, 2026")), null);
  assert.deepEqual(monthAndYear("for November 2026, released December 10, 2026"), { month: 10, year: 2026 });
});

test("builds reads with context and chances", () => {
  const s = summariseNowcastFile(fixture(), "mom")!;
  const question = q("CPI in November 2026?", ["Above 0.3%", "Above 0.2%"]);
  const cq = matchCpiQuestion(question)!;
  assert.ok(findTarget(s, cq));
  const reads = buildReads(question, cq, s);
  assert.equal(reads[0].chance, undefined);
  // 0.33 is published as 0.3: inside "Above 0.2%", not "Above 0.3%".
  assert.match(reads[0].detail, /would be 0\.3%, which falls in "Above 0\.2%"\./);
  const above3 = reads.find((r) => r.chanceFor === "Above 0.3%")!;
  // 0.33 + misses (-0.05..0.15) -> 0.28..0.48, rounded 0.3..0.5; "above 0.3" when rounded >= 0.4: misses >= 0.05 -> 18 of 30.
  assert.ok(above3.chance! > 0.5 && above3.chance! < 0.7);
  assert.ok(above3.method);
  // A month the file does not nowcast gives nothing.
  const old = q("CPI in July 2026?", ["Above 0.3%"]);
  assert.deepEqual(buildReads(old, matchCpiQuestion(old)!, s), []);
});

test("reader returns [] for a non-matching question without fetching", async () => {
  assert.deepEqual(await readClevelandNowcast(q("Who wins the Super Bowl?", ["Chiefs"]), Date.now()), []);
});

test("audit 2026-12-01: deadlines are not one month's figure, and 'the monthly BLS report' does not set the measure", () => {
  // "By March 2027" asks whether any release up to then crosses the line.
  assert.equal(matchCpiQuestion(q("Will CPI inflation fall below 3% by March 2027?", ["Yes", "No"], "the 12-month change in CPI-U in any release")), null);
  assert.equal(matchCpiQuestion(q("CPI above 0.3% in any month before June 2027?", ["Yes", "No"])), null);
  // Live Polymarket wording for a 12-month question: the rules say "12-month" and "the monthly BLS report".
  const rules = "This market will resolve to the percentage change in the Consumer Price Index (CPI) over the 12-month period ending in November 2026 according to the monthly Bureau of Labor Statistics (BLS) report.";
  assert.equal(withoutMonthlyReport(rules).includes("monthly"), false);
  assert.deepEqual(matchCpiQuestion(q("US CPI in November 2026?", ["Above 1.4%"], rules)), { series: "cpi", measure: "yoy", year: 2026, month: 10 });
  // The live Polymarket titles still match as before.
  assert.equal(matchCpiQuestion(q("November Inflation US - Annual", ["3.7%", "3.8%"], rules))?.measure, "yoy");
  assert.equal(matchCpiQuestion(q("November Inflation US - Monthly", ["-0.1%", "0.0%"], "the one-month percent change in the seasonally adjusted CPI-U in November 2026 according to the monthly BLS report"))?.measure, "mom");
});
