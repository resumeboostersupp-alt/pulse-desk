// cicd3: CI's test shards run every part of the test script, each with node's --test-shard (scripts/test-shard.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseShard, parts, shardCommand, testScript } from "./test-shard.mjs";
import { readFileSync } from "node:fs";

test("every part of the real test script takes a shard flag right after its --test", () => {
  const list = parts(testScript());
  assert.ok(list.length >= 2);
  for (const p of list) {
    const s = shardCommand(p, { i: 2, n: 4 });
    assert.equal(s.match(/--test-shard=2\/4/g)?.length, 1, p.slice(0, 60));
    assert.match(s, /(^|\s)--test --test-shard=2\/4\s/);
    assert.equal(s.replace(" --test-shard=2/4", ""), p, "nothing else changes");
  }
});

test("shards are checked; no shard leaves the part as it is; a part with no --test flag is refused", () => {
  assert.deepEqual(parseShard("3/4"), { i: 3, n: 4 });
  for (const bad of ["0/4", "5/4", "1/0", "x", "", null, "1/17"]) assert.equal(parseShard(bad), null, String(bad));
  assert.equal(shardCommand("node --test a.mjs", null), "node --test a.mjs");
  assert.equal(shardCommand("node --experimental-strip-types --test a.ts", { i: 1, n: 2 }), "node --experimental-strip-types --test --test-shard=1/2 a.ts");
  assert.equal(shardCommand("node --test-reporter=tap --test a.ts", { i: 1, n: 2 }), "node --test-reporter=tap --test --test-shard=1/2 a.ts", "only the bare --test flag");
  assert.throws(() => shardCommand("echo hi", { i: 1, n: 2 }), /no --test flag/);
});

// cicd4: shards balanced by measured file time; every file in exactly one shard.
import { planShards, splitPart, expandWord, balancedCommand, withTimingReporter, readTimings } from "./test-shard.mjs";
import { foldTimings, relFile } from "./test-timing-reporter.mjs";

test("cicd4: the time plan holds every file exactly once, longest first onto the least-loaded shard", () => {
  const files = ["a.test.ts", "b.test.ts", "c.test.ts", "d.test.ts", "e.test.ts", "f.test.ts"];
  const t = { "a.test.ts": 10_000, "b.test.ts": 9_000, "c.test.ts": 1_000, "d.test.ts": 1_000, "e.test.ts": 500 };
  const plan = planShards(files, t, 2);
  assert.deepEqual([...plan[0], ...plan[1]].sort(), files);
  assert.equal(new Set([...plan[0], ...plan[1]]).size, files.length);
  // a (10 s) alone on 1; b (9 s) on 2; then c, d (1 s each) and f (no time: the median, 1 s) and e (0.5 s) fill the lighter one.
  assert.ok(plan[0].includes("a.test.ts") && plan[1].includes("b.test.ts"));
  const sum = (l) => l.reduce((s, f) => s + (t[f] ?? 1_000), 0);
  assert.ok(Math.abs(sum(plan[0]) - sum(plan[1])) <= 1_000, `balanced: ${sum(plan[0])} vs ${sum(plan[1])}`);
  // Each shard keeps the files in the script's order, and the plan is the same every time.
  for (const l of plan) assert.deepEqual(l, [...l].sort((x, y) => files.indexOf(x) - files.indexOf(y)));
  assert.deepEqual(planShards(files, t, 2), plan);
  // More shards than files: some shards are empty, none repeats a file.
  const many = planShards(["x.test.ts"], {}, 4);
  assert.deepEqual(many.flat(), ["x.test.ts"]);
});

test("cicd4: the real test script's file part splits into time-balanced shards that together run every file once", () => {
  const list = parts(testScript());
  const sp = list.map((p) => splitPart(p));
  assert.equal(sp[0], null, "a part with a quoted glob is left to node's --test-shard");
  const big = sp.find(Boolean);
  assert.ok(big && big.files.length > 500);
  assert.equal(new Set(big.files).size, big.files.length, "a file named twice (listed and by a glob) runs once");
  const timings = readTimings() ?? { files: {} };
  for (const n of [4, 6]) {
    const seen = [];
    for (let i = 1; i <= n; i++) {
      const cmd = balancedCommand(list[list.indexOf(list.find((p) => splitPart(p)))], { i, n }, timings);
      if (cmd) seen.push(...cmd.split(/\s+/).filter((w) => /\.test\./.test(w)));
    }
    assert.deepEqual([...seen].sort(), [...big.files].sort(), `${n} shards: every file once`);
  }
  // With no timings, node's own shard flag as before.
  assert.match(balancedCommand(list[1], { i: 1, n: 4 }, null), /--test --test-shard=1\/4 /);
});

test("cicd4: splitting is refused for anything but node, its flags, --test and test files", () => {
  assert.equal(splitPart("node --test 'scripts/**/*.test.mjs'"), null);
  assert.equal(splitPart("node --test a.test.ts; rm x"), null);
  assert.equal(splitPart("node --test a.test.ts --flag"), null);
  assert.equal(splitPart("node --test a.ts"), null, "not a test file");
  assert.equal(splitPart("npx --test a.test.ts"), null);
  assert.deepEqual(splitPart("node --experimental-strip-types --test a.test.ts b.test.ts a.test.ts"), { head: ["node", "--experimental-strip-types", "--test"], files: ["a.test.ts", "b.test.ts"] });
  const ls = () => ["z.test.ts", "a.test.ts", ".hidden.test.ts", "notes.md"];
  assert.deepEqual(expandWord("src/x/*.test.ts", "/r", ls), ["src/x/a.test.ts", "src/x/z.test.ts"]);
  assert.equal(expandWord("src/*/a.test.ts", "/r", ls), null);
  assert.equal(expandWord("src/x/*.nothing", "/r", ls), null, "a glob matching nothing is left to the shell");
  assert.equal(balancedCommand("node --test a.test.ts", { i: 2, n: 2 }, { files: {} }), null, "a shard with no file of the part skips it");
});

