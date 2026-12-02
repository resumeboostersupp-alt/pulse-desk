import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildWorldRead,
  eurostatPeriod,
  matchWorld,
  onsPeriod,
  parseEurostat,
  parseOns,
  parseStatcan,
  parseWorldBank,
  pctChange,
  planFor,
  statcanSeries,
} from "./world-data.ts";
import type { OutsideQuestion } from "./types.ts";

const NOW = Date.UTC(2026, 11, 1, 21);

const q = (title: string, rules = "", outcomes = ["Yes", "No"]): OutsideQuestion => ({
  venue: "polymarket",
  title,
  category: "Economy",
  closesAt: null,
  rules,
  outcomes: outcomes.map((label) => ({ label, price: null })),
});

// Rules trimmed from Polymarket (gamma-api, 2026-12-01).
const EZ_GDP_RULES = "This market will resolve according to the Eurozone (Euro Area 21) Q4 2026 GDP growth rate over the same quarter of the previous year (% change), based on seasonally adjusted data, in the Eurostat Preliminary Flash Estimate of GDP release for Q4 of 2026, scheduled for January 29, 2027.";
const DE_GDP_RULES = "This market will resolve according to the German GDP growth rate (% change) on the same quarter a year earlier, price adjusted, as reported in the first release of the Destatis Gross Domestic Product press release for Q4 of 2026, expected to be released on January 29, 2027.";
const UK_GDP_RULES = "This market will resolve according to the UK real gross domestic product (GDP) growth rate (% change) for Q4 of 2026 compared with the most recent quarter (quarter-on-previous-quarter) in the \"GDP first quarterly estimate, UK\" release for Q4 of 2026, scheduled for February 12, 2027.";
const UK_CPI_RULES = "This is a market about the variation of consumer prices in the U.K. over the 12-month period ending December 2026, before seasonal adjustment, as reported by the Office for National Statistics (ONS).";
const CA_UNEMP_RULES = "This market will resolve according to the seasonally adjusted unemployment rate (15 years and over, total) reported by Statistics Canada in the Labour Force Survey for November 2026.";

