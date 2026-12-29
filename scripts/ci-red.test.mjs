// cicd5 5: a red check on main is seen at once, by the test's name.   node --test scripts/ci-red.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { KINDS, kindVerdict, mainRedItems, readMainReds } from "./ci-red-lib.mjs";
import { FAIL_EXEMPT, oneIssuePerJob } from "./actions-upkeep-lib.mjs";
import { bodyOf, issuePlan } from "./health-issues-lib.mjs";

const run = (id, conclusion, more = {}) => ({ id, head_branch: "main", status: "completed", conclusion, created_at: "2026-12-29T04:34:30Z", head_sha: "d461a9f8".padEnd(40, "0"), html_url: `https://github.com/o/r/actions/runs/${id}`, ...more });
const job = (name, conclusion, id = 1) => ({ id, name, conclusion });
const full = (over = {}) => ["ci-build", "ci-safety", "ci-tests (1)", "ci-tests (2)", "ci-check", "clock-ahead (1)", "clock-walk"].map((n, i) => job(n, over[n] ?? "success", i + 1));
const nightly = full({ "ci-build": "skipped", "ci-safety": "skipped", "ci-tests (1)": "skipped", "ci-tests (2)": "skipped", "ci-check": "skipped" });
const LOG = "2026-12-29T04:40:00.0000000Z not ok 7 - tier A sessions: the earnings list is read for the last closed session\n2026-12-29T04:40:00.0000000Z not ok 9 - src/lib/sig3/sig3.test.ts\n";
const reader = (runs, jobs, log = async () => LOG) => ({ runs: async () => runs, jobs: async (id) => jobs[id], log });

test("the real case: red tests, then a green nightly run that skipped them: still red, and it names the test", async () => {
  const reds = await readMainReds(reader([run(2, "success"), run(1, "failure")], { 1: full({ "ci-tests (2)": "failure", "ci-check": "failure" }), 2: nightly }));
  assert.deepEqual(reds.map((r) => [r.kind, r.run, r.tests]), [["ci-check", 1, ["tier A sessions: the earnings list is read for the last closed session"]]]);
  const [item] = mainRedItems(reds);
  assert.deepEqual([item.id, item.level], ["actions:failed:ci", "red"]);
  assert.match(item.text, /the tests or the build failed on main \(d461a9f8, 2026-12-29 04:34 UTC\): "tier A sessions/);
});

test("green again only by the same kind of check; each kind on its own", async () => {
  const red = full({ "clock-walk": "failure" });
  assert.deepEqual(await readMainReds(reader([run(3, "success"), run(1, "failure")], { 1: red, 3: full() })), []);
  const both = await readMainReds(reader([run(3, "failure"), run(1, "failure")], { 1: red, 3: full({ "clock-walk": "cancelled", "ci-safety": "failure" }) }));
  assert.deepEqual(both.map((r) => r.kind), ["ci-safety", "clock-walk"]);
});

test("other branches and unfinished or cancelled runs say nothing; an unreadable log still gives a red, with the job's name", async () => {
  const runs = [run(5, null, { status: "in_progress" }), run(4, "cancelled"), run(3, "failure", { head_branch: "builder/x" }), run(1, "failure")];
  const jobs = { 1: full({ "ci-tests (1)": "failure", "ci-check": "failure" }), 3: full({ "ci-check": "failure" }) };
  const reds = await readMainReds(reader(runs, jobs, async () => { throw new Error("gone"); }));
  assert.deepEqual(reds.map((r) => [r.run, r.tests]), [[1, ["ci-tests (1) (no test named)"]]]);
  assert.equal(kindVerdict([job("clock-ahead (1)", "success"), job("clock-ahead (2)", "cancelled")], "clock-ahead"), null, "half a run is no verdict");
});

test("one issue, led by the named test; every new red run is told once on the open issue", () => {
  assert.ok(FAIL_EXEMPT.has("ci.yml"), "CI is judged here, not by three reds in a row");
  assert.deepEqual([mainRedItems([]), mainRedItems(null)], [[], []]);
  const item = (id) => mainRedItems([{ kind: "clock-walk", run: id, url: `https://github.com/o/r/actions/runs/${id}`, at: "2026-12-29T04:34:30Z", sha: "d461a9f8", tests: ["a"] }])[0];
  const merged = oneIssuePerJob([item(1), { id: "actions:failed:ci", group: "jobs", level: "amber", text: "CI failed 1 time." }]);
  assert.equal(merged.length, 1);
  assert.match(merged[0].text, /^CI is red on main/);
  const issue = { number: 34, state: "open", body: bodyOf({ ...item(1), since: null }, "2026-12-29T05:00:00Z", "https://github.com/o/r/actions/runs/999") };
  const now = Date.parse("2026-12-29T07:00:00Z");
  assert.deepEqual(issuePlan([item(1)], [issue], now, "https://github.com/o/r/actions/runs/1000").map((p) => [p.op, p.tell]), [["update", false]]);
  assert.deepEqual(issuePlan([item(2)], [issue], now).map((p) => [p.op, p.tell]), [["update", true]]);
  assert.equal(issuePlan([{ ...item(2), id: "actions:failed:watch" }], [{ ...issue, body: issue.body.replace("actions:failed:ci", "actions:failed:watch") }], now)[0].tell, false, "a half-hourly job is not told each time");
});

test("the wiring: a red CI run on main skips the upkeep's ten-minute rest and starts the Health alert; every kind is a CI job", () => {
  const yml = readFileSync(new URL("../.github/workflows/actions-upkeep.yml", import.meta.url), "utf8");
  assert.match(yml, /UPKEEP_CI_RED: \$\{\{ github\.event_name == 'workflow_run' && github\.event\.workflow_run\.name == 'CI' && github\.event\.workflow_run\.head_branch == 'main'/);
  assert.ok(yml.indexOf("gh workflow run health-alert.yml") > yml.indexOf("key: upkeep-stalls-"), "after the list is kept");
  const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  for (const k of KINDS) assert.match(ci, new RegExp(`^  ${k}:$`, "m"));
});
