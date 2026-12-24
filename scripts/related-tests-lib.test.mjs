// weak6 (W6): the related-tests finder names the tests a builder must run, including a test that lists a folder.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { batches, changedFiles, importersOf, isTestFile, listsFolderOf, namePatterns, relatedTests } from "./related-tests-lib.mjs";

const T = (file, text) => ({ file, text });

test("audit18's red: a new migration finds the test that lists migrations/ (it names no migration)", () => {
  const registry = T("src/lib/data-status/registry.test.ts", `import { readdirSync } from "node:fs";\nconst MIGRATIONS = new URL("../../../migrations/", import.meta.url);\nfor (const f of readdirSync(MIGRATIONS)) {}`);
  const other = T("src/lib/other.test.ts", `import { x } from "./other.ts";`);
  const { all } = relatedTests(["migrations/0353_audit18_host_lease_takeover.sql"], [registry, other]);
  assert.deepEqual(all, ["src/lib/data-status/registry.test.ts"]);
});

test("a folder named without a readdir or glob does not count; a readdir of another folder does not count", () => {
  assert.equal(listsFolderOf("migrations/0001.sql", `const p = "migrations/"; // read by hand`), false);
  assert.equal(listsFolderOf("migrations/0001.sql", `readdirSync("src/lib")`), false);
  assert.equal(listsFolderOf("migrations/0001.sql", `readdirSync(new URL("../../migrations/", import.meta.url))`), true);
  assert.equal(listsFolderOf(".github/workflows/ci.yml", `readdirSync(".github/workflows")`), true);
  assert.equal(listsFolderOf("package.json", `readdirSync(".")`), false);
});

test("a test that imports, names or greps a changed file is found, by path, file name or import stem", () => {
  const tests = [
    T("src/lib/a.test.ts", `import { f } from "./stance-ticks.ts";`),
    T("src/lib/b.test.ts", `import { f } from "@/lib/weak3/stance-ticks";`),
    T("scripts/c.test.mjs", `const src = readFileSync("src/lib/weak3/stance-ticks.ts", "utf8");`),
    T("src/lib/d.test.ts", `import { g } from "./stance-ticks-other.ts"; // a longer name is another file`),
    T("src/lib/e.test.ts", `const note = "stance ticks";`),
  ];
  const { all } = relatedTests(["src/lib/weak3/stance-ticks.ts"], tests);
  assert.deepEqual(all, ["scripts/c.test.mjs", "src/lib/a.test.ts", "src/lib/b.test.ts"]);
});

test("a short stem (db, kv) matches only as an import path, never as a bare string", () => {
  const [, , stem] = namePatterns("src/lib/db.ts");
  assert.equal(stem.test(`import { getSql } from "@/lib/db";`), true);
  assert.equal(stem.test(`const kind = "db";`), false);
  const [, , long] = namePatterns("src/lib/registry.ts");
  assert.equal(long.test(`import { r } from "./registry";`), true);
});

test("a changed test is its own related test; each test is listed once; batches of five", () => {
  const tests = [T("src/lib/x.test.ts", `import "./x.ts"; import "./y.ts";`)];
  const { all, byFile } = relatedTests(["src/lib/x.ts", "src/lib/y.ts", "src/lib/x.test.ts"], tests);
  assert.deepEqual(all, ["src/lib/x.test.ts"]);
  assert.deepEqual(byFile.get("src/lib/x.test.ts"), ["src/lib/x.test.ts"]);
  assert.deepEqual(batches(["1", "2", "3", "4", "5", "6"]).map((b) => b.length), [5, 1]);
});

test("changed files from git's name-status lines, renames by their new name; test files by convention", () => {
  assert.deepEqual(changedFiles("M\tsrc/a.ts\nR100\tsrc/old.ts\tsrc/new.ts\nD\tsrc/gone.ts\n\n"), ["src/a.ts", "src/gone.ts", "src/new.ts"]);
  assert.equal(isTestFile("src/lib/a.test.ts"), true);
  assert.equal(isTestFile("scripts/a.test.mjs"), true);
  assert.equal(isTestFile("src/lib/a.ts"), false);
});

test("one hop: weak5's story-ticks test reads stance-ticks.ts only through story-ticks.server.ts, and is found", () => {
  const sources = [
    T("src/lib/weak5/story-ticks.server.ts", `import { QUOTE_PLACES } from "../weak3/stance-ticks.ts";`),
    T("src/lib/bets-strategy.server.ts", `const m = await import("./weak3/stance-ticks.ts");`),
    T("src/lib/other.ts", `const label = "stance-ticks"; import { x } from "./stance-ticks-old.ts";`),
  ];
  const importers = importersOf(["src/lib/weak3/stance-ticks.ts"], sources);
  assert.deepEqual(importers, ["src/lib/bets-strategy.server.ts", "src/lib/weak5/story-ticks.server.ts"]);
  const tests = [T("src/lib/weak5/story-ticks.test.ts", `import { storyTicksDry } from "./story-ticks.server.ts";`)];
  assert.deepEqual(relatedTests(["src/lib/weak3/stance-ticks.ts"], tests).all, []);
  assert.deepEqual(relatedTests(importers, tests).all, ["src/lib/weak5/story-ticks.test.ts"]);
});

test("the command reads git and files only: it runs no test and asks no host", () => {
  const src = readFileSync(new URL("./related-tests.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /\bfetch\(|https?:\/\/|"--test"|spawnSync\(process\.execPath/);
});