// Trimmed from ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/namq_10_gdp?geo=EA&geo=EA20&geo=EA21&unit=CLV_PCH_SM&s_adj=SCA&na_item=B1GQ&lastTimePeriod=3
const EUROSTAT_GDP = `{"version":"2.0","class":"dataset","label":"Gross domestic product (GDP) and main components (output, expenditure and income) - quarterly data","source":"ESTAT","updated":"2026-11-30T23:00:00+0100","value":{"0":0.6,"1":1.2,"2":1.3,"6":0.6,"7":1.2,"8":1.3,"3":0.6,"4":1.2,"5":1.3},"id":["freq","unit","s_adj","na_item","geo","time"],"size":[1,1,1,1,3,3],"dimension":{"freq":{"category":{"index":{"Q":0}}},"unit":{"category":{"index":{"CLV_PCH_SM":0}}},"s_adj":{"category":{"index":{"SCA":0}}},"na_item":{"category":{"index":{"B1GQ":0}}},"geo":{"category":{"index":{"EA":0,"EA21":1,"EA20":2}}},"time":{"category":{"index":{"2026-Q1":0,"2026-Q2":1,"2026-Q3":2}}}}}`;
// Trimmed from .../une_rt_m?geo=EA21&s_adj=SA&age=TOTAL&sex=T&unit=PC_ACT&lastTimePeriod=2 (October not yet in).
const EUROSTAT_UNE = `{"id":["freq","s_adj","age","unit","sex","geo","time"],"size":[1,1,1,1,1,1,2],"value":{"0":6.5},"updated":"2026-11-24T11:00:00+0100","dimension":{"freq":{"category":{"index":{"M":0}}},"s_adj":{"category":{"index":{"SA":0}}},"age":{"category":{"index":{"TOTAL":0}}},"unit":{"category":{"index":{"PC_ACT":0}}},"sex":{"category":{"index":{"T":0}}},"geo":{"category":{"index":{"EA21":0}}},"time":{"category":{"index":{"2026-09":0,"2026-10":1}}}}}`;
// Trimmed from www.ons.gov.uk/economy/inflationandpriceindices/timeseries/d7g7/mm23/data
const ONS_D7G7 = `{"months":[{"date":"2026 AUG","value":"3.1","label":"2026 AUG","year":"2026","month":"August","quarter":"","sourceDataset":"MM23","updateDate":"2026-09-15T23:00:00.000Z"},{"date":"2026 SEP","value":"3.5","label":"2026 SEP","year":"2026","month":"September","quarter":"","sourceDataset":"MM23","updateDate":"2026-10-20T23:00:00.000Z"},{"date":"2026 OCT","value":"3.6","label":"2026 OCT","year":"2026","month":"October","quarter":"","sourceDataset":"MM23","updateDate":"2026-11-18T00:00:00.000Z"}],"quarters":[{"date":"2026 Q3","value":"3.1","label":"2026 Q3","year":"2026","month":"","quarter":"Q3","sourceDataset":"MM23","updateDate":"2026-10-20T23:00:00.000Z"}],"description":{"title":"CPI ANNUAL RATE 00: ALL ITEMS 2015=100","cdid":"D7G7","releaseDate":"2026-11-18T00:00:00.000Z","nextRelease":"16 December 2026","unit":"%"}}`;
// Trimmed from www150.statcan.gc.ca/t1/wds/rest/getDataFromVectorsAndLatestNPeriods, vector 41690973 (CPI, 2002=100).
const pt = (refPer: string, value: number, releaseTime: string) => `{"refPer":"${refPer}","refPer2":"","value":${value},"decimals":1,"releaseTime":"${releaseTime}","frequencyCode":6}`;
const STATCAN_CPI = `[{"status":"SUCCESS","object":{"responseStatusCode":0,"productId":18100004,"coordinate":"2.2.0.0.0.0.0.0.0.0","vectorId":41690973,"vectorDataPoint":[${[
  ["2025-09-01", 165.1, "2025-10-21T08:30"], ["2025-10-01", 165.3, "2025-11-17T08:30"], ["2025-11-01", 165.4, "2025-12-15T08:30"], ["2025-12-01", 165.0, "2026-01-19T08:30"],
  ["2026-01-01", 165.0, "2026-02-17T08:30"], ["2026-02-01", 165.9, "2026-03-16T08:30"], ["2026-03-01", 167.4, "2026-04-20T08:30"], ["2026-04-01", 168.0, "2026-05-19T08:30"],
  ["2026-05-01", 169.6, "2026-06-22T08:30"], ["2026-06-01", 169.0, "2026-07-20T08:30"], ["2026-07-01", 169.9, "2026-08-17T08:30"], ["2026-08-01", 169.8, "2026-09-14T08:30"],
  ["2026-09-01", 170.0, "2026-10-19T08:30"], ["2026-10-01", 170.4, "2026-11-17T08:30"],
].map(([a, b, c]) => pt(a as string, b as number, c as string)).join(",")}]}}]`;
// Trimmed from the same service, vectors 2062815 (unemployment rate) and 62305752 (real GDP, quarterly).
const STATCAN_UNE_GDP = `[{"status":"SUCCESS","object":{"vectorId":2062815,"vectorDataPoint":[${pt("2026-09-01", 6.5, "2026-11-06T08:30")},${pt("2026-10-01", 6.7, "2026-11-06T08:30")}]}},{"status":"SUCCESS","object":{"vectorId":62305752,"vectorDataPoint":[${pt("2026-01-01", 2508609.0, "2026-11-30T08:30")},${pt("2026-04-01", 2533841.0, "2026-11-30T08:30")},${pt("2026-07-01", 2547648.0, "2026-11-30T08:30")}]}}]`;
// Trimmed from api.worldbank.org/v2/country/JP/indicator/FP.CPI.TOTL.ZG?format=json&mrv=2
const WB = `[{"page":1,"pages":1,"per_page":50,"total":2,"sourceid":"2","lastupdated":"2026-11-11"},[{"indicator":{"id":"FP.CPI.TOTL.ZG","value":"Inflation, consumer prices (annual %)"},"country":{"id":"JP","value":"Japan"},"countryiso3code":"JPN","date":"2025","value":3.17253034260247,"unit":"","obs_status":"","decimal":1},{"indicator":{"id":"FP.CPI.TOTL.ZG","value":"Inflation, consumer prices (annual %)"},"country":{"id":"JP","value":"Japan"},"countryiso3code":"JPN","date":"2024","value":2.7385368163524,"unit":"","obs_status":"","decimal":1}]]`;

