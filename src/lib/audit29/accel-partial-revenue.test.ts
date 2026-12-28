// audit29 (register 2026-12-28-audit29-accel-partial-revenue-left-out): a kept copy whose operating cash flow is above its
// revenue in all of the newest 7 quarters holds part of the revenue (a landlord's fees without its rent). Such a company
// is left out of the acceleration lists and counted. The list's own rule does not change.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as A from "../buys7/accel.ts";
import { keptReports } from "../buys7/accel.server.ts";
import { sessionCloseMs } from "../nyse-calendar.ts";
import { migratedDb } from "../test-pglite.ts";

const DAY = "2027-05-20";
const ENDS = ["2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30", "2026-12-31", "2027-03-31"];
const REV = [25e5, 26e5, 26e5, 26e5, 255e4, 273e4, 291e4, 442e4];
type Q = [string, number, (number | null)?];
const copy = (ocf: (i: number) => number | null | undefined): A.KeptReport => ({ at: sessionCloseMs(DAY)! - 1000, filed: "2027-05-06", newestEnd: "2027-03-31", quarters: ENDS.map((e, i): Q => [e, REV[i], ocf(i)]) });
const PART = "copy holds part of revenue";

test("cash flow above revenue in all 7 newest quarters: left out; one quarter below, or one not on file: kept", () => {
  assert.equal(A.reportOn(copy(() => 15e7), DAY), PART);
  assert.equal(A.reportOn(copy((i) => (i === 0 ? 1 : 15e7)), DAY), PART, "the eighth quarter back is not read");
  for (const i of [1, 4, 7]) {
    assert.notEqual(A.reportOn(copy((k) => (k === i ? 1e6 : 15e7)), DAY), PART);
    assert.notEqual(A.reportOn(copy((k) => (k === i ? null : 15e7)), DAY), PART, "a missing cash flow never removes a company");
  }
  assert.equal(typeof A.reportOn(copy(() => undefined), DAY), "object");
});

test("the store's cash flow reaches the rule, and the list counts who was left out", async () => {
  const sql = await migratedDb();
  for (const [s, ocf] of [["RENT", 15e7], ["SHOP", 1e6], ["NONE", null]] as const)
    await sql`insert into kv (key, value, at) values (${`sec-fundamentals:${s}`}, ${JSON.stringify({ at: sessionCloseMs(DAY)! - 1000, ok: true, cik: "1", data: { filed: "2027-05-06", latest: { end: "2027-03-31" }, quarters: ENDS.map((end, i) => ({ end, revenue: REV[i], ...(ocf == null ? {} : { operatingCashFlow: ocf }) })) } })}::jsonb, now())`;
  const syms = ["RENT", "SHOP", "NONE"];
  const d = A.listOf(DAY, syms.map((symbol) => ({ symbol, close: 50, dollarVol: 3e7, dvBasis: "usual", bars: 300, blankCheck: false })), await keptReports(sql, syms));
  assert.deepEqual(d.names.map((x) => x[0]).sort(), ["NONE", "SHOP"]);
  assert.deepEqual([d.counts.left, d.counts.ok], [{ [PART]: 1 }, 2]);
});
