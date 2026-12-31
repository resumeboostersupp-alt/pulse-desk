// CI on push must have room for its own steps (debugall A3, 2026-12-13). On 12-12 `npm test` alone took 17 m 13 s on
// the runner and the job's cap was 20 minutes, so with the tests green the build would have been cut off every run.
// cicd3 (2026-12-20): the jobs' shape (build, four test shards, the one ci-check verdict) and drill (a).
//   node --test scripts/ci-workflow.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");

/** One job's block of ci.yml (from its "  <id>:" line to the next job). */
const jobBlock = (id) => {
  const body = ci.slice(ci.indexOf("\njobs:"));
  const m = new RegExp(`\\n  ${id}:\\s*\\n([\\s\\S]*?)(?=\\n  [A-Za-z0-9_-]+:\\s*\\n|$)`).exec(body);
  assert.ok(m, `ci.yml has a job ${id}`);
  return m[1];
};

test("each CI job's time cap leaves room for its own work (cicd3: the tests are four shards)", () => {
  const cap = (id) => Number(/timeout-minutes:\s*(\d+)/.exec(jobBlock(id))?.[1]);
  const measuredTestMinutes = 21.7; // ci.yml on main, 2026-12-20 (f4215839's parent): npm test 1,301 s in one job
  assert.ok(cap("ci-tests") >= 2 * (measuredTestMinutes / 4), `ci-tests cap ${cap("ci-tests")} min for a quarter of ${measuredTestMinutes} min`);
  assert.ok(cap("clock-ahead") >= 2 * (measuredTestMinutes / 4));
  assert.ok(cap("ci-build") >= 2 * 2.6, "typecheck 81 s + build 73 s, twice over");
});

test("CI still runs install, typecheck and build in that order, and every test file in one of the shards", () => {
  const steps = [...jobBlock("ci-build").matchAll(/^\s+(?:- )?run: (npm (?:ci|run typecheck|test|run build))$/gm)].map((m) => m[1]);
  assert.deepEqual(steps, ["npm ci", "npm run typecheck", "npm run build"]);
  const tests = jobBlock("ci-tests");
  const shards = /shard:\s*\[([^\]]+)\]/.exec(tests)[1].split(",").map((x) => Number(x.trim()));
  assert.deepEqual(shards, Array.from({ length: shards.length }, (_, i) => i + 1), "shards 1..n");
  assert.match(tests, new RegExp(`node scripts/test-shard\\.mjs \\$\\{\\{ matrix\\.shard \\}\\} ${shards.length}\\b`));
  assert.match(tests, /fail-fast: false/);
  const ahead = jobBlock("clock-ahead");
  assert.match(ahead, new RegExp(`TEST_SHARD: \\$\\{\\{ matrix\\.shard \\}\\}/${shards.length}\\b`));
  assert.equal(/shard:\s*\[([^\]]+)\]/.exec(ahead)[1].split(",").length, shards.length);
});

