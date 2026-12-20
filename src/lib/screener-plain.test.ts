import { test } from "node:test";
import assert from "node:assert/strict";
import { cashWords, flagCounts, flagHistory, flagHistoryWords, shortWords, signalsWords, whatHappened } from "./screener-plain.ts";
import { screenResults } from "./screen-results.ts";

test("every flag has its tested record, and none is called up or down", () => {
  for (const f of ["surge", "plunge", "high63", "low63"] as const) {
    const h = flagHistory(f);
    assert.ok(h, f);
    assert.equal(h.horizon, screenResults.horizon);
    assert.ok(h.upAfter > 0 && h.upAfter < 100);
    assert.equal(h.verdict, "no edge");
    assert.match(flagHistoryWords(h), /^higher a week later \d+ times in 100, /);
  }
});

test("the words compare with any stock and never claim a small gap", () => {
  assert.equal(flagHistoryWords({ flag: "surge", upAfter: 56, upAny: 55, cases: 10, horizon: 5, verdict: "no edge" }), "higher a week later 56 times in 100, about the same as any stock (55)");
  assert.match(flagHistoryWords({ flag: "plunge", upAfter: 50, upAny: 55, cases: 10, horizon: 5, verdict: "no edge" }), /a little less often than any stock \(55\), not enough to count/);
});

test("what happened reads as a sentence", () => {
  assert.equal(whatHappened({ flags: ["surge", "high63"], ret1: 0.061, z: 3.21 }), "Jumped 6.1% on the day, 3.2 times its usual daily move and closed at its highest price in 3 months.");
  assert.equal(whatHappened({ flags: ["low63"], ret1: -0.008, z: -0.5 }), "Fell 0.8% on the day and closed at its lowest price in 3 months.");
  assert.equal(whatHappened({ flags: ["plunge"], ret1: -0.12, z: null }), "Dropped 12.0% on the day.");
});

test("signals, short sellers, cash and counts in words", () => {
  assert.deepEqual(signalsWords({ driversAgree: null, driversDir: null }), { text: "not scored", dir: null });
  assert.deepEqual(signalsWords({ driversAgree: 4, driversDir: "bearish" }), { text: "lean down (4 agree)", dir: "down" });
  assert.deepEqual(shortWords(11.2), { text: "11.2 days · many short bets", heavy: true });
  assert.deepEqual(shortWords(null), { text: "–", heavy: false });
  assert.equal(cashWords("growing", 0.86), "up 86%");
  assert.equal(cashWords("shrinking", -0.23), "down 23%");
  assert.equal(cashWords(null, null), "–");
  assert.deepEqual(flagCounts([{ flags: ["surge", "high63"] }, { flags: ["low63"] }]), { surge: 1, plunge: 0, high63: 1, low63: 1 });
});

// ------------------------------------------------------------------ tabs18: Screener item 5 (screener-columns.ts)
const C = await import("./screener-columns.ts");
const { readFileSync } = await import("node:fs");
const { passesScreen, NO_FILTERS, PRESETS_KEY, parsePresets } = await import("./daily-tabs.ts");
type Line = import("./daily-tabs.ts").ScreenLine;
const L = (symbol: string, name: string, ret1: number, ret20: number | null): Line =>
  ({ symbol, name, sector: "", cap: 0, close: 10, ret1, ret5: null, ret20, z: null, flags: [], ahMove: null, squeezeScore: null, squeezeWatch: null, stagePoints: null, driversAgree: null, driversDir: null, dtc: null, dtcDate: null, pile: null, pilePct: null, quarterEnd: null, finStale: null, catalystIn: null, catalystText: null }) as Line;

test("tabs18: column filters on the stock, Today and Past month; a bound on a missing figure leaves the row out", () => {
  const rows = [L("AAPL", "Apple Inc.", 0.03, 0.1), L("APPN", "Appian", -0.05, null), L("MSFT", "Microsoft", 0.08, -0.2)];
  const pick = (f: Partial<import("./screener-columns.ts").ColumnFilters>) => rows.filter((r) => C.passesColumns(r, { ...C.NO_COLUMN_FILTERS, ...f })).map((r) => r.symbol);
  assert.deepEqual(pick({}), ["AAPL", "APPN", "MSFT"]);
  assert.deepEqual(pick({ text: "app" }), ["AAPL", "APPN"], "symbol or name, case ignored");
  assert.deepEqual(pick({ ret1Min: 0.05 }), ["MSFT"]);
  assert.deepEqual(pick({ ret1Max: 0 }), ["APPN"]);
  assert.deepEqual(pick({ ret20Min: -1 }), ["AAPL", "MSFT"], "APPN has no past month");
  assert.deepEqual(pick({ ret20Max: 0 }), ["MSFT"]);
  assert.equal(C.columnFiltersOn({ ...C.NO_COLUMN_FILTERS, text: "x", ret1Min: 0 }), 2);
});

