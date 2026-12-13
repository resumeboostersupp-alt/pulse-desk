// The live drivers panel's pure parts: the twelve cards for a stock and a coin, the independence count, the outlook
// words while the history test shows no edge, the strip, filters and sorting, and the register tags checked against
// the ledger's own verdicts. No network.
//
//   node --experimental-strip-types --test src/lib/drivers-live.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NO_EDGE_WORDS, UNTESTED, type DriversHistory } from "./drivers.ts";
import { driversHistory } from "./drivers-results.ts";
import { NO_FILTERS, READINGS_FORWARD_ID, TESTED, agreement, historyTag, settleTag, engineCards, outlook, passesFilters, revalueList, sortDrivers, stripOf, type DriverInput, type MacroInput } from "./drivers-live.ts";
import { verdictFor, type RegisterEntry } from "./test-ledger.ts";

const S = (v: number, src = "daily chart (Yahoo)") => ({ v, src, at: "2026-12-04" });
const B = (v: boolean) => ({ v, src: "daily chart (Yahoo)", at: "2026-12-04" });

const stock = (over: Partial<DriverInput> = {}): DriverInput => ({
  symbol: "AAA",
  name: "AAA Corp",
  kind: "equity",
  lists: ["explosive"],
  sector: "Health Care",
  price: S(5),
  chg: S(0.04),
  ret20: S(0.25),
  fromHigh: S(-0.02),
  rvol: S(3),
  above20: B(true),
  rvol2in5: B(true),
  up5: B(true),
  gap: null,
  dollarVol: S(5e6),
  highTightFlag: null,
  squeeze: { score: 3.2, band: "high", watch: true, dtc: 6, siChange: 0.3, siPctOut: 0.2, siDate: "2026-11-28", regSho: false, stagesOn: 3, stagesRead: 5 },
  options: { share: 0.8, pct: 0.9, label: "calls-heavy", topFifth: true, day: "2026-12-04" },
  media: null,
  health: null,
  analyst: { estimates: "up", estFrom: 1, estTo: 1.2, insider: "bought", buys: 2, sells: 0, day: "2026-12-04" },
  supply: { sharesGrowth: 0.01, offerings365: 0, dilution: "none seen", reverseSplit: null, concern: 0, listingNotice: null, at: "2026-12-01" },
  halts: null,
  sectorRel5: S(0.02, "Yahoo spark"),
  catalysts: [
    { kind: "earnings", scope: "company", title: "Earnings", date: "2026-12-10", time: "after the close", confidence: "estimated", source: "Nasdaq", url: null },
    { kind: "fomc", scope: "macro", title: "FOMC", date: "2026-12-16", time: null, confidence: "scheduled", source: "Federal Reserve", url: null },
    { kind: "earnings", scope: "company", title: "Earnings", date: "2027-03-10", time: null, confidence: "estimated", source: "Nasdaq", url: null },
  ],
  today: "2026-12-07",
  ...over,
});

const macro: MacroInput = [
  { id: "VIXCLS", name: "VIX", value: 32, date: "2026-12-04", states: [{ id: "vix-high", label: "VIX above 30", on: true }] },
  { id: "DGS10", name: "10-year yield", value: 4.6, date: "2026-12-04", states: [{ id: "yield-surge", label: "10-year yield up fast", on: true }] },
];

test("a stock gets twelve applicable cards with sources, dates and tags", () => {
  const cards = engineCards(stock(), macro);
  assert.equal(cards.length, 12);
  assert.ok(cards.every((c) => c.applies && c.note == null));
  for (const c of cards) for (const r of c.readings) {
    assert.ok(r.src, `${c.id}/${r.key} has a source`);
    assert.ok(["Tested: passed", "Tested: passed in part", "Tested: no edge", "Tested: points the other way", "Being tested", "Context"].includes(r.tag.word), `${r.key}: ${r.tag.word}`);
    // On a stock no reading is left bare "Untested": a leaning one is tested or being tested, a flat one is context.
    // Market-wide readings (macro, regime) lean but are never counted, so they stay context.
    if (r.lean !== 0 && c.id !== "macro" && c.id !== "regime") assert.notEqual(r.tag.word, "Context", `${r.key} leans but is labelled context`);
    if (r.tag.word === "Being tested") assert.equal(r.tag.registerId, READINGS_FORWARD_ID);
  }
  const opt = cards.find((c) => c.id === "options")!;
  assert.equal(opt.readings[0].tag, TESTED.callsTopFifth);
  assert.equal(opt.bull, 1);
  assert.equal(cards.find((c) => c.id === "regime")!.bear, 1);
  assert.equal(cards.find((c) => c.id === "macro")!.bear, 1);
  // Missing feeds are named, never filled.
  assert.ok(cards.find((c) => c.id === "microstructure")!.missing.length > 0);
});

