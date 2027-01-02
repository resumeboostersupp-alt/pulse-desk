// fund1's TypeScript tests (2026-12-30: what funds hold), run from the scripts/**/*.test.mjs part of
// package.json's "test" script so its long line is not edited by several rounds at once. Each file runs in its own
// node --test child with the same NODE_OPTIONS (so scripts/clock-ahead.mjs applies to it too) plus
// scripts/no-real-fetch.mjs, so no request can leave the machine even if a test forgot its fake network.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/funds/funds.test.ts", "src/lib/funds/store.server.test.ts"];

const root = fileURLToPath(new URL("..", import.meta.url));
const guard = fileURLToPath(new URL("./no-real-fetch.mjs", import.meta.url));

// The child must not inherit NODE_TEST_CONTEXT: with it set, a failing child exits 0 and this suite could never fail.
const childEnv = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${JSON.stringify(guard).slice(1, -1)}`.trim() };
delete childEnv.NODE_TEST_CONTEXT;

for (const file of SUITE) {
  test(`fund holdings suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}

test("the made-up market: two programs written apart give the same changes and the same six lists, and find what was put in", async () => {
  const { execFileSync } = await import("node:child_process"), { mkdtempSync, writeFileSync, mkdirSync } = await import("node:fs"), { tmpdir } = await import("node:os"), { join } = await import("node:path");
  const { madeWorld, tablesOf, zipOf, numberOf } = await import("./fund1-made.mjs"), { readSet, shape } = await import("./fund-holdings.mjs");
  const { clean } = await import("../src/lib/funds/clean.ts"), M = await import("../src/lib/funds/moves.ts"), { directoryOf, piecesFor } = await import("../src/lib/funds/zip.ts");
  for (const seed of [1, 2, 3, 4]) {
    const w = madeWorld({ seed }), dir = mkdtempSync(join(tmpdir(), "fund1-")), read = [];
    for (const k of [0, 1]) {
      const files = tablesOf(w.sets[k]), zip = zipOf(files), at = directoryOf(zip.subarray(-65_536), zip.length);
      const pieces = piecesFor(at, at.entries.map((e) => e.name).filter((n) => n !== "SIGNATURE.tsv"), 7001), have = pieces.map((p) => ({ from: p.from, bytes: zip.subarray(p.from, p.to + 1) }));
      read.push((await readSet(w.quarters[k], at.entries, have)).set);
      mkdirSync(join(dir, String(k))); for (const [n, t] of Object.entries(files)) writeFileSync(join(dir, String(k), n), t);
    }
    const all = [...new Set(read.flatMap((s) => [...s.stocks.keys()]))].sort(), no = Object.fromEntries(all.map((k, i) => [k, i + 1])), cs = read.map((s) => clean(s.reports)), [a, b] = read.map((s, i) => M.quarterOf(s.reports.values(), cs[i], (k) => no[k]));
    writeFileSync(join(dir, "no.json"), JSON.stringify(no));
    const B = await import("../src/lib/funds/basis.ts"), { packBasis } = await import("../src/lib/funds/changes.ts"), python = (...more) => JSON.parse(execFileSync("python3", [join(root, "scripts/fund1-second.py"), join(dir, "0"), join(dir, "1"), join(dir, "no.json"), ...w.quarters, ...more], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
    const sees = python(), basis = B.settle(B.see(a, b), sees, new Map(), a, b), now = B.onBasis(b, basis, "now"), moves = M.movesOf(B.onBasis(a, basis, "before"), now, basis), lines = M.stockLines(now, moves), lists = M.listsOf(lines);
    writeFileSync(join(dir, "basis.json"), JSON.stringify(packBasis(basis))); const two = python(join(dir, "basis.json"));
    assert.deepEqual(lists, two.lists); for (const l of Object.values(lists)) assert.ok(l.length > 5);
    assert.deepEqual(Object.fromEntries(moves.filter((m) => m.told !== "same" && m.told !== "not told").map((m) => [`${m.fund}|${m.s}`, m.told]).sort()), Object.fromEntries(Object.entries(two.changes).sort()));
    assert.equal(lines.size, Object.keys(two.stocks).length);
    for (const l of lines.values()) { const o = two.stocks[l.s]; for (const f of ["holders", "shares", "buyers", "sellers", "opened", "closed", "noMoney", "bets"]) assert.equal(l[f], o[f], `${f} of ${l.s}`); for (const f of ["bought", "sold"]) assert.ok(Math.abs(l[f] - o[f]) <= 1e-9 * Math.max(1, o[f])); }
    // what was put in is found
    const n = (i) => no[numberOf(i)], t = w.truth, acc = (k, cik) => [...read[k].reports.values()].find((r) => r.cik === cik && r.role === "first")?.acc;
    assert.equal(basis.factor.get(n(t.split.i)), t.split.f); assert.ok(Math.abs(basis.factor.get(n(t.reverse.i)) - t.reverse.f) < 1e-12, `seed ${seed}: ${basis.factor.get(n(t.reverse.i))}`); assert.deepEqual(basis.renamed.get(n(t.renamed.from)), { to: n(t.renamed.to), f: 1 }); assert.equal(basis.factor.size, 2, "no split where none was"); assert.equal(basis.renamed.size, 1);
    assert.equal(basis.unclear.size, 0); assert.deepEqual(Object.keys(sees.split).map(Number).sort(), [...basis.factor.keys()].sort()); assert.deepEqual(Object.entries(sees.link).map(([s, [to]]) => [Number(s), to]), [[n(t.renamed.from), n(t.renamed.to)]]);
    for (const k of [0, 1]) { assert.equal(cs[k].twice.size, 2); assert.deepEqual(cs[k].twice.get(acc(k, t.child)), { of: acc(k, t.parent), how: "named" }); assert.deepEqual(cs[k].twice.get(acc(k, t.twin)), { of: acc(k, t.parent), how: "same list" }); }
    assert.equal(cs[1].units.get(acc(1, t.wrongUnit)).factor, 1000); assert.equal(two.units[1][t.wrongUnit], 1000);
    assert.equal(b.funds.has(t.noFirst), false, "a correction alone is no first report"); assert.equal(cs[1].onlyCorrected, 1);
    for (const cik of [t.noEarlier, t.noLater]) assert.ok(!moves.some((m) => m.fund === cik), "without a report at both ends nothing is bought or sold");
    assert.deepEqual(read[1].otherQuarters, { "2025-06-30": 1 });
    // what the job posts says the same as the programs on holders and bets
    const s = shape(read[1]), ids = s.stocks.map((x) => no[x.c]), built = s.build(ids);
    for (const l of built.lines) { const o = lines.get(l.s); assert.equal(l.holders, o.holders); assert.equal(l.bets, o.bets); }
    assert.ok(s.told.mended === 1 && s.told.twiceNamed === 1 && s.told.twiceSameList === 1);
  }
});

test("the lot of managers, the sheet, the seal: blind, fixed and complete", async () => {
  const L = await import("./fund1-labels.mjs"), lot = L.lotOf(Array.from({ length: 1000 }, (_, i) => `${i}`)), learn = L.partOf(lot, "learn"), aside = L.partOf(lot, "aside");
  assert.equal(learn.length, 300); assert.equal(aside.length, 300); assert.ok(!aside.some((c) => learn.includes(c))); assert.equal(L.partOf(lot, "twice").length, 60); assert.ok(L.partOf(lot, "twice").every((c) => aside.includes(c)));
  assert.deepEqual(L.lotOf([...lot].reverse()), lot);
  assert.deepEqual(L.readLabels({ read: { 1: ["unclear", "holdings"] } }, ["1"]), [{ cik: "1", kind: "unclear", on: "holdings" }]);
  for (const read of [{}, { 1: ["hedge fund", "name"] }, { 1: ["insurer", "a list"] }, { 1: ["insurer", "name"], 2: ["insurer", "name"] }]) assert.throws(() => L.readLabels({ read }, ["1"]));
  const c = L.card({ cik: "77", name: "MADE UP CAPITAL", state: "NY", stocks: 12, top10: 0.9, options: null, funds: 0, turnover: null, value: 3e8, others: 0, largest: ["A", "B"] });
  assert.match(c, /turned over not known/); assert.doesNotMatch(c, /hedge-fund-like|unclear/, "the sheet does not say what the rule says");
});
