import { test } from "node:test";
import assert from "node:assert/strict";
import { gdpCandidates, parseEasternText, nextBeaReleases, nextClaimsRelease, NO_BLS_SCHEDULE, pceCandidates } from "./release-times.ts";
import { buildReleaseRead, matchRelease, pickBeaRelease } from "./release-calendar.ts";
import type { OutsideReader } from "./types.ts";

const NOW = Date.UTC(2026, 11, 2, 15);

// A stand-in for release-calendar.ts's reader that uses its own matching and wording but a fixed list of dates in
// place of BEA's file, so no request is made.
const DATES: Record<string, string[]> = {
  "Personal Income and Outlays": ["2026-09-25T12:30:00.000Z", "2026-10-30T12:30:00.000Z", "2026-11-25T13:30:00.000Z", "2026-12-23T13:30:00.000Z", "2027-01-29T13:30:00.000Z"],
  "Gross Domestic Product": ["2026-07-30T12:30:00.000Z", "2026-08-27T12:30:00.000Z", "2026-09-25T12:30:00.000Z", "2026-10-29T12:30:00.000Z", "2026-11-25T13:30:00.000Z", "2026-12-22T13:30:00.000Z", "2027-01-28T13:30:00.000Z"],
};
const asked: string[] = [];
const scheduleReader = (dates: Record<string, string[]>): OutsideReader => async (question, now) => {
  asked.push(question.title);
  const release = matchRelease(question, now);
  if (!release || release.agency !== "bea") return [];
  const pick = pickBeaRelease(dates[release.series] ?? [], release, []);
  const read = pick ? buildReleaseRead({ release, at: pick.at, url: "https://www.bea.gov/news/schedule", source: "Bureau of Economic Analysis (release schedule)", byRules: pick.byRules, rules: question.rules, now }) : null;
  return read ? [read] : [];
};

test("claims: the next release still to come, by the Labor Department's usual rule", () => {
  // Wednesday Dec 2, 2026: the week ended Nov 21 came out on Wednesday Nov 25 (Thanksgiving moved it); Nov 28 is next.
  assert.deepEqual(nextClaimsRelease(NOW), { weekEnded: "2026-11-28", at: "2026-12-03T13:30:00.000Z" });
  // A summer Thursday at 8:45 a.m. Eastern: that morning's release is out, so the next one is a week on.
  assert.deepEqual(nextClaimsRelease(Date.UTC(2026, 6, 9, 12, 45)), { weekEnded: "2026-07-11", at: "2026-07-16T12:30:00.000Z" });
  // A holiday Thursday (Christmas Day 2025) moves the release to Wednesday.
  assert.deepEqual(nextClaimsRelease(Date.UTC(2025, 11, 22, 15)), { weekEnded: "2025-12-20", at: "2025-12-24T13:30:00.000Z" });
  assert.equal(nextClaimsRelease(Number.NaN), null);
});

test("the plain questions are ones the schedule reader recognises", () => {
  for (const c of pceCandidates(NOW)) {
    const r = matchRelease(c.question, NOW);
    assert.ok(r && r.agency === "bea" && r.series === "Personal Income and Outlays", c.question.title);
  }
  assert.deepEqual(pceCandidates(NOW).map((c) => c.period), ["October 2026", "November 2026"]);
  assert.deepEqual(pceCandidates(Date.UTC(2027, 0, 10)).map((c) => c.period), ["November 2026", "December 2026"], "across a year end");
  const gdp = gdpCandidates(NOW);
  assert.equal(gdp.length, 7);
  assert.equal(gdp[0].period, "second quarter 2026, advance estimate");
  assert.equal(gdp.at(-1)!.period, "fourth quarter 2026, advance estimate");
  for (const [i, c] of gdp.entries()) {
    const r = matchRelease(c.question, NOW);
    assert.ok(r && r.agency === "bea" && r.series === "Gross Domestic Product", c.question.title);
    assert.equal((r as { estimate: number }).estimate, i === 6 ? 1 : (i % 3) + 1);
  }
  assert.deepEqual(gdpCandidates(Date.UTC(2027, 1, 1)).map((c) => c.period).slice(0, 4), ["third quarter 2026, advance estimate", "third quarter 2026, second estimate", "third quarter 2026, third estimate", "fourth quarter 2026, advance estimate"]);
});

test("BEA: the first release still ahead for each, with the period it most likely covers", async () => {
  asked.length = 0;
  const lines = await nextBeaReleases(NOW, scheduleReader(DATES));
  assert.deepEqual(lines.map((l) => [l.id, l.period, l.when]), [
    ["pce", "November 2026", "Wednesday, December 23, 2026 at 8:30 a.m. Eastern"],
    ["gdp", "third quarter 2026, third estimate", "Tuesday, December 22, 2026 at 8:30 a.m. Eastern"],
  ]);
  assert.deepEqual(lines.map((l) => l.at), ["2026-12-23T13:30:00.000Z", "2026-12-22T13:30:00.000Z"]);
  assert.equal(parseEasternText("Thursday, July 30, 2026 at 2:00 p.m. Eastern"), "2026-07-30T18:00:00.000Z");
  assert.equal(parseEasternText("Thursday, July 30, 2026 at 12:05 a.m. Eastern"), "2026-07-30T04:05:00.000Z");
  for (const bad of ["", "soon", "Smarch 3, 2026 at 8:30 a.m. Eastern", "July 30, 2026 at 13:00 p.m. Eastern"]) assert.equal(parseEasternText(bad), null);
  assert.ok(lines.every((l) => l.source.includes("Bureau of Economic Analysis") && l.url.startsWith("https://www.bea.gov/")));
});

test("BEA: a schedule that was not read gives nothing, after two questions at most, and a throwing reader is contained", async () => {
  asked.length = 0;
  assert.deepEqual(await nextBeaReleases(NOW, scheduleReader({})), []);
  assert.equal(asked.length, 2, "GDP is not asked for when the personal-income questions came back empty");
  assert.deepEqual(await nextBeaReleases(NOW, async () => { throw new Error("down"); }), []);
  assert.ok(NO_BLS_SCHEDULE.length > 40 && !/undefined|NaN/.test(NO_BLS_SCHEDULE));
});