test("a coin: engines that do not apply say n/a, and chart, options and news point to the crypto readings", () => {
  const cards = engineCards(stock({ symbol: "BTC-USD", kind: "coin", sector: null, squeeze: null, options: null, analyst: null, supply: null, ret20: null, above20: null, fromHigh: null, up5: null, chg: null }), macro);
  const na = cards.filter((c) => !c.applies);
  assert.ok(na.length > 0 && na.every((c) => c.note === "n/a" && c.readings.length === 0));
  for (const id of ["technical", "options", "news"]) {
    const c = cards.find((x) => x.id === id)!;
    if (c.applies) assert.equal(c.note, "see crypto readings");
  }
  assert.ok(!cards.find((c) => c.id === "squeeze")!.applies);
});

test("agreeing signals count by cluster: correlated readings count once, clusters with both leans count for neither", () => {
  const cards = engineCards(stock(), null);
  const none = agreement(cards, []);
  const clustered = agreement(cards, [["ret20", "above20", "up5"]]);
  assert.ok(clustered.bull < none.bull, "three chart readings in one cluster count once");
  assert.equal(none.bull - clustered.bull, 2);
  assert.equal(clustered.direction, "bullish");
  const mixed = agreement(engineCards(stock({ ret20: S(-0.2), above20: B(true), up5: null }), null), [["ret20", "above20"]]);
  assert.ok(!mixed.bullClusters.some((c) => c.includes("ret20")) && !mixed.bearClusters.some((c) => c.includes("ret20")));
});

test("the outlook shows base rates and 'No tested edge' while the history test has no passing horizon", () => {
  const lines = outlook(stock(), driversHistory);
  assert.equal(lines.length, 4);
  for (const l of lines) {
    const r = driversHistory.horizons.find((x) => x.h === l.h)!;
    if (r.verdict !== "passed") {
      assert.equal(l.chance, null);
      assert.ok(l.words.startsWith(NO_EDGE_WORDS));
      assert.equal(l.baseRate, r.baseRate);
    } else assert.ok(l.chance != null);
  }
  const notRun = outlook(stock(), { ...driversHistory, status: "not run" } as DriversHistory);
  assert.ok(notRun.every((l) => l.tested === "not run" && l.chance == null));
});

test("re-value list: dated catalysts in the next 30 days only, with their source", () => {
  const r = revalueList(stock());
  assert.deepEqual(r.map((x) => x.date), ["2026-12-10", "2026-12-16"]);
  assert.ok(r.every((x) => x.source));
});

test("strip, filters and sort", () => {
  const a = stock();
  const sa = stripOf(a, engineCards(a, null), driversHistory);
  assert.equal(sa.nextCatalyst?.days, 3);
  assert.equal(sa.squeezeStage, 3);
  assert.equal(sa.dilution90, false);
  assert.ok(passesFilters(sa, NO_FILTERS));
  assert.ok(passesFilters(sa, { squeezeStage2: true, catalyst10: true, independent3: true, noDilution: true }));
  const b = stock({ symbol: "BBB", squeeze: null, supply: { ...a.supply!, dilution: "seen" }, catalysts: [], ret20: S(-0.3), price: S(2) });
  const sb = stripOf(b, engineCards(b, null), driversHistory);
  assert.equal(passesFilters(sb, { ...NO_FILTERS, squeezeStage2: true }), false);
  assert.equal(passesFilters(sb, { ...NO_FILTERS, catalyst10: true }), false);
  assert.equal(passesFilters(sb, { ...NO_FILTERS, noDilution: true }), false);
  const rows = [{ d: b, s: sb }, { d: a, s: sa }];
  assert.deepEqual(sortDrivers(rows, "price").map((r) => r.d.symbol), ["AAA", "BBB"]);
  assert.deepEqual(sortDrivers(rows, "price", false).map((r) => r.d.symbol), ["BBB", "AAA"]);
  assert.deepEqual(sortDrivers(rows, "symbol", false).map((r) => r.d.symbol), ["AAA", "BBB"]);
  // A missing value sorts last either way.
  assert.deepEqual(sortDrivers(rows, "squeeze").map((r) => r.d.symbol), ["AAA", "BBB"]);
  assert.deepEqual(sortDrivers(rows, "squeeze", false).map((r) => r.d.symbol), ["AAA", "BBB"]);
});

