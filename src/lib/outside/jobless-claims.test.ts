import { test } from "node:test";
import assert from "node:assert/strict";
import { buildClaimsRead, latestReleasedWeek, matchClaimsQuestion, parseClaimsXml, releaseDay, weekEndingIn } from "./jobless-claims.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from the XML output of https://oui.doleta.gov/unemploy/wkclaims/report.asp (national, 2025 to 2026, run
// 2026-12-02): the two latest weeks with figures and three later weeks that carry only seasonal factors.
const XML = "<r539cyNational rundate=\"12/2/2026\"><week><weekEnded>10/24/2026</weekEnded><InitialClaims><NSA>179,649</NSA><SF>92.0</SF><SA>195,000</SA><SA4WK>197,000</SA4WK></InitialClaims><ContinuedClaims><NSA>1,493,455</NSA><SF>87.0</SF><SA>1,717,000</SA><SA4WK>1,709,250</SA4WK></ContinuedClaims><IUR><NSA>1.0</NSA><SA>1.1</SA></IUR><CoveredEmployment>153,911,765</CoveredEmployment></week><week><weekEnded>10/31/2026</weekEnded><InitialClaims><NSA>178,112</NSA><SF>93.3</SF><SA>191,000</SA><SA4WK>195,250</SA4WK></InitialClaims><ContinuedClaims><NSA>1,499,749</NSA><SF>88.6</SF><SA>1,693,000</SA><SA4WK>1,706,750</SA4WK></ContinuedClaims><IUR><NSA>1.0</NSA><SA>1.1</SA></IUR><CoveredEmployment>153,911,765</CoveredEmployment></week><week><weekEnded>11/07/2026</weekEnded><InitialClaims><NSA>&#160;</NSA><SF>103.6</SF><SA>&#160;</SA><SA4WK>&#160;</SA4WK></InitialClaims><ContinuedClaims><NSA>&#160;</NSA><SF>87.5</SF><SA>&#160;</SA><SA4WK>&#160;</SA4WK></ContinuedClaims><IUR><NSA>&#160;</NSA><SA>&#160;</SA></IUR><CoveredEmployment>&#160;</CoveredEmployment></week><week><weekEnded>11/28/2026</weekEnded><InitialClaims><NSA>&#160;</NSA><SF>100.6</SF><SA>&#160;</SA><SA4WK>&#160;</SA4WK></InitialClaims><ContinuedClaims><NSA>&#160;</NSA><SF>105.9</SF><SA>&#160;</SA><SA4WK>&#160;</SA4WK></ContinuedClaims><IUR><NSA>&#160;</NSA><SA>&#160;</SA></IUR><CoveredEmployment>&#160;</CoveredEmployment></week><week><weekEnded>12/05/2026</weekEnded><InitialClaims><NSA>&#160;</NSA><SF>136.8</SF><SA>&#160;</SA><SA4WK>&#160;</SA4WK></InitialClaims><ContinuedClaims><NSA>&#160;</NSA><SF>98.5</SF><SA>&#160;</SA><SA4WK>&#160;</SA4WK></ContinuedClaims><IUR><NSA>&#160;</NSA><SA>&#160;</SA></IUR><CoveredEmployment>&#160;</CoveredEmployment></week></r539cyNational>";

const NOW = Date.parse("2026-12-02T15:00:00Z");
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "kalshi", title: "How many initial jobless claims will there be the week ending Dec 5, 2026?", category: "Economics", closesAt: "2026-12-10T13:30:00Z",
  rules: "If the number of initial jobless claims for the week ending Dec 5, 2026 is above 210,000, as first reported by the Department of Labor, then the market resolves to Yes.",
  outcomes: [{ label: "Above 210,000", price: 0.35 }, { label: "Above 200,000", price: 0.6 }, { label: "Above 190,000", price: 0.85 }],
  ...over,
});

test("the claims XML parses; future weeks carry only factors", () => {
  const w = parseClaimsXml(XML);
  assert.equal(w.length, 5);
  assert.deepEqual(w[1], { weekEnded: "2026-10-31", sa: 191000, sa4: 195250, nsa: 178112, factor: 93.3 });
  assert.deepEqual(w[4], { weekEnded: "2026-12-05", sa: null, sa4: null, nsa: null, factor: 136.8 });
  assert.deepEqual(parseClaimsXml("<html>error</html>"), []);
});

test("weeks and release days", () => {
  assert.equal(weekEndingIn("the week ending Dec 5, 2026?", 2026), "2026-12-05");
  assert.equal(weekEndingIn("week ending Sep 27", 2025), "2025-09-27");
  assert.equal(weekEndingIn("week ending Dec 4, 2026", 2026), null); // not a Saturday
  assert.equal(releaseDay("2026-12-05"), "2026-12-10");
  assert.equal(releaseDay("2026-11-21"), "2026-11-25"); // Thanksgiving week: Wednesday
  assert.equal(releaseDay("2026-12-19"), "2026-12-24"); // Christmas Day is a Friday in 2026: Thursday holds
  assert.equal(latestReleasedWeek(NOW), "2026-11-21");
  assert.equal(latestReleasedWeek(Date.parse("2026-12-03T14:00:00Z")), "2026-11-28");
});

test("matching", () => {
  assert.deepEqual(matchClaimsQuestion(q(), NOW), { week: "2026-12-05" });
  assert.deepEqual(matchClaimsQuestion({ title: "Initial jobless claims this week?", rules: "Resolves on the DOL release for the week ending Dec 5.", closesAt: "2026-12-10T13:30:00Z" }, NOW), { week: "2026-12-05" });
  for (const t of [
    "How many continuing jobless claims for the week ending Dec 5, 2026?",
    "Will Texas initial jobless claims exceed 20,000 the week ending Dec 5, 2026?",
    "Highest initial jobless claims in 2026?",
    "November Unemployment Rate",
    "How many jobs added in November?",
    "Will initial jobless claims hit 300,000 by end of 2026?",
  ]) assert.equal(matchClaimsQuestion({ title: t, rules: "", closesAt: "2026-12-31T00:00:00Z" }, NOW), null, t);
});

test("read: latest figures, the lag, the release day and the seasonal factor; no chance", () => {
  const read = buildClaimsRead(q(), matchClaimsQuestion(q(), NOW)!, parseClaimsXml(XML), NOW)!;
  assert.equal(read.id, "dol-jobless-claims");
  assert.equal(read.chance, undefined);
  assert.equal(read.value, "191,000 for the week ending Oct 31, 2026 (seasonally adjusted); four-week average 195,250; the week before 195,000");
  assert.match(read.detail, /runs 3 weeks behind DOL's weekly news release: the figure for the week ending Nov 21, 2026 is already out/);
  assert.match(read.detail, /normally reported on Dec 10, 2026 at 8:30 a\.m\. Eastern/);
  assert.match(read.detail, /seasonal factor for that week is 136\.8/);
  assert.match(read.detail, /in "Above 190,000"/);
  assert.equal(read.url, "https://oui.doleta.gov/unemploy/claims.asp");
  assert.equal(buildClaimsRead(q(), { week: null }, [], NOW), null);
});