test("cicd4: the timing reporter's flags keep TAP on stdout; its fold reads the file-level time and the tests' sum", () => {
  const c = withTimingReporter("node --experimental-strip-types --test a.test.ts", "/tmp/t.json");
  assert.match(c, /^node --experimental-strip-types --test --test-reporter=tap --test-reporter-destination=stdout --test-reporter=\S+test-timing-reporter\.mjs --test-reporter-destination=\/tmp\/t\.json a\.test\.ts$/);
  assert.equal(withTimingReporter("node --test a.test.ts", ""), "node --test a.test.ts");
  const f = "/w/src/lib/x.test.ts";
  const ev = (name, nesting, ms, extra = {}) => ({ type: "test:complete", data: { file: f, name, nesting, details: { duration_ms: ms, ...extra } } });
  const out = foldTimings([ev("one", 0, 100.4), ev("inner", 1, 50), ev("two", 0, 200, { passed: false }), ev("src/lib/x.test.ts", 0, 11_451.2), { type: "test:pass", data: { file: f, name: "one", nesting: 0, details: { duration_ms: 1 } } }]);
  assert.deepEqual(out[f], { fileMs: 11_451, testsMs: 300, tests: 2, failed: 1 });
  assert.equal(relFile("/home/runner/work/p/p/src/a.test.ts", "/home/runner/work/p/p"), "src/a.test.ts");
  assert.equal(relFile("./src/a.test.ts", "/x"), "src/a.test.ts");
});

import { withConcurrency } from "./test-shard.mjs";
test("cicd4: file concurrency is added after --test only for a sane number; the timings file covers the suite", () => {
  assert.equal(withConcurrency("node --experimental-strip-types --test a.test.ts", "8"), "node --experimental-strip-types --test --test-concurrency=8 a.test.ts");
  for (const bad of [undefined, "", "0", "x", "99", "2.5"]) assert.equal(withConcurrency("node --test a.test.ts", bad), "node --test a.test.ts", String(bad));
  const t = readTimings();
  assert.ok(t && Object.keys(t.files).length > 500, "scripts/test-timings.json is there");
  for (const [f, ms] of Object.entries(t.files)) assert.ok(Number.isInteger(ms) && ms >= 0 && /\.test\.(?:ts|tsx|mts|mjs|js)$/.test(f), f);
  const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  assert.equal([...ci.matchAll(/TEST_CONCURRENCY: "(\d+)"/g)].map((m) => m[1]).join(","), "8,8", "ci-tests and clock-ahead run the same way");
});

import { mergeTimings } from "./test-timings-update.mjs";
test("cicd4: the timings update keeps each file's file-level time, the larger when a file appears twice", () => {
  const out = mergeTimings([{ "b.test.ts": { fileMs: 10.4 }, "a.test.ts": { fileMs: 5 } }, { "b.test.ts": { fileMs: 12 }, "c.test.ts": { fileMs: null } }], { run: 1 });
  assert.deepEqual(out.files, { "a.test.ts": 5, "b.test.ts": 12 });
  assert.equal(out.run, 1);
  assert.deepEqual(Object.keys(out.files), ["a.test.ts", "b.test.ts"], "sorted, so updates diff cleanly");
});

import { lanes, measuresWallClock, quietFile } from "./test-shard.mjs";
test("cicd4: files that time themselves run after the rest, one at a time; every file still runs once", () => {
  assert.ok(measuresWallClock("const t0 = performance.now();"));
  assert.ok(measuresWallClock("assert.ok(out.ms >= 250 && out.ms < 5000)"));
  assert.ok(!measuresWallClock("assert.equal(x.ms, 5)"));
  const quiet = (f) => f === "b.test.ts";
  assert.deepEqual(lanes("node --test a.test.ts b.test.ts c.test.ts", "6", quiet), ["node --test --test-concurrency=6 a.test.ts c.test.ts", "node --test --test-concurrency=1 b.test.ts"]);
  assert.deepEqual(lanes("node --test b.test.ts", "6", quiet), ["node --test --test-concurrency=1 b.test.ts"]);
  assert.deepEqual(lanes("node --test --test-shard=1/4 a.test.ts", "6", quiet), ["node --test --test-concurrency=6 --test-shard=1/4 a.test.ts"], "a node-sharded part stays one lane");
  assert.ok(quietFile("src/lib/ux1.test.ts"), "the test that went over its budget is in the quiet lane");
  assert.ok(!quietFile("src/lib/no-such.test.ts"));
  // The real suite: lanes keep every file of every shard exactly once.
  const list = parts(testScript());
  const t = readTimings();
  const all = [];
  for (let i = 1; i <= 4; i++) for (const p of list) {
    const c = balancedCommand(p, { i, n: 4 }, t);
    if (c && splitPart(c)) for (const l of lanes(c, "6", quietFile)) all.push(...l.split(/\s+/).filter((w) => /\.test\./.test(w)));
  }
  const big = splitPart(list.find((p) => splitPart(p)));
  assert.deepEqual([...all].sort(), [...big.files].sort());
});
