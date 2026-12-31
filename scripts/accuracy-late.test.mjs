// kpm182: which start of the accuracy check is a second one for the same hour. The times are those of 2026-12-29 to 31.
//   node --test scripts/accuracy-late.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { needed } from "./accuracy-late.mjs";
import { readWorkflow } from "./actions-upkeep-lib.mjs";

const text = readFileSync(new URL("../.github/workflows/accuracy-check.yml", import.meta.url), "utf8"), { crons } = readWorkflow(text);
const T = (s) => Date.parse(`${s}Z`);
let n = 0;
const run = (at, event = "workflow_dispatch", conclusion = "success") => ({ id: ++n, event, conclusion, createdMs: T(at) });
const ask = (at, others, event = "schedule") => { const me = run(at, event, null); return needed({ event, id: me.id, createdMs: me.createdMs, crons, runs: [me, ...others] }).run; };

test("a late start is left out when the clock has begun the same hour's check", () => {
  assert.equal(ask("2026-12-31T18:37:10", [run("2026-12-31T17:46:01")]), false);
  assert.equal(ask("2026-12-31T20:42:54", [run("2026-12-31T20:04:20")]), false);
  assert.equal(ask("2026-12-31T01:21:25", [run("2026-12-30T21:46:01")]), false);
  // Still running is begun.
  assert.equal(ask("2026-12-31T18:10:00", [run("2026-12-31T17:46:01", "workflow_dispatch", null)]), false);
});

test("a start on time, by hand, or without another since its due time runs", () => {
  assert.equal(ask("2026-12-31T18:46:30", [run("2026-12-31T17:46:01")]), true);
  assert.equal(ask("2026-12-31T18:37:10", [run("2026-12-31T16:46:01")]), true);
  assert.equal(ask("2026-12-31T18:37:10", [run("2026-12-31T17:46:01")], "workflow_dispatch"), true);
  assert.equal(ask("2026-12-31T18:37:10", []), true);
  // One that failed or was called off, and a builder's trial, are no check of the site.
  assert.equal(ask("2026-12-31T18:37:10", [run("2026-12-31T17:46:01", "workflow_dispatch", "failure"), run("2026-12-31T17:50:01", "push")]), true);
});

test("with the clock stopped, late starts alone still check: none is left out because of an earlier hour's", () => {
  const done = [];
  for (const at of ["2026-12-31T15:20:00", "2026-12-31T16:22:00", "2026-12-31T17:25:00", "2026-12-31T18:23:00"]) { assert.equal(ask(at, done), true, at); done.push(run(at, "schedule")); }
});

test("the workflow asks first, may only read the runs, and every costly step waits for the answer", () => {
  assert.match(text, /permissions:\n {2}actions: read\n {2}contents: read\n {2}issues: write\n/);
  const steps = text.split(/\n {6}- /).slice(1), asks = steps.findIndex((s) => /accuracy-late\.mjs/.test(s));
  assert.ok(asks > 0);
  for (const s of steps.slice(asks + 1)) assert.match(s, /steps\.due\.outputs\.run != 'no'|steps\.check\.outputs\.level == 'red'/, s.split("\n")[0]);
});
