// tabs7-b: dataaudit9's O3, O4 and O5 (research/dataaudit9-findings.md), each failing first on integrator 6ebff7fd.
//
//   node --experimental-strip-types --test src/lib/tabs7-b.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { monthAdd, type ListingInfo } from "./dividends.ts";

aliasImports();

// ---------------------------------------------------------------- O3: a split after the read
// A payer read at $50 paying $0.50 a quarter ($2 a year: 4.0%), then split 2-for-1: the stored close is $25 while the
// stored payments are still per pre-split share, so ttm / close read 8.0% (dataaudit9: 4.0% shown, 2.0% true). The
// read's own last close is kept with the read; when the day's close is off it by a split-like ratio the row's yields are
// blanked (said in words), no forward mark is written from it, and the listing is read again first.
const t = (iso: string) => Date.parse(iso) / 1000;
function chart(price: number, amount: number) {
  const timestamp: number[] = [];
  const close: number[] = [];
  for (let m = "2014-10"; m <= "2026-12"; m = monthAdd(m, 1)) { timestamp.push(t(`${m}-01T05:00:00Z`)); close.push(price); }
  const dividends: Record<string, { amount: number; date: number }> = {};
  for (let y = 2015; y <= 2026; y++) for (const mo of ["02", "05", "08", "11"]) dividends[`${y}${mo}`] = { amount, date: t(`${y}-${mo}-10T14:30:00Z`) };
  return { chart: { result: [{ meta: { currency: "USD", instrumentType: "EQUITY" }, timestamp, indicators: { quote: [{ close }] }, events: { dividends } }] } };
}

test("O3 dividends: the split-like ratio between the read's close and today's close", async () => {
  const { basisBroken } = await import("./dividends.ts");
  assert.equal(basisBroken(50, 25), true, "2-for-1");
  assert.equal(basisBroken(10, 50), true, "1-for-5 reverse");
  assert.equal(basisBroken(50, 34), true, "3-for-2");
  assert.equal(basisBroken(50, 48), false);
  assert.equal(basisBroken(50, 40), false, "a 20% fall is a price move");
  assert.equal(basisBroken(null, 25), false, "no read close on file: not judged");
});

test("O3 dividends: after a split the row's yields are blanked, no mark is written from it, and it is read again first", async () => {
  const { buildDividendsView, collectDividends } = await import("./dividends.server.ts");
  const sql = await migratedDb();
  const keep = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = now()`;
  const NOW = Date.parse("2026-12-01T02:00:00Z");
  const LISTINGS = new Map<string, ListingInfo>([["PAYR", { name: "Payer Corp", sector: "Utilities", kind: "Stock" }], ["KEEP", { name: "Keeper Corp", sector: "Utilities", kind: "Stock" }]]);
  const listings = async () => LISTINGS;
  await keep("day-quotes", { day: "2026-11-30", rows: { PAYR: [50, 50, 4e6], KEEP: [50, 50, 3e6] } });
  const calls: string[] = [];
  const fetch = async (url: string) => {
    calls.push(decodeURIComponent(/chart\/([^?]+)/.exec(url)![1]));
    return new Response(JSON.stringify(chart(50, 0.5)), { status: 200, headers: { "content-type": "application/json" } });
  };
  await collectDividends(sql, { fetch, now: NOW, listings, perPass: 5 });
  // 2-for-1 on 12-08: PAYR closes at $25 on 12-11; KEEP drifts to $48.
  await keep("day-quotes", { day: "2026-12-11", rows: { PAYR: [25, 25.2, 4e6], KEEP: [48, 48, 3e6] } });
  await sql`delete from dividend_marks`;
  const view = (await buildDividendsView(sql, Date.parse("2026-12-12T02:00:00Z"), { listings }))!;
  const payr = view.rows.find((r) => r.s === "PAYR")!;
  const kept = view.rows.find((r) => r.s === "KEEP")!;
  assert.equal(payr.yT, null, "not 8.0%");
  assert.equal(payr.yF, null);
  assert.deepEqual(payr.basisBreak, { readClose: 50, readDay: "2026-12-01" });
  assert.ok(Math.abs(kept.yT! - 2 / 48) < 1e-12, "a price move keeps its yield");
  assert.equal(kept.basisBreak ?? null, null);
  const marks = await sql<{ symbol: string }>`select symbol from dividend_marks order by symbol`;
  assert.deepEqual(marks.map((m) => m.symbol), ["KEEP"], "no forward mark from a row on a broken basis");
  // Read again first, though a payer is otherwise not due for days.
  calls.length = 0;
  await collectDividends(sql, { fetch, now: Date.parse("2026-12-12T03:00:00Z"), listings, perPass: 5 });
  assert.deepEqual(calls, ["PAYR"]);
});
