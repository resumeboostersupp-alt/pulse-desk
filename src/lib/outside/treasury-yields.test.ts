import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildYieldRead,
  changesOver,
  datesIn,
  empiricalChance,
  inPctLevel,
  matchYield,
  parsePctLevel,
  parseTreasuryCsv,
  targetDay,
  weekdaysBetween,
  windowStart,
  type YieldRow,
} from "./treasury-yields.ts";
import type { OutsideQuestion } from "./types.ts";

const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({
  venue: "kalshi",
  title: "10-year Treasury yield on Dec 31, 2026?",
  category: "Economics",
  closesAt: "2026-12-31T21:00:00Z",
  rules: "If the 10-year yield in the Daily Treasury Par Yield Curve Rates on home.treasury.gov for Dec 31, 2026 is between 5.00% and 5.09%, resolves Yes.",
  outcomes: [{ label: "5.00% to 5.09%", price: 0.2 }],
  ...over,
});

// Trimmed from home.treasury.gov/.../daily-treasury-rate-archives/par-yield-curve-rates-2026.csv, 2026-12-01.
const CSV = `Date,"1 Mo","1.5 Month","2 Mo","3 Mo","4 Mo","6 Mo","1 Yr","2 Yr","3 Yr","5 Yr","7 Yr","10 Yr","20 Yr","30 Yr"
12/01/2026,4.30,4.32,4.30,4.32,4.41,4.52,4.69,4.84,4.85,4.89,4.96,5.06,5.46,5.41
11/30/2026,4.28,4.29,4.31,4.32,4.40,4.50,4.64,4.74,4.74,4.76,4.83,4.93,5.35,5.31
11/27/2026,4.27,4.28,4.30,4.35,4.38,4.46,4.61,4.69,4.72,4.74,4.82,4.94,5.36,5.33
01/02/2026,3.72,3.71,3.66,3.65,3.62,3.58,3.47,3.47,3.55,3.74,3.95,4.19,4.81,4.86`;

// Polymarket's rules for "How high will 10-year Treasury yield go before 2027?", trimmed, 2026-12-01.
const TOUCH_RULES = 'This market will resolve to "Yes" if the Treasury 10-year yield reaches or is higher than the listed value for any date between November 11, 2025 and December 31, 2026. The resolution source is the Department of the treasury, "Daily Treasury Par Yield Curve Rates" for the column "10 Yr".';

test("the Treasury CSV parses, oldest first; a 404 page does not", () => {
  const rows = parseTreasuryCsv(CSV)!;
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[0], { date: "2026-01-02", values: { "2": 3.47, "5": 3.74, "10": 4.19, "30": 4.86 } });
  assert.equal(rows[3].values["10"], 5.06);
  assert.equal(parseTreasuryCsv("<!doctype html><title>404 Page not found</title>"), null);
  assert.equal(parseTreasuryCsv("Date,foo\n1,2"), null);
});

test("yield matching is strict", () => {
  assert.deepEqual(matchYield(q({})), { tenor: "10", mode: "close", treasurySettled: true });
  assert.deepEqual(matchYield(q({ title: "How high will 10-year Treasury yield go before 2027?: 5.5%", rules: TOUCH_RULES })), { tenor: "10", mode: "touch", treasurySettled: true });
  assert.equal(matchYield(q({ title: "How low will 2-year Treasury yield get before 2027?: Below 3%", rules: TOUCH_RULES }))?.tenor, "2");
  assert.equal(matchYield(q({ title: "30Y Treasury yield above 5.5% on Dec 31?" }))?.tenor, "30");
  // Must NOT match.
  for (const title of [
    "German 10-year Bund yield above 3% on Dec 31?",
    "Japan 10-year JGB yield above 2% at year end?",
    "Will the 2s10s Treasury yield curve invert in 2026?",
    "10-year Treasury yield minus 2-year yield above 0.5%?",
    "10-year TIPS real yield above 2.5% on Dec 31?",
    "Will Bessent say 'Treasury yield' this week?",
    "30-year mortgage rate above 7% on Dec 17?",
    "Will the Fed cut rates in December?",
    "Dividend yield of the S&P 500 above 1.5%?",
  ]) {
    assert.equal(matchYield(q({ title, rules: "" })), null, title);
  }
  // A month's average is not the yield on one date: matched for context, never "close".
  assert.equal(matchYield(q({ title: "10-year Treasury yield monthly average above 5% on Dec 31?" }))?.mode, null);
});

test("percent levels read both ways and refuse two readings", () => {
  assert.deepEqual(parsePctLevel("5.00% to 5.09%"), { lo: 5, loIncl: true, hi: 5.09, hiIncl: true });
  // Polymarket's mortgage arrows mean "equal to or above / below".
  assert.deepEqual(parsePctLevel("↑ 7.50%"), { lo: 7.5, loIncl: true });
  assert.deepEqual(parsePctLevel("↓ 6.75%"), { hi: 6.75, hiIncl: true });
  assert.deepEqual(parsePctLevel("Above 5.09%"), { lo: 5.09, loIncl: false });
  assert.deepEqual(parsePctLevel("5.25% or above"), { lo: 5.25, loIncl: true });
  assert.deepEqual(parsePctLevel("Below 4.80%"), { hi: 4.8, hiIncl: false });
  assert.deepEqual(parsePctLevel("≥ 4.5%"), { lo: 4.5, loIncl: true });
  assert.deepEqual(parsePctLevel("Yes", "2-year Treasury yield above 4.75% on Dec 18, 2026?"), { lo: 4.75, loIncl: false });
  assert.deepEqual(parsePctLevel("5.5%", "How high will 10-year Treasury yield go before 2027?"), { lo: 5.5, loIncl: false });
  assert.equal(parsePctLevel("25 bps increase"), null);
  assert.equal(parsePctLevel("Above 5% or below 4%"), null);
  assert.equal(inPctLevel(5.09, { lo: 5, loIncl: true, hi: 5.09, hiIncl: true }), true);
  assert.equal(inPctLevel(5.09, { lo: 5.09, loIncl: false }), false);
});

