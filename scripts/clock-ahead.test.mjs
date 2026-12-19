// The time-bomb guard's clock moves "now" and nothing else.
//   node --test scripts/clock-ahead.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const shim = fileURLToPath(new URL("./clock-ahead.mjs", import.meta.url));
const probe = `
const out = {
  now: Date.now(), made: new Date().getTime(), str: Date(), fixed: new Date("2026-12-14T13:00:00Z").toISOString(),
  ms: new Date(0).getTime(), parse: Date.parse("2026-12-14T13:00:00Z"), utc: Date.UTC(2026, 11, 14), inst: new Date() instanceof Date,
  tz: new Date("2026-06-01T12:00:00Z").getTimezoneOffset(), days: globalThis.__clockAheadDays,
};
console.log(JSON.stringify(out));`;

function run(env) {
  return JSON.parse(execFileSync(process.execPath, ["-e", probe], { env: { ...process.env, ...env }, encoding: "utf8" }));
}

// Compared with a child on the real clock (NODE_OPTIONS emptied), so this passes under the guard's own shifted run too.
test("clock-ahead: Date.now and new Date() move 120 days by default; dates built from a value do not; Date() as a string moves too", () => {
  const plain = run({ NODE_OPTIONS: "", CLOCK_AHEAD_DAYS: "" });
  const o = run({ NODE_OPTIONS: `--import ${shim}`, CLOCK_AHEAD_DAYS: "" });
  const shift = 120 * 86_400_000;
  assert.equal(plain.days, undefined, "without the shim nothing moves");
  assert.ok(Math.abs(o.now - plain.now - shift) < 10_000, "Date.now() is 120 days ahead");
  assert.ok(Math.abs(o.made - plain.made - shift) < 10_000, "new Date() is 120 days ahead");
  assert.ok(Math.abs(Date.parse(o.str) - o.now) < 5_000, "Date() as a function says the shifted time");
  assert.equal(o.fixed, "2026-12-14T13:00:00.000Z");
  assert.equal(o.ms, 0);
  assert.equal(o.parse, Date.parse("2026-12-14T13:00:00Z"));
  assert.equal(o.utc, Date.UTC(2026, 11, 14));
  assert.equal(o.inst, true);
  assert.equal(o.tz, plain.tz, "time zone untouched");
  assert.equal(o.days, 120);
});

test("clock-ahead: CLOCK_AHEAD_DAYS sets the shift", () => {
  const plain = run({ NODE_OPTIONS: "", CLOCK_AHEAD_DAYS: "" });
  const o = run({ NODE_OPTIONS: `--import ${shim}`, CLOCK_AHEAD_DAYS: "400" });
  assert.ok(Math.abs(o.now - plain.now - 400 * 86_400_000) < 10_000);
  assert.equal(o.days, 400);
});
