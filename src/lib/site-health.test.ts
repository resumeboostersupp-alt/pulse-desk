import { test } from "node:test";
import assert from "node:assert/strict";
import { healthItems, worstLevel, nextSince, parseAcks, judgeAlert, alertMarkdown, AMBER_LIMIT_HOURS, dbVerdictItems, problemId, DB_VERDICT_LIMIT_HOURS } from "./site-health.ts";

// The shape /api/health answered with on 2026-12-13 (texts shortened), plus a live-check block.
const BODY = {
  ok: true,
  daily: { ok: true, level: "green", checks: [{ id: "daily-health-age", ok: true, level: "green", text: "The daily health check last wrote a result 19 hours ago (limit 36 hours)." }, { id: "macro-snapshot-age", ok: false, level: "amber", text: "The macro snapshot last wrote a result 5 days ago (limit 96 hours)." }] },
  checks: [
    { id: "collector", ok: true, text: "The collector last ran 13 minutes ago (limit 50)." },
    { id: "bets-kalshi", ok: true, text: "Kalshi's list was last read 12 minutes ago (limit 120)." },
  ],
  bets: { level: "watch", findings: [{ id: "kalshi-list", venue: "kalshi", level: "ok", text: "Kalshi is refreshing normally." }, { id: "polymarket-closed", venue: "polymarket", level: "watch", text: "4,895 bets on Polymarket closed over a day ago but are still listed." }] },
  quality: { level: "amber", findings: [{ id: "quality-agree", level: "green", text: "12 numbers agree." }, { id: "quality-financials", level: "amber", text: "55 of 56 companies show an old quarter." }] },
  liveCheck: { level: "green", text: "Last live check of build f307ff8, 1 hour ago: every one of 470 page loads clean." },
};

test("items: every block of the answer, each with a level and what to do", () => {
  const items = healthItems(BODY, 200);
  assert.deepEqual(
    items.map((i) => `${i.id}=${i.level}`),
    ["check:collector=green", "check:bets-kalshi=green", "job:daily-health-age=green", "job:macro-snapshot-age=amber", "bets:kalshi-list=green", "bets:polymarket-closed=amber", "quality:quality-agree=green", "quality:quality-financials=amber", "live-check=green"],
  );
  assert.ok(items.every((i) => i.todo.length > 20));
  assert.equal(worstLevel(items), "amber");
});

test("items: a failed check, a broken exchange and a red live check are red; no answer is one red item", () => {
  const bad = { ...BODY, ok: false, checks: [{ id: "prices", ok: false, text: "The newest stored price is 200 minutes old (limit 90)." }], bets: { findings: [{ id: "kalshi-list", level: "broken", text: "Kalshi's list is 5 hours old." }] }, liveCheck: { level: "red", text: "3 failing" } };
  const items = healthItems(bad, 503);
  assert.deepEqual(items.filter((i) => i.level === "red").map((i) => i.id), ["check:prices", "bets:kalshi-list", "live-check"]);
  assert.match(items[0].todo, /Prices have stopped/);
  for (const nothing of [null, "<html>", { meta: {} }]) {
    const one = healthItems(nothing, 502);
    assert.equal(one.length, 1);
    assert.equal(one[0].level, "red");
    assert.match(one[0].text, /HTTP 502/);
  }
  // A "red" written in a block that is amber at worst stays amber.
  assert.equal(healthItems({ checks: [], daily: { checks: [{ id: "x", level: "red", text: "t" }] }, quality: { findings: [{ id: "q", level: "red", text: "t" }] } }).map((i) => i.level).join(), "amber,amber");
});

test("since: carried forward while not green, forgotten once green, never in the future", () => {
  const t0 = "2026-12-13T00:00:00.000Z";
  const t1 = "2026-12-13T02:00:00.000Z";
  const items = healthItems(BODY);
  const s0 = nextSince(null, items, t0);
  assert.deepEqual(Object.keys(s0).sort(), ["bets:polymarket-closed", "job:macro-snapshot-age", "quality:quality-financials"]);
  const s1 = nextSince(s0, items, t1);
  assert.equal(s1["quality:quality-financials"], t0);
  const greener = healthItems({ ...BODY, quality: { findings: [] } });
  assert.ok(!("quality:quality-financials" in nextSince(s1, greener, t1)));
  assert.equal(nextSince({ "job:macro-snapshot-age": "2099-01-01T00:00:00Z" }, items, t1)["job:macro-snapshot-age"], t1);
  assert.equal(nextSince({ "job:macro-snapshot-age": "garbage" }, items, t1)["job:macro-snapshot-age"], t1);
});

