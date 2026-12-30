// strat2: its TypeScript tests run in CI (the buys11 pattern: package.json is changed by other builders, so a SUITE names them).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/strat2/line.test.ts", "src/lib/strat2/batch.test.ts", "src/lib/strat2/results.test.ts"];
const root = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;
const run = (args) => spawnSync(process.execPath, ["--experimental-strip-types", ...args], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
for (const file of SUITE) {
  test(`strat2 suite: ${file}`, () => {
    const r = run(["--test", file]);
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}
test("the page figures are the ones the stored runs make", () => {
  const r = run(["--input-type=module", "-e", 'process.stdout.write((await import("./scripts/strat2-pages.mjs")).pagesFile())']);
  assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, readFileSync(`${root}/src/lib/strat2/results.ts`, "utf8"));
});
test("a payment is spread over the days it was earned, and a large one stays on its day", () => {
  const code = 'const { spread } = await import("./scripts/strat2-lib.mjs"); const c = [["2000-01-31",10],["2000-02-10",10],["2000-02-20",10],["2000-02-21",9]]; console.log(JSON.stringify([spread(c,[["2000-02-20",0.06]]), spread(c,[["2000-02-21",1]])].map((x) => x.map((y) => Number(y[1].toFixed(6))))));';
  const r = run(["--input-type=module", "-e", code]);
  assert.equal(r.status, 0, r.stderr); assert.deepEqual(JSON.parse(r.stdout), [[100, 100.3, 100.6009, 90.54081], [100, 100, 100, 100]]);
});
