// dataaudit7 (fourth data audit, 2026-12-14): every test here was run on the dataaudit6 head first and failed there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addressWrite } from "./url-state.ts";

test("A1: Back to a page whose address carries its own filters does not push (Forward survives)", () => {
  // options/unusual: the sub-tab wrote its filter; the desk's rebuilt address lacks it. Same page: no write.
  assert.equal(addressWrite("?tab=options&v=unusual&side=calls", "?tab=options&v=unusual"), "none");
  // markets:coin: the rebuilt address adds the coin's name; same market: no write.
  assert.equal(addressWrite("?tab=markets&s=BTC-USD&k=crypto", "?tab=markets&s=BTC-USD&k=crypto&sym=BTC&n=Bitcoin"), "none");
  assert.equal(addressWrite("?s=AAPL", "?tab=markets&s=AAPL&k=equity"), "none");
  // Another page or another market is a new entry.
  assert.equal(addressWrite("?tab=options&v=unusual", "?tab=glossary"), "push");
  assert.equal(addressWrite("?tab=markets&s=AAPL&k=equity", "?tab=markets&s=MSFT&k=equity"), "push");
  assert.equal(addressWrite("", "?tab=options"), "push");
  assert.equal(addressWrite("?tab=options", ""), "push");
});

test("A1: the desk pushes a history entry only through addressWrite", () => {
  const src = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  const pushes = src.split("window.history.pushState(").length - 1;
  assert.equal(pushes, 1);
  const at = src.indexOf("window.history.pushState(");
  assert.match(src.slice(Math.max(0, at - 300), at), /addressWrite\(/);
});
