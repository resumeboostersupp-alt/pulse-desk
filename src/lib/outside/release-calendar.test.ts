import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FOMC_MEETINGS,
  buildReleaseRead,
  easternText,
  easternToUtc,
  fomcDecisionInMonth,
  matchRelease,
  monthYearIn,
  nextFomcDecision,
  parseBeaDates,
  parseCensusCalendar,
  pickBeaRelease,
  quarterIn,
  rulesDays,
} from "./release-calendar.ts";
import type { OutsideQuestion } from "./types.ts";

const NOW = Date.UTC(2026, 11, 1, 21);

// Trimmed from https://apps.bea.gov/API/signup/release_dates.json (2026-12-01). The duplicate June 2026 trade date is
// as published.
const BEA = `{"U.S. International Trade in Goods and Services":{"release_dates":["2026-06-09T12:30:00+00:00","2026-06-09T12:30:00+00:00","2026-09-03T12:30:00+00:00","2026-10-06T12:30:00+00:00","2026-11-04T13:30:00+00:00","2026-12-08T13:30:00+00:00","2027-01-07T13:30:00+00:00"]},"Gross Domestic Product":{"release_dates":["2026-09-30T12:30:00+00:00","2026-10-29T12:30:00+00:00","2026-11-25T13:30:00+00:00","2026-12-23T13:30:00+00:00","2027-01-28T13:30:00+00:00","2027-02-25T13:30:00+00:00","2027-03-31T12:30:00+00:00"]},"Personal Income and Outlays":{"release_dates":["2026-10-29T12:30:00+00:00","2026-11-25T13:30:00+00:00","2026-12-23T13:30:00+00:00","2027-01-28T13:30:00+00:00"]},"Trade in Value Added":{"release_dates":[]}}`;

// Trimmed from https://www.census.gov/economic-indicators/calendar-listview-2026.html (2026-12-01).
const CENSUS = `<table class="sortable" width="100%" border="0" id="calendar">
            <tr height="20">
               <th width="62%" height="20"><span class="list">Indicator</span></th>
               <th width="14%">Release Date</th>
               <th width="9%">Time</th>
               <th width="15%">Period Covered</th>
               <td class="hiden" >A202601021000</td>
               <td class="hiden" >A202511</td>
            </tr>
            <tr height="20">
                <td height="20"><a href="/construction/nrc">New Residential Construction (Building Permits, Housing Starts,
                    and Housing Completions)</a></td>
                <td sorttable_customkey="202601090830">January 9, 2026</td>
                <td>8:30 AM</td>
                <td>September 2025</td>
                <td class="hiden">A202601090830</td>
                <td class="hiden">A202509</td>
            </tr>
            <tr height="20">
                <td height="20"><a href="/retail">Advance Monthly Sales for Retail and Food Services</a></td>
                <td sorttable_customkey="202612160830">December 16, 2026</td>
                <td>8:30 AM</td>
                <td>November 2026</td>
			      <td class="hiden" >A202612160830</td>
               <td class="hiden" >A202611</td>
            </tr>
            <tr height="20">
                <td height="20"><a href="/mtis/">Manufacturing and Trade: Inventories and Sales</a></td>
                <td sorttable_customkey="202612161000">December 16, 2026</td>
                <td>10:00 AM</td>
                <td>October 2026</td>
			      <td class="hiden" >A202612161000</td>
               <td class="hiden" >A202610</td>
            </tr>
</table>`;

const q = (title: string, rules = "", outcomes = ["Yes", "No"]): OutsideQuestion => ({
  venue: "polymarket",
  title,
  category: "Economy",
  closesAt: null,
  rules,
  outcomes: outcomes.map((label) => ({ label, price: null })),
});

// Rules trimmed from Polymarket (gamma-api, 2026-12-01).
const GDP_RULES = `This market will resolve according to the seasonally adjusted and annualized GDP "Advance Estimate" release for Q4 of 2026, scheduled for January 28, 2027. If the reported value falls exactly between two brackets, then this market will resolve to the higher range bracket. The GDP release will be made available here: https://www.bea.gov/data/gdp/gross-domestic-product`;
const PCE_RULES = `This is a market about inflation, as measured by the Personal Consumption Expenditures (PCE) Price Index, over the 12-month period ending November 2026, seasonally adjusted, as reported by the Bureau of Economic Analysis. The resolution source for this market will be the BEA Personal Income and Outlays report for November 2026 (https://www.bea.gov/data/personal-consumption-expenditures-price-index), currently scheduled to be released on December 23, 2026, at 8:30 AM ET.`;