test("tabs18: a preset's column filters are read back by name from the same saved list; daily-tabs ignores them", () => {
  const text = JSON.stringify([{ name: "Big up", filters: { ...NO_FILTERS, flag: "surge" }, columns: { text: "ab", ret1Min: 0.05, ret1Max: "x", ret20Min: null, ret20Max: 500 } }, { name: "Old", filters: NO_FILTERS }]);
  assert.deepEqual(C.parsePresetColumns(text), { "Big up": { text: "ab", ret1Min: 0.05, ret1Max: null, ret20Min: null, ret20Max: null } });
  assert.deepEqual(parsePresets(text).map((p) => p.name), ["Big up", "Old"]);
  assert.deepEqual(C.parsePresetColumns("not json"), {});
  assert.equal(PRESETS_KEY, "pulse-desk-screener-presets");
});

test("tabs18: new today and dropped today per preset, against the newest earlier scan day kept; none called new on a first look", () => {
  const names = ["A", "B"];
  let store = C.rememberPresetDay({}, names, "A", "2026-12-17", ["X", "Y"]);
  assert.deepEqual(C.presetChange(store, "A", "2026-12-17", ["X", "Y"]), { basis: null, added: [], dropped: [] }, "the same day is no basis");
  assert.deepEqual(C.presetChange(store, "A", "2026-12-18", ["Y", "Z"]), { basis: "2026-12-17", added: ["Z"], dropped: ["X"] });
  assert.deepEqual(C.presetChange(store, "B", "2026-12-18", ["Y"]), { basis: null, added: [], dropped: [] });
  store = C.rememberPresetDay(store, names, "A", "2026-12-18", ["Y", "Z"]);
  store = C.rememberPresetDay(store, names, "A", "2026-12-18", ["Z"]);
  assert.deepEqual(store.A.map((d) => d.day), ["2026-12-17", "2026-12-18"], "today's entry is replaced, not added twice");
  for (const d of ["2026-12-19", "2026-12-21", "2026-12-22"]) store = C.rememberPresetDay(store, names, "A", d, ["Z"]);
  assert.equal(store.A.length, C.PRESET_DAYS_KEEP);
  assert.deepEqual(Object.keys(C.rememberPresetDay(store, ["B"], "B", "2026-12-22", [])), ["B"], "a deleted preset's days go");
  assert.deepEqual(C.parsePresetDays(JSON.stringify(store)), store, "round trip");
  assert.deepEqual(C.parsePresetDays('{"A":[{"day":"bad","s":[]}],"B":"x"}'), {});
});

test("tabs18: the phone's chosen column falls back to the past month; the table keeps every filter and the phone layout", () => {
  assert.equal(C.phoneColumnOf("dtc"), "dtc");
  assert.equal(C.phoneColumnOf("symbol"), "ret20");
  assert.equal(C.phoneColumnOf(null), "ret20");
  const src = readFileSync(new URL("../components/screener-table.tsx", import.meta.url), "utf8");
  assert.match(src, /passesScreen\(l, filters\) && passesColumns\(l, columns\)/);
  assert.match(src, /data-column-filters/);
  for (const k of ["symbol", "ret1", "ret20", "driversAgree", "ahMove", "squeezeScore", "dtc", "pilePct", "catalystIn"]) assert.match(src, new RegExp(`k === "${k}" \\?`), `a filter under the ${k} column`);
  assert.match(src, /className="sm:hidden" data-screener-phone/);
  assert.match(src, /className="hidden max-h-\[32rem\] overflow-auto sm:block"/);
  assert.match(src, /<SignalCellView cell=\{signals\.cells\.get\(l\.symbol\)\}/);
  assert.match(src, /presetChange\(presetDays, p\.name/);
  assert.ok(passesScreen(L("A", "a", 0, 0), NO_FILTERS));
});
