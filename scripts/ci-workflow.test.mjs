// CI on push must have room for its own steps (debugall A3, 2026-12-13). On 12-12 `npm test` alone took 17 m 13 s on
// the runner and the job's cap was 20 minutes, so with the tests green the build would have been cut off every run.
//   node --test scripts/ci-workflow.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");

test("CI's time cap leaves room for install, typecheck, the whole test run and the build", () => {
  const cap = Number(/timeout-minutes:\s*(\d+)/.exec(ci)?.[1]);
  const measuredTestMinutes = 17.2; // run 49039353875, 2026-12-12: 23:21:07 to 23:38:20
  assert.ok(cap >= 2 * measuredTestMinutes, `cap ${cap} min: the test step alone took ${measuredTestMinutes} min`);
});

test("CI still runs typecheck, tests and build, in that order", () => {
  const steps = [...ci.matchAll(/- run: (npm (?:ci|run typecheck|test|run build))/g)].map((m) => m[1]);
  assert.deepEqual(steps, ["npm ci", "npm run typecheck", "npm test", "npm run build"]);
});

test("jobs1: every workflow that runs npm ci first installs npm 11 (the version Dependabot writes lock files with)", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const dir = new URL("../.github/workflows/", import.meta.url);
  for (const f of readdirSync(dir).filter((x) => /\.ya?ml$/.test(x))) {
    const lines = readFileSync(new URL(f, dir), "utf8").split("\n");
    lines.forEach((line, i) => {
      if (!/\bnpm ci\b/.test(line) || /^\s*#/.test(line)) return;
      const near = lines.slice(Math.max(0, i - 6), i + 1).join("\n");
      assert.match(near, /npm install -g npm@11/, `${f}:${i + 1} runs npm ci without npm 11 first`);
    });
  }
});
