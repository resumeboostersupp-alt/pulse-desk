// weak1 (W5, 2026-12-23): no committed file carries merge-conflict markers. A merge once committed them; a marker in
// a .ts file breaks the build, in a .json file the register, in a .md file the reader. Lines that begin with
// "<<<<<<< ", "||||||| ", ">>>>>>> " or are exactly "=======" between two of them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

/** The conflict hunks in one file's text: [line number of the opening marker]. */
export function conflictHunks(text) {
  const lines = String(text).split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^<<<<<<<( |$)/.test(lines[i])) continue;
    for (let j = i + 1; j < Math.min(lines.length, i + 5000); j++) {
      if (/^>>>>>>>( |$)/.test(lines[j])) {
        if (lines.slice(i + 1, j).some((l) => l === "=======" || l.startsWith("||||||| "))) out.push(i + 1);
        break;
      }
    }
  }
  return out;
}

test("conflictHunks finds a hunk and leaves a markdown rule alone", () => {
  assert.deepEqual(conflictHunks(["a", "<<<<<<< HEAD", "x", "=======", "y", ">>>>>>> b", "z"].join("\n")), [2]);
  assert.deepEqual(conflictHunks(["Title", "=======", "text"].join("\n")), []);
  assert.deepEqual(conflictHunks(["<<<<<<< ours", "x", "||||||| base", "w", "=======", "y", ">>>>>>> theirs"].join("\n")), [1]);
});

test("no committed file carries conflict markers", () => {
  // git grep: every tracked text file (binary files skipped), opening markers only; then each hit is read whole.
  let hits = "";
  try {
    hits = execFileSync("git", ["grep", "-I", "-l", "-E", "^<<<<<<<( |$)"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    if (e.status !== 1) throw e; // 1: no match
  }
  const bad = [];
  for (const file of hits.split("\n").filter(Boolean)) {
    if (file === "scripts/conflict-markers.test.mjs") continue;
    const text = execFileSync("git", ["show", `:${file}`], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    const at = conflictHunks(text);
    if (at.length) bad.push(`${file}:${at.join(",")}`);
  }
  assert.deepEqual(bad, [], `conflict markers committed: ${bad.join("; ")}`);
});
