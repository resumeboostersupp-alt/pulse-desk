import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFlowsRead, flowNumber, flowsApply, isoDate, parseFlows } from "./etf-flows.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from https://bitbo.io/treasuries/etf-flows/ (2026-12-02): the flows table, classes and spans removed. US$ millions.
const HTML = '<html><body><h2>Bitcoin ETF Flow (US$m)</h2><table><tbody><tr><th>Date</th><th>IBIT</th><th>FBTC</th><th>GBTC</th><th>BTC</th><th>BITB</th><th>ARKB</th><th>HODL</th><th>MSBT</th><th>BRRR</th><th>EZBC</th><th>BTCO</th><th>BTCW</th><th>BITA</th><th>DEFI</th><th>Totals</th></tr><tr><td>Nov 30, 2026</td><td>-422.4</td><td>0.0</td><td>-24.3</td><td>-0.0</td><td>-18.3</td><td>-13.8</td><td>-0.0</td><td>5.1</td><td>0.0</td><td>-0.1</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>-473.8</td></tr><tr><td>Nov 27, 2026</td><td>-327.6</td><td>-27.3</td><td>-14.5</td><td>-59.8</td><td>-12.4</td><td>-5.8</td><td>-9.7</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>-457.0</td></tr><tr><td>Nov 25, 2026</td><td>-329.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>-18.1</td><td>-30.7</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>-377.9</td></tr><tr><td>Nov 24, 2026</td><td>-674.3</td><td>-44.2</td><td>-0.3</td><td>4.0</td><td>-22.7</td><td>0.0</td><td>-0.0</td><td>3.1</td><td>0.0</td><td>6.9</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>-727.6</td></tr><tr><td>Nov 23, 2026</td><td>0.0</td><td>13.0</td><td>-34.8</td><td>-73.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>-94.9</td></tr><tr><td>Nov 20, 2026</td><td>-1,221.3</td><td>-118.3</td><td>-13.7</td><td>0.0</td><td>-7.1</td><td>-30.1</td><td>-1.7</td><td>2.4</td><td>-0.0</td><td>-0.0</td><td>0.0</td><td>0.0</td><td>1.8</td><td>0.0</td><td>-1,388.1</td></tr><tr><td>Nov 19, 2026</td><td>0.0</td><td>0.0</td><td>-19.7</td><td>-10.1</td><td>-0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>-0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>-29.7</td></tr><tr><td>Nov 18, 2026</td><td>142.2</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>142.2</td></tr><tr><td>Nov 17, 2026</td><td>-0.0</td><td>0.0</td><td>0.0</td><td>-0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>-0.0</td><td>0.0</td><td>-0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>-0.0</td></tr><tr><th >Total</th><td>-2,832.6</td><td>-176.8</td><td>-107.2</td><td>-138.9</td><td>-78.7</td><td>-80.5</td><td>-11.5</td><td >10.7</td><td >0.0</td><td >6.8</td><td>-0.0</td><td>0.0</td><td >1.8</td><td>0.0</td><td>-3,406.7</td></tr><tr><th >Average</th><td>-283.3</td><td>-17.7</td><td>-10.7</td><td>-13.9</td><td>-7.9</td><td>-8.0</td><td>-1.1</td><td >1.1</td><td >0.0</td><td >0.7</td><td>-0.0</td><td>0.0</td><td >0.2</td><td>0.0</td><td>-340.7</td></tr><tr><th >Maximum</th><td >142.2</td><td >13.0</td><td >0.0</td><td >4.0</td><td>0.0</td><td >0.0</td><td >0.0</td><td >5.1</td><td >0.0</td><td >6.9</td><td>0.0</td><td>0.0</td><td >1.8</td><td>0.0</td><td >173.0</td></tr><tr><th >Minimum</th><td>-1,221.3</td><td>-118.3</td><td>-34.8</td><td>-73.0</td><td>-22.7</td><td>-30.7</td><td>-9.7</td><td>0.0</td><td>-0.0</td><td>-0.1</td><td>-0.0</td><td>0.0</td><td>0.0</td><td>0.0</td><td>-1,510.7</td></tr></tbody></table></body></html>';

const NOW = Date.parse("2026-12-02T15:00:00Z");
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "Bitcoin above ___ on December 5?: 60,000", category: "Crypto", closesAt: "2026-12-05T17:00:00Z",
  rules: 'This market will resolve to "Yes" if the Binance 1 minute candle for BTC/USDT closing at 12:00 in the ET timezone (noon) on the date specified in the title has a final "Close" price higher than the price specified in the title.',
  outcomes: [{ label: "Yes", price: 0.45 }], ...over,
});

