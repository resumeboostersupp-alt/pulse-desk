// Every test file is on the list `npm test` runs (bug sweep 3, 2026-12-08). The "test" script names its files one by
// one, so a test file nobody added runs nowhere: feed-freshness.test.ts and price-quality.test.ts (13 tests) had been
// off the list since they were written. This fails when a src test file is neither listed, matched by a listed
// pattern, nor named below as deliberately left out.
//
//   node --experimental-strip-types --test src/lib/test-list.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
/** Left out on purpose: reads about 3,900 cached charts and takes a minute; run by hand (its own header says how). */
const LEFT_OUT = new Set(["src/lib/exploder-forward.study.test.ts"]);

function testFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`;
    return statSync(join(ROOT, rel)).isDirectory() ? testFiles(rel) : /\.test\.(ts|tsx)$/.test(name) ? [rel] : [];
  });
}

/** Whether `file` is run by the script: named whole, or matched by one of its "*" patterns (one directory level). */
export function listed(file: string, script: string): boolean {
  for (const word of script.split(/\s+/).map((w) => w.replace(/^['"]|['"]$/g, ""))) {
    if (word === file) return true;
    if (word.includes("*") && new RegExp(`^${word.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")}$`).test(file)) return true;
  }
  return false;
}

test("listed(): a named file and a one-level pattern match; a file beside them does not", () => {
  const script = "node --test src/lib/a.test.ts src/lib/outside/*.test.ts";
  assert.equal(listed("src/lib/a.test.ts", script), true);
  assert.equal(listed("src/lib/outside/x.test.ts", script), true);
  assert.equal(listed("src/lib/b.test.ts", script), false);
  assert.equal(listed("src/lib/outside/deep/x.test.ts", script), false);
});

/**
 * Files a suite runner under scripts/ runs (pipeline4, 2026-12-20): `npm test` runs every scripts/*.test.mjs, and a
 * `*-suite.test.mjs` there runs the src test files its SUITE list names, one node --test each, so a builder whose
 * peers are editing package.json can add tests without touching it. Read from the file's text, never imported.
 */
export function suiteListed(): Set<string> {
  const out = new Set<string>();
  for (const name of readdirSync(join(ROOT, "scripts")).filter((n) => /-suite\.test\.mjs$/.test(n))) {
    const text = readFileSync(join(ROOT, "scripts", name), "utf8");
    const list = /export const SUITE = \[([^\]]*)\]/.exec(text)?.[1] ?? "";
    for (const m of list.matchAll(/"(src\/[^"]+\.test\.tsx?)"/g)) out.add(m[1]);
  }
  return out;
}

test("every test file under src is run by `npm test` (or is left out by name)", () => {
  const script = String(JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts?.test ?? "");
  const suites = suiteListed();
  assert.ok(suites.has("src/lib/guards/guards.test.ts"), "the pipeline4 suite's list is read");
  const missing = testFiles("src").filter((f) => !LEFT_OUT.has(f) && !listed(f, script) && !suites.has(f));
  assert.deepEqual(missing, [], "add these to the \"test\" script in package.json");
  // And nothing listed has been deleted or renamed away: node --test fails on a missing file, but only after the run starts.
  const gone = script.split(/\s+/).filter((w) => /\.test\.(ts|tsx)$/.test(w) && !w.includes("*") && !(() => { try { return statSync(join(ROOT, w)).isFile(); } catch { return false; } })());
  assert.deepEqual(gone, []);
});
