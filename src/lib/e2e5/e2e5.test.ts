// e2e5 (data and formulas end to end, round 5 of 40): the Macro tab's pipeline (pipeline 10) where values broke.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextBeaReleases, pceCandidates } from "../outside/release-times.ts";
import { buildReleaseRead, matchRelease, pickBeaRelease } from "../outside/release-calendar.ts";
import type { OutsideReader } from "../outside/types.ts";
import { curveSpreads, type CurveRow } from "../macro-markets.ts";
import { runMonitors, type MonitorInputs } from "../feed-monitors.ts";

// BEA's personal-income and GDP dates as its file lists them (the 2026-12 and 2027-01 releases).
const DATES: Record<string, string[]> = {
  "Personal Income and Outlays": ["2026-10-30T12:30:00.000Z", "2026-11-25T13:30:00.000Z", "2026-12-23T13:30:00.000Z", "2027-01-29T13:30:00.000Z"],
  "Gross Domestic Product": ["2026-10-29T12:30:00.000Z", "2026-11-25T13:30:00.000Z", "2026-12-22T13:30:00.000Z", "2027-01-28T13:30:00.000Z"],
};
const reader = (asked: string[]): OutsideReader => async (question, now) => {
  asked.push(question.title);
  const release = matchRelease(question, now);
  if (!release || release.agency !== "bea") return [];
  const pick = pickBeaRelease(DATES[release.series] ?? [], release, []);
  const read = pick ? buildReleaseRead({ release, at: pick.at, url: "https://www.bea.gov/news/schedule", source: "Bureau of Economic Analysis (release schedule)", byRules: pick.byRules, rules: question.rules, now }) : null;
  return read ? [read] : [];
};

test("BEA release times: after the month's PCE release, the next one is still named (live 12-25: none shown for 2 days)", async () => {
  // Christmas Day 2026: November's PCE came out 12-23, October's in November. Before: both months asked were past.
  const now = Date.UTC(2026, 11, 25, 12);
  assert.deepEqual(pceCandidates(now).map((c) => c.period), ["November 2026", "December 2026"]);
  const asked: string[] = [];
  const lines = await nextBeaReleases(now, reader(asked));
  assert.deepEqual(lines.map((l) => [l.id, l.period, l.at]), [
    ["pce", "December 2026", "2027-01-29T13:30:00.000Z"],
    ["gdp", "fourth quarter 2026, advance estimate", "2027-01-28T13:30:00.000Z"],
  ]);
  // Before the 20th nothing changes: two months back, then last month (a late release is still found).
  assert.deepEqual(pceCandidates(Date.UTC(2026, 11, 2, 15)).map((c) => c.period), ["October 2026", "November 2026"]);
  assert.deepEqual(pceCandidates(Date.UTC(2026, 11, 19, 23)).map((c) => c.period), ["October 2026", "November 2026"]);
  // On the day itself, before 8:30 a.m. Eastern, last month's release is the one ahead.
  const morning = await nextBeaReleases(Date.UTC(2026, 11, 23, 12), reader([]));
  assert.equal(morning[0]?.period, "November 2026");
  assert.equal(morning[0]?.at, "2026-12-23T13:30:00.000Z");
  // Across the year end: January 25 asks December and January.
  assert.deepEqual(pceCandidates(Date.UTC(2027, 0, 25)).map((c) => c.period), ["December 2026", "January 2027"]);
});

test("BEA release times: a schedule not read still costs two questions at most", async () => {
  const asked: string[] = [];
  const none: OutsideReader = async (q) => {
    asked.push(q.title);
    return [];
  };
  assert.deepEqual(await nextBeaReleases(Date.UTC(2026, 11, 25, 12), none), []);
  assert.equal(asked.length, 2);
});

const NOW = Date.UTC(2026, 11, 25, 12);
const BASE: MonitorInputs = { now: NOW, shapes: [], previousShapes: {}, treasury: null, fredDgs10: null, coinbaseBtc: null, krakenBtc: null, deribitOi: [], bitfinexOi: [], kp: null };
const rows: CurveRow[] = [
  { date: "2026-12-21", m3: 4.3, y2: 4.1, y10: 5.0 },
  { date: "2026-12-22", m3: 4.31, y2: 4.12, y10: 5.02 },
  { date: "2026-12-23", m3: 4.32, y2: 4.13, y10: 5.03 },
  { date: "2026-12-24", m3: 4.33, y2: 4.15, y10: 5.04 },
];
const agree = (x: MonitorInputs) => runMonitors(x).findings.find((f) => f.id === "agree:dgs10");

test("Treasury vs FRED 10-year: compared on FRED's own date, not only when the newest dates meet", () => {
  const c = curveSpreads(rows)!;
  assert.equal(c.history.find((h) => h.date === "2026-12-22")?.y10, 5.02, "each point keeps the day's 10-year");
  // Live 12-25: Treasury's newest 12-24, FRED's 12-22. Before: "compared when they meet", nothing compared.
  const same = agree({ ...BASE, treasury: c, fredDgs10: { date: "2026-12-22", value: 5.02 } });
  assert.equal(same?.level, "green");
  assert.match(same!.text, /on 2026-12-22 .*agree \(5\.02%\)/);
  const off = agree({ ...BASE, treasury: c, fredDgs10: { date: "2026-12-22", value: 5.22 } });
  assert.equal(off?.level, "amber");
  assert.match(off!.text, /Treasury 5\.02% vs FRED DGS10 5\.22%/);
  // A copy read before e2e5 has no 10-year on its points: FRED's T10Y2Y against the copy's own 2s10s that day.
  const old = { ...c, history: c.history.map(({ y10: _y, ...h }) => h) };
  assert.equal(agree({ ...BASE, treasury: old, fredDgs10: { date: "2026-12-22", value: 5.02 }, fredT10y2y: { date: "2026-12-22", value: 0.9 } })?.level, "green");
  const wide = agree({ ...BASE, treasury: old, fredDgs10: { date: "2026-12-22", value: 5.02 }, fredT10y2y: { date: "2026-12-22", value: 1.2 } });
  assert.equal(wide?.level, "amber");
  assert.match(wide!.text, /Treasury 0\.9 vs FRED T10Y2Y 1\.2/);
  // No day in common: the old words, green, nothing compared.
  const far = agree({ ...BASE, treasury: c, fredDgs10: { date: "2026-11-02", value: 9 } });
  assert.equal(far?.level, "green");
  assert.match(far!.text, /compared when they meet/);
});
