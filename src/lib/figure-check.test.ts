// node --experimental-strip-types --test src/lib/figure-check.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { compareFigure, parseFigureRef, parseShown, resolveFigure } from "./figure-check.ts";

test("refs: key, fields, indexes and row selectors; malformed is null", () => {
  assert.deepEqual(parseFigureRef("spikes|rows[symbol=AAPL].ret1"), { key: "spikes", steps: [{ field: "rows" }, { where: "symbol", equals: "AAPL" }, { field: "ret1" }] });
  assert.deepEqual(parseFigureRef("x|a[2].b")?.steps, [{ field: "a" }, { index: 2 }, { field: "b" }]);
  assert.equal(parseFigureRef("no-bar"), null);
  assert.equal(parseFigureRef("bad key!|a"), null);
  assert.equal(parseFigureRef("k|a..b"), null);
});

test("resolve: a stored value (object or its JSON text) by path; missing is undefined", () => {
  const v = { rows: [{ symbol: "MSFT", ret1: 0.01 }, { symbol: "AAPL", ret1: 0.042, close: 201.5 }] };
  const ref = parseFigureRef("spikes|rows[symbol=AAPL].ret1")!;
  assert.equal(resolveFigure(v, ref.steps), 0.042);
  assert.equal(resolveFigure(JSON.stringify(v), ref.steps), 0.042);
  assert.equal(resolveFigure(v, parseFigureRef("spikes|rows[symbol=NONE].ret1")!.steps), undefined);
});

test("shown numbers: signs, typographic minus, dollars, thousands and their decimals", () => {
  assert.deepEqual(parseShown("+4.2%"), { value: 4.2, decimals: 1, unit: 1 });
  assert.deepEqual(parseShown("−0.35"), { value: -0.35, decimals: 2, unit: 1 });
  assert.deepEqual(parseShown("$1,234.50"), { value: 1234.5, decimals: 2, unit: 1 });
  assert.equal(parseShown("1.2K")?.value, 1200);
  assert.equal(parseShown("–"), null);
});

test("compare: equal as rounded passes, a real difference fails, a missing stored value fails", () => {
  assert.equal(compareFigure("+4.2%", 0.0424, 100)?.ok, true, "4.24 drawn to one decimal is 4.2");
  assert.equal(compareFigure("+4.2%", 0.0426, 100)?.ok, false, "4.26 would be drawn 4.3");
  assert.equal(compareFigure("$201.50", 201.5)?.ok, true);
  assert.equal(compareFigure("$201.50", 201.56)?.ok, false);
  assert.equal(compareFigure("4.05%", 0.0405, 100)?.ok, true);
  assert.equal(compareFigure("$10.00", null)?.ok, false);
  assert.equal(compareFigure("–", 1), null, "nothing drawn: not judged");
});
