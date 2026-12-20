// cicd2 5: the weekly full-history scan fails only on findings it does not already know.
//   node --test scripts/secret-history.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { newFindings } from "./secret-history.mjs";

test("known findings pass; a new file, a new kind or one more line fails", () => {
  const known = { "home-path research/a.md": 2 };
  const f = (id, file) => ({ id, file, line: 1, hint: "x" });
  assert.deepEqual(newFindings([f("home-path", "research/a.md"), f("home-path", "research/a.md")], known), []);
  assert.deepEqual(newFindings([f("home-path", "research/a.md"), f("home-path", "research/a.md"), f("home-path", "research/a.md")], known), [{ key: "home-path research/a.md", n: 3, known: 2 }]);
  assert.deepEqual(newFindings([f("ai-key", "research/a.md")], known).map((x) => x.key), ["ai-key research/a.md"]);
  assert.deepEqual(newFindings([], known), []);
});

test("the known list gives its reason and names files only, never a value", () => {
  const k = JSON.parse(readFileSync(new URL("./secret-history-known.json", import.meta.url), "utf8"));
  assert.ok(k.note.length > 100);
  for (const [key, n] of Object.entries(k.known)) {
    assert.match(key, /^[a-z-]+ [\w./-]+$/);
    assert.ok(Number.isInteger(n) && n > 0);
  }
});

test("the weekly workflow runs it on every branch's history, read-only", () => {
  const wf = readFileSync(new URL("../.github/workflows/secret-history.yml", import.meta.url), "utf8");
  assert.match(wf, /schedule:/);
  assert.match(wf, /fetch-depth: 0/);
  assert.match(wf, /node (--[\w=-]+ )*scripts\/secret-history\.mjs/);
  assert.match(wf, /permissions:\n  contents: read\n/);
});
