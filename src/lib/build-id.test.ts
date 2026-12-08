import { test } from "node:test";
import assert from "node:assert/strict";
import { BUILD_ID, isNewerBuild } from "./build-id.ts";

test("outside a vite build the id is dev", () => assert.equal(BUILD_ID, "dev"));
test("a different real build is newer; dev, empty and the same build are not", () => {
  assert.equal(isNewerBuild("abc", "def"), true);
  assert.equal(isNewerBuild("abc", "abc"), false);
  assert.equal(isNewerBuild("abc", "dev"), false);
  assert.equal(isNewerBuild("dev", "def"), false);
  assert.equal(isNewerBuild("abc", ""), false);
  assert.equal(isNewerBuild("abc", null), false);
});