test("Eastern time conversion, winter and summer", () => {
  assert.equal(new Date(easternToUtc("2026-12-09", 14, 0)).toISOString(), "2026-12-09T19:00:00.000Z");
  assert.equal(new Date(easternToUtc("2026-07-29", 14, 0)).toISOString(), "2026-07-29T18:00:00.000Z");
  assert.equal(easternText("2026-12-23T13:30:00.000Z"), "Wednesday, December 23, 2026 at 8:30 a.m. Eastern");
});

test("FOMC table and next decision", () => {
  assert.equal(FOMC_MEETINGS.length, 16);
  assert.ok(FOMC_MEETINGS.every((m, i) => i === 0 || m.decision > FOMC_MEETINGS[i - 1].decision));
  const next = nextFomcDecision(NOW)!;
  assert.equal(next.decision, "2026-12-09");
  assert.equal(next.statementAt, "2026-12-09T19:00:00.000Z");
  assert.equal(next.projections, true);
  // Just after the December statement, the next is January 2027.
  assert.equal(nextFomcDecision(Date.parse("2026-12-09T19:00:01Z"))!.decision, "2027-01-27");
  assert.equal(nextFomcDecision(Date.parse("2028-01-01T00:00:00Z")), null);
  assert.equal(fomcDecisionInMonth(2027, 2)!.decision, "2027-03-17");
  assert.equal(fomcDecisionInMonth(2027, 1), null);
});

test("BEA and Census schedule parsing", () => {
  const bea = parseBeaDates(JSON.parse(BEA))!;
  assert.equal(bea.get("U.S. International Trade in Goods and Services")!.filter((x) => x.startsWith("2026-06-09")).length, 1);
  assert.equal(bea.has("Trade in Value Added"), false);
  assert.equal(parseBeaDates([1, 2]), null);
  const rows = parseCensusCalendar(CENSUS);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[1], { name: "Advance Monthly Sales for Retail and Food Services", at: "2026-12-16T13:30:00.000Z", period: "November 2026" });
  assert.match(rows[0].name, /^New Residential Construction \(Building Permits, Housing Starts, and Housing Completions\)$/);
});

test("periods in titles", () => {
  assert.deepEqual(monthYearIn("PCE YoY - November 2026"), { year: 2026, m0: 10 });
  assert.equal(monthYearIn("October 2026 vs November 2026"), null);
  assert.deepEqual(quarterIn("US GDP growth in Q4 2026?"), { year: 2026, q: 4 });
  assert.deepEqual(quarterIn("GDP in the third quarter of 2026"), { year: 2026, q: 3 });
  assert.deepEqual(rulesDays(PCE_RULES), ["2026-12-23"]);
});

test("matching US releases, strictly", () => {
  const gdp = matchRelease(q("US GDP growth in Q4 2026?", GDP_RULES), NOW)!;
  assert.equal(gdp.agency, "bea");
  const pce = matchRelease(q("PCE YoY - November 2026", PCE_RULES), NOW)!;
  assert.equal(pce.agency === "bea" && pce.series, "Personal Income and Outlays");
  const retail = matchRelease(q("US retail sales in November 2026 above 0.5%?"), NOW)!;
  assert.equal(retail.agency === "census" && retail.period, "November 2026");
  const fed = matchRelease(q("Fed Decision in December?", "", ["No change", "25 bps decrease"]), NOW)!;
  assert.equal(fed.agency === "fomc" && fed.meeting.decision, "2026-12-09");
  // Must NOT match.
  assert.equal(matchRelease(q("UK GDP growth in Q4 2026 (QoQ)?", "GDP first quarterly estimate, UK"), NOW), null);
  assert.equal(matchRelease(q("Eurozone GDP growth in Q4 2026", "Eurostat Preliminary Flash Estimate"), NOW), null);
  assert.equal(matchRelease(q("US recession by end of 2026?"), NOW), null);
  assert.equal(matchRelease(q("November Inflation US - Annual", "Bureau of Labor Statistics CPI"), NOW), null);
  assert.equal(matchRelease(q("Negative GDP growth in 2026?"), NOW), null);
  assert.equal(matchRelease(q("Fed rate cut by March?"), NOW), null);
  assert.equal(matchRelease(q("November 2026 Unemployment Rate - Canada", "Statistics Canada Labour Force Survey"), NOW), null);
});

