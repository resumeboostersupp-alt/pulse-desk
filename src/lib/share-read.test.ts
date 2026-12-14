// node --experimental-strip-types --test src/lib/share-read.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { forgetShared, shareRead } from "./share-read.ts";

test("two askers within a minute share one read; after a minute, or after a failure, it is read again", async () => {
  forgetShared();
  let calls = 0;
  let t = 0;
  const ask = () => { calls++; return Promise.resolve(calls); };
  const a = shareRead("radar", ask, () => t);
  const b = shareRead("radar", ask, () => t);
  assert.equal(await a, 1);
  assert.equal(await b, 1);
  assert.equal(calls, 1);
  t = 61_000;
  assert.equal(await shareRead("radar", ask, () => t), 2);
  let fails = 0;
  const bad = () => { fails++; return Promise.reject(new Error("no")); };
  await assert.rejects(shareRead("x", bad, () => t));
  await assert.rejects(shareRead("x", bad, () => t));
  assert.equal(fails, 2);
});