test("matching: one area, one figure, the question's own measure", () => {
  const ez = matchWorld(q("Eurozone GDP growth in Q4 2026", EZ_GDP_RULES))!;
  assert.equal(ez.area.code, "EA");
  assert.equal(ez.measure, "yoy");
  assert.equal(ez.seasonal, true);
  const de = matchWorld(q("Germany GDP growth in Q4 2026?", DE_GDP_RULES))!;
  assert.equal(de.seasonal, false);
  assert.match(planFor(de)!.urls[0], /s_adj=NSA/);
  assert.equal(matchWorld(q("UK GDP growth in Q4 2026 (QoQ)?", UK_GDP_RULES))!.measure, "qoq");
  const ukCpi = matchWorld(q("U.K. Annual Inflation 2026", UK_CPI_RULES))!;
  assert.equal(ukCpi.area.source, "ons");
  assert.equal(ukCpi.measure, "yoy");
  assert.equal(matchWorld(q("November 2026 Unemployment Rate - Canada", CA_UNEMP_RULES))!.area.source, "statcan");
  assert.equal(matchWorld(q("November Inflation Canada - Monthly"))!.measure, "mom");
  const brazil = matchWorld(q("Brazil Annual Inflation 2026", "12-month period ending December 2026"))!;
  assert.equal(brazil.area.source, "worldbank");
  assert.equal(brazil.measure, "annual");
  assert.equal(matchWorld(q("UK Annual GDP Growth 2026"))!.area.source, "worldbank");
  // Must NOT match.
  assert.equal(matchWorld(q("November Inflation US - Annual", "Bureau of Labor Statistics")), null);
  assert.equal(matchWorld(q("Japan Core CPI YoY in 2026")), null);
  assert.equal(matchWorld(q("Japan GDP growth in Q4 2026 (QoQ Annualized)?")), null);
  assert.equal(matchWorld(q("China GDP growth (Y/Y) in Q4 2026?")), null);
  assert.equal(matchWorld(q("November Inflation China - Annual")), null);
  assert.equal(matchWorld(q("UK Recession in 2026?")), null);
  assert.equal(matchWorld(q("2026 World GDP Growth")), null);
  assert.equal(matchWorld(q("Bank of Canada Decision in December?")), null);
  assert.equal(matchWorld(q("South Korean SA Unemployment Up/Down in November?")), null);
  assert.equal(matchWorld(q("Canada vs UK inflation in 2026: which is higher?")), null);
});

test("matching: seasonal adjustment read from the rules, North Korea and one-period World Bank titles", () => {
  const nsa = matchWorld(q("Germany GDP growth in Q4 2026?", "GDP growth on the same quarter a year earlier, not seasonally adjusted, as published by Destatis."))!;
  assert.equal(nsa.seasonal, false);
  assert.match(planFor(nsa)!.urls[0], /s_adj=NSA/);
  const sa = matchWorld(q("France GDP growth in Q4 2026?", "year-on-year growth, seasonally and calendar adjusted, Eurostat flash estimate."))!;
  assert.equal(sa.seasonal, true);
  // Rules naming both are not plain enough.
  assert.equal(matchWorld(q("Italy GDP growth in Q4 2026?", "year-on-year growth, seasonally adjusted (not the non-seasonally adjusted figure)")), null);
  // Must NOT match.
  assert.equal(matchWorld(q("North Korea GDP growth in 2026?")), null);
  assert.equal(matchWorld(q("Japan inflation YoY for May 2027?")), null);
  assert.equal(matchWorld(q("India inflation in Q1 2027?")), null);
  assert.equal(matchWorld(q("Mexico inflation for the third quarter?")), null);
});

