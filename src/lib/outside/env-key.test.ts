import { test } from "node:test";
import assert from "node:assert/strict";
import { envKey, isStopStatus } from "./env-key.ts";

const NAME = "PULSE_DESK_ENV_KEY_TEST";

test("reads a plain key, trims it, refuses anything unsafe", () => {
  try {
    delete process.env[NAME];
    assert.equal(envKey(NAME), null);
    process.env[NAME] = "  abcDEF123_-.xyz  ";
    assert.equal(envKey(NAME), "abcDEF123_-.xyz");
    for (const bad of ["short", "has space inside", "line\nbreak12345", 'quote"12345678', "x".repeat(201), ""]) {
      process.env[NAME] = bad;
      assert.equal(envKey(NAME), null, bad);
    }
  } finally {
    delete process.env[NAME];
  }
});

test("429 and 403 mean stop", () => {
  assert.equal(isStopStatus(429), true);
  assert.equal(isStopStatus(403), true);
  assert.equal(isStopStatus(500), false);
  assert.equal(isStopStatus(200), false);
});
