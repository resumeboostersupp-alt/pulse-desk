// read1: what the second reader's frame catches and what it cannot. A made-up publisher, a made-up answer, and our reader
// with one fault of each of the ten kinds planted in it: the frame must see it and name the kind. Then the faults it does NOT
// see: these tests hold the limits, so that nobody takes "the two agree" for more than it is.
//   node --experimental-strip-types --test src/lib/read/frame.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import type { Field, Row, Way } from "./card.ts";
import { compare } from "./compare.ts";

// The publisher's description: "close" in cents; "flow" in dollars, minus when money leaves; times in seconds UTC, the day is
// New York's; "." is nothing; a later row for the same day corrects the earlier one; older closes are before the split named in
// "split"; "next" is there when more rows wait.
const H = 3600;
const day0 = Date.parse("2026-06-01T00:00:00Z") / 1000;
const made = {
  columns: ["time", "symbol", "close", "flow"],
  rows: [
    [day0 + 20 * H, "AB", "1000", "-5"], [day0 + 44 * H, "AB", "1100", "7"], [day0 + 68 * H, "AB", "560", "."], [day0 + 92 * H, "AB", "570", "4"],
    [day0 + 44 * H, "AB", "1120", "7"], // the correction of the second day
    [day0 + 92 * H, "AB.B", "9900", "1"], // another class of share
  ] as Array<[number, string, string, string]>,
  split: { from: "2026-06-03", ratio: 2 },
  next: null as string | null,
};
type Answer = typeof made;
const KEY = ["day"];
const FIELDS: Field[] = [{ name: "close", is: "dollars, on today's shares" }, { name: "flow", is: "dollars" }];

/** One reader with a switch for each fault. With none it is the second reader. */
function reader(a: Answer, fault: Way | null = null): Row[] {
  const rows: Row[] = [];
  for (const r of a.rows) {
    if (fault === 6 ? !r[1].startsWith("AB") : r[1] !== "AB") continue;
    const at = (name: string) => r[fault === 9 ? made.columns.indexOf(name) : a.columns.indexOf(name)];
    const day = new Date((r[0] + (fault === 3 ? 8 * H : -4 * H)) * 1000).toISOString().slice(0, 10);
    const num = (v: unknown) => (v === "." ? (fault === 5 ? 0 : null) : Number(v));
    const raw = num(at("close")), flow = num(at("flow"));
    const close = raw == null ? null : (fault === 1 ? raw : raw / 100) / (fault !== 7 && day < a.split.from ? a.split.ratio : 1);
    const row: Row = { day, close, flow: flow == null ? null : fault === 2 ? -flow : flow };
    const before = rows.findIndex((x) => x.day === day);
    if (before < 0 || fault === 10 || fault === 6) rows.push(row);
    else if (fault !== 4) rows[before] = row;
  }
  return rows;
}
const found = (a: Answer, ours: Row[]) => compare(ours, reader(a), KEY, FIELDS, a.next != null);

test("with no fault the two agree", () => assert.deepEqual(found(made, reader(made)), []));

for (const [way, what] of [[1, "cents taken for dollars"], [2, "money in and out turned round"], [3, "the day cut in the wrong zone"], [5, "nothing read as zero"], [7, "the split left out"], [10, "a corrected day held twice"]] as Array<[Way, string]>)
  test(`planted fault ${way} is seen and named: ${what}`, () => {
    assert.ok(found(made, reader(made, way)).some((d) => d.way === way), JSON.stringify(found(made, reader(made, way))));
  });

test("planted fault 4 is seen, without its name: the first figure kept where the same answer holds the correction", () => {
  assert.deepEqual(found(made, reader(made, 4)).map((d) => [d.field, d.rows]), [["close", 1]]);
});
test("planted fault 6 is seen: another class of share let in", () => assert.ok(found(made, reader(made, 6)).length > 0));
test("planted fault 8 is seen only because the answer says there is more", () => assert.deepEqual(found({ ...made, next: "page2" }, reader(made)).map((d) => d.way), [8]));
test("planted fault 9 is seen: two columns change places and we read by place", () => {
  const moved: Answer = { ...made, columns: ["time", "symbol", "flow", "close"], rows: made.rows.map(([t, s, c, f]) => [t, s, f, c]) };
  assert.ok(found(moved, reader(moved, 9)).length > 0);
  assert.deepEqual(found(moved, reader(moved)), []);
});

// ---------------------------------------------------------------- what it cannot see: each of these wrongly agrees
const blind = (what: string, a: Answer, ours: Row[]) => test(`NOT seen: ${what}`, () => assert.deepEqual(found(a, ours), []));
blind("a correction that comes in a later answer", { ...made, rows: made.rows.filter((_, i) => i !== 4) }, reader({ ...made, rows: made.rows.filter((_, i) => i !== 4) }));
blind("more rows waiting, when the answer does not say so", { ...made, rows: made.rows.slice(1) }, reader({ ...made, rows: made.rows.slice(1) }));
blind("the whole answer is of something else under the right name", { ...made, rows: made.rows.map(([t, s, c, f]) => [t, s, String(Number(c) * 3), f]) }, reader({ ...made, rows: made.rows.map(([t, s, c, f]) => [t, s, String(Number(c) * 3), f]) }));
blind("a split the answer does not name", { ...made, split: { from: "2000-01-01", ratio: 1 } }, reader({ ...made, split: { from: "2000-01-01", ratio: 1 } }));
blind("yesterday's answer sent again as today's", made, reader(structuredClone(made)));
test("NOT seen: both readers misread the description the same way", () => assert.deepEqual(compare(reader(made, 1), reader(made, 1), KEY, FIELDS), []));