test("picking the BEA release: by the rules' day, else by the usual lag", () => {
  const bea = parseBeaDates(JSON.parse(BEA))!;
  const gdp = matchRelease(q("US GDP growth in Q4 2026?", GDP_RULES), NOW)!;
  assert.deepEqual(pickBeaRelease(bea.get("Gross Domestic Product")!, gdp as never, rulesDays(GDP_RULES)), { at: "2027-01-28T13:30:00.000Z", byRules: true });
  assert.deepEqual(pickBeaRelease(bea.get("Gross Domestic Product")!, gdp as never, []), { at: "2027-01-28T13:30:00.000Z", byRules: false });
  const third = matchRelease(q("US GDP growth in Q3 2026 third estimate?"), NOW)!;
  assert.equal(pickBeaRelease(bea.get("Gross Domestic Product")!, third as never, [])!.at, "2026-12-23T13:30:00.000Z");
  const trade = matchRelease(q("US trade deficit for October 2026 above $60B?"), NOW)!;
  assert.equal(pickBeaRelease(bea.get("U.S. International Trade in Goods and Services")!, trade as never, [])!.at, "2026-12-08T13:30:00.000Z");
  const pce = matchRelease(q("PCE YoY - November 2026"), NOW)!;
  assert.equal(pickBeaRelease(bea.get("Personal Income and Outlays")!, pce as never, [])!.at, "2026-12-23T13:30:00.000Z");
});

test("the read: context only, in plain words, and nothing once released", () => {
  const release = matchRelease(q("PCE YoY - November 2026", PCE_RULES), NOW)!;
  const read = buildReleaseRead({ release, at: "2026-12-23T13:30:00.000Z", url: "https://www.bea.gov/news/schedule", source: "Bureau of Economic Analysis (release schedule)", byRules: true, rules: PCE_RULES, now: NOW })!;
  assert.equal(read.value, "Wednesday, December 23, 2026 at 8:30 a.m. Eastern");
  assert.equal(read.chance, undefined);
  assert.equal(read.chanceFor, undefined);
  assert.match(read.detail, /this says when, not what/);
  assert.equal(buildReleaseRead({ release, at: "2026-11-25T13:30:00.000Z", url: "x", source: "x", byRules: true, rules: "", now: NOW }), null);
  // The lag rule picked a day the rules do not name: say so.
  const clash = buildReleaseRead({ release, at: "2027-01-28T13:30:00.000Z", url: "x", source: "x", byRules: false, rules: PCE_RULES, now: NOW })!;
  assert.match(clash.detail, /rules name a different day \(December 23, 2026\)/);
});

test("Census: the yearless page and the year's page are both tried, at most two requests, and nothing throws", async () => {
  const realFetch = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (url: string | URL) => {
    const u = String(url);
    asked.push(u);
    // The yearless page holds next year's calendar (no November 2026 row); the -2026 page holds the row.
    if (u.endsWith("calendar-listview.html")) return new Response(CENSUS.replace(/November 2026/g, "November 2027"), { status: 200 });
    if (u.endsWith("calendar-listview-2026.html")) return new Response(CENSUS, { status: 200 });
    return new Response("no", { status: 404 });
  }) as typeof fetch;
  try {
    const { default: read } = await import("./release-calendar-read.ts");
    const reads = await read(q("US retail sales in November 2026 above 0.5%?"), NOW);
    assert.equal(reads.length, 1);
    assert.equal(reads[0].value, "Wednesday, December 16, 2026 at 8:30 a.m. Eastern");
    assert.equal(reads[0].url, "https://www.census.gov/economic-indicators/calendar-listview-2026.html");
    assert.ok(asked.length <= 2);
    // A December period is released the next year: the 2027 pages are asked, and a missing row gives nothing.
    const dec = await read(q("US retail sales in December 2026 above 0.5%?"), NOW);
    assert.deepEqual(dec, []);
    assert.ok(asked.some((u) => u.endsWith("calendar-listview-2027.html")));
    // A page that fails is not an error.
    globalThis.fetch = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    assert.deepEqual(await read(q("US new home sales in October 2026 above 700k?"), NOW), []);
  } finally {
    globalThis.fetch = realFetch;
  }
});
