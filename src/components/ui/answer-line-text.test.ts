//   node --experimental-strip-types --test src/components/ui/answer-line-text.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { LEAN_WORDS, TRUST_BADGE, arrowOf, shownLean, sourceLine, trustFrom } from "./answer-line-text.ts";

test("a direction shows only when its test passed", () => {
  assert.equal(shownLean("up", "passed"), "up");
  assert.equal(shownLean("down", "passed"), "down");
  assert.equal(shownLean("up", "no edge"), "none");
  assert.equal(shownLean("down", "untested"), "none");
  assert.equal(shownLean("none", "passed"), "none");
});

test("the three badges and directions in the owner's words", () => {
  assert.deepEqual(Object.values(TRUST_BADGE), ["Tested and passed", "Tested, did not pass", "Not tested yet"]);
  assert.deepEqual(Object.values(LEAN_WORDS), ["Up", "Down", "No clear lean"]);
});

test("source and as-of read '–' when missing", () => {
  assert.equal(sourceLine("House Clerk", "Dec 7"), "Source: House Clerk · as of Dec 7");
  assert.equal(sourceLine(null, undefined), "Source: – · as of –");
  assert.equal(sourceLine("  ", "Dec 7"), "Source: – · as of Dec 7");
});

test("the site's other trust spellings map to the three states", () => {
  assert.equal(trustFrom("Tested: no edge"), "no edge");
  assert.equal(trustFrom("tested, no edge"), "no edge");
  assert.equal(trustFrom("did not pass"), "no edge");
  assert.equal(trustFrom("passed a registered test"), "passed");
  assert.equal(trustFrom("Passed a registered test"), "passed");
  assert.equal(trustFrom("untested"), "untested");
  assert.equal(trustFrom("too few to tell"), "untested");
  assert.equal(trustFrom(null), "untested");
});

test("up and down carry a shape, zero and missing carry none", () => {
  assert.equal(arrowOf(0.02), "▲");
  assert.equal(arrowOf(-0.5), "▼");
  assert.equal(arrowOf(0), "");
  assert.equal(arrowOf(null), "");
  assert.equal(arrowOf(Number.NaN), "");
});
