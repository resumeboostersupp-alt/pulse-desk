// cicd2 (CI/CD audit 2 items 5, 6, 7, 2026-12-20): what the pipeline promises, read from the files themselves.
//   node --test scripts/cicd2-pipeline.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const dir = new URL("../.github/workflows/", import.meta.url);
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();
const read = (f) => readFileSync(new URL(f, dir), "utf8");
const ci = read("ci.yml");
const root = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("every workflow declares the job token's rights at the top (least privilege)", () => {
  const missing = files.filter((f) => !/^permissions:/m.test(read(f)));
  assert.deepEqual(missing, []);
  // Only these may write anything, each for its stated job.
  const WRITERS = {
    "actions-upkeep.yml": ["actions"],
    "post-deploy.yml": ["actions"],
    "rt-clock.yml": ["actions"],
    "accuracy-check.yml": ["issues"],
    "health-alert.yml": ["issues"],
    "live-check.yml": ["issues"],
    "alerts-send.yml": ["issues"],
    // cicd4: deletes merged, idle builder/* branch refs through the API, nothing else (scripts/branch-cleanup.test.mjs).
    "branch-cleanup.yml": ["contents"],
    // cicd5, both switched off (scripts/release-switch.json): moves main forward to a green commit (contents, one job;
    // scripts/release.test.mjs), and starts the Health alert after a bad deploy (actions).
    "release.yml": ["contents", "actions"],
    "page-alarm.yml": ["actions"],
    // cicd4: one issue when a test flakes 3+ times in 7 days (scripts/flaky-ledger-lib.mjs).
    "flaky-ledger.yml": ["issues"],
    // pipeline4: one issue per reconciliation kind newly apart (scripts/reconcile-issues.mjs); reads the store only.
    "reconcile.yml": ["issues"],
  };
  for (const f of files) {
    const writes = [...read(f).matchAll(/^\s+([a-z-]+):\s*write\s*$/gm)].map((m) => m[1]);
    assert.ok(!writes.includes("contents") || ["branch-cleanup.yml", "release.yml"].includes(f), `${f} asks to write the repository`);
    for (const w of writes) assert.ok((WRITERS[f] ?? []).includes(w), `${f} asks for ${w}: write`);
  }
});

test("CI never cancels a run on main; the secret scan reads every line since main off main", () => {
  assert.match(ci, /cancel-in-progress: \$\{\{ github\.ref != 'refs\/heads\/main' \}\}/);
  assert.match(ci, /BEFORE: \$\{\{ github\.ref == 'refs\/heads\/main' && github\.event_name == 'push' && github\.event\.before \|\| '' \}\}/);
  assert.match(ci, /node scripts\/secret-scan\.mjs "\$BEFORE"/);
  // An empty base makes the scan start at the merge base with main.
  assert.match(root("scripts/secret-scan.mjs"), /merge-base", "HEAD", "refs\/remotes\/origin\/main"/);
});

test("the dependency audit fails when it cannot read npm audit, and runs weekly as well", () => {
  const s = root("scripts/dep-audit.mjs");
  assert.doesNotMatch(s, /not judged this run\.\"\);\n\s*process\.exit\(0\)/);
  assert.match(s, /in 3 tries[^\n]*\n\s*process\.exit\(1\)/);
  const wf = read("dep-audit.yml");
  assert.match(wf, /schedule:/);
  assert.match(wf, /node scripts\/dep-audit\.mjs/);
});

test("Node is pinned (engines + .nvmrc, the major CI uses) and Vercel installs with npm ci, as CI does", () => {
  const pkg = JSON.parse(root("package.json"));
  assert.equal(pkg.engines?.node, "22.x");
  assert.equal(root(".nvmrc").trim(), "22");
  for (const m of ci.matchAll(/node-version:\s*(\d+)/g)) assert.equal(m[1], "22", "CI's node major");
  const vercel = JSON.parse(root("vercel.json"));
  assert.match(vercel.installCommand, /\bnpm@[\d.]+ ci --omit=dev\b/);
  // When CI pins an npm version, Vercel uses the same one (npm 10 and 11 disagree on some lock files).
  const ciNpm = /npm install -g npm@([\d.]+)/.exec(ci)?.[1];
  if (ciNpm) assert.match(vercel.installCommand, new RegExp(`npm@${ciNpm.replace(/\./g, "\\.")} ci`));
});
