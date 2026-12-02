import { test } from "node:test";
import assert from "node:assert/strict";
import { beaReleasesReader, buildBeaRead, ENV, loadBeaTable, matchBeaQuestion, noteDate, parseBeaResponse, resetBeaForTests } from "./bea-releases.ts";
import type { OutsideQuestion } from "./types.ts";

const NOW = Date.UTC(2026, 11, 2, 15);
const FAKE = "00000000-TEST-0000-0000-000000000000";

const q = (title: string, outcomes: string[] = ["Yes", "No"], rules = ""): OutsideQuestion => ({
  venue: "kalshi",
  title,
  category: "Economics",
  closesAt: null,
  rules,
  outcomes: outcomes.map((label) => ({ label, price: null })),
});

// Shaped like the BEA user guide's GetData examples and its NIPA result-data appendix.
const GDP = {
  BEAAPI: {
    Request: { RequestParam: [{ ParameterName: "TABLENAME", ParameterValue: "T10101" }] },
    Results: {
      Statistic: "NIPA Table",
      Data: [
        { TableName: "T10101", SeriesCode: "A191RL", LineNumber: "1", LineDescription: "Gross domestic product", TimePeriod: "2026Q2", METRIC_NAME: "Fisher Quantity Index", CL_UNIT: "Percent change, annual rate", UNIT_MULT: "0", DataValue: "3.8", NoteRef: "T10101" },
        { TableName: "T10101", SeriesCode: "A191RL", LineNumber: "1", LineDescription: "Gross domestic product", TimePeriod: "2026Q3", METRIC_NAME: "Fisher Quantity Index", CL_UNIT: "Percent change, annual rate", UNIT_MULT: "0", DataValue: "4.3", NoteRef: "T10101" },
        { TableName: "T10101", SeriesCode: "DPCERL", LineNumber: "2", LineDescription: "Personal consumption expenditures", TimePeriod: "2026Q3", DataValue: "3.1", NoteRef: "T10101" },
        { TableName: "T10101", SeriesCode: "A191RL", LineNumber: "1", LineDescription: "Gross domestic product", TimePeriod: "2025Q4", DataValue: "-0.5", NoteRef: "T10101" },
      ],
      Notes: [{ NoteRef: "T10101", NoteText: "Table 1.1.1. Percent Change From Preceding Period in Real Gross Domestic Product - LastRevised: November 25, 2026" }],
    },
  },
};

function pceRows() {
  const data: Array<Record<string, string>> = [];
  // headline index rising 0.2% a month, core 0.25% a month, from Jan 2024 to Oct 2026
  let h = 120, c = 118;
  for (let y = 2024; y <= 2026; y++) {
    for (let m = 1; m <= 12; m++) {
      if (y === 2026 && m > 10) break;
      data.push({ TableName: "T20804", LineNumber: "1", LineDescription: "Personal consumption expenditures (PCE)", TimePeriod: `${y}M${m}`, DataValue: h.toFixed(3) });
      data.push({ TableName: "T20804", LineNumber: "25", LineDescription: "PCE excluding food and energy", TimePeriod: `${y}M${m}`, DataValue: c.toFixed(3) });
      h *= 1.002;
      c *= 1.0025;
    }
  }
  return { BEAAPI: { Results: { Data: data, Notes: [{ NoteRef: " ", NoteText: "Last updated: November 26, 2026-- new statistics for October" }] } } };
}

test("parses rows and the update date; rejects errors and odd shapes", () => {
  const t = parseBeaResponse(GDP, "T10101")!;
  assert.equal(t.rows.length, 4);
  assert.equal(t.updated, "2026-11-25");
  assert.equal(noteDate([{ NoteText: "Last updated: February 5, 2026-- new statistics" }]), "2026-02-05");
  assert.equal(parseBeaResponse({ BEAAPI: { Results: { Error: { APIErrorCode: "1", APIErrorDescription: "Invalid Request - Invalid API UserId." } } } }, "T10101"), null);
  assert.equal(parseBeaResponse({ nope: 1 }, "T10101"), null);
  assert.equal(parseBeaResponse({ BEAAPI: { Results: { Data: [{ TimePeriod: "2026", DataValue: "x" }] } } }, "T10101"), null);
  assert.equal(parseBeaResponse({ BEAAPI: { Results: { Data: [{ TimePeriod: "2026Q1", DataValue: "1,234.5" }] } } }, "T10101")!.rows[0].value, 1234.5);
});

