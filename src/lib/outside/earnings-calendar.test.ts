import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEarningsReads, matchEarnings, nextEarnings, parseEarningsDate, parseSurprises, questionBar } from "./earnings-calendar.ts";
import type { OutsideQuestion } from "./types.ts";

const NOW = Date.UTC(2026, 11, 1, 21);

const q = (title: string, rules = ""): OutsideQuestion => ({
  venue: "polymarket",
  title,
  category: "Earnings",
  closesAt: null,
  rules,
  outcomes: [{ label: "Yes", price: null }],
});

// Trimmed from api.nasdaq.com/api/analyst/CRM/earnings-date (2026-12-01).
const CRM_DATE = `{"data":{"reportText":"Salesforce, Inc. Common Stock is expected* to report earnings on  12/02/2026 after market close.  The report will be for the fiscal Quarter ending Oct 2026.  According to Zacks Investment Research, based on  13 analysts'  forecasts, the consensus EPS forecast for the quarter is $2.41.  The reported EPS for the same quarter last year was $2.66.","heading":"CRM Earnings Date","announcement":"Earnings announcement* for CRM: Dec 02, 2026","eQRResposeModel":{"text":null,"boldText":null,"dataLinkUrl":null}},"message":null,"status":{"rCode":200,"bCodeMessage":null,"developerMessage":null}}`;
// Trimmed from api.nasdaq.com/api/analyst/NVDA/earnings-date (no date yet).
const NVDA_DATE = `{"data":{"reportText":"Our vendor, Zacks Investment Research, hasn't provided us with the upcoming earnings report date.","heading":"NVDA Earnings Date","announcement":"Earnings announcement* for NVDA: "},"message":null,"status":{"rCode":200}}`;
// Trimmed from api.nasdaq.com/api/company/NVDA/earnings-surprise.
const NVDA_SURPRISE = `{"data":{"symbol":"nvda","earningsSurpriseTable":{"headers":{"fiscalQtrEnd":"Fiscal Quarter End","dateReported":"Date Reported","eps":"Earnings Per Share*","consensusForecast":"Consensus EPS* Forecast","percentageSurprise":"% Surprise"},"rows":[{"fiscalQtrEnd":"Oct 2026","dateReported":"11/17/2026","eps":2.68,"consensusForecast":"2.47","percentageSurprise":"8.5"},{"fiscalQtrEnd":"Jul 2026","dateReported":"8/26/2026","eps":2.22,"consensusForecast":"2.09","percentageSurprise":"6.22"},{"fiscalQtrEnd":"Apr 2026","dateReported":"5/20/2026","eps":1.87,"consensusForecast":"1.7","percentageSurprise":"10"},{"fiscalQtrEnd":"Jan 2026","dateReported":"2/25/2026","eps":1.57,"consensusForecast":"1.45","percentageSurprise":"8.28"}]}},"message":null,"status":{"rCode":200}}`;
// Rules trimmed from Polymarket's "Will Kroger (KR) beat quarterly earnings?" (gamma-api, 2026-12-01).
const KR_RULES = "As of market creation, Kroger is estimated to release earnings on December 3, 2026. The Street consensus estimate for Kroger’s non-GAAP EPS for the relevant quarter is $1.19 as of market creation. This market will resolve to \"Yes\" if Kroger reports non-GAAP EPS greater than $1.19 for the relevant quarter in its next quarterly earnings release. Otherwise, it will resolve to \"No.\"";

test("matching: one company's earnings report, by its ticker", () => {
  assert.equal(matchEarnings(q("Will Kroger (KR) beat quarterly earnings?", KR_RULES)), "KR");
  assert.equal(matchEarnings(q("Will Nvidia (NVDA) beat Q4 FY2027 quarterly earnings?")), "NVDA");
  assert.equal(matchEarnings(q("Will Macy's (M) beat quarterly earnings?")), "M");
  // Must NOT match.
  assert.equal(matchEarnings(q("What will Nvidia (NVDA) say during its earnings call?")), null);
  assert.equal(matchEarnings(q("Will Nvidia (NVDA) close above $200 on December 31?")), null);
  assert.equal(matchEarnings(q("Japan GDP growth in Q4 2026 (QoQ Annualized)?")), null);
  assert.equal(matchEarnings(q("Will Apple (AAPL) or Microsoft (MSFT) report higher earnings?")), null);
  assert.equal(matchEarnings(q("Largest Company end of December 2026?")), null);
  assert.equal(matchEarnings(q("Will Nvidia (NVDA) beat revenue estimates?")), null);
});

