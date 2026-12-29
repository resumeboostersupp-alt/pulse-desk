// snapdb (2026-12-14): a data save never redeploys the site. Every commit to main redeploys the whole site on Vercel,
// and open tabs then ask for the previous build's code chunks ("The site was updated: reload"). So no workflow may run
// `git commit` or `git push` unless ALLOW below names it with the reason. Scheduled saves go to the database through
// the site's job route (/api/jobs, Authorization: Bearer with the CRON_SECRET secret) instead.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const dir = new URL("../.github/workflows/", import.meta.url);
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();
const read = (f) => readFileSync(new URL(f, dir), "utf8");

/** A workflow allowed to commit, and why. Each must be run by hand only and commit only when its own input asks.
 * Empty since cicd2 (2026-12-20): main requires CI's checks (ruleset), so no workflow token may push to it at all. The two
 * hand-run studies that used to commit their results file (catalysts5-study.yml, revgrowth-history.yml) now leave it
 * as the run's artifact for a person to land through a branch. */
const ALLOW = {};
/** cicd5 (2026-12-29): the one workflow that may push, held to its own test below and to scripts/release.test.mjs. It
 * commits nothing: it moves main forward to a commit whose CI is green, which is what the ruleset asks for too. */
const RELEASE = "release.yml";
/** The lines that run git commit or git push (comments left out). */
export function gitWrites(text) {
  return text
    .split("\n")
    .map((line) => line.replace(/(^|\s)#.*$/, ""))
    .filter((line) => /\bgit\s+(?:-C\s+\S+\s+)?(?:-c\s+\S+\s+)*(commit|push)\b/.test(line))
    .map((line) => line.trim());
}

test("the detector sees commit and push, also with -C or -c, and not in comments", () => {
  assert.deepEqual(gitWrites("  run: git commit -m x"), ["run: git commit -m x"]);
  assert.equal(gitWrites("git -C repo push origin main").length, 1);
  assert.equal(gitWrites("git -c user.name=x commit -m y").length, 1);
  assert.equal(gitWrites("# a commit redeploys: git push").length, 0);
  assert.equal(gitWrites("git pull --rebase && git status").length, 0);
});

test("no workflow runs git commit or git push unless the allowlist gives the reason", () => {
  const offenders = files.filter((f) => f !== RELEASE && gitWrites(read(f)).length && !ALLOW[f]);
  assert.deepEqual(offenders, [], `these workflows commit or push: ${offenders.join(", ")}`);
});

test("the release job's only git writes are two pushes of the tested commit, never forced, in the one job that may write", () => {
  const text = read(RELEASE);
  assert.deepEqual(gitWrites(text), ['git push origin "$SHA:refs/ci-green/$SHA"', 'git push origin "$SHA:refs/heads/main"']);
  assert.equal(text.match(/contents:\s*write/g).length, 1);
  assert.doesNotMatch(text, /--force|\s-f\s|"\+\$SHA/);
});

test("every allowlist entry is still needed, is run by hand only, and commits only when asked", () => {
  for (const [f, why] of Object.entries(ALLOW)) {
    assert.ok(files.includes(f), `${f} is allowlisted but does not exist`);
    assert.ok(why.length > 40, `${f} needs a reason`);
    const text = read(f);
    assert.ok(gitWrites(text).length, `${f} no longer commits: remove it from the allowlist`);
    assert.ok(!/^\s*schedule:/m.test(text), `${f} runs on a schedule, so it would commit unattended`);
    assert.match(text, /if: \$\{\{ inputs\.commit \}\}/, `${f} must commit only when its commit input is ticked`);
  }
});

test("no workflow pushes to the repository by any route (main requires CI's checks)", () => {
  for (const f of files) {
    const text = read(f).split("\n").map((l) => l.replace(/(^|\s)#.*$/, "")).join("\n");
    assert.doesNotMatch(text, /\/git\/(refs|commits|trees)|\/contents\/|gh pr (create|merge)|git-auto-commit|create-pull-request/, f);
  }
});

test("CI's job names are unique across every workflow, so a ruleset can require them by name", () => {
  const jobsOf = (text) => [...text.matchAll(/^  ([A-Za-z0-9_-]+):\s*$/gm)].map((m) => m[1]);
  const named = (text) => [...text.matchAll(/^    name:\s*["']?([^"'\n]+?)["']?\s*$/gm)].map((m) => m[1]);
  const ci = read("ci.yml");
  const jobsBlock = ci.slice(ci.indexOf("\njobs:"));
  for (const want of ["ci-check", "ci-safety"]) assert.ok(jobsOf(jobsBlock).includes(want), `ci.yml has job ${want}`);
  for (const f of files.filter((x) => x !== "ci.yml")) {
    const t = read(f);
    const block = t.slice(t.indexOf("\njobs:"));
    for (const n of [...jobsOf(block), ...named(block)]) assert.ok(!["ci-check", "ci-safety"].includes(n), `${f} also has a job called ${n}`);
  }
});

/** cicd4: workflows whose contents: write is used only to delete builder branch refs through the API (never a commit
 * or push; scripts/branch-cleanup.test.mjs checks the script). */
const REF_DELETERS = { "branch-cleanup.yml": "deletes builder/* branches already in main and idle 7 days (scripts/branch-cleanup-lib.mjs)" };

test("only allowlisted workflows ask for write access to the repository", () => {
  const writers = files.filter((f) => f !== RELEASE && /contents:\s*write/.test(read(f)) && !ALLOW[f] && !REF_DELETERS[f]);
  assert.deepEqual(writers, []);
  for (const f of Object.keys(REF_DELETERS)) assert.equal(gitWrites(read(f)).length, 0, `${f} deletes refs only`);
});

test("the three data saves call the site's job route with the CRON_SECRET bearer and commit nothing", () => {
  for (const [f, call] of [
    ["under-10-snapshot.yml", /\/api\/jobs\?mode=save-snapshot&part=under-10/],
    ["explosive-snapshot.yml", /\/api\/jobs\?mode=save-snapshot&part=explosive/],
    ["macro.yml", /\/api\/jobs\?snapshot=macro/],
  ]) {
    const text = read(f);
    assert.match(text, call, f);
    assert.match(text, /Authorization: Bearer \$CRON_SECRET/, f);
    assert.match(text, /CRON_SECRET: \$\{\{ secrets\.CRON_SECRET \}\}/, f);
    assert.equal(gitWrites(text).length, 0, f);
    assert.match(text, /contents:\s*read/, f);
  }
});
