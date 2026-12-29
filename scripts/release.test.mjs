// cicd5 2 and 3: when GitHub may move main, and the undo it writes down.   node --test scripts/release.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mends, pageFault, pagesVerdict, releaseDecision, releaseItems, switches, undoSteps } from "./release-lib.mjs";

const SHA = "a".repeat(40);
const REPO = "o/r";
const rows = (sha = SHA, over = {}) => ["ci-check", "ci-safety"].map((name, i) => ({ id: i + 1, name, head_sha: sha, status: "completed", conclusion: over[name] ?? "success", app: { slug: "github-actions" }, started_at: "2026-12-29T10:00:00Z" }));
const run = (over = {}) => ({ path: ".github/workflows/ci.yml", event: "push", head_branch: "builder/integrator", head_repository: { full_name: REPO }, status: "completed", conclusion: "success", head_sha: SHA, ...over });
const good = (over = {}) => ({ on: true, repo: REPO, run: run(), tip: SHA, compare: { status: "ahead", behind_by: 0, files: [{ filename: "src/a.ts" }] }, rows: rows(), reds: [], message: "x", ...over });

test("the switches ship off, and only a plain true turns one on", () => {
  assert.deepEqual(switches(readFileSync(new URL("./release-switch.json", import.meta.url), "utf8")), { autoRelease: false, pageAlarm: false });
  for (const bad of ["", "{", "null", '{"autoRelease":"true","pageAlarm":1}']) assert.deepEqual(switches(bad), { autoRelease: false, pageAlarm: false });
  assert.equal(releaseDecision(good({ on: false })).go, "stop");
});

test("main moves for one case only: a green push to our own release branch that contains main", () => {
  assert.equal(releaseDecision(good()).go, "move");
  const no = {
    "another branch": { run: run({ head_branch: "builder/x" }) },
    "a fork with the same branch name": { run: run({ head_repository: { full_name: "evil/r" } }) },
    "a pull request": { run: run({ event: "pull_request" }) },
    "a hand start": { run: run({ event: "workflow_dispatch" }) },
    "another workflow called CI": { run: run({ path: ".github/workflows/x.yml" }) },
    "red CI": { run: run({ conclusion: "failure" }) },
    "an older commit of the branch": { tip: "b".repeat(40) },
    "a red check": { rows: rows(SHA, { "ci-safety": "failure" }) },
    "no check": { rows: [] },
    "another commit's checks": { rows: rows("b".repeat(40)) },
    "main moved elsewhere": { compare: { status: "diverged", behind_by: 1, files: [] } },
    "an older commit than main": { compare: { status: "behind", behind_by: 2, files: [] } },
    "a changed workflow": { compare: { status: "ahead", behind_by: 0, files: [{ filename: ".github/workflows/ci.yml" }] } },
    "a workflow moved away": { compare: { status: "ahead", behind_by: 0, files: [{ filename: "x.yml", previous_filename: ".github/workflows/ci.yml" }] } },
    "a file list cut short": { compare: { status: "ahead", behind_by: 0, files: Array(300).fill({ filename: "a" }) } },
    "main's checks unreadable": { reds: null },
  };
  for (const [what, over] of Object.entries(no)) assert.equal(releaseDecision(good(over)).go, "stop", what);
});

test("safe to run twice: main already there is only checked", () => {
  assert.equal(releaseDecision(good({ compare: { status: "identical", behind_by: 0, files: [] } })).go, "check");
});

test("red on main holds every release but the one that says it mends it", () => {
  const reds = [{ kind: "clock-ahead", run: 52584813586, tests: ["the tier A sessions"] }];
  const held = releaseDecision(good({ reds }));
  assert.equal(held.go, "stop");
  assert.match(held.why, /the tier A sessions.*Mends-Red: 52584813586/);
  assert.equal(releaseDecision(good({ reds, message: "sig3\n\nMends-Red: 52584813586\n" })).go, "move");
  assert.equal(releaseDecision(good({ reds: [...reds, { kind: "ci-safety", run: 52584813999, tests: [] }], message: "Mends-Red: 52584813586" })).go, "stop", "the other red is still there");
  assert.deepEqual(mends("see Mends-Red: 52584813586"), [], "a line of its own");
});

test("a page counts as broken only when both rounds fault it, and a source being down never does", () => {
  const ok = "x".repeat(2000);
  const p = (path, status, body = ok) => ({ path, status, body });
  assert.equal(pageFault(p("/", 200, `${ok} Kalshi did not answer; figures from 3:10 PM`)), "");
  assert.equal(pageFault(p("/", 200, `${ok} Something went wrong`)), "says something went wrong");
  assert.equal(pageFault(p("/", 200, "")), "is almost empty");
  assert.deepEqual(pagesVerdict([p("/", 500), p("/a", 200)], [p("/", 200), p("/a", 200)]), { ok: true, unsure: false, broken: [] });
  assert.deepEqual(pagesVerdict([p("/", 500), p("/a", 200)], [p("/", 500), p("/a", 200)]), { ok: false, unsure: false, broken: ["/ HTTP 500"] });
  assert.equal(pagesVerdict([p("/", 0), p("/a", 0)], [p("/", 0), p("/a", 0)]).unsure, true, "the runner's own network");
});

test("the undo names both commits, Promote first, and goes into the issue; a good release raises nothing", () => {
  const undo = undoSteps({ bad: SHA, good: { sha: "b".repeat(40), url: "https://vercel.com/x" }, commits: 3 });
  assert.match(undo[0], /^1\. At once, building nothing: open https:\/\/vercel\.com\/x, the deployment of bbbbbbbb, and press Promote/);
  assert.match(undo[1], new RegExp(`git revert --no-edit ${"b".repeat(40)}\\.\\.${SHA}`));
  assert.match(undo[1], /git checkout a{40} -- migrations/);
  const [item] = releaseItems({ sha: SHA, ok: false, what: "is live and broken: / HTTP 500", undo });
  assert.deepEqual([item.id, item.level], ["release:last", "red"]);
  assert.match(item.todo, /Promote/);
  for (const none of [null, {}, { sha: SHA, ok: true }]) assert.deepEqual(releaseItems(none), []);
});

test("the workflows: started by GitHub only, read rights but for the move, which runs no script", () => {
  const read = (f) => readFileSync(new URL(`../.github/workflows/${f}`, import.meta.url), "utf8").replace(/^\s*#.*$/gm, "");
  const rel = read("release.yml");
  const on = rel.slice(rel.indexOf("\non:"), rel.indexOf("\nconcurrency:"));
  assert.match(on, /^\s*on:\s*workflow_run:\s*workflows: \[CI\]\s*types: \[completed\]\s*branches: \[builder\/integrator\]\s*$/);
  assert.match(rel, /group: release\n\s+cancel-in-progress: false/);
  const move = rel.slice(rel.indexOf("\n  move:"), rel.indexOf("\n  check:"));
  assert.match(move, /permissions:\n\s+contents: write\n\s+steps:/);
  assert.match(move, /if: needs\.decide\.outputs\.go == 'move'/);
  assert.doesNotMatch(move, /node |npm |secrets\./);
  assert.doesNotMatch(rel.replace(move, ""), /contents: write/);
  const alarm = read("page-alarm.yml");
  assert.doesNotMatch(alarm + rel, /secrets\.|vercel (rollback|promote)/i, "neither can undo a deploy");
  assert.match(alarm, /scripts\/release\.mjs alarm/);
});
