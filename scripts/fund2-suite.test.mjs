// fund2's TypeScript tests (2026-12-31: what funds bought and sold, and the tab), run as fund1-suite.test.mjs runs its own:
// one node --test child a file, the same NODE_OPTIONS, and no request can leave the machine.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/funds/changes.server.test.ts", "src/lib/funds/view.test.ts", "src/lib/funds/compare.test.ts"];

const root = fileURLToPath(new URL("..", import.meta.url));
const guard = fileURLToPath(new URL("./no-real-fetch.mjs", import.meta.url));

// The child must not inherit NODE_TEST_CONTEXT: with it set, a failing child exits 0 and this suite could never fail.
const childEnv = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${JSON.stringify(guard).slice(1, -1)}`.trim() };
delete childEnv.NODE_TEST_CONTEXT;

for (const file of SUITE) {
  test(`fund changes suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}

test("out of the packs as out of the raw tables: the same changes and lists, and both programs on both, stored splits included", async () => {
  const { mkdtempSync, writeFileSync } = await import("node:fs"), { tmpdir } = await import("node:os"), { join } = await import("node:path");
  const { madeWorld, tablesOf, zipOf, numberOf } = await import("./fund1-made.mjs"), { readSet, shape } = await import("./fund-holdings.mjs"), { second } = await import("./fund-changes.mjs");
  const { clean } = await import("../src/lib/funds/clean.ts"), M = await import("../src/lib/funds/moves.ts"), C = await import("../src/lib/funds/changes.ts"), { directoryOf } = await import("../src/lib/funds/zip.ts");
  for (const seed of [1, 2, 3, 4]) {
    const w = madeWorld({ seed }), sets = [];
    for (const k of [0, 1]) { const zip = zipOf(tablesOf(w.sets[k])); sets.push((await readSet(w.quarters[k], directoryOf(zip.subarray(-65_536), zip.length).entries, [{ from: 0, bytes: zip }])).set); }
    const all = [...new Set(sets.flatMap((s) => [...s.stocks.keys()]))].sort(), no = Object.fromEntries(all.map((k, i) => [k, i + 1])), n = (i) => no[numberOf(i)];
    const shaped = sets.map((s) => { const x = shape(s); return x.build(x.stocks.map((y) => no[y.c])); }), refs = shaped.map((b) => b.lines.map((l) => ({ ...l, kind: "stock" }))), packs = shaped.map((b) => b.reports.filter((r) => r.held).map((r) => ({ accession: r.a, cik: r.cik, role: r.role, double_of: r.of, held: r.held })));
    const [a, b] = packs.map((p, k) => C.quarterFromPacks(p, refs[k])), raw = sets.map((s) => M.quarterOf(s.reports.values(), clean(s.reports), (k) => no[k]));
    // no split known; the reports' own split known; one the reports contradict and one they cannot see
    for (const stored of [[], [[n(w.truth.split.i), w.truth.split.f]], [[n(w.truth.split.i), 2], [n(9), 3], [n(10), 1]]]) {
      const c = C.changesOf(a, b, new Map(stored), refs[1]), dir = mkdtempSync(join(tmpdir(), "fund2-"));
      for (const [k, q] of ["a", "b"].entries()) { writeFileSync(join(dir, `refs-${q}.json`), JSON.stringify(refs[k])); for (let i = 0; i < packs[k].length; i += 50) writeFileSync(join(dir, `${q}-${1000 + i}.json`), JSON.stringify({ reports: packs[k].slice(i, i + 50) })); }
      writeFileSync(join(dir, "splits.json"), JSON.stringify(stored));
      assert.deepEqual(C.differences(c, await second(dir)), [], `seed ${seed}, ${stored.length} stored`); assert.equal(C.apartFrom(c.lines, refs[1]), 0);
      assert.deepEqual([...c.basis.unclear], stored.length === 3 ? [n(w.truth.split.i)] : []);
      const basis = M.basisOf(raw[0], raw[1], new Map(stored)), lists = M.listsOf(M.stockLines(raw[1], M.movesOf(raw[0], raw[1], basis)));
      for (const k of ["newPositions", "closedPositions", "widelyHeld", "biggestBets"]) assert.deepEqual(M.listsOf(c.lines)[k], lists[k], k);
      if (stored.length === 3) assert.equal(c.moves.some((m) => m.s === n(w.truth.split.i)), false, "nothing is told of a stock whose split is not settled");
    }
  }
});
