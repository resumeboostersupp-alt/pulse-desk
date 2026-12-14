import { test } from "node:test";
import assert from "node:assert/strict";
import { waitForWindow } from "./sentiment4-score.mjs";

test("the scoring run touches the site only inside the database window (first 10 minutes of each half hour)", () => {
  assert.equal(waitForWindow(Date.parse("2026-12-14T13:02:00Z"), 4), 0);
  assert.equal(waitForWindow(Date.parse("2026-12-14T13:35:00Z"), 4), 0);
  // 13:08:30 with 4 minutes needed: wait for 13:30:20.
  assert.equal(waitForWindow(Date.parse("2026-12-14T13:08:30Z"), 4), (21 * 60 + 30 + 20) * 1000);
  assert.equal(waitForWindow(Date.parse("2026-12-14T13:48:00Z"), 4), (12 * 60 + 20) * 1000);
  assert.equal(waitForWindow(Date.parse("2026-12-14T13:08:00Z"), 1), 0);
});
