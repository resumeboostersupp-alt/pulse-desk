// The every-instrument screener's pure parts (screen-all.ts): AND filters, missing figures, sorting, coverage and
// hidden columns, links, saved screens, CSV, the virtual window, and the honest labels on presets and rows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  EMPTY_SCREEN, FIELDS, FIELD_BY_ID, PRESETS, PRESET_REGISTER_IDS, activePresets, boundText, coverage, decodeShared, encodeShared, formatValue, leadAnswer,
  parseBound, parseSaved, passesRule, passesScreen, presetScreen, presetTrust, rowAnswer, rsiFrom, ruleWords, savedOutcome, screenCsv, sortRows,
  upsertSaved, visibleColumns, windowRows, type PresetVerdict, type Screen, type SnapRow,
} from "./screen-all.ts";
import { LEDGER } from "./test-ledger.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const row = (s: string, f: SnapRow["f"], extra: Partial<SnapRow> = {}): SnapRow => ({ s, n: `${s} Inc`, k: "stock", pk: "equity", sec: "Technology", ind: "Software", ex: "Nasdaq", co: "United States", f, ...extra });
const A = row("AAA", { ret20: 0.12, cap: 5000, dtc: 12 });
const B = row("BBB", { ret20: -0.3, cap: 900 });
const C = row("CCC", { cap: 200000 }, { sec: "Energy", ex: "NYSE" });
const BTC = row("BTC", {}, { id: "BTC-USD", k: "coin", pk: "crypto", sec: "", ind: "", ex: "", co: "" });

test("rules are ANDed; a row without the figure fails a rule on it (never read as zero)", () => {
  const s: Screen = { ...EMPTY_SCREEN, rules: [{ field: "ret20", min: 0.1, max: null }, { field: "dtc", min: 10, max: null }] };
  assert.deepEqual([A, B, C].filter((r) => passesScreen(r, s)).map((r) => r.s), ["AAA"]);
  assert.equal(passesRule(null, { field: "ret20", min: null, max: 0 }), false, "missing never passes, even an at-most rule");
  assert.equal(passesRule(0, { field: "ret20", min: null, max: 0 }), true);
  const kinds: Screen = { ...EMPTY_SCREEN, kinds: ["coin"] };
  assert.deepEqual([A, BTC].filter((r) => passesScreen(r, kinds)).map((r) => r.s), ["BTC"]);
  const facets: Screen = { ...EMPTY_SCREEN, sectors: ["Energy"], exchanges: ["NYSE"] };
  assert.deepEqual([A, B, C].filter((r) => passesScreen(r, facets)).map((r) => r.s), ["CCC"]);
  assert.deepEqual([A, B, C, BTC].filter((r) => passesScreen(r, { ...EMPTY_SCREEN, q: "bb" })).map((r) => r.s), ["BBB"]);
});

test("sorting puts rows without the figure last in both directions", () => {
  assert.deepEqual(sortRows([B, C, A], "ret20", -1).map((r) => r.s), ["AAA", "BBB", "CCC"]);
  assert.deepEqual(sortRows([B, C, A], "ret20", 1).map((r) => r.s), ["BBB", "AAA", "CCC"]);
  assert.deepEqual(sortRows([C, A, B], "symbol", 1).map((r) => r.s), ["AAA", "BBB", "CCC"]);
});

test("coverage counts each field; columns no shown row has are hidden; the float has no source", () => {
  const c = coverage([A, B, C, BTC]);
  assert.equal(c.cap, 3);
  assert.equal(c.ret20, 2);
  assert.equal(c.float, 0);
  assert.deepEqual(visibleColumns(["ret20", "dtc", "ivRank"], [A, B]), ["ret20", "dtc"]);
  assert.deepEqual(visibleColumns(["ret20", "dtc"], [B]), ["ret20"]);
  assert.equal(FIELD_BY_ID.float.from, "none");
  assert.ok(FIELD_BY_ID.float.missing);
});

test("numbers and bounds: percent typed as percent, IV rank as 0-100, flags as yes/no", () => {
  assert.equal(parseBound("5", "pct"), 0.05);
  assert.equal(parseBound(" -20% ", "pct"), -0.2);
  assert.equal(parseBound("80", "rank"), 0.8);
  assert.equal(parseBound("", "pct"), null);
  assert.equal(parseBound("abc", "days"), null);
  assert.equal(boundText(0.05, "pct"), "5");
  assert.equal(formatValue(0.123, "pct"), "+12%");
  assert.equal(formatValue(-0.034, "pct"), "−3.4%");
  assert.equal(formatValue(null, "pct"), "–");
  assert.equal(formatValue(2500, "usdM"), "$2.5B");
  assert.equal(formatValue(1, "flag"), "yes");
  assert.equal(ruleWords({ field: "ret20", min: 0.1, max: null }), "Past month at least +10%");
  assert.equal(ruleWords({ field: "dtc", min: 10, max: 30 }), "Days for shorts to buy back 10 to 30");
  assert.equal(ruleWords({ field: "flagUp", min: 1, max: null }), "Big up day");
});

