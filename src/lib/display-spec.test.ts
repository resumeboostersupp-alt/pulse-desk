// One display spec for every tab's table cells (pipeline4 item 6). The cells below were read off the live site by the
// live check of 2026-12-19 (run 50614144556, 132 wide pages, 1,966 tables): the spec found 36 cells on 11 tabs and no
// false "not a number" or "raw float" anywhere (sub-cent coin prices such as 0.00000202 and a company called
// Infinity Natural Resources pass).
//
//   node --experimental-strip-types --test src/lib/display-spec.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cellProblems, tableFindings } from "./display-spec.ts";
import { signedMinus } from "./signed-text.ts";

const rules = (t: string) => cellProblems(t).map((p) => p.rule);

test("real bad cells from the live tabs are caught, each by its rule", () => {
  assert.deepEqual(rules("-0.0%"), ["hyphen-minus", "signed-zero"], "Undervalued, Accruals");
  assert.deepEqual(rules("-12.1%"), ["hyphen-minus"], "Undervalued, Accruals");
  assert.deepEqual(rules("-17,907"), ["hyphen-minus"], "Futures › More, the weekly change in leveraged funds' net");
  assert.deepEqual(rules("-176,284"), ["hyphen-minus"], "Futures › More, leveraged funds net");
  assert.deepEqual(rules("-81% from 2024-03-12"), ["hyphen-minus"], "Strategic, since first action");
  assert.deepEqual(rules("-0.1 (even money)"), ["hyphen-minus"], "Econ, the crowd's pick");
  assert.deepEqual(rules("+0.0%"), ["signed-zero"]);
  assert.deepEqual(rules("$-93.9 billion"), ["hyphen-minus"], "the display round of 2026-12-08");
  assert.deepEqual(rules("NaN%"), ["not-a-number"]);
  assert.deepEqual(rules("close 92.38999938964844".replace("close ", "")), ["raw-float"], "dataaudit W11");
});

test("real good cells pass: true minus, plus signs, sub-cent prices, names that start with figures or hold the word Infinity", () => {
  for (const t of ["−0.09%", "+0.11%", "+0.36% since last trade", "0.00%", "0.000455", "$0.00000410", "3.6727", "$16.05Last price, Dec 18 9:00 PM", "INRInfinity Natural Resourc", "Bengals vs. Panthers: Spread -3.5 Bengal", "3M Company", "10-K filed", "1¢ / 1¢", "−$4.85B", "36,000.04 / –", "Closed · last 12:20 AM ET"]) {
    assert.deepEqual(rules(t), [], t);
  }
});

test("a page's tables are judged cell by cell, with the column named", () => {
  const f = tableFindings("/?tab=undervalued", [{ headers: ["Stock", "Accruals"], rows: [["AAPL", "−3.1%"], ["XYZ", "-0.0%"]] }]);
  assert.deepEqual(f.map((x) => [x.column, x.rule]), [["Accruals", "hyphen-minus"], ["Accruals", "signed-zero"]]);
});

test("the two formatters fixed here now write cells the spec passes", () => {
  // Undervalued's percent (pc) and Futures › More's positioning counts, by the shared helper they now call.
  assert.equal(`${signedMinus(-0.0004 * 100, 1, { plus: false })}%`, "0.0%");
  assert.equal(`${signedMinus(-0.121 * 100, 1, { plus: false })}%`, "−12.1%");
  assert.equal(signedMinus(-17907, 0, { group: true }), "−17,907");
  assert.equal(signedMinus(-176284, 0, { plus: false, group: true }), "−176,284");
  for (const t of ["0.0%", "−12.1%", "−17,907", "+8,998", "−176,284"]) assert.deepEqual(rules(t), [], t);
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.match(read("../components/undervalued-tab.tsx"), /const pc = [^\n]*signedMinus\(x \* 100, d, \{ plus: false \}\)/);
  const tff = read("../components/free-sweep-2.tsx");
  assert.match(tff, /signedMinus\(r\.levNet, 0, \{ plus: false, group: true \}\)/);
  assert.match(tff, /signedMinus\(r\.levChange, 0, \{ group: true \}\)/);
});
