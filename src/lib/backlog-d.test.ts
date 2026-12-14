// backlog stage D (2026-12-14): smaller page upgrades from earlier studies (research/backlog-findings.md B12-B16).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { endOfNyWeek, thisWeekRows } from "./econ-calendar.ts";
import { sortRows, nextSort } from "../components/ui/data-table-sort.ts";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("B15: this week ends Sunday midnight New York, in winter and in summer", () => {
  assert.equal(new Date(endOfNyWeek(Date.parse("2026-12-14T15:00:00Z"))).toISOString(), "2026-12-21T04:59:59.999Z");
  assert.equal(new Date(endOfNyWeek(Date.parse("2026-12-21T04:59:00Z"))).toISOString(), "2026-12-21T04:59:59.999Z", "Sunday 23:59 New York is still this week");
  assert.equal(new Date(endOfNyWeek(Date.parse("2026-12-21T05:00:00Z"))).toISOString(), "2026-12-28T04:59:59.999Z");
  assert.equal(new Date(endOfNyWeek(Date.parse("2026-07-01T12:00:00Z"))).toISOString(), "2026-07-06T03:59:59.999Z");
  const rows = [{ at: "2026-12-18T13:30:00Z" }, { at: "2026-12-22T13:30:00Z" }];
  assert.deepEqual(thisWeekRows(rows, Date.parse("2026-12-14T15:00:00Z")), [rows[0]]);
  const cal = src("components/econ-calendar.tsx");
  assert.match(cal, /aria-label="Which releases"/);
  assert.match(cal, /No scheduled release falls in the rest of this week/);
});

test("B12: the congress stock table sorts by its headers; missing scores sink", () => {
  const ct = src("components/congress-trades.tsx");
  for (const k of ["ticker", "buys", "sells", "net", "amount", "newest", "lean"]) assert.match(ct, new RegExp(`<SortTh k="${k}"`));
  const rows = [{ t: "A", s: 1 }, { t: "B", s: null }, { t: "C", s: 3 }];
  assert.deepEqual(sortRows(rows, (r) => r.s, nextSort(null, "lean", true).dir).map((r) => r.t), ["C", "A", "B"]);
  assert.match(src("components/ui/sort-th.tsx"), /aria-sort=/);
});

test("B13: NFL props can be searched by player or team", () => {
  const pw = src("components/props-week.tsx");
  assert.match(pw, /aria-label="Find a player or team"/);
  assert.match(pw, /r\.player\.toLowerCase\(\)\.includes\(q\)/);
});

test("B16: one live threshold for the header count, the row label and the age line", () => {
  const desk = src("components/desk.tsx");
  assert.doesNotMatch(desk, /Date\.now\(\) - 90_000/);
  assert.doesNotMatch(desk, /now - asOf < 90_000/);
  assert.match(desk, /const cut = Date\.now\(\) - STREAM_LIVE_MS;/);
});
