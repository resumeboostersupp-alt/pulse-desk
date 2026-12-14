// signals1: the Signal card's arithmetic, its words and its records. No network, no database.
//
//   node --experimental-strip-types --test src/lib/signals/asset-signal.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  COMPOSITE_ID, INDICATOR_TEST_ID, RULE, assetSignalRows, recordPasses, returnOver, storedFactsOf, cardReading, chipsOf, factsOf, indicatorRead, indicatorRule, recordLine, signalRank, untested,
  type DayBar,
} from "./asset-signal.ts";
import { BOARD_MARKET_RULES, boardRuleRecord, chipRecord } from "./records.ts";

/** Daily bars from a return pattern, one a calendar day from `start`. */
const mk = (n: number, f: (i: number) => number, start = "2025-01-01", volume: (i: number) => number | null = () => 1000): DayBar[] => {
  const out: DayBar[] = [];
  let c = 100;
  const t0 = Date.parse(`${start}T00:00:00Z`);
  for (let i = 0; i < n; i++) {
    c *= 1 + f(i);
    out.push({ day: new Date(t0 + i * 86_400_000).toISOString().slice(0, 10), close: c, volume: volume(i) });
  }
  return out;
};
const spy = mk(420, (i) => (i % 2 ? -0.005 : 0.0055));
const rising = mk(420, (i) => (i % 2 ? -0.009 : 0.012) + (i > 410 ? 0.004 : 0));
const falling = mk(420, (i) => (i % 2 ? 0.009 : -0.012) - (i > 410 ? 0.004 : 0));

test("a steady uptrend that beats SPY reads Buy signal; its mirror reads Sell signal", () => {
  const up = factsOf(rising, "equity", spy)!;
  assert.equal(up.trend, "up");
  assert.equal(indicatorRule(up, rising.length)?.reading, "buy");
  const dn = factsOf(falling, "equity", spy)!;
  assert.equal(dn.trend, "down");
  assert.equal(indicatorRule(dn, falling.length)?.reading, "sell");
});

test("the rule is not read under 210 closes or without SPY, and the card then says No signal and why", () => {
  const short = rising.slice(-150);
  const f = factsOf(short, "equity", spy)!;
  assert.equal(indicatorRule(f, short.length), null);
  const noBench = factsOf(rising, "equity", [])!;
  assert.equal(indicatorRule(noBench, rising.length), null);
  const card = cardReading(null, []);
  assert.equal(card.reading, "none");
  assert.match(card.sentence, /Too few daily closes/);
  assert.equal(card.record.tested, false);
});

test("a golden cross is found with its date and named on the trend chip", () => {
  // Falls for 250 days, then rises hard: the 50-day crosses above the 200-day near the end.
  const bars = mk(420, (i) => (i < 330 ? (i % 2 ? 0.008 : -0.01) : i % 2 ? -0.006 : 0.016));
  const f = factsOf(bars, "equity", spy)!;
  assert.equal(f.cross?.kind, "golden");
  assert.ok(f.cross && bars.some((b) => b.day === f.cross!.day));
  const chips = chipsOf(f);
  const trend = chips.find((c) => c.id === "trend")!;
  assert.match(trend.line, /golden cross/);
  assert.equal(trend.date, f.cross!.day);
});

test("RSI lights: over 70 and under 30 are amber with their words", () => {
  const hot = factsOf(mk(300, () => 0.01), "equity", spy)!;
  const chipHot = chipsOf(hot).find((c) => c.id === "rsi")!;
  assert.equal(chipHot.light, "amber");
  assert.match(chipHot.line, /Overbought \(over 70\)/);
  const cold = factsOf(mk(300, () => -0.01), "equity", spy)!;
  const chipCold = chipsOf(cold).find((c) => c.id === "rsi")!;
  assert.equal(chipCold.light, "amber");
  assert.match(chipCold.line, /Oversold \(under 30\)/);
});