test("a shared link round-trips the screen, columns and sort; junk is dropped, never thrown", () => {
  const s: Screen = { ...EMPTY_SCREEN, kinds: ["stock", "etf"], rules: [{ field: "ret20", min: 0.1, max: 0.5 }], sectors: ["Technology"], q: "ab" };
  const code = encodeShared({ screen: s, cols: ["ret5", "dtc"], sort: { key: "dtc", dir: -1 } });
  assert.match(code, /^[A-Za-z0-9_-]+$/, "URL-safe");
  const back = decodeShared(code);
  assert.deepEqual(back?.screen, s);
  assert.deepEqual(back?.cols, ["ret5", "dtc"]);
  assert.deepEqual(back?.sort, { key: "dtc", dir: -1 });
  assert.equal(decodeShared("not-base64!!"), null);
  assert.equal(decodeShared(null), null);
  const odd = Buffer.from(JSON.stringify({ k: ["stock", "nope"], r: [["ret20", 1, null], ["bogus", 1, 2]] })).toString("base64url");
  assert.deepEqual(decodeShared(odd)?.screen.kinds, ["stock"]);
  assert.deepEqual(decodeShared(odd)?.screen.rules, [{ field: "ret20", min: 1, max: null }]);
});

test("saved screens: parsed defensively, replaced by name, capped; outcomes are raw moves against all scanned stocks", () => {
  assert.deepEqual(parseSaved("{bad"), []);
  const one = { name: "x", code: "e30", savedAt: "2026-12-01T00:00:00Z", day: "2026-12-01", members: [["AAA", 10], ["BBB", 20], ["CCC", null]] as Array<[string, number | null]> };
  const list = upsertSaved(upsertSaved([], one), { ...one, members: [] });
  assert.equal(list.length, 1);
  assert.equal(list[0].members.length, 0);
  assert.equal(parseSaved(JSON.stringify(Array.from({ length: 30 }, (_, i) => ({ ...one, name: `s${i}` })))).length, 20);
  const o = savedOutcome(one.members, new Map([["AAA", 11], ["BBB", 18]]), "2026-12-05", { avg: 0.01, n: 2400 });
  assert.equal(o.priced, 2);
  assert.equal(o.up, 1);
  assert.ok(Math.abs((o.avg ?? 0) - 0) < 1e-12, "+10% and -10% average to 0");
  assert.deepEqual(o.best[0], ["AAA", 0.10000000000000009]);
});

test("CSV holds the shown rows and columns, quoted where needed, blanks for missing", () => {
  const csv = screenCsv([A, row("D,E", { ret20: 0.5 })], ["ret20", "dtc"]);
  const lines = csv.trim().split("\n");
  assert.equal(lines[0], "symbol,name,kind,sector,industry,exchange,country,Past month,Days for shorts to buy back");
  assert.equal(lines[1], "AAA,AAA Inc,stock,Technology,Software,Nasdaq,United States,0.12,12");
  assert.equal(lines[2], '"D,E","D,E Inc",stock,Technology,Software,Nasdaq,United States,0.5,');
});

test("the virtual window draws only the rows in view, with spacers for the rest", () => {
  const w = windowRows(4000, 44 * 1000, 520, 44, 8);
  assert.equal(w.start, 992);
  assert.equal(w.end, 1020);
  assert.equal(w.before, 992 * 44);
  assert.equal(w.after, (4000 - 1020) * 44);
  assert.deepEqual(windowRows(0, 0, 520, 44), { start: 0, end: 0, before: 0, after: 0 });
});

test("RSI from average gain and loss", () => {
  assert.equal(rsiFrom(1, 1), 50);
  assert.equal(rsiFrom(1, 0), 100);
  assert.equal(rsiFrom(0, 0), 50); // a flat window: owner default 50 (rsi-flat.ts, dataaudit3 B5)
  assert.equal(rsiFrom(null, 1), null);
});

const V = (verdict: string, passed: string[] | null = null): PresetVerdict => ({ verdict, said: null, passed, name: null });