test("parsing Nasdaq's earnings date and surprises", () => {
  assert.deepEqual(parseEarningsDate(JSON.parse(CRM_DATE), "CRM"), {
    symbol: "CRM",
    date: "2026-12-02",
    timing: "after the market closes",
    fiscalQuarter: "Oct 2026",
    consensus: 2.41,
    analysts: 13,
    lastYearEps: 2.66,
    url: "https://www.nasdaq.com/market-activity/stocks/crm/earnings",
  });
  const none = parseEarningsDate(JSON.parse(NVDA_DATE), "NVDA")!;
  assert.equal(none.date, null);
  assert.equal(none.consensus, null);
  assert.equal(parseEarningsDate({ data: null }, "X"), null);
  const s = parseSurprises(JSON.parse(NVDA_SURPRISE));
  assert.equal(s.length, 4);
  assert.deepEqual(s[0], { fiscalQuarter: "Oct 2026", reported: "11/17/2026", eps: 2.68, consensus: 2.47, surprisePct: 8.5 });
  assert.deepEqual(parseSurprises({}), []);
  const neg = parseEarningsDate({ data: { reportText: "is expected* to report earnings on 12/03/2026 after market close. The report will be for the fiscal Quarter ending Oct 2026. According to Zacks Investment Research, based on 11 analysts' forecasts, the consensus EPS forecast for the quarter is ($0.32). The reported EPS for the same quarter last year was ($0.84)." } }, "SNOW")!;
  assert.equal(neg.consensus, -0.32);
  assert.equal(neg.lastYearEps, -0.84);
});

test("the question's own bar", () => {
  assert.equal(questionBar(KR_RULES), 1.19);
  assert.equal(questionBar("no bar here"), null);
});

test("reads: the date and the record, context only", () => {
  const next = parseEarningsDate(JSON.parse(CRM_DATE), "CRM")!;
  const reads = buildEarningsReads({ next, surprises: parseSurprises(JSON.parse(NVDA_SURPRISE)), rules: "non-GAAP EPS greater than $2.45 for the relevant quarter", now: NOW });
  assert.equal(reads.length, 2);
  assert.equal(reads[0].value, "Wednesday, December 2, 2026, after the market closes");
  assert.match(reads[0].detail, /consensus forecast is \$2\.41 a share \(13 analysts\)/);
  assert.match(reads[0].detail, /own bar is \$2\.45, above that consensus/);
  assert.equal(reads[1].value, "beat 4 of 4");
  assert.match(reads[1].detail, /base rate, not a prediction/);
  assert.ok(reads.every((r) => r.chance === undefined && r.chanceFor === undefined));
  // A date already past gives no date read.
  assert.equal(buildEarningsReads({ next, surprises: [], rules: "", now: Date.UTC(2026, 11, 5) }).length, 0);
});

test("nextEarnings refuses a malformed symbol without a request", async () => {
  assert.equal(await nextEarnings("not a ticker"), null);
  assert.equal(await nextEarnings(""), null);
});

test("a report expected well after the question closes is a later quarter's: no date read for it", () => {
  const next = parseEarningsDate(JSON.parse(CRM_DATE), "CRM")!;
  const later = { ...next, date: "2027-03-04", fiscalQuarter: "Jan 2027" };
  const reads = buildEarningsReads({ next: later, surprises: parseSurprises(JSON.parse(NVDA_SURPRISE)), rules: "", now: NOW, closesAt: "2026-12-03T14:00:00Z" });
  assert.equal(reads.length, 1);
  assert.equal(reads[0].label, "Last 4 reports against the forecast");
  // The report the question is about (closing the morning of the report, or a day or two after) keeps its date.
  assert.equal(buildEarningsReads({ next, surprises: [], rules: "", now: NOW, closesAt: "2026-12-03T14:00:00Z" }).length, 1);
});
