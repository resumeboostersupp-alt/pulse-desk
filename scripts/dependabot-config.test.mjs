// cicd4 (2026-12-20): Dependabot's groups (.github/dependabot.yml) and every workflow's actions pinned by commit id.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const cfg = readFileSync(new URL("../.github/dependabot.yml", import.meta.url), "utf8");
const dir = new URL("../.github/workflows/", import.meta.url);
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();

/** One ecosystem's block of dependabot.yml. */
const block = (eco) => {
  const m = new RegExp(`\\n  - package-ecosystem: ${eco}\\n([\\s\\S]*?)(?=\\n  - package-ecosystem:|$)`).exec(cfg);
  assert.ok(m, `dependabot.yml has ${eco}`);
  return m[1];
};

test("npm comes weekly in three reviewable groups: build tools, runtime, dev; majors never; better-auth 1.7 held", () => {
  const npm = block("npm");
  assert.match(npm, /interval: weekly/);
  const groups = [...npm.matchAll(/\n {6}([a-z-]+):\n/g)].map((m) => m[1]);
  assert.deepEqual(groups, ["build", "runtime", "dev"], "build first, so a framework or build tool never lands in runtime");
  assert.match(npm, /runtime:\n\s+dependency-type: production\n\s+update-types: \[minor, patch\]/);
  assert.match(npm, /dev:\n\s+dependency-type: development\n\s+update-types: \[minor, patch\]/);
  for (const p of ["@tanstack/react-start", "@tanstack/router-plugin", "vite", "tailwindcss", "@tailwindcss/*", "nitro"]) assert.ok(npm.includes(`- "${p}"`), `build group holds ${p}`);
  assert.match(npm, /dependency-name: "\*"\n\s+update-types: \["version-update:semver-major"\]/);
  assert.match(npm, /dependency-name: "better-auth"\n\s+versions: \[">=1\.7\.0"\]/);
  // Every package the build group names is one the site has, so the pattern is not a dead letter.
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const p of [...npm.matchAll(/^\s+- "([^"*]+)"$/gm)].map((m) => m[1])) assert.ok(p in deps, `${p} is a dependency`);
});

test("actions come weekly, one group of minor and patch updates", () => {
  const gh = block("github-actions");
  assert.match(gh, /interval: weekly/);
  assert.match(gh, /actions:\n\s+patterns: \["\*"\]\n\s+update-types: \[minor, patch\]/);
});

test("every action a workflow uses is pinned by its full commit id, with the version beside it", () => {
  const loose = [];
  for (const f of files) {
    const text = readFileSync(new URL(f, dir), "utf8");
    for (const m of text.matchAll(/^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/gm)) {
      const [ref, rest] = [m[1], m[2]];
      if (ref.startsWith("./")) continue; // a local action
      if (!/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(ref) || !/^\s+# v\d+\.\d+\.\d+\s*$/.test(rest)) loose.push(`${f}: ${ref}${rest}`);
    }
  }
  assert.deepEqual(loose, []);
});

test("one action is pinned to one commit across all workflows (no two versions of the same action)", () => {
  const seen = {};
  for (const f of files)
    for (const m of readFileSync(new URL(f, dir), "utf8").matchAll(/uses:\s*([\w.-]+\/[\w.-]+)(?:\/[\w.-]+)?@([0-9a-f]{40}) # (v[\d.]+)/g)) (seen[m[1]] ??= new Set()).add(`${m[2]} ${m[3]}`);
  for (const [a, s] of Object.entries(seen)) assert.equal(s.size, 1, `${a}: ${[...s].join(", ")}`);
});