test("presets: every register id exists in the register and the ledger; trust words never claim more than the verdict", () => {
  const reg = JSON.parse(readFileSync(`${root}research/register.json`, "utf8")).entries as Array<{ id: string }>;
  const ids = new Set(reg.map((e) => e.id));
  for (const id of PRESET_REGISTER_IDS) {
    assert.ok(ids.has(id), `${id} is registered`);
    assert.ok(LEDGER[id], `${id} has a ledger mapping`);
  }
  for (const p of PRESETS) for (const r of p.screen.rules) assert.ok(FIELD_BY_ID[r.field], `${p.id}: ${r.field}`);
  const sq = PRESETS.find((p) => p.id === "squeeze3")!;
  assert.deepEqual(presetTrust(sq, { [sq.registerId!]: V("passed in part", ["setup score, UP25_10", "100-point stage weights, UP25_10"]) }), { trust: "part", label: "Tested: passed in part, for a 25% rise within 10 trading days" });
  assert.equal(presetTrust(sq, {}).trust, "open");
  const house = PRESETS.find((p) => p.id === "house")!;
  assert.equal(presetTrust(house, { [house.registerId!]: V("did not pass") }).label, "Tested: failed (no edge)");
  const calls = PRESETS.find((p) => p.id === "bigcalls")!;
  assert.equal(presetTrust(calls, { [calls.registerId!]: V("running") }).label, "Being tested now, no result yet");
  const earn = PRESETS.find((p) => p.id === "earnings5")!;
  assert.equal(presetTrust(earn, { [earn.registerId!]: V("passed") }).trust, "size-only", "a size test is never read as a direction test");
  const surge = PRESETS.find((p) => p.id === "surge")!;
  assert.equal(presetTrust(surge, {}, { surge: "no edge" }).trust, "failed");
  assert.equal(presetTrust(PRESETS.find((p) => p.id === "fallen")!, {}).label, "Not tested");
});

test("the lead answer says no first when nothing passed, and size is never read as direction", () => {
  const house = PRESETS.find((p) => p.id === "house")!;
  const earn = PRESETS.find((p) => p.id === "earnings5")!;
  const none = leadAnswer([], 120);
  assert.match(none.headline, /^Nobody knows yet/);
  const failed = leadAnswer([{ preset: house, trust: "failed", label: "Tested: failed (no edge)" }], 40);
  assert.match(failed.headline, /^No\. These filters cannot tell you/);
  assert.match(failed.detail, /rose about as often as for any stock/);
  const size = leadAnswer([{ preset: earn, trust: "size-only", label: "x" }], 10);
  assert.match(size.headline, /how BIG/);
  // Applying a preset makes it active; removing a rule drops it.
  const s = presetScreen(house);
  assert.deepEqual(activePresets(s).map((p) => p.id), ["house"]);
  assert.deepEqual(activePresets({ ...s, rules: [] }), []);
});

test("a row's own answer: no tested call unless a passed test covers it, and then it says what the test measured", () => {
  const v = { "2026-12-07-squeeze-setup-history": V("passed in part", ["setup score, UP25_10", "setup score, DOWN10_5"]), "2026-12-07-catalyst-size-history": V("passed") };
  assert.equal(rowAnswer(null, null, null, v).text, "No tested call");
  const sq = rowAnswer(3, null, null, v);
  assert.equal(sq.text, "Big move more likely, either way");
  assert.match(sq.why, /does not tell up from down/);
  assert.equal(rowAnswer(3, null, null, { "2026-12-07-squeeze-setup-history": V("did not pass") }).text, "No tested call");
  assert.match(rowAnswer(null, 2, 0.06, v).text, /either way/);
  assert.equal(rowAnswer(null, 9, 0.06, v).text, "No tested call");
});

test("every field has a plain label and a hover", () => {
  for (const f of FIELDS) {
    assert.ok(f.label.length > 2 && f.hover.length > 5, f.id);
    // Jargon only in brackets after a plain name ("Up/down balance (RSI)").
    assert.doesNotMatch(f.label.replace(/\([^)]*\)/g, ""), /\b(RSI|ATR|DTC|IV|YTD)\b/, `${f.id}: jargon in the column name`);
  }
});

// dataaudit M10 (2026-12-12): a ready-made screen resting on a field no row has is not offered as usable.
import { PRESETS as PRESETS_M10, presetEmptyFields } from "./screen-all.ts";
test("a ready-made screen names the fields no stock has yet", () => {
  const p = PRESETS_M10.find((x) => x.screen.rules.length > 0)!;
  assert.ok(presetEmptyFields(p, {}).length > 0, "nothing stored: every field is missing");
  const full = Object.fromEntries(p.screen.rules.map((r) => [r.field, 5]));
  assert.deepEqual(presetEmptyFields(p, full), []);
  const first = p.screen.rules[0].field;
  assert.equal(presetEmptyFields(p, { ...full, [first]: 0 }).length, 1);
});
