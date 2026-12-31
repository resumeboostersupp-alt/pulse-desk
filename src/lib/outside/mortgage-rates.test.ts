import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMortgageRead, matchMortgage, mortgageTargetDay, parsePmmsCsv, weeksAhead, type PmmsRow } from "./mortgage-rates.ts";
import type { OutsideQuestion } from "./types.ts";

const RULES = "If the 30-year fixed rate mortgage average reported by Freddie Mac's Primary Mortgage Market Survey (PMMS) for the week of Dec 17, 2026 is above 7.25%, then the market resolves to Yes.";
const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({
  venue: "kalshi",
  title: "30-year mortgage rate on Dec 17, 2026?",
  category: "Economics",
  closesAt: "2026-12-17T17:00:00Z",
  rules: RULES,
  outcomes: [{ label: "Above 7.25%", price: 0.35 }],
  ...over,
});

// Trimmed from www.freddiemac.com/pmms/docs/PMMS_history.csv, 2026-12-01: old rows unquoted, new rows quoted.
const CSV = `date,pmms30,pmms30p,pmms15,pmms15p,pmms51,pmms51p,pmms51m,pmms51spread
4/2/1971,7.33, ,,,,,,
4/9/1971,7.31, ,,,,,,
"11/27/2024","6.81","","6.1"
"11/19/2026","7.28","","6.66","","","",""
"11/25/2026","7.21","","6.54","","","",""`;

test("the PMMS CSV parses both row styles; an HTML page does not", () => {
  const rows = parsePmmsCsv(CSV)!;
  assert.equal(rows.length, 5);
  assert.deepEqual(rows[0], { date: "1971-04-02", rate30: 7.33 });
  assert.deepEqual(rows[4], { date: "2026-11-25", rate30: 7.21 });
  assert.equal(parsePmmsCsv("<html><body>Access denied</body></html>"), null);
  assert.equal(parsePmmsCsv("a,b\n1,2"), null);
});

test("mortgage matching is strict", () => {
  assert.deepEqual(matchMortgage(q({})), { mode: "close", pmmsSettled: true });
  assert.deepEqual(matchMortgage(q({ title: "Will mortgage rates fall below 6% in 2026?", rules: "Freddie Mac 30-year PMMS" })), { mode: "touch", pmmsSettled: true });
  assert.deepEqual(matchMortgage(q({ title: "30-year mortgage rate on Dec 17, 2026?", rules: "Mortgage News Daily index, 30-year fixed." })), { mode: "close", pmmsSettled: false });
  for (const title of [
    "15-year mortgage rate on Dec 17, 2026?",
    "MBA mortgage applications up this week?",
    "Will mortgage refinance demand rise in December?",
    "UK mortgage rates above 5% on Dec 17?",
    "Existing home sales above 4M in November?",
    "10-year Treasury yield on Dec 31, 2026?",
    "Will the Fed cut rates in December?",
  ]) {
    assert.equal(matchMortgage(q({ title })), null, title);
  }
});

test("the week a question is about", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");
  assert.equal(mortgageTargetDay(q({}), now), "2026-12-17");
  assert.equal(mortgageTargetDay(q({ title: "30-year mortgage rate this week?", closesAt: "2026-12-03T17:00:00Z" }), now), "2026-12-03");
  assert.equal(weeksAhead("2026-11-25", "2026-12-17"), 3);
  // Thanksgiving: released Wednesday Nov 25; the next is Thursday Dec 3.
  assert.equal(weeksAhead("2026-11-25", "2026-12-03"), 1);
  assert.equal(weeksAhead("2026-11-25", "2026-11-27"), 0);
});

function weekly(n: number, endDay: string, start = 6.5): PmmsRow[] {
  const rows: PmmsRow[] = [];
  const end = Date.parse(`${endDay}T00:00:00Z`);
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(end - i * 7 * 86400000).toISOString().slice(0, 10);
    rows.push({ date: d, rate30: Math.round((start + ((n - 1 - i) % 4 === 0 ? 0.1 : 0) + ((n - 1 - i) % 3) * 0.05) * 100) / 100 });
  }
  return rows;
}

test("a PMMS-settled question weeks ahead gets an empirical chance with its method", () => {
  const rows = weekly(600, "2026-11-25");
  const now = Date.parse("2026-12-01T12:00:00Z");
  const read = buildMortgageRead({ question: q({ outcomes: [{ label: "Above 6.55%", price: 0.4 }] }), match: { mode: "close", pmmsSettled: true }, rows, now })!;
  assert.equal(read.id, "freddie-mac-pmms-30y");
  assert.equal(read.chanceFor, "Above 6.55%");
  assert.ok(read.chance! > 0 && read.chance! < 1, String(read.chance));
  assert.match(read.method!, /past changes over 3 weeks/);
  assert.equal(read.url, "https://www.freddiemac.com/pmms");
});

test("no chance for touch questions, other surveys, a published week, too little history or near the close", () => {
  const rows = weekly(600, "2026-11-25");
  const now = Date.parse("2026-12-01T12:00:00Z");
  const touch = buildMortgageRead({ question: q({ title: "Will mortgage rates fall below 6% in 2026?", outcomes: [{ label: "Yes", price: 0.05 }] }), match: { mode: "touch", pmmsSettled: true }, rows, now })!;
  assert.equal(touch.chance, undefined);
  const other = buildMortgageRead({ question: q({}), match: { mode: "close", pmmsSettled: false }, rows, now })!;
  assert.equal(other.chance, undefined);
  assert.match(other.detail, /do not name Freddie Mac/);
  const out = buildMortgageRead({ question: q({ title: "30-year mortgage rate on Nov 27, 2026?" }), match: { mode: "close", pmmsSettled: true }, rows, now: Date.parse("2026-11-20T12:00:00Z") })!;
  assert.equal(out.chance, undefined);
  const short = buildMortgageRead({ question: q({}), match: { mode: "close", pmmsSettled: true }, rows: rows.slice(-150), now })!;
  assert.equal(short.chance, undefined);
  const noon = Date.parse(`${rows[rows.length - 1].date}T16:00:00Z`), at = (t: number) => buildMortgageRead({ question: q({}), match: { mode: "touch", pmmsSettled: true }, rows, now: t })!.asOf;
  assert.deepEqual([at(noon - 20 * 3600_000), at(noon + 3600_000)], [new Date(noon - 20 * 3600_000).toISOString(), new Date(noon).toISOString()], "put out the day before a holiday: as of the reading, not tomorrow");
  const near = buildMortgageRead({ question: q({ closesAt: "2026-12-01T18:00:00Z" }), match: { mode: "close", pmmsSettled: true }, rows, now })!;
  assert.equal(near.chance, undefined);
  // "Week of Dec 14" is a Monday: that week's Thursday release or the one before is not certain.
  const monday = buildMortgageRead({ question: q({ title: "30-year mortgage rate for the week of Dec 14, 2026?" }), match: { mode: "close", pmmsSettled: true }, rows, now })!;
  assert.equal(monday.chance, undefined);
  assert.match(monday.detail, /not a Thursday/);
});
