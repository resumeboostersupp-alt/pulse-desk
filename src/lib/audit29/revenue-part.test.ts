// audit29: the counts of kept SEC copies that hold only part of a company's revenue (revenue-part.server.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { compareRevenue, impossible, revenuePart, runAudit29, type SecQ } from "./revenue-part.server.ts";
import { migratedDb } from "../test-pglite.ts";

const E = ["2026-03-31", "2026-06-30", "2026-09-30", "2026-12-31"];
const qs = (rev: number, ocf: number | null = null): SecQ[] => E.map((e) => [e, rev, ocf, null]);
const other = (lo: number, hi = lo) => E.map((end) => ({ end, revenue: { lo, hi } }));

test("the same quarter is compared, from the near edge of a rounded figure", () => {
  assert.equal(compareRevenue(qs(100), other(100))!.off, null);
  assert.equal(compareRevenue(qs(79), other(100))!.off, "below");
  assert.equal(compareRevenue(qs(79), other(95, 105))!.off, null);
  assert.equal(compareRevenue(qs(130), other(95, 105))!.off, "above");
  assert.equal(compareRevenue(qs(1), [{ end: "2025-12-31", revenue: { lo: 9, hi: 9 } }]), null, "no quarter in common");
  assert.equal(compareRevenue([["2027-01-02", 79, null, null]], other(100))!.off, "below", "a 52-week year ends days away");
});
test("cash flow above revenue in all four newest quarters cannot be whole revenue", () => {
  assert.equal(impossible(qs(4, 150)), true);
  assert.equal(impossible(qs(4)), false);
  assert.equal(impossible([...qs(4, 150).slice(0, 3), ["2026-12-31", 200, 150, null]]), false);
});
test("counts by sector and tag, and no company is named", async () => {
  const sql = await migratedDb();
  const put = (key: string, v: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(v)}::jsonb, now())`;
  const copy = (rev: number, ocf: number, tag: string) => ({ at: 1, ok: true, data: { tags: { revenue: tag }, quarters: E.map((end) => ({ end, revenue: rev, operatingCashFlow: ocf, netIncome: 1 })) } });
  await put("sec-fundamentals:RENTX", copy(4, 150, "Contract"));
  await put("sec-fundamentals:SHOPX", copy(100, 10, "Revenues"));
  await put("sec-fundamentals:LONEX", copy(100, 10, "Revenues"));
  await put("growth-any-figs:RENTX", { figures: { quarters: other(385) } });
  await put("cheap-growth-figs:SHOPX", { figures: { quarters: other(101) } });
  const r = await revenuePart(sql, new Map([["RENTX", "Real Estate"], ["SHOPX", "Consumer"]]));
  assert.deepEqual([r.all.copies, r.all.compared, r.all.below, r.all.belowHalf, r.all.impossible, r.all.above], [3, 2, 1, 1, 1, 0]);
  assert.deepEqual([r.bySector["Real Estate"].below, r.bySector.Consumer.below, r.bySector["not known"].copies], [1, 0, 1]);
  assert.deepEqual(r.byTag, { Contract: { compared: 1, below: 1, above: 0 }, Revenues: { compared: 1, below: 0, above: 0 } });
  assert.doesNotMatch(JSON.stringify(r), /RENTX|SHOPX|LONEX/);
  assert.deepEqual(await runAudit29(sql, new URLSearchParams("step=x")), { ok: false, error: "step must be revenue-part" });
});
