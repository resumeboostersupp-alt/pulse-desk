//   node --experimental-strip-types --test src/lib/holdings-extra.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { earningsFrom, positionRows } from "./holdings-extra.ts";

test("rows: change since paid from the board price, share by count", () => {
  const rows = positionRows(
    [{ id: "AAPL", symbol: "AAPL", kind: "equity", paid: 100 }, { id: "BTC-USD", symbol: "BTC", kind: "crypto", paid: 0 }, { id: "XYZ", symbol: "XYZ", kind: "equity", paid: 10 }],
    [{ id: "AAPL", price: 110 }, { id: "BTC-USD", price: 90000 }, { id: "XYZ", price: Number.NaN }],
  );
  assert.equal(rows[0].price, 110);
  assert.ok(Math.abs((rows[0].sincePaid ?? 0) - 0.1) < 1e-12);
  assert.equal(rows[1].sincePaid, null); // no usable price paid
  assert.equal(rows[2].price, null); // a NaN price is no price
  assert.equal(rows[2].sincePaid, null);
  for (const r of rows) assert.ok(Math.abs(r.countShare - 1 / 3) < 1e-12);
  assert.deepEqual(positionRows([], []), []);
});

test("stored earnings read back, junk is null", () => {
  const e = earningsFrom(JSON.stringify({ at: "2026-12-01T10:00:00Z", next: { date: "2027-01-28", timing: "after the market closes", fiscalQuarter: "Dec 2026" }, quarters: [] }));
  assert.deepEqual(e, { date: "2027-01-28", timing: "after the market closes", quarter: "Dec 2026", readAt: "2026-12-01T10:00:00.000Z" });
  assert.deepEqual(earningsFrom({ at: "2026-12-01T10:00:00Z", next: null }), { date: null, timing: null, quarter: null, readAt: "2026-12-01T10:00:00.000Z" });
  assert.equal(earningsFrom({ next: { date: "2027-01-28" } }), null);
  assert.equal(earningsFrom("{not json"), null);
  assert.equal(earningsFrom({ at: "2026-12-01T10:00:00Z", next: { date: "soon" } })?.date, null);
});
