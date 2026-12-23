// The drivers view on the wire: shared catalysts sent once, rows rebuilt exactly. No network, no database.
//
//   node --experimental-strip-types --test src/lib/drivers-pack.test.ts
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { packDriversView, unpackDriversView } from "./drivers-pack.ts";
import type { Catalyst } from "./catalysts.ts";
import type { DriverInput } from "./drivers-live.ts";
import type { DriversView } from "./drivers.server.ts";

const cat = (kind: Catalyst["kind"], scope: Catalyst["scope"], date: string, title: string = kind): Catalyst => ({ kind, scope, title, date, time: null, confidence: "confirmed", source: "s", url: null });
const fomc = cat("fomc", "market", "2026-12-16");
const cpi = cat("cpi", "market", "2026-12-10");
const row = (symbol: string, own: Catalyst[]): DriverInput => ({ symbol, name: symbol, kind: "equity", lists: ["explosive"], sector: null, price: { v: 1, src: "x", at: "2026-12-04" }, catalysts: [...own, cpi, fomc], today: "2026-12-07" }) as unknown as DriverInput;

test("packing sends each catalyst once and unpacking gives back the same rows, in order", () => {
  const view: DriversView = { list: "explosive", day: "2026-12-04", builtAt: "2026-12-07T15:00:00.000Z", rows: [row("AAA", [cat("earnings", "company", "2026-12-09", "AAA earnings")]), row("BBB", []), row("CCC", [cat("split", "company", "2026-12-11")])], ranks: { AAA: { dtc: 0.5, calls: null } }, notes: ["n"] };
  const packed = packDriversView(view);
  assert.equal(packed.pool.length, 4);
  assert.deepEqual(packed.rows[1].cat.length, 2);
  assert.ok(JSON.stringify(packed).length < JSON.stringify(view).length);
  assert.deepEqual(unpackDriversView(JSON.parse(JSON.stringify(packed))), view);
});

test("an unpacked view passes through unchanged", () => {
  const view: DriversView = { list: "under10", day: null, builtAt: "x", rows: [], ranks: {}, notes: [] };
  assert.equal(unpackDriversView(view), view);
});
