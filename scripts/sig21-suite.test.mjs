// sig21: its TypeScript tests run in CI, and the committed strategy map holds together (the buys11 pattern:
// package.json is changed by other builders, so a SUITE names them).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/sig21/map.test.ts", "src/lib/sig21/study.test.ts"];
const root = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;
const run = (args) => spawnSync(process.execPath, ["--experimental-strip-types", ...args], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });

for (const file of SUITE) {
  test(`sig21 suite: ${file}`, () => {
    const r = run(["--test", file]);
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}

// The table is a snapshot: a new result elsewhere does not break it, but the script must still run on today's register,
// the committed page must match its own data file, and no test on it may be lost.
const CHECK = `
import { readFileSync } from "node:fs";
const root = process.cwd(), read = (f) => readFileSync(root + "/" + f, "utf8");
const { render } = await import(root + "/scripts/sig21-map.mjs");
const all = JSON.parse(read("research/register.json")).entries, kept = JSON.parse(read("research/sig21/strategy-map.json")), md = read("research/sig21/strategy-map.md");
const now = new Map(JSON.parse((await render(all)).json).cells.map((c) => [c.cell, c]));
const lost = kept.cells.flatMap((c) => (c.tests ?? []).filter(([id]) => !(now.get(c.cell)?.tests ?? []).some((t) => t[0] === id)).map(([id]) => c.cell + " " + id));
console.log(JSON.stringify({ lost, upTo: all.findIndex((e) => e.id === kept.upTo) + 1 === kept.entries, page: md.includes("The register up to " + kept.upTo) && md.includes("| Tested with a finished result | " + kept.counts.tested + " |") }));`;
test("sig21: the committed map holds together and the script still runs on today's register", () => {
  const r = run(["--input-type=module", "-e", CHECK]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.trim().split("\n").at(-1)), { lost: [], upTo: true, page: true });
});