// cicd3 drill (a), "a failing check blocks main": the checks a main ruleset requires are real CI jobs, under their own
// names, that fail when the work fails. (Whether main does require them is read from GitHub by the Health alert.)
test("drill (a): the required checks are ci.yml jobs named as required, never allowed to fail, and ci-check fails when any shard or the build failed", async () => {
  const { REQUIRED_CHECKS } = await import("./actions-upkeep-lib.mjs");
  assert.deepEqual(REQUIRED_CHECKS, ["ci-check", "ci-safety"]);
  for (const id of REQUIRED_CHECKS) {
    const b = jobBlock(id);
    assert.doesNotMatch(b, /^    name:/m, `${id} keeps its id as its check name`);
    assert.doesNotMatch(b, /continue-on-error/, `${id} may not pass on a failure`);
    assert.doesNotMatch(b, /strategy:/, `${id} is one check, not a matrix`);
  }
  assert.doesNotMatch(ci, /continue-on-error/, "no CI step or job passes on a failure");
  const check = jobBlock("ci-check");
  assert.match(check, /needs: \[ci-build, ci-tests\]/);
  assert.match(check, /if: \$\{\{ !cancelled\(\)/, "it runs (and fails) when a need failed; only a cancelled run skips it");
  assert.match(check, /\[ "\$BUILD" = "success" \] && \[ "\$TESTS" = "success" \]/);
  // The verdict line itself, run as the job runs it: fails unless both are success.
  const { spawnSync } = await import("node:child_process");
  const line = /\n {10}(\[ "\$BUILD"[^\n]+)/.exec(check)[1];
  for (const [b, t, ok] of [["success", "success", 0], ["success", "failure", 1], ["failure", "success", 1], ["success", "skipped", 1], ["cancelled", "success", 1]]) {
    assert.equal(spawnSync("bash", ["-c", line], { env: { ...process.env, BUILD: b, TESTS: t } }).status === 0 ? 0 : 1, ok, `${b}/${t}`);
  }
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

// cicd4: node_modules comes from the cache only for the exact lock file, Node major and npm version that made it, and
// every job that skips npm ci on a hit runs it on a miss.
test("cicd4: the node_modules cache is keyed on the lock file, Node 22 and npm 11.9.0, and a miss installs as before", () => {
  for (const id of ["ci-build", "ci-tests", "clock-ahead"]) {
    const b = jobBlock(id);
    assert.match(b, /key: nm-\$\{\{ runner\.os \}\}-node22-npm11\.9\.0-\$\{\{ hashFiles\('package-lock\.json'\) \}\}/, id);
    assert.match(b, /node-version: 22\b/, `${id}: the key's Node major is the job's`);
    const npm = /npm install -g npm@([\d.]+)/.exec(b)?.[1];
    assert.equal(npm, "11.9.0", `${id}: the key's npm is the one installed on a miss`);
    const ci = /\n(\s+)(?:- )?(?:if: ([^\n]+)\n\s+)?run: npm ci\n/.exec(b) ?? /- name: Install\n\s+if: ([^\n]+)\n\s+run: npm ci/.exec(b);
    assert.ok(ci, `${id} runs npm ci`);
    assert.match(b, /if: steps\.nm\.outputs\.cache-hit != 'true'\n\s+run: npm ci|- name: Install\n\s+if: steps\.nm\.outputs\.cache-hit != 'true'\n\s+run: npm ci/, `${id}: npm ci runs on every miss`);
    assert.ok(b.indexOf("id: nm") < b.indexOf("run: npm ci"), `${id}: the cache is read before the install`);
  }
});

// kpm174 (2026-12-31): our own CI held GitHub's machines when the half hour's data jobs needed them.
test("kpm174: a pushed branch's CI that begins in minutes 3 to 12 of a half hour waits until 13; main and pull requests go on, and every check still needs its turn", async () => {
  const turn = jobBlock("ci-turn"), { spawnSync } = await import("node:child_process");
  assert.match(turn, /if: github\.event_name == 'push' && github\.ref != 'refs\/heads\/main'\n\s+run: \|/);
  assert.doesNotMatch(turn, /uses:|strategy:/, "one machine, nothing to install");
  for (const id of ["ci-build", "ci-tests", "ci-safety", "clock-ahead"]) assert.match(jobBlock(id), /\n?    needs: ci-turn\n/, id);
  assert.match(jobBlock("clock-ahead"), /if: \$\{\{ !cancelled\(\) && \(.*github\.event_name == 'schedule'/, "the nightly guard does not need the job that is skipped at night");
  // The job's own lines, with the clock and the wait stood in for.
  const lines = turn.split("run: |\n")[1].replace(/^ {10}/gm, "");
  const waits = (sec) => Number(/slept (\d+)/.exec(spawnSync("bash", ["-ec", `date() { echo ${1_800_000_000 + sec}; }\nsleep() { echo "slept $1"; }\n${lines}`], { encoding: "utf8" }).stdout)?.[1] ?? 0);
  assert.equal(1_800_000_000 % 1800, 0);
  for (const [sec, want] of [[0, 0], [179, 0], [180, 600], [300, 480], [406, 374], [779, 1], [780, 0], [1799, 0], [1800 + 600, 180]]) assert.equal(waits(sec), want, `${sec} s into the half hour`);
  assert.ok(Number(/timeout-minutes: (\d+)/.exec(turn)[1]) * 60 > 600 + 60);
});
