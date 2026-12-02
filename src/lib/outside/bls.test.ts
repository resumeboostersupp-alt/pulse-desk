import { test } from "node:test";
import assert from "node:assert/strict";
import { jobs, matchBlsQuestion, parseBlsResponse, pctChange, readBls, SERIES_IDS, summarise } from "./bls.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from api.bls.gov/publicAPI/v1/timeseries/data/CUSR0000SA0 (2026-12-01).
const CPI = `{"status":"REQUEST_SUCCEEDED","responseTime":17,"message":[],"Results":{"series":[{"seriesID":"CUSR0000SA0","data":[
{"year":"2026","period":"M10","periodName":"October","latest":"true","value":"337.476","footnotes":[{}]},
{"year":"2026","period":"M09","periodName":"September","value":"336.298","footnotes":[{}]},
{"year":"2026","period":"M08","periodName":"August","value":"334.131","footnotes":[{}]},
{"year":"2025","period":"M10","periodName":"October","value":"325.000","footnotes":[{}]},
{"year":"2025","period":"M09","periodName":"September","value":"324.368","footnotes":[{}]}]}]}}`;
// Trimmed from CES0000000001.
const NFP = `{"status":"REQUEST_SUCCEEDED","responseTime":16,"message":[],"Results":{"series":[{"seriesID":"CES0000000001","data":[
{"year":"2026","period":"M10","periodName":"October","latest":"true","value":"159293","footnotes":[{"code":"P","text":"preliminary"}]},
{"year":"2026","period":"M09","periodName":"September","value":"159128","footnotes":[{"code":"P","text":"preliminary"}]},
{"year":"2026","period":"M08","periodName":"August","value":"159068","footnotes":[{}]}]}]}}`;
const UNEMP = `{"status":"REQUEST_SUCCEEDED","Results":{"series":[{"seriesID":"LNS14000000","data":[
{"year":"2026","period":"M10","value":"4.1","footnotes":[{}]},{"year":"2026","period":"M09","value":"4.2","footnotes":[{}]},
{"year":"2026","period":"M08","value":"4.1","footnotes":[{}]}]}]}}`;
const REFUSED = `{"status":"REQUEST_NOT_PROCESSED","message":["Request could not be serviced, as the daily threshold for total number of requests allocated to the user has been reached."],"Results":{}}`;

const q = (title: string, rules = ""): OutsideQuestion => ({
  venue: "kalshi",
  title,
  category: "Economics",
  closesAt: null,
  rules,
  outcomes: [{ label: "Above 0.3%", price: null }],
});

test("parses series points newest first and flags preliminary", () => {
  const p = parseBlsResponse(JSON.parse(NFP), "CES0000000001")!;
  assert.equal(p.length, 3);
  assert.deepEqual(p[0], { year: 2026, month: 9, value: 159293, preliminary: true });
  assert.equal(p[2].preliminary, false);
  assert.equal(parseBlsResponse(JSON.parse(REFUSED), "CES0000000001"), null);
  assert.equal(parseBlsResponse(JSON.parse(NFP), "LNS14000000"), null);
});

test("arithmetic", () => {
  assert.equal(pctChange(337.476, 336.298), 0.4);
  assert.equal(jobs(165), "+165,000");
  assert.equal(jobs(-1200), "-1,200,000");
  assert.equal(jobs(0), "0");
});

