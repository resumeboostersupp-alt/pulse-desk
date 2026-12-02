import test from "node:test";
import assert from "node:assert/strict";
import { dropOpenBar, headline, isRefusal, parseChart, usable } from "./backtest-cheap-stocks.mjs";
import { cheapList } from "./cheap-universe-build.mjs";

const t = (iso) => Date.parse(`${iso}T14:30:00Z`) / 1000;

test("parseChart keeps bars with a close and a volume, oldest first", () => {
  const json = { chart: { result: [{ timestamp: [t("2026-11-27"), t("2026-11-28"), t("2026-12-01"), t("2026-12-01")], indicators: { quote: [{ close: [5, null, 5.5, 5.6], volume: [100, 200, null, 300] }] } }] } };
  // 11-28 has no close; the first 12-01 copy has no volume; the second is kept.
  assert.deepEqual(parseChart(json), { days: ["2026-11-27", "2026-12-01"], closes: [5, 5.6], volumes: [100, 300] });
  assert.deepEqual(parseChart({ chart: { result: null } }), { days: [], closes: [], volumes: [] });
});

test("a repeated newest session keeps the later copy", () => {
  const json = { chart: { result: [{ timestamp: [t("2026-12-01"), t("2026-12-01")], indicators: { quote: [{ close: [5, 6], volume: [1, 2] }] } }] } };
  assert.deepEqual(parseChart(json), { days: ["2026-12-01"], closes: [6], volumes: [2] });
});

test("today's bar is left out until the US close", () => {
  const bars = { days: ["2026-12-01", "2026-12-02"], closes: [1, 2], volumes: [1, 1] };
  assert.deepEqual(dropOpenBar(bars, new Date("2026-12-02T18:00:00Z")).days, ["2026-12-01"]);
  assert.deepEqual(dropOpenBar(bars, new Date("2026-12-02T21:30:00Z")).days, ["2026-12-01", "2026-12-02"]);
  assert.deepEqual(dropOpenBar(bars, new Date("2026-12-03T10:00:00Z")).days, ["2026-12-01", "2026-12-02"]);
});

test("a refusal is a 403, a 429 or a web page", () => {
  assert.equal(isRefusal(403, "application/json"), true);
  assert.equal(isRefusal(429, null), true);
  assert.equal(isRefusal(200, "text/html; charset=utf-8"), true);
  assert.equal(isRefusal(404, "application/json"), false);
  assert.equal(isRefusal(200, "application/json"), false);
});

test("usable history is at least 63 sessions", () => {
  assert.equal(usable({ closes: Array(62).fill(1) }), false);
  assert.equal(usable({ closes: Array(63).fill(1) }), true);
});

test("the headline says VOID plainly", () => {
  assert.match(headline({ void: "the history read was refused" }), /^No history result: the history read was refused/);
  const s = { jumpRate: 0.2, dropRate: 0.15 };
  const text = headline({ void: null, base: { whole: { jumpRate: 0.1, dropRate: 0.12 } }, arms: [{ label: "Arm", verdict: "NO EDGE", summary: { flagged: s } }] });
  assert.match(text, /Arm showed no edge: 20\.0% .* 10\.0% .* 15\.0% fell 30% against 12\.0%/);
});

test("the cheap list keeps common stocks worth $100M or more at any price", () => {
  const rows = [
    { symbol: "AAA", name: "Aaa Inc. Common Stock", marketCap: "150000000", lastsale: "$3.20", sector: "Technology", industry: "Software" },
    { symbol: "BIG", name: "Big Corp Common Stock", marketCap: "9000000000", lastsale: "$120.00", sector: "", industry: "" },
    { symbol: "SML", name: "Small Inc. Common Stock", marketCap: "90000000", lastsale: "$2.00" },
    { symbol: "PFD^A", name: "Pref Co Preferred", marketCap: "500000000", lastsale: "$25" },
    { symbol: "WRNT", name: "Some Corp Warrants", marketCap: "500000000", lastsale: "$0.50" },
    { symbol: "UNT", name: "Spac Acquisition Corp Units", marketCap: "500000000", lastsale: "$10.10" },
    { symbol: "FND", name: "Income Opportunity Fund Common Stock", marketCap: "500000000", lastsale: "$8" },
    { symbol: "BRK/B", name: "Berkshire Class B", marketCap: "900000000000", lastsale: "$500" },
  ];
  const list = cheapList(rows);
  assert.deepEqual(list.map((m) => m.s), ["BRK-B", "BIG", "AAA"]);
  assert.deepEqual(list[2], { s: "AAA", n: "Aaa Inc.", sec: "Technology", ind: "Software", cap: 150, last: 3.2 });
  assert.equal(list[1].sec, "Other");
});
