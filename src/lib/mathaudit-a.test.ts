// Math audit 2026-12-07, area A (stocks and markets): one test per fix, each failing before it.
//   node --experimental-strip-types --test src/lib/mathaudit-a.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { holdingValues } from "./desk-figures.ts";
import { listingCurrency } from "./world-exchanges.ts";
import { fundTrend } from "./fund-trends.ts";
import { computeFacts, growthSummary } from "./cheap-growth.ts";
import { businessNote } from "./business-note.ts";

test("holdingValues: a Tokyo listing priced in yen is not added to the dollar total or the weights", () => {
  const prices: Record<string, number> = { AAPL: 200, "7203.T": 3000 };
  const out = holdingValues(
    [
      { id: "AAPL", paid: 150, qty: 10 },
      { id: "7203.T", paid: 2500, qty: 100 },
    ],
    (id) => prices[id] ?? null,
    listingCurrency,
  );
  // Before the fix the total was $302,000 (300,000 yen read as dollars) and Apple weighed under 1%.
  assert.equal(out.total, 2000);
  assert.equal(out.cost, 1500);
  assert.equal(out.rows[0].weight, 1);
  assert.equal(out.rows[1].currency, "JPY");
  assert.equal(out.rows[1].value, 300000);
  assert.equal(out.rows[1].weight, null);
  assert.equal(out.otherCurrency, 1);
  assert.equal(out.priced, 1);
});

test("holdingValues: the cost beside the total covers exactly the holdings in the total", () => {
  // A holding imported with a price paid of 0 has a value but no cost; the old cost left it out while the total kept it,
  // so total / cost overstated the gain (900 on 100 paid read as +800%).
  const out = holdingValues(
    [
      { id: "a", paid: 10, qty: 10 },
      { id: "b", paid: 0, qty: 8 },
    ],
    () => 100,
  );
  assert.equal(out.total, 1800);
  assert.equal(out.cost, null);
});

test("holdingValues: US listings, coins and pairs keep the old behaviour", () => {
  const out = holdingValues([{ id: "SPY", paid: 500, qty: 2 }, { id: "BTC-USD", paid: 50000, qty: 0.1 }], (id) => (id === "SPY" ? 600 : 60000), listingCurrency);
  assert.equal(out.total, 7200);
  assert.equal(out.cost, 6000);
  assert.equal(out.otherCurrency, 0);
});

test("fundTrend: the running session's bar is left out, so the 5-day change runs to the last close like the scan's", () => {
  // 22 sessions at 14:30 UTC, the last one (2026-12-07) still trading at 200.
  const t: number[] = [];
  const c: number[] = [];
  for (let i = 0; i < 22; i++) {
    t.push(Date.parse("2026-11-05T14:30:00Z") + i * 86400000);
    c.push(100 + i);
  }
  t.push(Date.parse("2026-12-07T14:30:00Z"));
  c.push(200);
  const live = fundTrend({ t, c });
  assert.equal(live.day, "2026-12-07");
  const cut = fundTrend({ t, c }, "2026-12-04");
  // Newest close 121 (bar 21) against the close five bars before it, 116.
  assert.equal(cut.day, new Date(t[21]).toISOString().slice(0, 10));
  assert.ok(Math.abs((cut.ret5 as number) - (121 / 116 - 1)) < 1e-12);
  assert.ok(cut.day! <= "2026-12-04");
});

test("growthSummary: rounded quarters give the sure and the possible number of rises, not the low-end count alone", () => {
  const r = (lo: number, hi = lo) => ({ lo, hi });
  // Quarters cut to whole millions: 20-21M then 21-22M overlaps, so that step may be a rise or not.
  const figs = {
    quarters: [
      { end: "2025-06-30", revenue: r(10e6, 11e6), exact: false },
      { end: "2025-09-30", revenue: r(20e6, 21e6), exact: false },
      { end: "2025-12-31", revenue: r(21e6, 22e6), exact: false },
      { end: "2026-03-31", revenue: r(30e6), exact: true },
      { end: "2026-06-30", revenue: r(40e6), exact: true },
    ],
    balance: { end: "2026-06-30", cash: 1e8, shortTerm: 0, ocf: 1e6 },
    unitsChecked: true,
    problem: null,
  };
  const f = computeFacts(figs, "2026-08-01")!;
  assert.equal(f.rises, 4);
  assert.equal(f.risesLo, 3);
  assert.equal(f.risesHi, 4);
  // Before: "rising in 4 of the last 4 quarters", a claim the rounded figures do not support.
  assert.match(growthSummary(f, null), /rising in 3 to 4 of the last 4 quarters/);
});

test("businessNote: a rounded year-ago quarter gives a range of growth, not the most generous end", () => {
  // ABX on the live board 2026-12-07: $73.02M now against "$56(m)" a year earlier, which can be $56M to $57M.
  const figures = {
    quarters: [
      { end: "2025-06-30", revenue: { lo: 56e6, hi: 57e6 }, exact: false },
      { end: "2025-09-30", revenue: { lo: 62.975e6, hi: 62.975e6 }, exact: true },
      { end: "2025-12-31", revenue: { lo: 71.899e6, hi: 71.899e6 }, exact: true },
      { end: "2026-03-31", revenue: { lo: 59.39e6, hi: 59.39e6 }, exact: true },
      { end: "2026-06-30", revenue: { lo: 73.02e6, hi: 73.02e6 }, exact: true },
    ],
    balance: null,
    unitsChecked: null,
    problem: null,
  };
  const n = businessNote({ symbol: "ABX", day: "2026-08-01", market: null, stored: { readAt: "2026-08-01T00:00:00Z", status: "ok", figures }, news: null });
  // Before: "up about 30% on a year earlier ($56 million)", the low-over-low end only.
  assert.match(n.revenue, /up 28% to 30% on a year earlier \(about \$56 million\)/);
});
