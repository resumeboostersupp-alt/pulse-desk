// The alerts-waiting note reaches the owner through an assigned issue, never a failed run (cicd2 3, 2026-12-20).
//   node --test scripts/alerts-issue.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LABEL, noteOf } from "./alerts-issue.mjs";

const wf = readFileSync(new URL("../.github/workflows/alerts-send.yml", import.meta.url), "utf8");

test("the note carries a count and a time only", () => {
  assert.equal(noteOf(3, "2026-12-20T14:31:05.000Z"), "3 alerts released at once at 2026-12-20 14:31 UTC. Open Pulse Desk > Today > My day to read them.");
  assert.equal(noteOf(1, "2026-12-20T14:31:05.000Z", "https://github.com/o/r/actions/runs/9"), "1 alert released at once at 2026-12-20 14:31 UTC. Open Pulse Desk > Today > My day to read it. (run: https://github.com/o/r/actions/runs/9)");
  assert.match(noteOf("x", "2026-12-20T14:31:05.000Z"), /^Some alerts/);
  assert.equal(LABEL, "alerts-waiting");
});

test("Alerts send tells the owner on the issue and no step fails on purpose", () => {
  assert.match(wf, /node scripts\/alerts-issue\.mjs "\$RELEASED"/);
  assert.match(wf, /issues: write/);
  assert.doesNotMatch(wf.replace(/^\s*#.*$/gm, ""), /This failure is on purpose|exit 1\n\s*$/);
  // Site text reaches the shell only through env, never ${{ steps.*.outputs.* }} inside run:.
  const runs = [...wf.matchAll(/run: \|\n((?: {10}.*\n?)+)/g)].map((m) => m[1]).join("\n");
  assert.doesNotMatch(runs, /\$\{\{\s*steps\./);
});
