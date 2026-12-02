import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFngRead, matchFngQuestion, parseFng } from "./crypto-sentiment.ts";
import type { OutsideQuestion } from "./types.ts";

// From https://api.alternative.me/fng/?limit=10 at 2026-12-02 (the newest row's time_until_update dropped).
const JSON_BODY = { name: "Fear and Greed Index", data: [{ value: "12", value_classification: "Extreme Fear", timestamp: "1796169600" }, { value: "12", value_classification: "Extreme Fear", timestamp: "1796083200" }, { value: "19", value_classification: "Extreme Fear", timestamp: "1795996800" }, { value: "11", value_classification: "Extreme Fear", timestamp: "1795910400" }, { value: "10", value_classification: "Extreme Fear", timestamp: "1795824000" }, { value: "12", value_classification: "Extreme Fear", timestamp: "1795737600" }, { value: "11", value_classification: "Extreme Fear", timestamp: "1795651200" }, { value: "13", value_classification: "Extreme Fear", timestamp: "1795564800" }, { value: "11", value_classification: "Extreme Fear", timestamp: "1795478400" }, { value: "11", value_classification: "Extreme Fear", timestamp: "1795392000" }], metadata: { error: null } };
const NOW = Date.parse("2026-12-02T14:00:00Z");

const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "Crypto Fear & Greed Index above 25 on December 8?", category: "Crypto", closesAt: "2026-12-08T17:00:00Z",
  rules: 'This market will resolve to "Yes" if the Crypto Fear & Greed Index value published by alternative.me for December 8, 2026 is above 25.',
  outcomes: [{ label: "Yes", price: 0.2 }], ...over,
});

test("rows parse newest first; odd rows and odd shapes give nothing", () => {
  const days = parseFng(JSON_BODY);
  assert.equal(days.length, 10);
  assert.equal(days[0].value, 12);
  assert.equal(days[0].time, Date.parse("2026-12-02T00:00:00Z"));
  assert.equal(days[2].value, 19);
  assert.deepEqual(parseFng({ data: [{ value: "abc", timestamp: "1", value_classification: "x" }] }), []);
  assert.deepEqual(parseFng("<html>"), []);
  assert.deepEqual(parseFng(null), []);
});

test("only questions that settle on the crypto index itself", () => {
  assert.ok(matchFngQuestion(q()));
  assert.ok(matchFngQuestion(q({ title: "Bitcoin Fear and Greed below 10 by December 31?", rules: "Resolves by the daily value." })));
  // Must not match.
  assert.ok(!matchFngQuestion(q({ title: "Bitcoin above ___ on December 5?", rules: "Binance BTC/USDT close." })), "a price question");
  assert.ok(!matchFngQuestion(q({ title: "CNN Fear & Greed Index above 50 on Friday?", rules: "CNN Business index for stocks." })), "CNN's stock index");
  assert.ok(!matchFngQuestion(q({ title: "Fear & Greed above 50?", rules: "Per CNN's index of US stocks." })), "no crypto");
  assert.ok(!matchFngQuestion(q({ title: "Solana price on December 4?", rules: "Binance SOL/USDT." })), "another coin's price");
});

test("the read: today, a week ago and the month's range; no chance", () => {
  const r = buildFngRead(parseFng(JSON_BODY), NOW)!;
  assert.equal(r.id, "alternative-fng");
  assert.equal(r.chance, undefined);
  assert.equal(r.value, "12 (Extreme Fear), 13 a week ago; 10 to 19 over the last 30 days");
  assert.match(r.detail, /oldest first: 11, 12, 10, 11, 19, 12, 12/);
  assert.match(r.source, /alternative\.me/);
  assert.equal(buildFngRead(parseFng(JSON_BODY), NOW + 5 * 86400000), null, "stale");
  assert.equal(buildFngRead([], NOW), null);
});
