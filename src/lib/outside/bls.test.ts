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
  assert.deepEqual(matchBlsQuestion(q("CPI in November 2026?")), { topic: "cpi", measure: null, seriesId: SERIES_IDS.cpiSa });
  assert.deepEqual(matchBlsQuestion(q("Core CPI year-over-year in November?")), {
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
