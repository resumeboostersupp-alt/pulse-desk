// dataaudit10 (end-to-end flow audit, 2026-12-14): every test here was run on integrator 5da8014d first and failed there
// (the builder's failing-first log is kept outside the repository). research/dataaudit10-findings.md has the rows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildView, type RawHeadline } from "./sentiment3.ts";
import { freshSince, s3AsOf } from "./sentiment3-day.server.ts";
import { insiderEventSession } from "./catalysts5/event-session.ts";
import { insiderChip, moodChips } from "./signals/context.ts";
import { insiderCoverOf, senateNames } from "./signals/context.server.ts";
import { windowReturn } from "./buying-windows.ts";
import { labelOf, setupDue } from "./under10-setup.ts";
import { readyToGrade, type RecordRow } from "./signals/forward.ts";
import { finishedCutoff } from "./conformal-assets.ts";
import { seriesFromChart, type YahooChart } from "./ranges.ts";
import type { S3Row } from "./sentiment3-day.ts";
import { DATASETS, judgeDataset } from "./data-status/registry.ts";

// ---------------------------------------------------------------- F1: a session's news record is read as of its close
test("F1: session D's news record is read as of D's close, not the time it is written", () => {
  // 2026-12-14 (Monday, standard time): the close is 21:00 UTC; a run at 23:30 UTC reads as of 21:00 UTC.
  assert.equal(s3AsOf("2026-12-14", Date.parse("2026-12-14T23:30:00Z")), Date.parse("2026-12-14T21:00:00Z"));
  // daylight time: 20:00 UTC; a half day (2026-11-27, day after Thanksgiving): 18:00 UTC
  assert.equal(s3AsOf("2027-04-01", Date.parse("2027-04-02T01:00:00Z")), Date.parse("2027-04-01T20:00:00Z"));
  assert.equal(s3AsOf("2026-11-27", Date.parse("2026-11-27T22:00:00Z")), Date.parse("2026-11-27T18:00:00Z"));
});

test("F1: a story published after `now` is not counted in a view read as of `now`", () => {
  const NOW = Date.parse("2026-12-14T21:00:00Z");
  const h = (title: string, outlet: string, at: number): RawHeadline => ({ title, outlet, source: outlet, at: new Date(at).toISOString(), snippet: "", url: `https://x.example/${encodeURIComponent(title)}` });
  const base = { symbol: "ACME", kind: "equity" as const, name: "Acme Robotics Inc.", notRead: [], readers: [], lookedFor: "stories tagged ACME", now: NOW, experts: [] };
  const before = [h("Acme Robotics wins Army contract", "Reuters", NOW - 86_400_000), h("UBS upgrades Acme Robotics to Buy from Neutral", "CNBC", NOW - 2 * 86_400_000), h("Acme Robotics beats estimates, raises guidance", "Bloomberg", NOW - 3 * 86_400_000)];
  const after = [h("Acme Robotics plunges after it cuts full-year guidance", "Reuters", NOW + 3_600_000), h("Acme Robotics misses estimates and slashes outlook", "Bloomberg", NOW + 2 * 3_600_000)];
  const only = buildView({ ...base, raw: before });
  const withLater = buildView({ ...base, raw: [...before, ...after] });
  assert.equal(withLater.media.counts.independent, only.media.counts.independent, "stories after the cut are not counted");
  assert.equal(withLater.media.score.score, only.media.score.score);
});

test("F1b: 'fresh' stories for D start at the previous session's real close (daylight time and half days)", () => {
  assert.equal(freshSince("2027-04-02"), Date.parse("2027-04-01T20:00:00Z"));
  assert.equal(freshSince("2026-11-30"), Date.parse("2026-11-27T18:00:00Z"));
  assert.equal(freshSince("2026-12-15"), Date.parse("2026-12-14T21:00:00Z"));
});

// ---------------------------------------------------------------- F2: catalysts5 insider buys dated by acceptance
test("F2: an insider buy accepted after the close belongs to the next session; without a time, the day after filing", () => {
  assert.equal(insiderEventSession("2026-12-10T23:30:00Z", "2026-12-10"), "2026-12-11"); // 18:30 ET
  assert.equal(insiderEventSession("2026-12-10T15:00:00Z", "2026-12-10"), "2026-12-10"); // 10:00 ET
  assert.equal(insiderEventSession(null, "2026-12-11"), "2026-12-14"); // Friday filing, no time: Monday
});

// ---------------------------------------------------------------- F3: the insider chip never says "none" for an unread stock
test("F3: the insider chip says 'not read' for a stock whose Form 4s were never read", () => {
  const c = insiderChip([], "2026-12-14", insiderCoverOf(null));
  assert.equal(c.value, "not read");
  assert.doesNotMatch(c.line, /No open-market insider/);
});

test("F3: when the newest 12 filings reach back less than 90 days, the chip names the day it covers from", () => {
  const refs = Array.from({ length: 12 }, (_, i) => ({ filed: `2026-11-${String(30 - i).padStart(2, "0")}` }));
  const cover = insiderCoverOf(refs);
  assert.deepEqual(cover, { read: true, since: "2026-11-19" });
  const c = insiderChip([{ filed: "2026-11-25", code: "S", shares: 100, price: 10 }], "2026-12-14", cover);
  assert.match(c.line, /since 2026-11-19/);
  assert.equal(insiderCoverOf(refs.slice(0, 5)).since, null, "fewer than 12 filings: the list is the whole recent record");
});