test("volume: read for stocks against the 20 before; never read for coins, futures or currencies", () => {
  const heavy = mk(300, (i) => (i % 2 ? -0.004 : 0.006), "2025-01-01", (i) => (i === 299 ? 5000 : 1000));
  const f = factsOf(heavy, "equity", spy)!;
  assert.ok(f.volRatio != null && Math.abs(f.volRatio - 5) < 1e-9);
  assert.match(chipsOf(f).find((c) => c.id === "volume")!.value, /5\.0x usual/);
  for (const kind of ["crypto", "futures", "fx"] as const) {
    const g = factsOf(heavy, kind, spy)!;
    assert.equal(g.volRatio, null, kind);
    assert.equal(chipsOf(g).find((c) => c.id === "volume")!.light, "grey", kind);
  }
});

test("52-week range and strength use calendar days, so coins and stocks read alike", () => {
  const r = indicatorRead(rising, "crypto", spy)!;
  assert.equal(r.asOf, rising.at(-1)!.day);
  assert.ok(r.facts.fromHigh != null && r.facts.fromHigh <= 0);
  assert.ok(r.facts.fromLow != null && r.facts.fromLow >= 0);
  assert.ok(r.facts.rel3m != null);
  assert.equal(r.chips.map((c) => c.id).join(","), "trend,rsi,macd,volume,range52,strength");
});

test("stage 2: a board rule reads Buy only with a passing judged record; 'no edge' reads Watch with 'tested: no edge' beside it", () => {
  const htf = boardRuleRecord("breakout-htf-stocks")!;
  assert.equal(htf.record.verdict, "no edge");
  const noEdge = [{ id: "breakout-htf-stocks", ...htf }];
  // Alone (indicator rule reads Watch or nothing): Watch, never Buy.
  for (const rule of [null, { reading: "watch" as const, why: "w", score: 1 }, { reading: "none" as const, why: "n", score: 0 }]) {
    const c = cardReading(rule, noEdge);
    assert.equal(c.reading, "watch");
    assert.match(c.sentence, /tested: no edge/);
    assert.match(recordLine(c.record), /^Tested: no edge/);
  }
  // The indicator rule may still read Buy or Sell, marked not tested yet; the board rule is listed under it as Watch.
  const buy = cardReading({ reading: "buy", why: "x.", score: 0.1 }, noEdge);
  assert.equal(buy.reading, "buy");
  assert.equal(buy.record.registerId, COMPOSITE_ID);
  assert.equal(buy.record.tested, false);
  assert.match(buy.sentence, /not tested yet/);
  assert.deepEqual(buy.also.map((a) => a.reading), ["watch"]);
  assert.equal(cardReading({ reading: "sell", why: "y.", score: 0.1 }, noEdge).reading, "sell");
  // Untested and "edge before costs only" board rules are not passes either.
  for (const id of BOARD_MARKET_RULES) {
    const r = boardRuleRecord(id)!;
    if (recordPasses(r.record)) continue;
    assert.notEqual(cardReading(null, [{ id, ...r }]).reading, "buy", id);
  }
  // A board rule with a passing judged record reads Buy; an indicator Sell turns it into Watch.
  const pass = [{ id: "x", name: "A passing rule", record: { ...htf.record, verdict: "real edge after costs" } }];
  assert.equal(cardReading(null, pass).reading, "buy");
  const clash = cardReading({ reading: "sell", why: "y", score: 0.1 }, pass);
  assert.equal(clash.reading, "watch");
  assert.match(clash.sentence, /Rules disagree/);
  assert.equal(recordPasses(untested(COMPOSITE_ID, "20 trading days")), false);
});

test("stage 2: across every board rule and indicator reading, Buy or Sell comes only from a passing record or the untested indicator rule", () => {
  const rules = [null, ...(["buy", "watch", "none", "sell"] as const).map((r) => ({ reading: r, why: "w.", score: 0.1 }))];
  for (const id of BOARD_MARKET_RULES) {
    const r = { id, ...boardRuleRecord(id)! };
    for (const rule of rules) {
      const c = cardReading(rule, [r]);
      if (c.reading === "buy" || c.reading === "sell") assert.ok(recordPasses(c.record) || (c.record.registerId === COMPOSITE_ID && !c.record.tested && /not tested yet/.test(c.sentence)), `${id} ${rule?.reading}`);
    }
  }
});