test("Eurostat: the preferred area code with the latest period", () => {
  const s = parseEurostat(JSON.parse(EUROSTAT_GDP), ["EA21", "EA", "EA20"])!;
  assert.deepEqual(s.latest, { period: "Q3 2026", value: 1.3 });
  assert.deepEqual(s.previous, { period: "Q2 2026", value: 1.2 });
  const u = parseEurostat(JSON.parse(EUROSTAT_UNE), ["EA21", "EA", "EA20"])!;
  assert.deepEqual(u.latest, { period: "September 2026", value: 6.5 });
  assert.equal(u.previous, null);
  assert.equal(eurostatPeriod("2026-11"), "November 2026");
  assert.equal(parseEurostat({ id: [], size: [] }, ["EA"]), null);
});

test("ONS, Statistics Canada and World Bank parsing", () => {
  const ons = parseOns(JSON.parse(ONS_D7G7), "months")!;
  assert.deepEqual(ons.latest, { period: "October 2026", value: 3.6 });
  assert.equal(onsPeriod("2026 JUL-SEP"), "July to September 2026");
  assert.equal(onsPeriod("2026 Q3"), "Q3 2026");
  assert.equal(ons.nextRelease, "16 December 2026");
  const cpi = parseStatcan(JSON.parse(STATCAN_CPI))!.get(41690973)!;
  const yoy = statcanSeries(cpi, "inflation", "yoy")!;
  // 170.4 / 165.3 = +3.1%, the figure Statistics Canada published for October 2026.
  assert.deepEqual(yoy.latest, { period: "October 2026", value: 3.1 });
  assert.deepEqual(yoy.previous, { period: "September 2026", value: pctChange(170.0, 165.1) });
  assert.deepEqual(statcanSeries(cpi, "inflation", "mom")!.latest, { period: "October 2026", value: 0.2 });
  const both = parseStatcan(JSON.parse(STATCAN_UNE_GDP))!;
  assert.deepEqual(statcanSeries(both.get(2062815)!, "unemployment", "rate")!.latest, { period: "October 2026", value: 6.7 });
  const gdp = statcanSeries(both.get(62305752)!, "gdp", "qoq")!;
  assert.deepEqual(gdp.latest, { period: "Q3 2026", value: 0.5 });
  assert.deepEqual(statcanSeries(both.get(62305752)!, "gdp", "qoq-annualized")!.latest, { period: "Q3 2026", value: 2.2 });
  // Year-on-year GDP needs five quarters: three are not enough.
  assert.equal(statcanSeries(both.get(62305752)!, "gdp", "yoy"), null);
  const wb = parseWorldBank(JSON.parse(WB))!;
  assert.equal(wb.latest.period, "2025");
  assert.ok(Math.abs(wb.latest.value - 3.17) < 0.01);
  assert.equal(parseWorldBank([{ message: "Invalid value" }]), null);
});

test("the read is context only and names its limits", () => {
  const match = matchWorld(q("U.K. Annual Inflation 2026", UK_CPI_RULES))!;
  const plan = planFor(match)!;
  assert.equal(plan.page, "https://www.ons.gov.uk/economy/inflationandpriceindices/timeseries/d7g7/mm23");
  const read = buildWorldRead({ match, plan, series: parseOns(JSON.parse(ONS_D7G7), "months")!, now: NOW });
  assert.equal(read.value, "3.6% for October 2026 (3.5% for September 2026)");
  assert.equal(read.chance, undefined);
  assert.match(read.detail, /next figure is due 16 December 2026/);
  assert.match(read.detail, /not a forecast/);
  assert.equal(read.asOf, "2026-11-18T00:00:00.000Z");
  const jp = matchWorld(q("Japan Annual Inflation 2026"))!;
  const wbRead = buildWorldRead({ match: jp, plan: planFor(jp)!, series: parseWorldBank(JSON.parse(WB))!, now: NOW });
  assert.match(wbRead.detail, /yearly average rather than December's 12-month rate/);
  assert.match(wbRead.url, /^https:\/\/data\.worldbank\.org\//);
});
