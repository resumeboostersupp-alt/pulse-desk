// lists1 (2026-12-20): a holiday calendar rebuilt in December keeps the year before (scripts/holiday-lists.mjs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { mergeHolidayList, mergeHolidayLists, parseHolidayFile } from "./holiday-lists.mjs";

const NS26 = { source: "NSE", days: ["2026-01-26", "2026-12-25"], from: "2026-01-01", through: "2026-12-31" };
const NS27 = { source: "NSE", days: ["2027-01-26", "2027-03-22"], from: "2027-01-01", through: "2027-12-31" };

test("a next-year read joins the kept year instead of replacing it", () => {
  assert.deepEqual(mergeHolidayList(NS26, NS27), { source: "NSE", days: ["2026-01-26", "2026-12-25", "2027-01-26", "2027-03-22"], from: "2026-01-01", through: "2027-12-31" });
});

test("a read of the same year replaces that year's days only; a source that did not answer keeps the kept list", () => {
  const again = { ...NS26, days: ["2026-01-26", "2026-11-09"] };
  assert.deepEqual(mergeHolidayList({ ...NS26, days: [...NS26.days, "2025-12-25"], from: "2025-01-01" }, again).days, ["2025-12-25", "2026-01-26", "2026-11-09"]);
  assert.equal(mergeHolidayList(NS26, null), NS26);
  assert.equal(mergeHolidayList(NS26, { ...NS27, days: [] }), NS26);
  assert.deepEqual(mergeHolidayLists({ NS: NS26 }, {}), { NS: NS26 });
});

test("a gap between the kept list and the read leaves the read alone (the years between are not known)", () => {
  const NS28 = { source: "NSE", days: ["2028-01-26"], from: "2028-01-01", through: "2028-12-31" };
  assert.equal(mergeHolidayList(NS26, NS28), NS28);
});

test("an open-start list (Hong Kong's rolling years) stays open", () => {
  const hk = { source: "HK", days: ["2026-12-25"], through: "2027-12-31" };
  const m = mergeHolidayList(hk, { source: "HK", days: ["2027-01-01", "2028-01-01"], through: "2028-12-31" });
  assert.equal(m.from, undefined);
  assert.equal(m.through, "2028-12-31");
  assert.ok(m.days.includes("2026-12-25"));
});

test("the committed holiday file parses, and each list's days sit inside its years", () => {
  const lists = parseHolidayFile(readFileSync(new URL("../src/lib/world-holidays-data.ts", import.meta.url), "utf8"));
  for (const code of ["HK", "TW", "NS"]) {
    const l = lists[code];
    assert.ok(l && l.days.length, code);
    for (const d of l.days) assert.ok(d <= l.through && (l.from == null || d >= l.from), `${code} ${d}`);
  }
});
