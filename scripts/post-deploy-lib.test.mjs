// The post-deploy rules: which jobs a deploy starts, and when the write window opens.
//   node --test scripts/post-deploy-lib.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ALWAYS, NEVER, waitForWindowMs, workflowsToStart } from "./post-deploy-lib.mjs";

const timed = 'name: X\non:\n  schedule:\n    - cron: "1,31 * * * *"\n  workflow_dispatch:\n';
const byHand = "name: Y\non:\n  workflow_dispatch:\n";
const pushOnly = 'name: Z\non:\n  push:\n  schedule:\n    - cron: "0 1 * * *"\n';

test("a deploy starts its new or changed timed jobs once; never CI, the live check, itself, or a job that cannot be started by hand", () => {
  const changed = [".github/workflows/new-job.yml", ".github/workflows/by-hand.yml", ".github/workflows/push-only.yml", ".github/workflows/ci.yml", ".github/workflows/gone.yml", "src/lib/x.ts", ".github/workflows/new-job.yml"];
  const texts = { "new-job.yml": timed, "by-hand.yml": byHand, "push-only.yml": pushOnly, "ci.yml": timed };
  assert.deepEqual(workflowsToStart(changed, texts), ["new-job.yml"], "a deleted file (no text) is not started");
  for (const f of ALWAYS) assert.ok(NEVER.has(f), `${f} is started last, not twice`);
});

test("the write window: minutes 1 to 7 of each half hour", () => {
  const at = (m, s = 0) => Date.parse("2026-12-19T12:00:00Z") + m * 60_000 + s * 1000;
  assert.equal(waitForWindowMs(at(3)), 0);
  assert.equal(waitForWindowMs(at(31)), 0);
  assert.equal(waitForWindowMs(at(0, 30)), 30_000);
  assert.equal(waitForWindowMs(at(8)), 23 * 60_000);
  assert.equal(waitForWindowMs(at(59)), 2 * 60_000);
});

test("the post-deploy workflow listens for Vercel's success on main, with actions: write only", () => {
  const y = readFileSync(new URL("../.github/workflows/post-deploy.yml", import.meta.url), "utf8");
  assert.match(y, /github\.event\.context == 'Vercel' && github\.event\.state == 'success' && contains\(github\.event\.branches\.\*\.name, 'main'\)/);
  assert.match(y, /permissions:\n  actions: write\n  contents: read\n\n/);
  assert.doesNotMatch(y, /secrets\./);
});