test("dates, windows and trading days", () => {
  const anchor = Date.parse("2026-12-31T00:00:00Z");
  assert.deepEqual(datesIn("on Dec 31, 2026 and 12/18/2026", anchor), ["2026-12-31", "2026-12-18"]);
  assert.deepEqual(datesIn("on January 4", anchor), ["2027-01-04"]);
  assert.equal(windowStart(TOUCH_RULES, anchor), "2025-11-11");
  assert.equal(windowStart("for any date between market creation and December 31, 2026", anchor), null);
  assert.equal(targetDay(q({}), anchor), "2026-12-31");
  assert.equal(targetDay(q({ title: "10-year yield between Dec 1 and Dec 31?" }), anchor), null);
  assert.equal(weekdaysBetween("2026-12-01", "2026-12-08"), 5);
});

test("empirical chance: the share of past moves landing in the range", () => {
  assert.deepEqual(changesOver([1, 2, 4, 7], 2), [3, 5]);
  const changes = Array.from({ length: 200 }, (_, i) => (i < 50 ? -0.1 : i < 150 ? 0 : 0.1));
  assert.equal(empiricalChance(5, changes, { lo: 5, loIncl: true, hi: 5.09, hiIncl: true }), 0.5);
  assert.equal(empiricalChance(5, changes, { lo: 5.09, loIncl: false }), 0.25);
  assert.equal(empiricalChance(5, changes.slice(0, 199), { lo: 5.09, loIncl: false }), null);
});

function series(n: number, start: string, step = 0.01): YieldRow[] {
  const rows: YieldRow[] = [];
  let d = new Date(`${start}T00:00:00Z`);
  let v = 4;
  while (rows.length < n) {
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) {
      rows.push({ date: d.toISOString().slice(0, 10), values: { "10": Math.round(v * 100) / 100 } });
      v += rows.length % 2 ? step : -step;
    }
    d = new Date(d.getTime() + 86400000);
  }
  return rows;
}

test("a dated, Treasury-settled question gets an empirical chance with its method", () => {
  const rows = series(720, "2024-01-02");
  const last = rows[rows.length - 1];
  const now = Date.parse(`${last.date}T23:00:00Z`);
  const read = buildYieldRead({ question: q({ closesAt: new Date(now + 20 * 86400000).toISOString(), title: `10-year Treasury yield on ${new Date(now + 14 * 86400000).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })}?`, outcomes: [{ label: `${last.values["10"]!.toFixed(2)}% to ${(last.values["10"]! + 0.05).toFixed(2)}%`, price: 0.5 }] }), match: { tenor: "10", mode: "close", treasurySettled: true }, rows, history: null, now })!;
  assert.equal(read.id, "treasury-par-yield-10y");
  assert.ok(read.chance! > 0.4 && read.chance! < 1, String(read.chance));
  assert.match(read.method!, /past moves over \d+ trading days/);
  assert.match(read.url, /^https:\/\/home\.treasury\.gov\//);
});

test("no chance for touch questions, other sources, the target day itself or near the close", () => {
  const rows = series(720, "2024-01-02");
  const last = rows[rows.length - 1];
  const now = Date.parse(`${last.date}T23:00:00Z`);
  const touch = buildYieldRead({ question: q({ title: "How high will 10-year Treasury yield go before 2027?: 5.5%", rules: TOUCH_RULES, outcomes: [{ label: "5.5%", price: 0.03 }] }), match: { tenor: "10", mode: "touch", treasurySettled: true }, rows, history: null, now })!;
  assert.equal(touch.chance, undefined);
  assert.match(touch.detail, /touches a level/);
  const other = buildYieldRead({ question: q({ rules: "Settles on CNBC's 4pm quote." }), match: { tenor: "10", mode: "close", treasurySettled: false }, rows, history: null, now })!;
  assert.equal(other.chance, undefined);
  const near = buildYieldRead({ question: q({ closesAt: new Date(now + 3 * 3600000).toISOString() }), match: { tenor: "10", mode: "close", treasurySettled: true }, rows, history: null, now })!;
  assert.equal(near.chance, undefined);
});

test("a 'from market creation' window makes no 'already reached' claim (live 2026-12-01)", () => {
  const rows = series(300, "2025-11-03", 0.5);
  const now = Date.parse(`${rows[rows.length - 1].date}T23:00:00Z`);
  const rules = TOUCH_RULES.replace("November 11, 2025", "market creation");
  const read = buildYieldRead({ question: q({ title: "How high will 10-year Treasury yield go before 2027?: 4.3%", rules, outcomes: [{ label: "4.3%", price: 0.26 }] }), match: { tenor: "10", mode: "touch", treasurySettled: true }, rows, history: null, now })!;
  assert.match(read.detail, /Over the past year/);
  assert.match(read.detail, /counts only days after it was created/);
  assert.doesNotMatch(read.detail, /already/);
  const windowed = buildYieldRead({ question: q({ title: "How high will 10-year Treasury yield go before 2027?: 4.3%", rules: TOUCH_RULES, outcomes: [{ label: "4.3%", price: 0.26 }] }), match: { tenor: "10", mode: "touch", treasurySettled: true }, rows, history: null, now })!;
  assert.match(windowed.detail, /already above 4\.30%/);
});
