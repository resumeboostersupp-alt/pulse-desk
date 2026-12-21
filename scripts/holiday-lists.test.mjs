// lists1 (2026-12-20): a holiday calendar rebuilt in December keeps the year before (scripts/holiday-lists.mjs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { mergeHolidayList, mergeHolidayLists, parseHolidayFile, twseYearDays } from "./holiday-lists.mjs";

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

// fresh1 (2026-12-21): TWSE's own year page fills this year once the open API has moved on; each list says when its
// calendar last answered, so a list that ends soon with a recent check is waiting on its exchange, not on the site.
test("TWSE's year page: no-trading days of that year only, first and last trading days left out", () => {
  const page = { stat: "ok", data: [["2026-02-11", "農曆春節前最後交易日", ""], ["2026-02-12", "市場無交易，僅辦理結算交割作業", ""], ["2026-02-23", "農曆春節後開始交易日", ""], ["2026-12-25", "行憲紀念日", ""], ["2027-01-01", "開國紀念日", ""]] };
  assert.deepEqual(twseYearDays(page, "2026"), ["2026-02-12", "2026-12-25"]);
  assert.equal(twseYearDays({ stat: "error" }, "2026"), null);
  assert.equal(twseYearDays(page, "2025"), null);
});

test("a read carries its checked day; a list kept without an answer keeps the old one", () => {
  assert.equal(mergeHolidayList({ ...NS26, checked: "2026-12-14" }, { ...NS26, checked: "2026-12-21" }).checked, "2026-12-21");
  assert.equal(mergeHolidayList({ ...NS26, checked: "2026-12-14" }, null).checked, "2026-12-14");
  const tw = mergeHolidayList({ source: "TW", days: ["2027-01-01"], from: "2027-01-01", through: "2027-12-31" }, { source: "TW", days: ["2026-12-25", "2027-01-01"], from: "2026-01-01", through: "2027-12-31", checked: "2026-12-21" });
  assert.deepEqual(tw, { source: "TW", days: ["2026-12-25", "2027-01-01"], from: "2026-01-01", through: "2027-12-31", checked: "2026-12-21" });
});
