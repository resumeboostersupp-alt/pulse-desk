// Only a production build migrates the live database, and Vercel deploys main only (cicd2 1, 2026-12-20).
//   node --test scripts/migrate-gate.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { migrateDecision } from "./migrate-gate.mjs";

const URL_ = "postgres://nobody:nothing@127.0.0.1:1/none"; // never reached: every case decides before connecting. secret-scan: ignore

test("a Vercel production build migrates; previews and development builds skip with a note", () => {
  assert.equal(migrateDecision({ DATABASE_URL: URL_, VERCEL: "1", VERCEL_ENV: "production" }).run, true);
  for (const target of ["preview", "development", "staging"]) {
    const d = migrateDecision({ DATABASE_URL: URL_, VERCEL: "1", VERCEL_ENV: target, VERCEL_GIT_COMMIT_REF: "vercel/x" });
    assert.equal(d.run, false, target);
    assert.equal(d.exit, 0, target);
    assert.match(d.note, new RegExp(`${target} build \\(branch vercel/x\\) never migrates`));
  }
});

test("a Vercel build that cannot say production or preview fails instead of guessing", () => {
  for (const VERCEL_ENV of [undefined, "", "  "]) {
    const d = migrateDecision({ DATABASE_URL: URL_, VERCEL: "1", VERCEL_ENV });
    assert.deepEqual([d.run, d.exit], [false, 1]);
  }
});

test("MIGRATE=1 is the only way off Vercel, and it does not open previews on Vercel", () => {
  assert.equal(migrateDecision({ DATABASE_URL: URL_ }).run, false);
  assert.equal(migrateDecision({ DATABASE_URL: URL_, MIGRATE: "1" }).run, true);
  assert.equal(migrateDecision({ DATABASE_URL: URL_, MIGRATE: "true" }).run, false);
  assert.equal(migrateDecision({ DATABASE_URL: URL_, VERCEL: "1", VERCEL_ENV: "preview", MIGRATE: "1" }).run, false);
});

test("no DATABASE_URL skips everywhere, production included", () => {
  for (const env of [{}, { VERCEL: "1", VERCEL_ENV: "production" }, { MIGRATE: "1" }]) {
    assert.deepEqual([migrateDecision(env).run, migrateDecision(env).exit], [false, 0]);
  }
});

test("scripts/migrate.mjs itself obeys the gate (exit codes from the real script, no database contacted)", () => {
  const script = fileURLToPath(new URL("./migrate.mjs", import.meta.url));
  const base = { PATH: process.env.PATH, HOME: process.env.HOME ?? "" };
  const run = (env) => {
    try {
      return { code: 0, out: execFileSync(process.execPath, [script], { env: { ...base, ...env }, encoding: "utf8", stdio: "pipe" }) };
    } catch (e) {
      return { code: e.status, out: `${e.stdout ?? ""}${e.stderr ?? ""}` };
    }
  };
  const preview = run({ DATABASE_URL: URL_, VERCEL: "1", VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "fix/typo" });
  assert.equal(preview.code, 0);
  assert.match(preview.out, /preview build \(branch fix\/typo\) never migrates/);
  const unknown = run({ DATABASE_URL: URL_, VERCEL: "1" });
  assert.equal(unknown.code, 1);
  assert.match(unknown.out, /cannot tell production from a preview/);
  const local = run({ DATABASE_URL: URL_ });
  assert.equal(local.code, 0);
  assert.match(local.out, /MIGRATE=1 not set/);
});

// Vercel's rule (docs, git.deploymentEnabled): minimatch patterns; an unlisted branch deploys; a branch matching
// several rules deploys when at least one of them is true. So {"**": false, "main": true} deploys main and nothing else.
const deploys = (rules, branch) => {
  const hits = Object.entries(rules).filter(([pattern]) => {
    const re = new RegExp(`^${pattern.split("**").map((p) => p.split("*").map((q) => q.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")).join(".*")}$`);
    return re.test(branch);
  });
  return hits.length === 0 ? true : hits.some(([, on]) => on === true);
};

test("vercel.json deploys main only: an allow list, not a deny list", () => {
  const rules = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")).git.deploymentEnabled;
  assert.deepEqual(rules, { "**": false, main: true });
  assert.equal(deploys(rules, "main"), true);
  for (const b of ["vercel/react-server-components-cve-vu-ab12", "dependabot/npm_and_yarn/x-1.2.3", "builder/cicd2", "fix/typo", "buidler/x", "mainline"]) {
    assert.equal(deploys(rules, b), false, b);
  }
});
