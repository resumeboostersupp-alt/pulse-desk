import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRows, calendarGrid, csvRows, CSV_HEADER, DEFAULT_FILTERS, filterRows, lockupDate, normCompany, parseTrials5, readings, sortRows, sponsorIndex, trialsUrl5, type RawEvent } from "./calendar.ts";
import type { StoredStudy } from "./study-view.ts";

const NOT_RUN: StoredStudy = { status: "not run", registered: ["a", "b"] };

test("normCompany and sponsorIndex: legal suffixes drop, short and ambiguous names are not matched", () => {
  assert.equal(normCompany("Vertex Pharmaceuticals Incorporated"), "vertex pharmaceuticals");
  assert.equal(normCompany("Johnson & Johnson"), "johnson and johnson");
  const idx = sponsorIndex([{ s: "VRTX", n: "Vertex Pharmaceuticals Inc." }, { s: "AB", n: "AB Inc" }, { s: "X1", n: "Twin Bio Corp" }, { s: "X2", n: "Twin Bio Ltd" }]);
  assert.equal(idx.get("vertex pharmaceuticals"), "VRTX");
  assert.equal(idx.has("ab"), false);
  assert.equal(idx.has("twin bio"), false, "two listings reduce to the same name: dropped");
});

test("trialsUrl5 asks ClinicalTrials.gov for phase 2/3 industry trials in a window; parseTrials5 reads month-only dates as month end", () => {
  const u = trialsUrl5("2026-12-14", "2027-04-13", "tok");
  assert.ok(u.startsWith("https://clinicaltrials.gov/api/v2/studies?"));
  assert.ok(u.includes("pageToken=tok") && u.includes("RANGE"));
  const got = parseTrials5({ totalCount: 2, nextPageToken: "n2", studies: [
    { protocolSection: { identificationModule: { nctId: "NCT1", briefTitle: "A" }, statusModule: { primaryCompletionDateStruct: { date: "2027-02", type: "ESTIMATED" }, overallStatus: "ACTIVE_NOT_RECRUITING" }, sponsorCollaboratorsModule: { leadSponsor: { name: "Vertex Pharmaceuticals Incorporated" } }, designModule: { phases: ["PHASE3"], enrollmentInfo: { count: 300 } } } },
    { protocolSection: { identificationModule: { nctId: "NCT2" }, statusModule: {} } },
  ] });
  assert.ok(got);
  assert.equal(got.rows.length, 1);
  assert.equal(got.rows[0].date, "2027-02-28");
  assert.equal(got.rows[0].estimated, true);
  assert.equal(got.rows[0].phase, "Phase 3");
  assert.equal(got.next, "n2");
  assert.equal(parseTrials5({ nope: 1 }), null);
});

test("lockupDate is 180 calendar days after the first 424B4", () => {
  assert.equal(lockupDate("2026-07-01"), "2026-12-28");
});

test("readings: run-up, strength and dilution chips are untested unless the study passed them", () => {
  const closes = Array.from({ length: 300 }, (_, i) => 10 + Math.sin(i / 7) * 0.2);
  closes[299] = 12;
  const spy = Array.from({ length: 70 }, () => 500);
  const r = readings(closes, spy, 6.2, { form: "S-3", date: "2026-10-01" }, ["drift"]);
  const drift = r.find((x) => x.key === "drift")!;
  assert.equal(drift.on, true);
  assert.equal(drift.tested, true);
  assert.equal(r.find((x) => x.key === "rs")!.tested, false);
  assert.equal(r.find((x) => x.key === "shortfuel")!.on, true);
  assert.equal(r.find((x) => x.key === "dilution")!.tested, false);
  assert.ok(r.some((x) => x.key === "bbsqueeze"));
  assert.deepEqual(readings([1, 2], null, null, null, []), []);
});

test("buildRows: the set-up figure is the tested size score for earnings only; filters, sort, grid and CSV", () => {
  const ev: RawEvent[] = [
    { date: "2026-12-16", symbol: "AAA", kind: "earnings", title: "after the close", confidence: "confirmed", source: "s", url: null, size: 0.08 },
    { date: "2026-12-18", symbol: "BBB", kind: "trial", title: "Phase 3: X", confidence: "name match", source: "s", url: "https://clinicaltrials.gov/study/NCT1" },
    { date: "2027-02-01", symbol: "CCC", kind: "lockup", title: "424B4", confidence: "estimated", source: "s", url: null },
  ];
  const facts = (s: string) => ({ name: `${s} Corp`, sector: s === "BBB" ? "Health Care" : "Technology", capM: s === "AAA" ? 5000 : 150, price: s === "AAA" ? 40 : 3, closes: [], dtc: null, dilution: null });
  const rows = buildRows(ev, facts, null, NOT_RUN, () => 2);
  assert.equal(rows[0].setup, 0.08);
  assert.equal(rows[1].setup, null);
  assert.equal(rows[1].history.tested, "not measured yet", "no dated history of trial completions is stored");
  const f = filterRows(rows, DEFAULT_FILTERS, "2026-12-14");
  assert.deepEqual(f.map((r) => r.symbol), ["AAA", "BBB"], "30 days by default");
  assert.deepEqual(filterRows(rows, { ...DEFAULT_FILTERS, maxDays: 90, price: "1to5" }, "2026-12-14").map((r) => r.symbol), ["BBB", "CCC"]);
  assert.deepEqual(filterRows(rows, { ...DEFAULT_FILTERS, sector: "Health Care" }, "2026-12-14").map((r) => r.symbol), ["BBB"]);
  assert.deepEqual(filterRows(rows, { ...DEFAULT_FILTERS, cap: "mid" }, "2026-12-14").map((r) => r.symbol), ["AAA"]);
  assert.deepEqual(filterRows(rows, { ...DEFAULT_FILTERS, watch: new Set(["BBB"]) }, "2026-12-14").map((r) => r.symbol), ["BBB"]);
  assert.deepEqual(filterRows(rows, { ...DEFAULT_FILTERS, text: "bbb c" }, "2026-12-14").map((r) => r.symbol), ["BBB"]);
  assert.deepEqual(sortRows(rows, "setup", true).map((r) => r.symbol)[0], "AAA");
  assert.deepEqual(sortRows(rows, "symbol", true).map((r) => r.symbol), ["CCC", "BBB", "AAA"]);
  const grid = calendarGrid(rows, "2026-12-14", 2);
  assert.equal(grid[0][0].day, "2026-12-14", "2026-12-14 is a Monday");
  assert.equal(grid[0][2].rows[0].symbol, "AAA");
  const csv = csvRows(rows);
  assert.equal(csv[0].length, CSV_HEADER.length);
  assert.equal(csv[0][11], 8);
  for (const r of rows) assert.doesNotMatch(JSON.stringify(r), /\b(buy|sell)\b/i);
});
