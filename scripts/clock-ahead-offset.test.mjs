// cicd1: the nightly time-bomb guard moves the time of day as well as the date (scripts/clock-ahead-offset.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clockAheadDays, BASE_DAYS } from "./clock-ahead-offset.mjs";

const DAY = 86_400_000;

test("pushes and pull requests: exactly 120 days, whatever the hour", () => {
  for (const ev of ["push", "pull_request"]) assert.equal(clockAheadDays(ev, "", Date.now()), BASE_DAYS);
  // A hand start on a branch without an offset: 120 too; on main it is the upkeep's catch-up of the nightly run.
  assert.equal(clockAheadDays("workflow_dispatch", "", 5 * DAY, "builder/x-run"), BASE_DAYS);
  assert.equal(clockAheadDays("workflow_dispatch", "", 5 * DAY, "main"), clockAheadDays("schedule", "", 5 * DAY));
});

test("eight nights cover every 3-hour slot of the day once", () => {
  const start = Math.floor(Date.now() / DAY) * DAY + (4 * 60 + 17) * 60_000;
  const hours = new Set();
  for (let i = 0; i < 8; i++) {
    const d = clockAheadDays("schedule", "", start + i * DAY);
    assert.ok(d >= BASE_DAYS && d < BASE_DAYS + 1, String(d));
    hours.add(Math.floor((((start + i * DAY + d * DAY) % DAY) / 3_600_000) / 3));
  }
  assert.equal(hours.size, 8);
});

test("a hand start names its offset; nonsense is refused", () => {
  assert.equal(clockAheadDays("workflow_dispatch", "120.375", 0), 120.375);
  assert.equal(clockAheadDays("schedule", " 7 ", 0), 7);
  assert.throws(() => clockAheadDays("workflow_dispatch", "soon", 0));
  assert.throws(() => clockAheadDays("workflow_dispatch", "-1", 0));
});

test("ci.yml's clock-ahead job takes its offset from this script and can be started by hand with one", () => {
  const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  assert.match(ci, /workflow_dispatch:\s*\n\s*inputs:\s*\n\s*clock_days:/);
  const job = ci.slice(ci.indexOf("\n  clock-ahead:"));
  assert.match(job, /node scripts\/clock-ahead-offset\.mjs >> "\$GITHUB_ENV"/);
  assert.match(job, /CLOCK_DAYS_INPUT: \$\{\{ inputs\.clock_days \}\}/);
  assert.doesNotMatch(job, /CLOCK_AHEAD_DAYS: "120"/, "the offset comes from the script, not a fixed 120");
});
