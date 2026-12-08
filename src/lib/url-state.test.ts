import { test } from "node:test";
import assert from "node:assert/strict";
import { readParam, withParam } from "./url-state.ts";

const SIDES = ["all", "up", "down"] as const;

test("a filter reads back only its own values", () => {
  assert.equal(readParam("?tab=spikes&side=up", "side", SIDES, "all"), "up");
  assert.equal(readParam("?tab=spikes&side=sideways", "side", SIDES, "all"), "all");
  assert.equal(readParam("", "side", SIDES, "all"), "all");
});

test("setting a filter keeps the page and other filters; the default is not written", () => {
  assert.equal(withParam("?tab=spikes", "side", "up", "all"), "?tab=spikes&side=up");
  assert.equal(withParam("?tab=spikes&side=up&band=large", "side", "all", "all"), "?tab=spikes&band=large");
  assert.equal(withParam("?side=up", "side", "all", "all"), "");
});
