// buys12: the committed table is what the script makes of the committed results, it covers every judged entry once, and
// its TypeScript tests run too (the buys11 pattern: package.json is changed by other builders, so a SUITE names them).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/buys12/shrink.test.ts", "src/lib/buys12/one-number.test.ts"];
const root = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;
const run = (args) => spawnSync(process.execPath, ["--experimental-strip-types", ...args], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });

for (const file of SUITE) {
  test(`buys12 suite: ${file}`, () => {
    const r = run(["--test", file]);
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}

const CHECK = `
import { readFileSync } from "node:fs";
const root = process.cwd();
const { build, tsOf, LEAGUE } = await import(root + "/scripts/buys12.mjs");
const { ENTRIES, LEFT_OUT } = await import(root + "/scripts/buys12-map.mjs");
const { verdictFor } = await import(root + "/src/lib/test-ledger.ts");
const b = await build(root), all = JSON.parse(readFileSync(root + "/research/register.json", "utf8")).entries;
const before = all.slice(0, all.findIndex((e) => e.id === LEAGUE)), judged = [];
for (const e of before) if (["passed", "passed in part", "did not pass", "too few to tell"].includes((await verdictFor(e.id, before)).verdict)) judged.push(e.id);
const mine = [...ENTRIES.map((e) => e.id), ...Object.values(LEFT_OUT).flat()];
console.log(JSON.stringify({
  same: tsOf(b.results) === readFileSync(root + "/src/lib/buys12/results.ts", "utf8") && b.md === readFileSync(root + "/research/buys12/league-table.md", "utf8"),
  twice: mine.filter((x, i) => mine.indexOf(x) !== i), unknown: mine.filter((x) => !before.some((e) => e.id === x)), judged: judged.filter((x) => !mine.includes(x)),
  wild: b.full.filter((c) => c.idea === "wild stocks").map((c) => [c.side, Math.sign(c.eff)]),
}));`;

test("buys12: the stored table is the script's, covers every judged entry once, and turns an avoid idea once", () => {
  const r = run(["--input-type=module", "-e", CHECK]);
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").at(-1));
  assert.equal(got.same, true, "run scripts/buys12.mjs again and commit what it writes");
  assert.deepEqual([got.twice, got.unknown, got.judged], [[], [], []]);
  // The same stocks: owning them was ahead, so staying out of them was behind.
  assert.deepEqual(got.wild, [["own", 1], ["avoid", -1]]);
});
