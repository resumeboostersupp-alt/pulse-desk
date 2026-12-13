// The upcoming-catalysts list says which days its earnings calendar could not be read (debugall C1, 2026-12-13): a
// failed day was read as "no earnings that day", so a reader saw an empty or short list with no sign of the failure.
//   node --experimental-strip-types --test src/lib/catalyst-gaps.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { withCalendarGaps } from "./catalyst-gaps.ts";

const row = (when: string, name: string) => ({ when, name, detail: "x" });

test("days whose calendar failed are named in one note row; a full read adds nothing", () => {
  const ok = withCalendarGaps([{ day: "2026-12-14", rows: [row("2026-12-14", "AAPL earnings")] }, { day: "2026-12-15", rows: [] }]);
  assert.deepEqual(ok.map((r) => r.name), ["AAPL earnings"], "an empty day that was read is simply empty");
  const gaps = withCalendarGaps([{ day: "2026-12-14", rows: [row("2026-12-14", "AAPL earnings")] }, { day: "2026-12-15", rows: null }, { day: "2026-12-16", rows: null }]);
  assert.equal(gaps.length, 2);
  const note = gaps[0];
  assert.equal(gaps[1].name, "AAPL earnings", "the note comes first, so a list cut to five rows keeps it");
  assert.equal(note.name, "Earnings calendar not read");
  assert.equal(note.when, "", "undated, so the page's past-date filter never drops it");
  assert.match(note.detail, /2 of 3 days/);
  assert.match(note.detail, /Dec 15, Dec 16/);
  assert.match(note.detail, /not a sign that none/);
});