test("matches GDP and PCE questions", () => {
  assert.deepEqual(matchBeaQuestion(q("US GDP growth in Q4 2026?")), { topic: "gdp" });
  assert.equal(matchBeaQuestion(q("UK GDP growth in Q4?")), null);
  assert.equal(matchBeaQuestion(q("GDPNow above 3% on Friday?")), null);
  assert.deepEqual(matchBeaQuestion(q("Core PCE inflation in November?", ["Above 0.3%", "0.2%", "Below 0.2%"])), { topic: "pce", core: true, measure: "mom" });
  assert.deepEqual(matchBeaQuestion(q("PCE inflation year-over-year in November?")), { topic: "pce", core: false, measure: "yoy" });
  assert.deepEqual(matchBeaQuestion(q("PCE price index in November?", ["2.6%", "2.8%"])), { topic: "pce", core: false, measure: "yoy" });
  assert.equal(matchBeaQuestion(q("PCE in November?")), null);
  assert.equal(matchBeaQuestion(q("Real PCE spending growth?")), null);
  assert.equal(matchBeaQuestion(q("Will the Fed cut?")), null);
});

test("GDP read: last two quarters, release date, no chance", () => {
  const read = buildBeaRead({ topic: "gdp" }, parseBeaResponse(GDP, "T10101")!, NOW)!;
  assert.equal(read.value, "+4.3% in Q3 2026, after +3.8% in Q2 2026");
  assert.match(read.detail, /last updated 2026-11-25/);
  assert.equal(read.chance, undefined);
  assert.equal(read.asOf, "2026-11-25T12:00:00.000Z");
});

test("PCE reads: month-on-month and year-on-year from the index", () => {
  const t = parseBeaResponse(pceRows(), "T20804")!;
  const mom = buildBeaRead({ topic: "pce", core: true, measure: "mom" }, t, NOW)!;
  assert.equal(mom.value, "+0.3% in October 2026, after +0.3% in September 2026");
  const yoy = buildBeaRead({ topic: "pce", core: false, measure: "yoy" }, t, NOW)!;
  assert.equal(yoy.value, "+2.4% in October 2026, after +2.4% in September 2026");
  assert.ok(!/apps\.bea\.gov\/api/.test(yoy.url));
});

function withFetch(impl: (url: string) => Promise<Response>) {
  const calls: string[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (u: string | URL | Request) => {
    const url = u instanceof Request ? u.url : String(u);
    calls.push(url);
    return impl(url);
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = orig) };
}

test("no key: nothing, no request", async () => {
  resetBeaForTests();
  delete process.env[ENV];
  const f = withFetch(async () => new Response("{}"));
  try {
    assert.deepEqual(await beaReleasesReader(q("US GDP growth in Q4 2026?"), NOW), []);
    assert.equal(f.calls.length, 0);
  } finally {
    f.restore();
  }
});

test("with a key: one cached request; key never in the read", async () => {
  resetBeaForTests();
  process.env[ENV] = FAKE;
  const f = withFetch(async () => new Response(JSON.stringify(GDP), { status: 200 }));
  try {
    const a = await beaReleasesReader(q("US GDP growth in Q4 2026?"), NOW);
    await beaReleasesReader(q("GDP above 2% in Q4?"), NOW + 1000);
    assert.equal(f.calls.length, 1);
    assert.match(f.calls[0], /TableName=T10101&Frequency=Q&Year=2025%2C2026/);
    assert.equal(a.length, 1);
    assert.ok(!JSON.stringify(a).includes(FAKE));
  } finally {
    f.restore();
    delete process.env[ENV];
  }
});

test("a 429 stops further requests", async () => {
  resetBeaForTests();
  process.env[ENV] = FAKE;
  const f = withFetch(async () => new Response("", { status: 429 }));
  try {
    assert.equal(await loadBeaTable("T10101", NOW), null);
    assert.equal(await loadBeaTable("T20804", NOW), null);
    assert.equal(f.calls.length, 1);
  } finally {
    f.restore();
    delete process.env[ENV];
  }
});
