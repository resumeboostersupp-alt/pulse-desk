// strat1: its TypeScript tests run in CI (the buys11 pattern: package.json is changed by other builders, so a SUITE names them).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/buytest/closes.test.ts", "src/lib/buytest/closes-results.test.ts", "src/lib/strat1/words.test.ts"];
const root = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;
for (const file of SUITE) {
  test(`strat1 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}
