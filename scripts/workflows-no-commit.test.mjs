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

/** A workflow allowed to commit, and why. Each must be run by hand only and commit only when its own input asks. */
const ALLOW = {
  "revgrowth-history.yml": "Run by hand only; commits the registered results file src/lib/revgrowth-results.ts only when the person running it ticks the commit input (a reviewed research result, not a data save).",
  "catalysts5-study.yml": "Run by hand only; commits the aggregate results file src/lib/catalysts5/study-results.ts only when the person running it ticks the commit input (a reviewed research result, not a data save).",
};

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
  const offenders = files.filter((f) => gitWrites(read(f)).length && !ALLOW[f]);
  assert.deepEqual(offenders, [], `these workflows commit or push: ${offenders.join(", ")}`);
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

test("only allowlisted workflows ask for write access to the repository", () => {
  const writers = files.filter((f) => /contents:\s*write/.test(read(f)) && !ALLOW[f]);
  assert.deepEqual(writers, []);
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
