// strat1: the committed strategy table matches its parts, and nothing on the map of tests is left out of it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url)), read = (p) => JSON.parse(readFileSync(root + p, "utf8"));
// The table is of the day it was written: later entries and results do not make it wrong, so it is built up to its own last entry.
const code = `
import { build, foundFile } from "./scripts/strat1-table.mjs"; import { readFileSync } from "node:fs";
const kept = JSON.parse(readFileSync("research/strat1/map.json", "utf8")), all = JSON.parse(readFileSync("research/register.json", "utf8")).entries;
const t = await build(all.slice(0, all.findIndex((e) => e.id === kept.upTo) + 1));
console.log(JSON.stringify({ placed: t.onTheMap, kept: kept.onTheMap, found: foundFile(kept) === readFileSync("src/lib/strat1/found.ts", "utf8"), shape: t.markets.map((m) => [m.id, m.strategies.map((s) => [s.name, s.tests.map((x) => x[0])])]), was: kept.markets.map((m) => [m.id, m.strategies.map((s) => [s.name, s.tests.map((x) => x[0])])]) }));`;
test("every test on the map has a place in the table, and the page words are made from it", () => {
  const r = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", code], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr.slice(-3000));
  const x = JSON.parse(r.stdout);
  assert.equal(x.placed, x.kept); assert.equal(x.found, true); assert.deepEqual(x.shape, x.was);
});
test("every strategy names a study or says why none, and an untested one says what is missing", () => {
  const { markets, sources } = read("research/strat1/map.json");
  for (const m of markets) {
    for (const k of ["priced", "who", "when", "costs", "hold", "held", "missing", "unused", "next"]) assert.ok(m[k]?.length > 3, `${m.id} ${k}`);
    for (const s of m.strategies) { assert.ok(s.source ? sources[s.source]?.url : s.note, `${m.id}: ${s.name}`); if (s.state === "none") assert.ok(s.note, `${m.id}: ${s.name}`); }
  }
});
