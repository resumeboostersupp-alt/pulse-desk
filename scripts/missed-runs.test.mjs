// cicd1: the missed-run alarm (src/lib/missed-runs.ts) and its schedule table (src/lib/workflow-schedules.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSchedules, tableText, TABLE_FILE, NOT_DATA } from "./workflow-schedules.mjs";
import { readdirSync } from "node:fs";
import { lateItems, lateRuns, missedStarts, MISSED_STARTS } from "../src/lib/missed-runs.ts";
import { WORKFLOW_SCHEDULES } from "../src/lib/workflow-schedules.ts";
import { healthItems } from "../src/lib/site-health.ts";

const T = (iso) => Date.parse(iso);
const sched = (file) => WORKFLOW_SCHEDULES.find((s) => s.file === file);

test("the site's schedule table is the workflows' own cron lines (run: node scripts/workflow-schedules.mjs --write)", () => {
  assert.equal(readFileSync(TABLE_FILE, "utf8"), tableText(buildSchedules()), "src/lib/workflow-schedules.ts is out of date: run node scripts/workflow-schedules.mjs --write");
  for (const f of NOT_DATA) assert.ok(readdirSync(new URL("../.github/workflows/", import.meta.url)).includes(f), `NOT_DATA names ${f}, which is not a workflow any more`);
  // The jobs that keep the figures fresh are in it.
  for (const f of ["collect.yml", "market-refresh.yml", "marketstack.yml", "universe.yml", "bets-grade.yml"]) assert.ok(sched(f), f);
});

test("a half-hourly job: on time, one or two starts dropped (the clock's to catch), then late after three", () => {
  const watch = sched("collect.yml");
  // Last run 10:07; the list stored 10:40: on time.
  assert.equal(missedStarts(watch, T("2026-12-21T10:07:30Z"), T("2026-12-21T10:40:00Z")), null);
  // Dropped 10:37 and 11:07 (stored 11:25): two missed, still not late.
  assert.equal(missedStarts(watch, T("2026-12-21T10:07:30Z"), T("2026-12-21T11:25:00Z")), null);
  // 10:37, 11:07, 11:37 missed and 11:37 is 12 minutes past: late, more than two cadences after the 10:07 run.
  assert.equal(missedStarts(watch, T("2026-12-21T10:07:30Z"), T("2026-12-21T11:48:00Z")), null, "inside the 12-minute grace");
  const late = missedStarts(watch, T("2026-12-21T10:07:30Z"), T("2026-12-21T11:50:00Z"));
  assert.equal(late?.missed, MISSED_STARTS);
  assert.equal(late?.dueSince, T("2026-12-21T10:37:00Z"));
  // A run begun a minute early still counts for its start.
  assert.equal(missedStarts(watch, T("2026-12-21T10:36:00Z"), T("2026-12-21T11:50:00Z")), null);
});

test("weekday and market-hours jobs are not late over a weekend or a night", () => {
  const refresh = sched("market-refresh.yml");
  // Friday's last run 21:05 UTC; read on Sunday evening and on Monday at 13:05 (one start due): not late.
  assert.equal(missedStarts(refresh, T("2026-12-18T21:05:10Z"), T("2026-12-20T22:00:00Z")), null);
  assert.equal(missedStarts(refresh, T("2026-12-18T21:05:10Z"), T("2026-12-21T13:20:00Z")), null);
  // Monday 13:00, 13:05, 13:10 all dropped, read 13:25: late.
  assert.equal(missedStarts(refresh, T("2026-12-18T21:05:10Z"), T("2026-12-21T13:25:00Z"))?.missed, 3);
  const explosive = sched("explosive-snapshot.yml");
  assert.equal(missedStarts(explosive, T("2026-12-18T23:40:00Z"), T("2026-12-21T13:00:00Z")), null);
});

test("cicd2 round 2: every timed data job turns late when it stops for good, and stays late (weekly jobs, weekends)", () => {
  const last = T("2026-12-14T00:00:00Z");
  for (const s of WORKFLOW_SCHEDULES) {
    let since = null;
    for (let h = 6; h <= 34 * 24; h += 6) {
      const late = missedStarts(s, last, last + h * 3_600_000);
      if (late) since ??= h;
      else assert.equal(since, null, `${s.file} was late after ${since} h and quiet again after ${h} h`);
    }
    assert.ok(since != null, `${s.file} is never called late`);
  }
});

test("the stored list: judged as of its own time; branch runs and unlisted jobs left to the stall rule", () => {
  const storedAt = T("2026-12-21T11:50:00Z");
  const log = {
    storedAt,
    latest: [
      { workflow: "Bets grading", at: T("2026-12-21T10:02:30Z"), branch: "main" },
      { workflow: "marketstack", at: T("2026-12-21T11:41:10Z"), branch: "main" },
      { workflow: "Every stock", at: T("2026-12-20T10:00:00Z"), branch: "builder/x-run" },
    ],
  };
  assert.deepEqual(lateRuns(log, WORKFLOW_SCHEDULES).map((l) => l.file), ["bets-grade.yml"]);
  const items = lateItems(log, WORKFLOW_SCHEDULES, storedAt + 60_000);
  assert.deepEqual(items.map((i) => [i.id, i.level]), [["late:bets-grade", "amber"]]);
  assert.match(items[0].text, /"Bets grading" has missed its last 3 scheduled starts/);
  assert.deepEqual(lateItems(null, WORKFLOW_SCHEDULES, storedAt), []);
  assert.deepEqual(lateItems({ storedAt: NaN, latest: [] }, WORKFLOW_SCHEDULES, storedAt), []);
});

test("the Watch writes the list, so it is judged by the list's age: a stopped Watch is late though its newest listed run looks fine", () => {
  // Stored 10:12 by the 10:07 run; nothing since.
  const log = { storedAt: T("2026-12-21T10:12:00Z"), latest: [{ workflow: "Watch", at: T("2026-12-21T10:07:30Z"), branch: "main" }] };
  assert.deepEqual(lateItems(log, WORKFLOW_SCHEDULES, T("2026-12-21T11:25:00Z")), [], "two starts back");
  const [item] = lateItems(log, WORKFLOW_SCHEDULES, T("2026-12-21T11:50:00Z"));
  assert.equal(item.id, "late:collect");
  assert.match(item.text, /"Watch" last stored its report 98 minutes ago, 3 scheduled starts back/);
});

test("the health report shows each late job as one amber jobs item", () => {
  const items = healthItems({ checks: [], actions: { failed: [], late: [{ id: "late:collect", level: "amber", text: "The scheduled job \"Watch\" has missed its last 3 scheduled starts." }] } });
  const it = items.find((i) => i.id === "actions:late:collect");
  assert.ok(it, JSON.stringify(items.map((i) => i.id)));
  assert.equal(it.level, "amber");
  assert.equal(it.group, "jobs");
});
