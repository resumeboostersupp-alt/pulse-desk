// sig22 part c: a market whose test has finished can never say "not tested yet", on any surface that prints the rule's
// record; stocks and funds keep their own line until their own entry is judged.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COMPOSITE_ID, assetSignalRows, cardReading, coinSignalOf, honestyLine, indexSignalOf, indicatorRead, indicatorRule, recordLine, recordPasses, ruleRecordFor, storedFactsOf, untested, verdictOf, type DayBar, type MarketKind } from "../signals/asset-signal.ts";
import { mergeCoins, readSignalsToday } from "../signals/today.server.ts";
import { ratingWords } from "../rating-words.ts";
import { shownFigures } from "./shown-figures.ts";
import { sig22Pages } from "./results.ts";
import { buyRecordWords } from "../tab-buy-line.ts";
import { aYear, commoditiesColumnTitle, pastWords, testedMarketOf, withPastWords } from "./shown.ts";

const OLD = /not tested yet|untested|judged by|2027-06-30/i;
const source = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const KIND = { coins: "crypto", commodities: "futures", currencies: "fx" } as const;
const markets = Object.keys(KIND) as Array<keyof typeof KIND>;
const inTest = markets.flatMap((m) => shownFigures[m].names.map((id) => [KIND[m], id] as [MarketKind, string]));
const outside: Array<[MarketKind, string]> = [["crypto", "PEPE-USD"], ["futures", "KC=F"], ["futures", "ES=F"], ["fx", "USDMXN"], ["futures", "^N225"]];

/** Closes on every day to 2026-12-15 that rise (or fall) with small waves, so the rule reads both ways. */
const closes = (drift: number): DayBar[] => Array.from({ length: 420 }, (_, i) => ({ day: new Date(Date.UTC(2026, 11, 15) - (419 - i) * 86_400_000).toISOString().slice(0, 10), close: 100 * Math.exp(drift * i + 0.03 * Math.sin(i / 3)), volume: 1000 }));
const spy = closes(0.0002);

test("the page figures and verdicts are the results file's", () => {
  for (const m of markets) {
    const cell = sig22Pages[m].cells.find((c) => c.rule === "shown")!, f = shownFigures[m];
    assert.deepEqual([f.verdict, f.from, f.to, f.grows, f.registerId], [cell.verdict, cell.from, cell.to, cell.grows, sig22Pages[m].registerId], m);
    assert.equal(f.names.length, cell.names, m);
    const line = pastWords(KIND[m], f.names[0])!.line;
    for (const x of Object.values(cell.grows)) assert.ok(line.includes(aYear(x)), `${m}: ${x} in ${line}`);
    assert.ok(line.includes(`${cell.names} `) && line.includes(cell.from.slice(0, 4)) && line.includes(cell.to.slice(0, 4)) && line.includes("after costs"), line);
    assert.match(line, /will start separately/);
  }
  assert.match(pastWords("crypto", "BTC-USD")!.line, /Coins that died are missing/);
  assert.match(pastWords("fx", "EURUSD=X")!.line, /Overnight interest is left out/);
});

test("a market with a finished result never says it is not tested yet: verdict line, sentence, record, badge", () => {
  let words = 0;
  for (const [kind, id] of [...inTest, ...outside]) {
    const record = ruleRecordFor(kind, id), past = pastWords(kind, id)!;
    assert.equal(recordPasses(record), false, `${id}: never a pass`);
    const texts = [honestyLine(record), recordLine(record), past.tag, past.short, past.sentence, past.line];
    for (const drift of [0.0015, -0.0015]) {
      const r = indicatorRead(closes(drift), kind, spy)!;
      const rule = indicatorRule(r.facts, r.bars)!;
      const card = cardReading(rule, [], record);
      const v = verdictOf(card, rule, r.facts);
      // The reading, its word and its code are the ones the stocks' record gave.
      const old = cardReading(rule, [], untested(COMPOSITE_ID, "20 trading days"));
      assert.deepEqual([card.reading, card.word, v.code, v.reason, v.strength], [old.reading, old.word, verdictOf(old, rule, r.facts).code, verdictOf(old, rule, r.facts).reason, verdictOf(old, rule, r.facts).strength], id);
      texts.push(card.sentence, v.honesty);
    }
    for (const t of texts) { assert.doesNotMatch(t, OLD, `${id}: ${t}`); words += 1; }
    assert.equal(record.tested, inTest.some((x) => x[1] === id), id);
  }
  assert.ok(words > 500);
  for (const b of ["crypto", "futures", "fx"] as const) {
    const w = ratingWords(b, "buy");
    assert.equal(w.word, "LEANS UP");
    assert.match(w.why, /history test did not pass/);
    assert.doesNotMatch(buyRecordWords(b), /not tested yet|no test|no record/i, "a tab's first line");
  }
  assert.doesNotMatch(commoditiesColumnTitle(), OLD);
});

