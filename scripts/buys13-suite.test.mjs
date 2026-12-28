// buys13: runs the round's TypeScript tests (the buys11 pattern: package.json is changed by other builders, so a SUITE names
// them), and the study on made-up prices, to show that it runs and that no average gain or loss leaves it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/buys13/study.test.ts", "src/lib/buys13/steady.test.ts", "src/lib/buys13/sure.test.ts"];
const root = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;
const run = (args, env = {}) => spawnSync(process.execPath, ["--experimental-strip-types", ...args], { cwd: root, encoding: "utf8", env: { ...childEnv, ...env }, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });

for (const file of SUITE) {
  test(`buys13 suite: ${file}`, () => {
    const r = run(["--test", file]);
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}

/** Every name in a result, at any depth. */
const names = (x) => (x && typeof x === "object" ? Object.entries(x).flatMap(([k, v]) => [...(Array.isArray(x) ? [] : [k]), ...names(v)]) : []);
const FORBIDDEN = /^(mean|net|gain|ret|return|value|excess|alpha|ahead|hit|hits|t|p)$/i;

test("buys13: the study runs on made-up prices and prints swings, never an average gain", () => {
  const out = mkdtempSync(join(tmpdir(), "buys13-"));
  try {
    const r = run(["scripts/buys13.mjs", "run", out], { LEARN_SMOKE: "1", LEARN_SMOKE_DAYS: "700" });
    assert.equal(r.status, 0, (r.stderr ?? "").slice(-3000));
    const got = JSON.parse(readFileSync(join(out, "buys13-results.json"), "utf8"));
    assert.deepEqual(names(got).filter((k) => FORBIDDEN.test(k)), []);
    for (const l of got.split.lists.filter((x) => x.noise)) assert.ok(Math.abs(Object.values(l.shares).reduce((a, x) => a + x, 0) - 1) < 0.001, l.id);
    assert.equal(got.steady.forwardFollows, got.steady.decidingMonths.half < 24);
    assert.ok(got.steady.active.median > 0);
  } finally { rmSync(out, { recursive: true, force: true }); }
});
