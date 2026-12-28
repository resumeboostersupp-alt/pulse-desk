// The likely-laggard mark beside a listed stock: only listed names, only while the warning stands, honest until judged.
import assert from "node:assert/strict";
import { test } from "node:test";
import { laggardMarks, oneSpelling } from "./laggard-mark.ts";
import { WORDING, WORDING_PASSED } from "./laggard.ts";

const list = { words: WORDING, day: "2027-01-04", names: 2, eligible: 20, symbols: ["ABC", "BRK.B"], record: "no list graded yet", verdict: null };

test("a listed stock is marked, in either spelling, and no other", () => {
  const m = laggardMarks(list);
  assert.equal(m.get(oneSpelling("abc"))?.label, "Likely laggard · not proven");
  assert.ok(m.get(oneSpelling("BRK-B")));
  assert.equal(m.get(oneSpelling("XYZ")), undefined);
  assert.match(m.get("ABC")!.title, /did not pass it.*2027-01-04 list \(2 of 20 stocks\).*does not change/);
});

test("nothing is marked before the first list, without an answer, or once the live record did not pass", () => {
  assert.equal(laggardMarks(null).size, 0);
  assert.equal(laggardMarks({ ...list, day: null }).size, 0);
  assert.equal(laggardMarks({ ...list, words: null, verdict: "did not pass" }).size, 0);
});

test("the words follow a pass on the live record", () => {
  assert.equal(laggardMarks({ ...list, words: WORDING_PASSED, verdict: "passed" }).get("ABC")!.label, "Likely laggard");
});
