// audit12 (owner's photo, CCL 2026-12-22): the ticker header said "Next earnings: –" for a company that had just
// reported, as if the date were missing. The header now reads the stored date the list pages read (next-earnings.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { earningsLine, nextEarningsOf } from "../next-earnings.ts";

const chipText = (t: string) => t.replace(/^Earnings:? /, "Next earnings: ");
const today = "2030-12-22";

test("a company that has just reported says so with the day its date was read, not a dash", () => {
  // CCL's shape: the stored date is the report just past; nothing later is on the calendar yet.
  const e = nextEarningsOf({ earnings: { date: "2030-12-19", timing: "before the open", fiscalQuarter: null, consensus: null, confirmed: true, sources: [] }, earningsAt: "2030-12-20T12:00:00Z" }, today);
  assert.equal(chipText(earningsLine(e, today, Date.parse("2030-12-22T12:00:00Z")).text), "Next earnings: none on the calendar ahead (read Dec 20)");
  // a date 94 days out (past the catalyst index's 45 days) is shown with how far off it is
  const later = nextEarningsOf({ earnings: { date: "2031-03-26", timing: "before the open", fiscalQuarter: null, consensus: null, confirmed: false, sources: [] }, earningsAt: "2030-12-20T12:00:00Z" }, today);
  assert.match(chipText(earningsLine(later, today, Date.parse("2030-12-22T12:00:00Z")).text), /^Next earnings: Wed Mar 26 before open, in 94 days \(expected\)$/);
  assert.equal(chipText(earningsLine(null, today, 0).text), "Next earnings: not read for this company");
});

test("the header uses the stored-date chip whenever no earnings is in its 30-day list, and its source line names today's source", () => {
  const src = readFileSync(new URL("../../components/ticker-header.tsx", import.meta.url), "utf8");
  assert.match(src, /<NextEarningsChip symbol=/);
  assert.doesNotMatch(src, /Next earnings: \{DASH\}/);
  assert.doesNotMatch(earningsLine({ date: null, timing: null, confirmed: false, readAt: "2030-12-20T12:00:00Z" }, today, 0).title, /Nasdaq's per-stock date/);
});

test("the Senate trades chip says up to when it is true while the Senate reader is held", async () => {
  const { senateChip } = await import("../signals/context.ts");
  const plain = senateChip([], "2030-12-22");
  assert.equal(plain.value, "none in a year");
  assert.doesNotMatch(plain.line, /not stored/);
  const held = senateChip([], "2030-12-22", "2030-12-15");
  assert.equal(held.value, "none in a year");
  assert.match(held.line, /Reports filed after 2030-12-15 are not stored/);
});
