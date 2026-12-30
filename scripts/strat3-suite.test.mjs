// strat3: its TypeScript tests run in CI (the buys11 pattern: package.json is changed by other builders, so a SUITE names them).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/strat3/strat3.test.ts"];
const root = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;
const run = (args) => spawnSync(process.execPath, ["--experimental-strip-types", ...args], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
for (const file of SUITE) {
  test(`strat3 suite: ${file}`, () => {
    const r = run(["--test", file]);
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}
test("the page figures are the ones the stored runs make", () => {
  const r = run(["--input-type=module", "-e", 'process.stdout.write((await import("./scripts/strat3-pages.mjs")).pagesFile())']);
  assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, readFileSync(`${root}/src/lib/strat3/results.ts`, "utf8"));
});
