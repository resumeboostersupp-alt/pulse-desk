// card47: 31 made-up cards and 12 rows just outside a limit, as the site's own code works them out now, beside the kept answers of a
// second program written by another hand from the rules alone (research/card47). A fault put in on purpose must be found.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url)), at = (f: string) => join(ROOT, "research/card47", f);
const run = (args: string[], env: Record<string, string> = {}) => {
  // Without the runner's own variable a child prints as a plain program.
  const { NODE_TEST_CONTEXT: _, ...rest } = process.env, r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", env: { ...rest, ...env } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

test("every figure and sentence of the cards agrees with the second program; two planted faults do not", () => {
  const dir = mkdtempSync(join(tmpdir(), "card47-"));
  try {
    for (const f of ["cases.json", "second.json"]) copyFileSync(at(f), join(dir, f));
    run([at("trace.mjs"), dir, "again", "ours"]);
    assert.match(run([at("trace.mjs"), dir, "compare"]), /^no difference \n31 cards, 12 rows without one/);
    for (const [plant, says] of [["0", /who wins, read from the sentence/], ["5", /limit: the site/]] as const) {
      run(["--import", pathToFileURL(at("plant.mjs")).href, at("trace.mjs"), dir, "again", "bad"], { CARD47_PLANT: plant });
      assert.match(run([at("trace.mjs"), dir, "compare", "bad"]), says);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
