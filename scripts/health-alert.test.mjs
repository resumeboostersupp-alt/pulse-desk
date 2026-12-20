// jobs1: the Health alert's run is green when it judged correctly, even with red items (they go to the issue step).
//   node --test scripts/health-alert.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = new URL("./health-alert.mjs", import.meta.url).pathname;

test("a red item (the site not answering) is written for the issue step and the run still exits 0", () => {
  const dir = mkdtempSync(join(tmpdir(), "health-alert-"));
  const env = { ...process.env, GITHUB_STEP_SUMMARY: "" };
  delete env.HEALTH_ALERT_FAIL_ON_RED;
  const r = spawnSync(process.execPath, ["--experimental-strip-types", script, join(dir, "none.json"), "000", join(dir, "state.json")], { cwd: dir, env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const failing = JSON.parse(readFileSync(join(dir, "health-alert-failing.json"), "utf8")).failing;
  assert.ok(failing.length >= 1 && failing.every((f) => f.level === "red"), "the red is kept for the issue step");
  const old = spawnSync(process.execPath, ["--experimental-strip-types", script, join(dir, "none.json"), "000", join(dir, "state.json")], { cwd: dir, env: { ...env, HEALTH_ALERT_FAIL_ON_RED: "1" }, encoding: "utf8" });
  assert.equal(old.status, 1, "the old exit on request");
});