test("records: never 'Tested' for an untested rule; board rules read the edge ledger; chips read the direction test", () => {
  const u = untested(COMPOSITE_ID, "20 sessions");
  assert.doesNotMatch(recordLine(u), /Tested/);
  assert.match(recordLine(u), /Not tested yet/);
  assert.ok(BOARD_MARKET_RULES.length >= 5);
  for (const id of BOARD_MARKET_RULES) {
    const r = boardRuleRecord(id);
    assert.ok(r, id);
    if (r!.record.tested) {
      assert.ok(r!.record.judged && /^\d{4}-\d{2}-\d{2}$/.test(r!.record.judged), id);
      assert.notEqual(r!.record.verdict, "not yet testable", id);
    } else assert.match(recordLine(r!.record), /Not tested yet/, id);
  }
  const t = chipRecord("trend")!;
  assert.equal(t.registerId, INDICATOR_TEST_ID);
  assert.equal(t.tested, true);
  assert.ok(t.hit != null && t.baseHit != null);
  assert.match(recordLine(t), /^Tested: no edge · hit \d+% vs \d+% base rate/);
  assert.equal(chipRecord("volume"), null);
  assert.equal(chipRecord("strength"), null);
});

test("signal rank: buy first (strongest first), then watch, no signal, sell last", () => {
  const xs = [signalRank("sell", 0.2)!, signalRank("none")!, signalRank("watch", 2)!, signalRank("buy", 0.05)!, signalRank("buy", 0.3)!];
  const sorted = [...xs].sort((a, b) => b - a);
  assert.deepEqual(sorted, [xs[4], xs[3], xs[2], xs[1], xs[0]]);
  assert.equal(signalRank(null), null);
});

test("the indicator rule is registered before any outcome, with its thresholds, and has a test-ledger mapping", () => {
  const reg = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, unknown>> };
  const e = reg.entries.find((x) => x.id === COMPOSITE_ID);
  assert.ok(e, "registered");
  const text = JSON.stringify(e);
  for (const words of ["210", "40", "70", "MACD", "SPY", "20 sessions", "2027-06-30"]) assert.ok(text.includes(words), words);
  assert.equal(RULE.minBars, 210);
  const ledger = readFileSync(new URL("../test-ledger.ts", import.meta.url), "utf8");
  assert.ok(ledger.includes(`"${COMPOSITE_ID}"`), "test-ledger mapping");
});

test("stage 2: a coin's strength against SPY is measured over the coin's own 91 days, not to SPY's last bar", () => {
  // SPY: flat, then +10% on its last few stored days, after the coin's last bar.
  const spyBars = mk(420, (i) => (i === 415 ? 0.1 : 0));
  const spyStored = storedFactsOf({ days: spyBars.map((b) => b.day), close: spyBars.map((b) => b.close) }, "equity", true)!;
  assert.ok(spyStored.tail && spyStored.tail.length === 130);
  // The coin's window ends before SPY's jump: SPY's return over the coin's own dates is 0, not +10%.
  const coin = mk(410, (i) => (i % 2 ? -0.009 : 0.012) + (i > 400 ? 0.004 : 0));
  const coinStored = storedFactsOf({ days: coin.map((b) => b.day), close: coin.map((b) => b.close) }, "crypto")!;
  const rows = assetSignalRows(coin.at(-1)!.day, [
    { id: "SPY", name: "S&P 500", kind: "equity", barDay: spyBars.at(-1)!.day, close: spyBars.at(-1)!.close, s1: spyStored },
    { id: "ABC-USD", name: "Coin", kind: "crypto", barDay: coin.at(-1)!.day, close: coin.at(-1)!.close, s1: coinStored },
  ]);
  assert.equal(rows.length, 1);
  assert.equal(returnOver(spyStored.tail!, coin.at(-1)!.day, RULE.strengthDays), 0);
  // The buy reading's score is the strength against SPY: the coin's own 91-day return less 0 (not less SPY's later +10%).
  assert.equal(rows[0].r, "buy");
  assert.equal(rows[0].score, Math.round(coinStored.facts.ret3m! * 1e4) / 1e4);
  assert.equal(rows[0].r, indicatorRule({ ...coinStored.facts, benchRet3m: 0, rel3m: coinStored.facts.ret3m }, coinStored.bars)!.reading);
  // With no SPY closes stored, the rule is not read rather than compared with nothing.
  assert.equal(assetSignalRows(coin.at(-1)!.day, [{ id: "ABC-USD", name: "Coin", kind: "crypto", barDay: coin.at(-1)!.day, close: 1, s1: coinStored }]).length, 0);
});
