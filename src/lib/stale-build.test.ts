// node --experimental-strip-types --test src/lib/stale-build.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { shouldReloadForStaleChunk, STALE_RELOAD_GAP_MS } from "./stale-build.ts";

test("a missing chunk after a deploy reloads once, never in a loop", () => {
  const now = Date.parse("2026-12-07T17:00:00Z");
  assert.equal(shouldReloadForStaleChunk(now, null), true, "first time: reload");
  assert.equal(shouldReloadForStaleChunk(now, "junk"), true);
  assert.equal(shouldReloadForStaleChunk(now, String(now - 5_000)), false, "just reloaded: show the error instead");
  assert.equal(shouldReloadForStaleChunk(now, String(now - STALE_RELOAD_GAP_MS - 1)), true, "a later deploy may reload again");
  assert.equal(shouldReloadForStaleChunk(now, String(now + 3_600_000)), true, "a clock moved back does not block it");
});