test("matches questions and refuses others", () => {
  // No measure in the words: the size of "Above 0.3%" says month over month.
  assert.deepEqual(matchBlsQuestion(q("CPI in November 2026?")), { topic: "cpi", measure: "mom", seriesId: SERIES_IDS.cpiSa });
  // A 12-month question with a 12-month-sized line (the helper's default "Above 0.3%" is now refused as a clash).
  assert.deepEqual(matchBlsQuestion({ ...q("Core CPI year-over-year in November?"), outcomes: [{ label: "Above 2.9%", price: null }] }), {
    topic: "coreCpi",
    measure: "yoy",
    seriesId: SERIES_IDS.coreNsa,
  });
  assert.equal(matchBlsQuestion(q("Unemployment rate in November 2026?"))?.seriesId, "LNS14000000");
  assert.equal(matchBlsQuestion(q("Nonfarm payrolls in November?"))?.seriesId, "CES0000000001");
  // Must NOT match.
  assert.equal(matchBlsQuestion(q("UK unemployment rate in November?")), null);
  assert.equal(matchBlsQuestion(q("ADP private payrolls above 100k?")), null);
  assert.equal(matchBlsQuestion(q("Initial jobless claims above 250k?")), null);
  assert.equal(matchBlsQuestion(q("PCE inflation in October?")), null);
  assert.equal(matchBlsQuestion(q("Will the Fed cut in December?")), null);
  for (const t of [
    "California unemployment rate in November 2026?",
    "Will Amazon cut payrolls in December?",
    "Tokyo CPI in November 2026?",
    "CPI shelter in November 2026?",
    "Wisconsin jobs report November 2026",
  ]) assert.equal(matchBlsQuestion(q(t)), null, t);
  assert.equal(matchBlsQuestion(q("Jobs added in November 2026?", "per the BLS Employment Situation report"))?.topic, "payrolls");
});

test("summaries", () => {
  const cpi = parseBlsResponse(JSON.parse(CPI), "CUSR0000SA0")!;
  const s = summarise({ topic: "cpi", measure: "mom", seriesId: "CUSR0000SA0" }, cpi)!;
  assert.equal(s.value, "+0.4% in October 2026, after +0.6% in September 2026");
  assert.equal(s.asOf, "2026-10-01T00:00:00.000Z");
  const y = summarise({ topic: "cpi", measure: "yoy", seriesId: "CUSR0000SA0" }, cpi)!;
  assert.equal(y.value, "+3.8% in October 2026, after +3.7% in September 2026");
  const nfp = summarise({ topic: "payrolls", measure: null, seriesId: "x" }, parseBlsResponse(JSON.parse(NFP), "CES0000000001")!)!;
  assert.equal(nfp.value, "+165,000 jobs in October 2026, after +60,000 in September 2026");
  assert.match(nfp.detail, /preliminary/);
  const u = summarise({ topic: "unemployment", measure: null, seriesId: "x" }, parseBlsResponse(JSON.parse(UNEMP), "LNS14000000")!)!;
  assert.equal(u.value, "4.1% in October 2026, after 4.2% in September 2026");
});

test("reader returns [] for a non-matching question without fetching", async () => {
  assert.deepEqual(await readBls(q("Who wins the Super Bowl?"), Date.now()), []);
});

test("audit 2026-12-01: 'the monthly BLS report' does not make a 12-month question month over month", () => {
  // Live Polymarket wording: the question is the 12-month change; "monthly" only names the report.
  const howHigh: OutsideQuestion = {
    ...q("How high will inflation get in 2026?: Above 4.5%", 'This market will resolve to "Yes" if the Consumer Price Index (CPI) increased by greater than the listed percent over the 12 month period ending with any month in 2026 according to the monthly Bureau of Labor Statistics (BLS) reports.'),
    outcomes: [{ label: "Above 4.5%", price: 0.04 }],
  };
  assert.deepEqual(matchBlsQuestion(howHigh), { topic: "cpi", measure: "yoy", seriesId: SERIES_IDS.cpiNsa });
  // No words either way: a 3% line is a 12-month figure.
  const yoyBySize: OutsideQuestion = { ...q("Will November CPI be above 3%?", "Resolves on the BLS report."), outcomes: [{ label: "Yes", price: null }] };
  assert.equal(matchBlsQuestion(yoyBySize)?.measure, "yoy");
  // Nothing to go on: say nothing rather than show the monthly change by default.
  const unknown: OutsideQuestion = { ...q("CPI in November 2026?", "Resolves on the BLS report."), outcomes: [{ label: "Yes", price: null }] };
  assert.equal(matchBlsQuestion(unknown), null);
  // Words and sizes disagree: nothing.
  const clash: OutsideQuestion = { ...q("CPI month-over-month in November 2026?"), outcomes: [{ label: "Above 3.0%", price: null }] };
  assert.equal(matchBlsQuestion(clash), null);
});
