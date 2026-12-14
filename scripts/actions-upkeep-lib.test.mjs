import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { cronField, firesBetween, isDue, lastFire, parseCron, readWorkflow, runWord, summaryFor, GRACE_MIN } from "./actions-upkeep-lib.mjs";

const T = (iso) => Date.parse(iso);

test("cron fields: lists, steps, ranges", () => {
  assert.deepEqual([...cronField("7,37", 0, 59)], [7, 37]);
  assert.deepEqual([...cronField("*/15", 0, 59)], [0, 15, 30, 45]);
  assert.deepEqual([...cronField("1-5", 0, 6)], [1, 2, 3, 4, 5]);
  assert.deepEqual([...cronField("*/2", 0, 23)].length, 12);
  assert.throws(() => cronField("x", 0, 59));
  assert.throws(() => parseCron("1 2 3"));
});

test("lastFire: the half-hourly Watch, a weekday-only job early on a Monday, the two-hourly alert", () => {
  assert.equal(lastFire(["7,37 * * * *"], T("2026-12-14T03:20:30Z")), T("2026-12-14T03:07:00Z"));
  // 2026-12-14 03:00 UTC is early Monday: the weekday job last fired on Friday the 11th.
  assert.equal(lastFire(["40 23 * * 1-5", "55 13 * * 1-5"], T("2026-12-14T03:00:00Z")), T("2026-12-11T23:40:00Z"));
  assert.equal(lastFire(["50 */2 * * *"], T("2026-12-14T03:06:00Z")), T("2026-12-14T02:50:00Z"));
  assert.equal(lastFire(["0 0 1 1 *"], T("2026-12-14T03:06:00Z")), null);
});

test("firesBetween: a week of the half-hourly job is 336 starts; the daily job 7", () => {
  const to = T("2026-12-14T03:00:00Z");
  const from = to - 7 * 86_400_000;
  assert.equal(firesBetween(["7,37 * * * *"], from, to).length, 336);
  assert.equal(firesBetween(["40 13 * * *"], from, to).length, 7);
});

test("isDue: GitHub gets its grace; any run at or after the fire time counts", () => {
  const fire = T("2026-12-14T02:50:00Z");
  assert.equal(isDue(fire, null, fire + (GRACE_MIN - 1) * 60_000), false, "inside the grace");
  assert.equal(isDue(fire, null, fire + (GRACE_MIN + 1) * 60_000), true, "never run");
  assert.equal(isDue(fire, T("2026-12-14T00:50:00Z"), fire + 20 * 60_000), true, "last run before the fire");
  assert.equal(isDue(fire, T("2026-12-14T02:55:00Z"), fire + 20 * 60_000), false, "a run since");
  assert.equal(isDue(fire, T("2026-12-14T02:49:00Z"), fire + 20 * 60_000), false, "a run a minute early counts");
  assert.equal(isDue(null, null, fire), false);
});

test("readWorkflow reads every workflow in the repository, and every cron line parses", () => {
  const dir = new URL("../.github/workflows/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".yml"));
  assert.ok(files.length >= 10);
  for (const f of files) {
    const w = readWorkflow(readFileSync(new URL(f, dir), "utf8"));
    assert.ok(w.name, `${f} has a name`);
    for (const c of w.crons) assert.doesNotThrow(() => parseCron(c), `${f}: ${c}`);
    // Every timed workflow can be started by hand, so the upkeep can catch it up.
    if (w.crons.length) assert.ok(w.dispatch, `${f} is timed and has workflow_dispatch`);
  }
  const watch = readWorkflow(readFileSync(new URL("collect.yml", dir), "utf8"));
  assert.deepEqual(watch, { name: "Watch", crons: ["7,37 * * * *"], dispatch: true });
});

test("the summary keeps only public facts in a fixed shape", () => {
  const s = summaryFor(
    [
      { file: "collect.yml", name: "Watch", crons: ["7,37 * * * *"], last: { status: "completed", conclusion: "success", created_at: "2026-12-14T01:50:02Z", event: "schedule", html_url: "https://github.com/o/r/actions/runs/1", head_sha: "x" }, expected7: 336, started7: 13, action: null },
      { file: "backfill-store.yml", name: "Feature store backfill", crons: [], last: null },
    ],
    T("2026-12-14T03:00:00Z"),
  );
  assert.equal(s.at, "2026-12-14T03:00:00.000Z");
  assert.deepEqual(s.workflows[0], { file: "collect.yml", name: "Watch", scheduled: true, last: { conclusion: "success", at: "2026-12-14T01:50:02Z", event: "schedule", url: "https://github.com/o/r/actions/runs/1" }, expected7: 336, started7: 13, action: null });
  assert.equal(s.workflows[1].last, null);
  assert.equal(runWord({ status: "in_progress" }), "running");
  assert.equal(runWord(null), "never run");
});
