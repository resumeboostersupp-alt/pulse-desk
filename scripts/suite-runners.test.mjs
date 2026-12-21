// Every scripts/*-suite.test.mjs runs its listed src tests in a child node --test. A child that inherits
// NODE_TEST_CONTEXT exits 0 even when a test fails (learn6 found it, 2026-12-21), so a suite that passes it through
// could never fail. This guard keeps every suite runner dropping it from the child's env.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL(".", import.meta.url));

test("every suite runner drops NODE_TEST_CONTEXT from its child's env", () => {
  const suites = readdirSync(dir).filter((f) => f.endsWith("-suite.test.mjs"));
  assert.ok(suites.length > 0);
  const bad = suites.filter((f) => {
    const s = readFileSync(dir + f, "utf8");
    return /spawnSync|spawn\(/.test(s) && !/delete\s+\w+\.NODE_TEST_CONTEXT/.test(s);
  });
  assert.deepEqual(bad, []);
});
