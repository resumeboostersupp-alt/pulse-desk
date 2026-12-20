// jobs1 (owner 2026-12-20: "audit our ci/cd pipeline and make sure all jobs run correctly"). Every workflow file:
//  - has a top-level concurrency group, so runs never pile up;
//  - gives every job a timeout-minutes, so a hung step ends well before GitHub's 6 hours;
//  - when it is scheduled, can be started by hand (workflow_dispatch), because the Actions upkeep (actions-upkeep.mjs,
//    every scheduled file, read from the folder) and the clock (rt-clock-lib.mjs clockJobs, the hourly ones) start a
//    dropped schedule by dispatch: a scheduled file with no dispatch is watched by neither.
//   node --test scripts/workflow-rules.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { readWorkflow } from "./actions-upkeep-lib.mjs";
import { clockJobs, NEVER } from "./rt-clock-lib.mjs";

const dir = new URL("../.github/workflows/", import.meta.url);
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();
const texts = Object.fromEntries(files.map((f) => [f, readFileSync(new URL(f, dir), "utf8")]));

/** The job ids under the top-level "jobs:" key, with each job's own text. */
function jobsOf(text) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  assert.ok(start >= 0, "a jobs: key");
  const out = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\S/.test(lines[i]) && !/^#/.test(lines[i])) break;
    const m = /^ {2}([\w-]+):\s*$/.exec(lines[i]);
    if (m) out.push({ id: m[1], body: [] });
    else if (out.length) out.at(-1).body.push(lines[i]);
  }
  return out;
}

test("every workflow has a concurrency group and a timeout on each job", () => {
  assert.ok(files.length >= 40, `${files.length} workflow files`);
  for (const f of files) {
    assert.match(texts[f], /^concurrency:\s*$/m, `${f} has no top-level concurrency group`);
    for (const j of jobsOf(texts[f])) assert.ok(j.body.some((l) => /^ {4}timeout-minutes:\s*\d+/.test(l)), `${f} job ${j.id} has no timeout-minutes`);
  }
});

test("every scheduled workflow is one the upkeep (or the clock) can start again", () => {
  const upkeep = readFileSync(new URL("./actions-upkeep.mjs", import.meta.url), "utf8");
  assert.match(upkeep, /readdirSync\(/, "the upkeep reads every workflow file, not a hand list");
  // The clock's own list is a subset of these (hourly or faster, never its NEVER set).
  for (const j of clockJobs(texts)) assert.ok(!NEVER.has(j.file) && readWorkflow(texts[j.file]).dispatch, j.file);
  for (const f of files) {
    const wf = readWorkflow(texts[f]);
    if (!wf.crons.length) continue;
    assert.ok(wf.dispatch, `${f} is scheduled but has no workflow_dispatch: neither the upkeep nor the clock can start a dropped run`);
  }
});
