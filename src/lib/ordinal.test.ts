// node --experimental-strip-types --test src/lib/ordinal.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { ordinal, pctPlace } from "./ordinal.ts";

test("ordinals: st, nd, rd, and th for 11 to 13", () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 91, 100, 101, 111].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "91st", "100th", "101st", "111th"]);
  assert.equal(pctPlace(0.912), "91st");
  assert.equal(pctPlace(0.425), "43rd");
});
