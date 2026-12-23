// audit13 (round 2 of 5 of the owner's "Audit everything. Data formulas and edges and upgrade any weakenesses"): the
// data items. Pure or in-memory; no network. Dates are relative to the clock, so the suite runs the same 120 days on.
//   node --experimental-strip-types --test src/lib/audit13/data.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports } from "../test-pglite.ts";

const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** The first weekday on or after a day. */
const weekday = (ms: number) => {
  let t = ms;
  while ([0, 6].includes(new Date(t).getUTCDay())) t += DAY;
  return isoDay(t);
};

test("item 3: a company that has just reported keeps its next date ~95 days ahead (the store held 92 days of a 3-month answer)", async () => {
  aliasImports();
  const { calendarFromAlphaVantage, calendarHits, applyCalendarHit, EARNINGS_STORE_DAYS } = await import("../catalysts.server.ts");
  const { emptyRecord } = await import("../catalysts.ts");
  const { nextEarningsOf, earningsLine } = await import("../next-earnings.ts");
  const now = Date.now();
  const today = isoDay(now);
  const next = weekday(now + 95 * DAY);
  const store = calendarFromAlphaVantage([{ symbol: "CCL", reportDate: next, fiscalDateEnding: null, estimate: 0.25, currency: "USD", timing: "b" }], today, new Date(now).toISOString());
  assert.ok(EARNINGS_STORE_DAYS >= 100);
  assert.ok(store.days[next], `the store keeps ${next}`);
  const hit = calendarHits(store, today).get("CCL");
  assert.equal(hit?.date, next);
  const rec = applyCalendarHit(emptyRecord("CCL"), hit!, now, today, "Alpha Vantage earnings calendar");
  const line = earningsLine(nextEarningsOf(rec, today), today, now).text;
  assert.match(line, /^Earnings \w{3} \w{3} \d+ before open, in 9\d days \(expected\)$/, line);
  // Past the store's days the row is still left out (a date beyond the kept window is not shown as known).
  const far = calendarFromAlphaVantage([{ symbol: "FAR", reportDate: weekday(now + 150 * DAY), fiscalDateEnding: null, estimate: null, currency: "USD", timing: "-" }], today, new Date(now).toISOString());
  assert.equal(calendarHits(far, today).get("FAR"), undefined);
});

test("item 5: five records with no cadence read amber at 14 to 19 days without a row, with the refusal named where it holds them", async () => {
  const { judgeDaily } = await import("../health-daily.ts");
  const facts = (forward: unknown[]) =>
    ({ now: Date.now(), collector: { lastFinishedAgeMin: 12, runs: [], started: 0, tickMs: 300_000 }, stores: {}, forward, sources: { watch: null, watchAgeHours: null, pauses: [], keysSet: [], keysSetBefore: [] }, results: { files: [], registerIds: [], ledgerIds: [], macroTakenAt: null }, tabs: [] }) as unknown as Parameters<typeof judgeDaily>[0];
  // The ages the daily check stored at 2026-12-23 05:00Z.
  const seen: Record<string, number> = { "options-card-day": 14, "unusual-cluster-day": 15, "revgrowth-est": 14, "cheap-growth-e": 18, "cheap-growth-g": 8, exam: 19 };
  const h = judgeDaily(facts(Object.entries(seen).map(([kind, d]) => ({ kind, newestAgeHours: d * 24, overdue: 0, voided7: 0, graded7: 0 }))));
  const item = (k: string) => h.items.find((i) => i.id === `kind-${k}`)!;
  for (const k of ["options-card-day", "unusual-cluster-day", "cheap-growth-e"]) {
    assert.equal(item(k).level, "amber", item(k).text);
    assert.match(item(k).text, /api\.nasdaq\.com refused this site/);
  }
  assert.equal(item("cheap-growth-g").level, "green", "8 days is inside the arm's two weeks");
  assert.equal(item("revgrowth-est").level, "green", "14 days is inside a quarter's three weeks");
  assert.equal(item("exam").level, "amber", item("exam").text);
  assert.doesNotMatch(item("exam").text, /refused/, "the exam record has no gated source: its age is its own");
  // A fresh row is green.
  assert.equal(judgeDaily(facts([{ kind: "options-card-day", newestAgeHours: 20, overdue: 0, voided7: 0, graded7: 0 }])).items.find((i) => i.id === "kind-options-card-day")!.level, "green");
});