test("every 'Tested' tag matches its register entry's verdict in the ledger", async () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const register = (JSON.parse(readFileSync(`${root}research/register.json`, "utf8")) as { entries: RegisterEntry[] }).entries;
  const allowed: Record<string, string[]> = {
    "Tested: passed": ["passed", "passed in part"],
    "Tested: passed in part": ["passed in part"],
    "Tested: no edge": ["did not pass", "passed in part"],
  };
  for (const [k, tag] of Object.entries(TESTED)) {
    assert.ok(tag.registerId && register.some((e) => e.id === tag.registerId), `${k}: ${tag.registerId} is in the register`);
    const v = await verdictFor(tag.registerId!, register);
    assert.ok(allowed[tag.word].includes(v.verdict), `${k}: tag "${tag.word}" but the ledger says "${v.verdict}"`);
  }
});

test("market-wide macro and regime readings never count as a stock's own agreeing signals", () => {
  const reading = (key: string, lean: -1 | 0 | 1) => ({ key, label: key, value: "x", src: "s", at: null, lean, tag: "untested", feature: null }) as never;
  const card = (id: string, readings: unknown[]) => ({ id, name: id, feeds: "", applies: true, readings, missing: [], bull: 0, bear: 0, note: null }) as never;
  const a = agreement([card("macro", [reading("yield-drop", 1)]), card("regime", [reading("calm", 1)]), card("technical", [reading("above20", 1)])], []);
  assert.equal(a.bull, 1);
  assert.equal(a.direction, "bullish");
});

test("the squeeze setup score is out of 6, as the squeeze watch adds six parts (accuracy audit 2026-12-07)", () => {
  const cards = engineCards(stock(), macro);
  const r = cards.flatMap((c) => c.readings).find((x) => x.key === "squeezeScore")!;
  assert.equal(r.value, "3.2 of 6 · on the watch");
});

test("price readings take their own verdict from the per-reading history test, with its numbers", () => {
  for (const k of ["nearHigh", "farFromHigh", "up5", "illiquid", "sectorLead", "sectorLag", "reverseSplit"]) {
    const t = historyTag(k);
    assert.ok(t, k);
    assert.equal(t!.registerId, "2026-12-07-drivers-readings-history");
    assert.ok(t!.word.startsWith("Tested: "), `${k}: ${t!.word}`);
    assert.match(t!.note, /after a 0\.5% round trip/);
    assert.match(t!.note, /survivorship|delisted/);
  }
  assert.equal(historyTag("no-such-rule"), null);
  const base = { label: "From the 52-week high", value: "-2%", src: "x", at: "2026-12-04", feature: null, key: "fromHigh", tag: { word: "Untested" as const, registerId: null, note: UNTESTED } };
  assert.equal(settleTag({ ...base, lean: 1 }, "technical", "equity").tag.note, historyTag("nearHigh")!.note);
  assert.equal(settleTag({ ...base, lean: -1 }, "technical", "equity").tag.note, historyTag("farFromHigh")!.note);
  assert.equal(settleTag({ ...base, lean: 0 }, "technical", "equity").tag.word, "Context");
  // No history and leaning: being tested on stocks; left as it was on coins (no forward record for them).
  const rev = { ...base, key: "yoy", label: "Revenue", lean: 1 as const };
  assert.equal(settleTag(rev, "fundamentals", "equity").tag.word, "Being tested");
  assert.equal(settleTag(rev, "fundamentals", "coin").tag.word, "Untested");
  // Market-wide readings are context, never "being tested".
  assert.equal(settleTag({ ...rev, key: "macro:vix-high" }, "macro", "equity").tag.word, "Context");
  // A label a test already gave is never replaced.
  assert.equal(settleTag({ ...rev, tag: TESTED.momentum }, "technical", "equity").tag, TESTED.momentum);
});

// dataaudit M28 (2026-12-12): two "from the year's high" figures on one page (−5.5% on closes, −6.1% on intraday
// highs) under one label. The driver reading names its basis.
test("the distance from the 52-week high names its basis", () => {
  const tech = (src: string) => engineCards(stock({ fromHigh: S(-0.061, src) }), macro).find((c) => c.id === "technical")!.readings.find((r) => r.key === "fromHigh")!;
  assert.equal(tech("Yahoo daily chart (Explosive board)").label, "From the 52-week high (intraday highs)");
  assert.equal(tech("Under $10 context (closes)").label, "From the 52-week high (closes)");
});