test("verdict: red fails at once; amber never fails and is listed apart past the limit; an acknowledgement never covers the live check", () => {
  const t0 = Date.parse("2026-12-13T00:00:00Z");
  const items = healthItems(BODY);
  const since = nextSince(null, items, new Date(t0).toISOString());
  const early = judgeAlert(items, since, t0 + 2 * 3_600_000);
  assert.equal(early.fail, false);
  assert.equal(early.waiting.length, 3);
  const late = judgeAlert(items, since, t0 + (AMBER_LIMIT_HOURS + 1) * 3_600_000);
  assert.equal(late.fail, false);
  assert.equal(late.failing.length, 0);
  assert.equal(late.amberLong.length, 3);
  const acks = parseAcks({ items: [{ id: "quality:quality-financials", reason: "the readers ask daily until the quarter appears", expires: "2026-12-31" }, { id: "x", reason: "short", expires: "2026-12-31" }, { id: "y", reason: "an old acknowledgement", expires: "2026-01-01" }] }, "2026-12-13");
  assert.equal(acks.active.length, 1);
  assert.equal(acks.bad.length, 1);
  assert.equal(acks.expired.length, 1);
  const covered = judgeAlert(items, since, t0 + 30 * 3_600_000, acks.active);
  assert.equal(covered.amberLong.length, 2);
  assert.equal(covered.acknowledged[0].id, "quality:quality-financials");
  const red = healthItems({ ...BODY, liveCheck: { level: "red", text: "2 failing" } });
  const v = judgeAlert(red, nextSince(null, red, new Date(t0).toISOString()), t0, [{ id: "live-check", reason: "would not count for red", expires: "2026-12-31" }]);
  assert.equal(v.fail, true);
  assert.equal(v.failing[0].id, "live-check");
  assert.equal(judgeAlert(healthItems({ checks: [{ id: "collector", ok: true, text: "fine" }] }), {}, t0).fail, false);
});

