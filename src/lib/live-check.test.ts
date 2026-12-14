import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanLiveCheck, liveCheckLine, LIVE_CHECK_LIMIT_HOURS } from "./live-check.ts";
import { summarize, forSite } from "../../scripts/smoke-lib.mjs";

const NOW = Date.parse("2026-12-13T18:00:00Z");
const rec = { target: "nfl/week", viewport: "wide", status: 200, consoleErrors: [] as string[], pageErrors: [], failedRequests: [], refusedTried: [], loadingAfterLimit: [], text: "x".repeat(500), textLength: 500, firstContentMs: 1500, alerts: [], emptyStates: [], missingSections: [] };
const opts = { at: "2026-12-13T17:00:00.000Z", build: "f307ff8deadbeef", expected: null, buildMatched: true, allow: { active: [], expired: [], bad: [] }, durationMs: 60_000, runUrl: "https://github.com/someone/pulse-desk/actions/runs/123" };

test("what the smoke script posts survives the server's cleaning unchanged in substance", () => {
  const posted = forSite(summarize([rec, { ...rec, viewport: "phone", consoleErrors: ["boom"] }], opts));
  const s = cleanLiveCheck(JSON.parse(JSON.stringify(posted)), NOW);
  assert.ok(s);
  assert.equal(s.level, "red");
  assert.equal(s.loads, 2);
  assert.equal(s.hard, 1);
  assert.deepEqual(s.failures, [{ where: "nfl/week@phone", kind: "console", text: "boom" }]);
  assert.equal(s.runUrl, opts.runUrl);
  assert.equal(s.firstContentMs.median, 1500);
});

test("cleaning: rejects what is not a summary; level agrees with the counts; strings cut; bad links dropped", () => {
  assert.equal(cleanLiveCheck(null, NOW), null);
  assert.equal(cleanLiveCheck([], NOW), null);
  assert.equal(cleanLiveCheck({ at: "yesterday", loads: 3 }, NOW), null);
  assert.equal(cleanLiveCheck({ at: "2026-12-13T17:00:00Z", loads: 0 }, NOW), null);
  assert.equal(cleanLiveCheck({ at: "2026-12-14T17:00:00Z", loads: 3 }, NOW), null, "a summary from the future");
  const lied = cleanLiveCheck({ at: "2026-12-13T17:00:00Z", loads: 3, hard: 2, level: "green", runUrl: "https://evil.example/x", failures: [{ where: "a", kind: "<script>", text: "y".repeat(1000) }], hardByKind: { "bad key!": 1, console: 2 } }, NOW);
  assert.ok(lied);
  assert.equal(lied.level, "red");
  assert.equal(lied.runUrl, null);
  assert.equal(lied.failures[0].kind, "other");
  assert.equal(lied.failures[0].text.length, 240);
  assert.deepEqual(lied.hardByKind, { console: 2 });
  assert.equal(cleanLiveCheck({ at: "2026-12-13T17:00:00Z", loads: 3, soft: 1, level: "green" }, NOW)?.level, "amber");
  assert.equal(cleanLiveCheck({ at: "2026-12-13T17:00:00Z", loads: 3, failures: Array.from({ length: 60 }, () => ({})) }, NOW)?.failures.length, 25);
});

test("the Data status line: none stored, clean, failing, late", () => {
  const none = liveCheckLine(null, NOW);
  assert.equal(none.level, "amber");
  assert.match(none.text, /none stored yet/);
  const ok = cleanLiveCheck(forSite(summarize([rec], opts)), NOW)!;
  const line = liveCheckLine(ok, NOW);
  assert.equal(line.level, "green");
  assert.match(line.text, /^Last live check of build f307ff8, 1 hour ago: every one of 1 page loads clean\.$/);
  const late = liveCheckLine(ok, NOW + LIVE_CHECK_LIMIT_HOURS * 3_600_000);
  assert.equal(late.level, "amber");
  assert.ok(late.stale);
  assert.match(late.text, /missed its daily run/);
  const red = cleanLiveCheck(forSite(summarize([{ ...rec, alerts: ["This could not be read"] }], opts)), NOW)!;
  const r = liveCheckLine(red, NOW + 100 * 3_600_000);
  assert.equal(r.level, "red", "a red check stays red when old");
  assert.match(r.text, /1 failing on 1 page loads \(first: nfl\/week@wide, a section says it failed: This could not be read\)/);
});

test("nextlevel bet 6: the performance budget survives cleaning and has its own plain line", async () => {
  const { budgetLine } = await import("./live-check.ts");
  const slow = { ...rec, target: "exploder/all", firstContentMs: 4000, dataMs: 10_400, domWords: 53_492 } as typeof rec & Record<string, number>;
  const posted = forSite(summarize([rec, slow], opts));
  const s = cleanLiveCheck(JSON.parse(JSON.stringify(posted)), NOW);
  assert.ok(s?.budget);
  assert.deepEqual(s.budget.limits, { firstContentP95Ms: 2500, dataP95Ms: 4000, firstRenderWords: 15000, phoneHeightPx: 12000 });
  assert.equal(s.budget.dataP95Ms, 10_400);
  assert.equal(s.budget.over.words, 1);
  assert.equal(s.level, "amber", "over the budget is amber, never red");
  assert.match(budgetLine(s.budget), /^Performance budget \(amber only\): first content 4\.0 s at the 95th percentile \(budget 2\.5 s\), data 10\.4 s \(budget 4\.0 s\); 1 load over the words budget/);
  assert.equal(budgetLine(null), null);
  const junk = cleanLiveCheck({ at: "2026-12-13T17:00:00Z", loads: 3, budget: { limits: { firstContentP95Ms: "x" }, worst: "no" } }, NOW);
  assert.equal(junk?.budget, null, "a budget block without its numbers is dropped");
});
