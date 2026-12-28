// audit29 (2026-12-28): on 2026-12-24, 84 of the 3,856 rated stocks under $10 cleared the stock rule's price and size
// conditions, so an empty BUY filter there is mostly the rule's own floor. The page says so, with the rule's own figures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { S1 } from "../buys1/strict.ts";

test("the Under $10 list says the stock rule's price and size floor, as the frozen rule has it", () => {
  const page = readFileSync(new URL("../../components/under10-wide.tsx", import.meta.url), "utf8");
  const floor = "needs $" + S1.close + " a share and $" + S1.dv / 1e6 + "M of trading a day";
  assert.ok(page.includes(floor), floor);
  assert.ok(page.includes('onlyBuys ? "No stock here meets the stock rule at this close."'));
});
