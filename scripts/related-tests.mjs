// weak6 (W6): the tests to run before a push, for the files this branch changed (scripts/related-tests-lib.mjs says
// how a test is related: it names the file, or lists the file's folder).
//   node scripts/related-tests.mjs [base]            one test file per line (base defaults to refs/remotes/origin/main)
//   node scripts/related-tests.mjs [base] --why      each changed file with its related tests
// One hop further: the tests of source files that import a changed file (importersOf).
// The always-run tests the briefs name (test-list, test-figures, the test-ledger tests, scripts/*.test.mjs) are added.
// Reads files and git only: runs no test and asks no host.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { changedFiles, importersOf, isTestFile, relatedTests } from "./related-tests-lib.mjs";

const args = process.argv.slice(2);
const why = args.includes("--why");
const base = args.find((a) => !a.startsWith("--")) || "refs/remotes/origin/main";
const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const git = (a) => execFileSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const changed = changedFiles(git(["diff", "--name-status", `${base}...HEAD`]) + git(["diff", "--name-status", "HEAD"]) + git(["ls-files", "--others", "--exclude-standard"]).split("\n").filter(Boolean).map((f) => `A\t${f}`).join("\n"));
const tests = git(["ls-files"]).split("\n").concat(git(["ls-files", "--others", "--exclude-standard"]).split("\n")).filter((f) => f && isTestFile(f) && existsSync(join(root, f)));
const texts = [...new Set(tests)].map((file) => ({ file, text: readFileSync(join(root, file), "utf8") }));
const { byFile, all: direct } = relatedTests(changed, texts);
// One hop: the tests of the source files that import a changed file.
const sources = git(["ls-files", "src", "scripts"]).split("\n").filter((f) => /\.(ts|tsx|mts|mjs)$/.test(f) && !isTestFile(f) && existsSync(join(root, f))).map((file) => ({ file, text: readFileSync(join(root, file), "utf8") }));
const importers = importersOf(changed, sources);
const viaImporters = relatedTests(importers, texts).all;
const all = [...new Set([...direct, ...viaImporters])].sort();
const always = texts.map((t) => t.file).filter((f) => f === "src/lib/test-list.test.ts" || f === "src/lib/test-figures.test.ts" || /^src\/lib\/test-ledger.*\.test\.ts$/.test(f) || /^scripts\/[^/]+\.test\.mjs$/.test(f));
const list = [...new Set([...all, ...always])].filter((f) => existsSync(join(root, f))).sort();
if (why) {
  for (const [file, hits] of byFile) console.log(`${file}: ${hits.length ? hits.join(", ") : "no test names it or lists its folder"}`);
  console.log(`one hop through ${importers.length} importing source file${importers.length === 1 ? "" : "s"}: ${importers.join(", ") || "none"}`);
  console.log(`related tests: ${direct.length} direct, ${all.length} with the importers' tests; with the always-run tests: ${list.length}`);
} else {
  for (const f of list) console.log(f);
}