// ---------------------------------------------------------------- L2, L3, L4: the other context chips follow their tabs' rules
const row = (media: number | null, last7: number): S3Row => ["ACME", "e", media, 0, last7, null, 0, [], 0, 0, 0, 1];
test("L2/L3: the mood chip uses the boards' ±20 lines and the buzz chip sentiment4's three earlier records", () => {
  const [mood] = moodChips([{ day: "2026-12-14", row: row(18, 4) }]);
  assert.match(mood.line, /^Counted stories are mixed/);
  const recs = ["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-14"].map((day, i) => ({ day, row: row(5, i === 3 ? 8 : 2) }));
  assert.equal(moodChips(recs)[1].value, "4.0x usual");
});

test("L4: a Senate report's dotted class share matches the scan's dashed spelling", () => {
  assert.ok(senateNames(["BRK-B"]).includes("BRK.B"));
});

// ---------------------------------------------------------------- F4: buying windows graded on one share basis
test("F4: a split inside a buying window does not grade as a crash", () => {
  // anchor stored 100 on 12-01; a 2-for-1 on 12-05; Yahoo's later series is re-based: 50 on 12-01, 52 on 12-10.
  const s = { days: ["2026-12-01", "2026-12-02", "2026-12-05", "2026-12-10"], closes: [50, 50.5, 51, 52] };
  const w = windowReturn(s, "2026-12-01", "2026-12-10", 100)!;
  assert.ok(Math.abs(w.r - 0.04) < 1e-9, `r ${w.r}`);
  // no close on the opening day in the series: the stored anchor stands
  const w2 = windowReturn({ days: ["2026-12-10"], closes: [104] }, "2026-12-01", "2026-12-10", 100)!;
  assert.ok(Math.abs(w2.r - 0.04) < 1e-9);
});

// ---------------------------------------------------------------- F5: Under $10 setup waits for the late closes
test("F5: a setup record's 20-session horizon is not due the night its 20th session first appears", () => {
  const sessions = ["2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-28", "2026-12-01", "2026-12-02", "2026-12-03"];
  assert.equal(setupDue(20, sessions, sessions[19]), false);
  assert.equal(setupDue(20, sessions, sessions[21]), true);
  // why it matters: a name whose 20th close is not stored yet is graded on its 19th as "stopped"
  const closes = new Map(sessions.slice(0, 19).map((d) => [d, 11] as [string, number]));
  assert.equal(labelOf(10, closes, sessions.slice(0, 20), 10).stopped20, true);
});

// ---------------------------------------------------------------- F6: signals1 grader waits for the names' horizon closes
test("F6: a session is not graded while 15% of its names lack the horizon close (until three sessions later)", () => {
  const rows: RecordRow[] = Array.from({ length: 100 }, (_, i) => [`S${i}`, "buy", 1, 10]);
  const closes = new Map(rows.map(([s], i) => [s, [10, i < 85 ? 11 : null]] as [string, [number | null, number | null]]));
  assert.equal(readyToGrade(rows, closes, 0), false);
  assert.equal(readyToGrade(rows, closes, 3), true);
  const all = new Map(rows.map(([s]) => [s, [10, 11]] as [string, [number | null, number | null]]));
  assert.equal(readyToGrade(rows, all, 0), true);
});

// ---------------------------------------------------------------- F7: conformal asset ranges issue from finished bars
test("F7: a running bar is not the origin of a conformal range", () => {
  // BTC mid-UTC-day: today's bar is dropped; a fund before the NYSE close: today's bar dropped; after it, kept.
  assert.equal(finishedCutoff("crypto", Date.parse("2026-12-14T12:00:00Z"), "UTC"), "2026-12-14");
  assert.equal(finishedCutoff("fund", Date.parse("2026-12-14T18:00:00Z"), "America/New_York"), "2026-12-14");
  assert.equal(finishedCutoff("fund", Date.parse("2026-12-14T22:00:00Z"), "America/New_York"), undefined);
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 1000;
  const chart: YahooChart = { chart: { result: [{ meta: { exchangeTimezoneName: "UTC" }, timestamp: [day("2026-12-12"), day("2026-12-13"), day("2026-12-14") + 43_000], indicators: { quote: [{ close: [100, 101, 99] }] } }] } };
  const s = seriesFromChart(chart, "crypto", finishedCutoff("crypto", Date.parse("2026-12-14T12:00:00Z"), "UTC"))!;
  assert.equal(s.dates.at(-1), "2026-12-13");
});

// ---------------------------------------------------------------- D1, D2: Data status rows that said the wrong thing
test("D1: a dataset whose owner switch is on is judged, not shown as 'built, off: owner decision'", () => {
  const d = DATASETS.find((x) => x.id === "small-deals")!;
  const j = judgeDataset(d, { newest: null }, Date.parse("2026-12-14T18:00:00Z"), new Set(["smalldeals-mode"]));
  assert.equal(j.state, "empty");
  assert.doesNotMatch(j.text, /owner decision/);
  assert.equal(judgeDataset(d, { newest: null }, Date.parse("2026-12-14T18:00:00Z")).state, "waiting", "switch off: still waiting");
});

test("D2: the splits store's age is the step's last run, not its last confirmed split", () => {
  const d = DATASETS.find((x) => x.id === "price-adjustments")!;
  assert.match(d.newest, /price-adjust:state/);
});