test("the table parses newest first, summary rows left out, every row adding up", () => {
  const days = parseFlows(HTML);
  assert.equal(days.length, 9);
  assert.equal(days[0].date, "2026-11-30");
  assert.equal(days[0].total, -473.8);
  assert.equal(days[0].byFund.IBIT, -422.4);
  assert.equal(days[5].date, "2026-11-20");
  assert.equal(days[5].total, -1388.1);
  assert.equal(days[8].date, "2026-11-17");
  assert.ok(days.every((d) => Math.abs(Object.values(d.byFund).reduce((a, b) => a + b, 0) - d.total) <= 0.5));
  // The page's own Total row for these days is -3,406.7.
  assert.ok(Math.abs(days.reduce((a, d) => a + d.total, 0) - -3406.7) < 0.15);
  assert.deepEqual(parseFlows("<html>Just a moment...</html>"), []);
  assert.deepEqual(parseFlows(undefined as unknown as string), []);
  // A row whose funds do not add up to its total is dropped.
  assert.equal(parseFlows(HTML.replace("<td>-473.8</td>", "<td>-973.8</td>")).length, 8);
});

test("numbers and dates", () => {
  assert.equal(flowNumber("-1,221.3"), -1221.3);
  assert.equal(flowNumber("−0.0"), 0);
  assert.equal(flowNumber("n/a"), null);
  assert.equal(isoDate("Nov 30, 2026"), "2026-11-30");
  assert.equal(isoDate("Feb 30, 2026"), null);
  assert.equal(isoDate("Total"), null);
});

test("which questions: Bitcoin price, or Bitcoin fund flows; never Ethereum or other things", () => {
  assert.equal(flowsApply(q()), "price");
  assert.equal(flowsApply(q({ title: "Bitcoin Up or Down - December 2, 3PM ET" })), null, "a minutes-long question");
  assert.equal(flowsApply(q({ title: "Bitcoin ETF net flows positive this week?" })), "flows");
  assert.equal(flowsApply(q({ title: "Ethereum above ___ on December 5?: 1,700" })), null);
  assert.equal(flowsApply(q({ title: "Ethereum ETF flows positive this week?" })), null);
  assert.equal(flowsApply(q({ title: "Solana ETF approved by December 31?" })), null);
  assert.equal(flowsApply(q({ title: "Will MicroStrategy buy more Bitcoin in December?" })), null);
  assert.equal(flowsApply(q({ title: "Bitcoin dominance above 60% on December 31?" })), null);
});

test("the read: five days, the total, plain words, no chance", () => {
  const r = buildFlowsRead(parseFlows(HTML), "price", NOW)!;
  assert.equal(r.id, "bitbo-btc-etf-flows");
  assert.equal(r.chance, undefined);
  assert.equal(r.chanceFor, undefined);
  assert.match(r.value, /^Nov 30 −\$473\.8 million; Nov 27 −\$457\.0 million; Nov 25 −\$377\.9 million; Nov 24 −\$727\.6 million; Nov 23 −\$94\.9 million \(five days −\$2\.13 billion; 9 days listed −\$3\.41 billion\)$/);
  assert.match(r.detail, /0 of the last five days were inflows/);
  assert.match(r.detail, /IBIT at −\$422\.4 million/);
  assert.match(r.detail, /not a forecast/);
  assert.equal(r.url, "https://bitbo.io/treasuries/etf-flows/");
  // Stale table: nothing.
  assert.equal(buildFlowsRead(parseFlows(HTML), "price", NOW + 8 * 86400000), null);
  assert.equal(buildFlowsRead([], "price", NOW), null);
});

// dataaudit M6 (2026-12-12): a newest day with funds still at 0 is not a total.
import { unreportedFunds, wholeDays } from "./flow-days.ts";
test("a part-reported newest day is held back from the totals", () => {
  const day = (date: string, ibit: number, fbtc: number, gbtc: number) => ({ date, total: ibit + fbtc + gbtc, byFund: { IBIT: ibit, FBTC: fbtc, GBTC: gbtc } });
  const days = [day("2026-12-08", 139.4, 0, 0), day("2026-12-07", 200, 50, 0), day("2026-12-04", -30, 20, 0), day("2026-12-03", 10, -5, -12), day("2026-12-02", 80, 40, 0)];
  assert.deepEqual(unreportedFunds(days), ["FBTC"], "GBTC is often 0: not a sign");
  assert.deepEqual(wholeDays(days).map((d) => d.date)[0], "2026-12-07");
  const whole = [day("2026-12-08", 139.4, 12, 0), ...days.slice(1)];
  assert.deepEqual(unreportedFunds(whole), []);
  assert.equal(wholeDays(whole).length, 5);
  assert.deepEqual(unreportedFunds(days.slice(0, 3)), [], "too few days to judge");
});