test("summary: plain words, each item with how long and what to do", () => {
  const t0 = Date.parse("2026-12-13T00:00:00Z");
  const items = healthItems(BODY);
  const v = judgeAlert(items, nextSince(null, items, new Date(t0).toISOString()), t0 + 30 * 3_600_000);
  const md = alertMarkdown(v, "2026-12-15T00:00:00Z");
  assert.match(md, /^# Site health: amber \(no red\)/);
  assert.match(md, /## Amber for more than 24 hours \(listed, not failing\)/);
  const red = healthItems({ ...BODY, liveCheck: { level: "red", text: "2 failing" } });
  assert.match(alertMarkdown(judgeAlert(red, {}, t0), "x"), /^# Site health: NEEDS A PERSON/);
  assert.match(md, /- \*\*AMBER\*\* for 30 hours \(`job:macro-snapshot-age`\): The macro snapshot last wrote a result 5 days ago \(limit 96 hours\)\. What to do: A scheduled job has missed its run/);
  assert.match(alertMarkdown(judgeAlert([], {}, t0), "x"), /all green[\s\S]*Every item is green/);
});

// actionsgreen (2026-12-14): the daily check's red items and the source watch's alarms reach the alert through
// /api/health "findings", and the Database health job's verdict through its cache file; an owner decision is
// acknowledged, the site's own checks never.
test("findings: the daily check's red items and the source watch's alarms are red items of their own groups", () => {
  const items = healthItems({
    checks: [{ id: "collector", ok: true, text: "fine" }],
    findings: {
      daily: [{ id: "pause-analyst-insider-refusal", level: "red", text: "Nasdaq analyst forecasts: paused itself 27 hours ago (until a person clears it)." }],
      sources: [{ id: "oecd-sdmx", text: "OECD SDMX API has not answered for 5 days." }],
    },
  });
  const daily = items.find((i) => i.id === "daily:pause-analyst-insider-refusal");
  const src = items.find((i) => i.id === "sources:oecd-sdmx");
  assert.equal(daily?.level, "red");
  assert.equal(daily?.group, "daily");
  assert.equal(src?.level, "red");
  assert.equal(src?.group, "sources");
  // An answer from before this change (no findings block) gives no such item.
  assert.equal(healthItems({ checks: [] }).length, 0);
});

test("acknowledgements: a red owner decision is listed, not failed; the site's own red checks still fail", () => {
  const t0 = Date.parse("2026-12-14T04:00:00Z");
  const items = healthItems({ checks: [{ id: "collector", ok: false, text: "The collector last ran 90 minutes ago." }], findings: { sources: [{ id: "wikipedia", text: "Wikipedia has refused requests for 5 days." }] } });
  const acks = parseAcks({ items: [{ id: "sources:wikipedia", reason: "on the refused list; owner decides whether to accept it for good", expires: "2026-12-21" }, { id: "check:collector", reason: "would not count for a site check", expires: "2026-12-21" }] }, "2026-12-14");
  const v = judgeAlert(items, nextSince(null, items, new Date(t0).toISOString()), t0, acks.active);
  assert.deepEqual(v.acknowledged.map((r) => r.id), ["sources:wikipedia"]);
  assert.deepEqual(v.failing.map((r) => r.id), ["check:collector"]);
  assert.equal(v.fail, true);
  // With the collector fine, the acknowledged decision alone does not fail the run.
  const ok = healthItems({ checks: [{ id: "collector", ok: true, text: "fine" }], findings: { sources: [{ id: "wikipedia", text: "refused" }] } });
  assert.equal(judgeAlert(ok, {}, t0, acks.active).fail, false);
  // An expired acknowledgement counts for nothing.
  const old = parseAcks({ items: [{ id: "sources:wikipedia", reason: "on the refused list; owner decides", expires: "2026-12-13" }] }, "2026-12-14");
  assert.equal(judgeAlert(ok, {}, t0, old.active).fail, true);
  // The integrator's case of 2026-12-14 (run 49202953240): four ambers, nothing red, passes.
  const ambers = healthItems({ checks: [{ id: "collector", ok: true, text: "fine" }], bets: { findings: [{ id: "kalshi-grading", level: "watch", text: "493 waiting" }, { id: "polymarket-grading", level: "watch", text: "125 waiting" }] }, quality: { findings: [{ id: "quality-financials", level: "amber", text: "55 of 56" }] } });
  const since = { "bets:kalshi-grading": "2026-12-12T00:00:00Z", "bets:polymarket-grading": "2026-12-12T00:00:00Z", "quality:quality-financials": "2026-12-12T00:00:00Z" };
  assert.equal(judgeAlert(ambers, since, t0).fail, false);
});

test("database verdict: each problem amber (listed apart after a day), a stable id without figures, the verdict's own age", () => {
  const now = Date.parse("2026-12-14T04:00:00Z");
  const items = dbVerdictItems({ at: "2026-12-13T13:50:00Z", problems: ["grading steps were skipped for want of time 223 time(s) in the last week", "19.8% of the last week's collector runs skipped a step for want of time (72 of 364)"] }, now);
  assert.deepEqual(items.map((i) => i.level), ["green", "amber", "amber"]);
  assert.equal(items[1].id, "database:grading-steps-were-skipped-for-want-of-time-time-s-in-the-la");
  assert.equal(problemId("grading steps were skipped for want of time 12 time(s) in the last week"), problemId("grading steps were skipped for want of time 223 time(s) in the last week"));
  assert.equal(dbVerdictItems({ at: "2026-12-11T13:50:00Z", problems: [] }, now)[0].level, "amber", `older than ${DB_VERDICT_LIMIT_HOURS} hours`);
  assert.equal(dbVerdictItems(null, now)[0].level, "amber");
  assert.deepEqual(dbVerdictItems({ at: "2026-12-14T01:00:00Z", problems: [] }, now).map((i) => i.level), ["green"]);
});

test("items: the weekly digest's age (proof builder) is one content-free jobs item; red past its limit, so it can email", () => {
  const late = healthItems({ ...BODY, proofDigest: { level: "red", text: "The weekly digest was last written for the week ending 2026-12-20 (16 days ago; amber after 8, red after 15).", ageDays: 16 } }, 200);
  const it = late.find((i) => i.id === "job:proof-digest")!;
  assert.equal(it.level, "red");
  assert.equal(it.group, "jobs");
  assert.match(it.todo, /proof-digest\.yml/);
  assert.equal(healthItems(BODY, 200).some((i) => i.id === "job:proof-digest"), false, "absent block: no item");
});

test("jobs1: failed GitHub runs and the hand-kept tables reach the alert as jobs items; green tables do not", () => {
  const items = healthItems({ checks: [], actions: { failed: [{ id: "failed:backup", level: "red", text: "Backup failed 1 time" }, { id: "failed-branch:ci", level: "amber", text: "CI failed" }] }, handTables: [{ id: "bls", level: "amber", text: "BLS", todo: "extend" }, { id: "network", level: "green", text: "n", todo: "" }] }, 200);
  assert.deepEqual(items.map((i) => [i.id, i.group, i.level]), [["actions:failed:backup", "jobs", "red"], ["actions:failed-branch:ci", "jobs", "amber"], ["hand:bls", "jobs", "amber"]]);
});