test("the rows the lists and Today read carry each market's own words", () => {
  const chart = (kind: MarketKind) => { const b = closes(0.0015); return storedFactsOf({ days: b.map((x) => x.day), close: b.map((x) => x.close), volume: b.map(() => 1000) }, kind); };
  const tail = spy.slice(-130);
  const day = "2026-12-15";
  const rows = assetSignalRows(day, [
    { id: "SPY", name: "SPY", kind: "equity", barDay: day, close: 1, s1: { ...chart("equity")!, tail } },
    { id: "GC=F", name: "Gold", kind: "futures", barDay: day, close: 1, s1: chart("futures") },
    { id: "BTC-USD", name: "Bitcoin", kind: "crypto", barDay: day, close: 1, s1: chart("crypto") },
  ]);
  const coin = coinSignalOf({ id: "PEPE-USD", name: "Pepe", bars: closes(-0.0015), source: "x" }, spy, day);
  const pair = coinSignalOf({ id: "EURUSD", name: "Euro", bars: closes(-0.0015), source: "x" }, spy, day, { kind: "fx" });
  const index = indexSignalOf({ id: "^N225", name: "Nikkei", bars: closes(0.0015) }, spy, day);
  assert.ok("row" in coin && "row" in pair && "row" in index);
  const all = [...rows, coin.row, pair.row, index.row];
  assert.equal(all.length, 5);
  for (const r of all) assert.doesNotMatch(`${r.why} ${r.note}`, OLD, r.s);
  assert.match(rows[0].note!, /8 commodities/);
  assert.match(rows[1].note!, /28 coins/);
  assert.match(pair.row.note!, /23 currency pairs/);
  assert.match(coin.row.note!, /not in our test/);
  assert.doesNotMatch(index.row.note!, /commodities/, "a stock index does not take the commodities' result");
});

test("a row stored before this change is read with the new words", async () => {
  const old = (s: string) => ({ s, n: s, r: "buy", score: 1, why: "Uptrend. This rule is not tested yet.", rule: "x", tested: false, note: "Rule not tested yet · judged by 2027-06-30", close: 1, day: "2026-12-28", v: 1 });
  assert.doesNotMatch(JSON.stringify(withPastWords(old("SI=F"))), OLD);
  const store = (ids: string[]) => ({ day: "2026-12-28", at: "", rows: ids.map(old), notRead: {} });
  const kv: Record<string, unknown> = { "signals1-assets": store(["GC=F", "BTC-USD"]), "signals1-coins": store(["PEPE-USD"]), "signals1-world": store(["^N225"]) };
  const sql = (async (q: TemplateStringsArray, ...v: unknown[]) => (Array.isArray(v[0]) ? (v[0] as string[]).filter((k) => kv[k]).map((key) => ({ key, value: kv[key] })) : [{ value: { day: "2026-12-28", assets: null, top: [], all: {} } }])) as never;
  const view = await readSignalsToday(sql);
  assert.equal(view!.assets!.rows.length, 4);
  assert.doesNotMatch(JSON.stringify(view!.assets), OLD);
  assert.equal(mergeCoins(null, null), null);
});

test("stocks and funds keep their own line, and a contract's smaller copy takes the full-size one's", () => {
  assert.equal(pastWords("equity", "AAPL"), null);
  assert.equal(testedMarketOf("equity", "GLD"), null);
  assert.equal(honestyLine(ruleRecordFor("equity", "AAPL")), "Rule not tested yet · judged by 2027-06-30");
  assert.equal(pastWords("futures", "MGC=F")!.inTest, true);
  assert.equal(pastWords("futures", "ES=F")!.inTest, false);
});

test("the page, the lists, Today, the chart and the commodities table draw from these words", () => {
  const card = source("components/signal-card.tsx");
  assert.match(card, /kind === "equity" \? answer\?\.ruleRecord : ruleRecordFor\(kind, id\)/);
  assert.equal((card.match(/past=\{pastWords\(kind, id\)\}/g) ?? []).length, 2);
  assert.match(source("components/uiux9/untested-tag.tsx"), /past \? past\.tag : UNTESTED_TAG/);
  assert.equal((source("components/signals-today.tsx").match(/pastWords\(kindOfStored\(/g) ?? []).length, 2);
  assert.match(source("components/commodities-round2.tsx"), /title=\{commoditiesColumnTitle\(\)\}/);
  assert.match(source("components/price-chart.tsx"), /pastWords\(kind, market\?\.id \?\? symbol\)/);
  assert.match(source("lib/signals/asset-signal.server.ts"), /ruleRecord: ruleRecordFor\(input\.kind, input\.id\)/);
});
