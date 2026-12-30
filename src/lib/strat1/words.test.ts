import assert from "node:assert/strict";
import { test } from "node:test";
import { found } from "./found.ts";
import { foundBlock, foundPageOf, STATE_SAID } from "./words.ts";

test("coins, currencies, commodities, Treasury yields, Treasury futures and bond funds have a block; stocks, other funds, indexes and futures on short rates have none", () => {
  assert.equal(foundPageOf("crypto", "BTC-USD"), "coins"); assert.equal(foundPageOf("fx", "EURUSD"), "currencies");
  assert.equal(foundPageOf("futures", "CL=F"), "energy"); assert.equal(foundPageOf("futures", "MCL=F"), "energy", "a small contract reads as its full-size one");
  assert.equal(foundPageOf("futures", "GC=F"), "metals"); assert.equal(foundPageOf("futures", "ES=F"), null); assert.equal(foundPageOf("equity", "AAPL"), null);
  for (const id of ["^IRX", "^FVX", "^TNX", "^TYX", "TLT", "ief", "AGG", "HYG"]) assert.equal(foundPageOf("equity", id), "bonds", id);
  for (const id of ["ZT=F", "ZF=F", "ZN=F", "TN=F", "ZB=F", "UB=F"]) assert.equal(foundPageOf("futures", id), "bonds", id);
  for (const id of ["SR3=F", "ZQ=F", "DX=F"]) assert.equal(foundPageOf("futures", id), null, id);
  for (const id of ["SPY", "^VIX", "^GSPC", "GLD"]) assert.equal(foundPageOf("equity", id), null, id);
});
test("the counts add up, no strategy points anywhere, and the word BUY is never used", () => {
  for (const page of Object.keys(found) as Array<keyof typeof found>) {
    const b = foundBlock(page), all = `${b.title} ${b.summary} ${b.rows.map((r) => r.said).join(" ")}`;
    const n = [...b.summary.matchAll(/(\d+) (?:had|we)/g)].reduce((s, x) => s + Number(x[1]), 0);
    assert.equal(n, found[page].length, b.summary); assert.equal(b.rows.length, found[page].length);
    assert.doesNotMatch(all, /\bBUY\b|bullish|bearish|will (rise|fall)|score/); assert.ok(b.rows.every((r) => Object.values(STATE_SAID).includes(r.said)));
  }
});
test("a bond page says what a rise in yields does, longer bonds losing more, and no other page does", () => {
  const more = foundBlock("bonds").more ?? "", took = [...more.matchAll(/([\d.]+)% off a (\d+)-year/g)].map((x) => [Number(x[2]), Number(x[1])]);
  assert.deepEqual(took.map((x) => x[0]), [2, 5, 10, 30]); assert.deepEqual(took.map((x) => x[1]), took.map((x) => x[1]).sort((a, b) => a - b));
  assert.doesNotMatch(more, /\bBUY\b|should|bullish|bearish/); for (const p of ["coins", "energy", "metals", "currencies"] as const) assert.equal(foundBlock(p).more, undefined);
});
test("every state has its words, and the summary reads as written", () => {
  for (const rows of Object.values(found)) for (const [, state] of rows) assert.ok(state in STATE_SAID);
  assert.match(foundBlock("coins", [["a", "fair"], ["b", "none"]]).summary, /^We looked at 2 kinds of strategy\. None is proven to make money after costs\. 1 had a fair test and did not pass, 1 we have not tested\.$/);
});
