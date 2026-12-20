// cicd3: CI's test shards run every part of the test script, each with node's --test-shard (scripts/test-shard.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseShard, parts, shardCommand, testScript } from "./test-shard.mjs";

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
