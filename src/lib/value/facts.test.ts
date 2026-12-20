// value1: the extra figures kept from a companyfacts file, on a hand-made file in the SEC's documented shape.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { valueFacts } from "./facts.ts";

const close = (a: number | null | undefined, b: number, eps = 1e-9) => assert.ok(a != null && Math.abs(a - b) < eps, `${a} is not ${b}`);

type Row = { start?: string; end: string; val: number; form: string; filed: string };
const FILED: Record<string, string> = { "2022": "2023-02-15", "2023": "2024-02-15", "2024": "2025-02-15", "2025": "2026-02-15" };
const yearRows = (vals: Record<string, number>): Row[] => Object.entries(vals).map(([y, val]) => ({ start: `${y}-01-01`, end: `${y}-12-31`, val, form: "10-K", filed: FILED[y] }));
const instRows = (vals: Record<string, number>): Row[] => Object.entries(vals).map(([y, val]) => ({ end: `${y}-12-31`, val, form: "10-K", filed: FILED[y] }));
const usd = (rows: Row[]) => ({ units: { USD: rows } });

function file() {
  return {
    entityName: "Hand Made Co",
    facts: {
      dei: {
        EntityCommonStockSharesOutstanding: { units: { shares: [
          { end: "2023-02-01", val: 90, form: "10-K", filed: "2023-02-15" },
          { end: "2024-02-01", val: 95, form: "10-K", filed: "2024-02-15" },
          { end: "2025-02-01", val: 100, form: "10-K", filed: "2025-02-15" },
          { end: "2026-02-01", val: 105, form: "10-K", filed: "2026-02-15" },
        ] } },
      },
      "us-gaap": {
        Revenues: usd(yearRows({ 2023: 800, 2024: 900, 2025: 1000 })),
        CostOfRevenue: usd(yearRows({ 2023: 500, 2024: 560, 2025: 600 })),
        NetIncomeLoss: usd(yearRows({ 2023: 40, 2024: 50, 2025: 70 })),
        OperatingIncomeLoss: usd(yearRows({ 2023: 60, 2024: 75, 2025: 100 })),
        NetCashProvidedByUsedInOperatingActivities: usd(yearRows({ 2023: 70, 2024: 80, 2025: 110 })),
        PaymentsToAcquirePropertyPlantAndEquipment: usd(yearRows({ 2023: 20, 2024: 25, 2025: 30 })),
        InterestExpense: usd(yearRows({ 2025: 20 })),
        Assets: usd(instRows({ 2023: 1000, 2024: 1100, 2025: 1200 })),
        AssetsCurrent: usd(instRows({ 2024: 450, 2025: 500 })),
        LiabilitiesCurrent: usd(instRows({ 2024: 250, 2025: 250 })),
        Liabilities: usd(instRows({ 2025: 600 })),
        RetainedEarningsAccumulatedDeficit: usd(instRows({ 2025: 300 })),
        StockholdersEquity: usd(instRows({ 2023: 520, 2024: 560, 2025: 600 })),
        CashAndCashEquivalentsAtCarryingValue: usd(instRows({ 2023: 100, 2024: 120, 2025: 150 })),
        LongTermDebtNoncurrent: usd(instRows({ 2023: 230, 2024: 220, 2025: 200 })),
        LongTermDebtCurrent: usd(instRows({ 2025: 30 })),
        ShortTermBorrowings: usd(instRows({ 2025: 10 })),
      },
    },
  };
}

test("valueFacts: years, balance, the registered quality measures and three-year dilution, by hand", () => {
  const v = valueFacts(file(), "2026-03-01");
  assert.ok(v);
  assert.deepEqual(v.years.map((y) => y.end), ["2023-12-31", "2024-12-31", "2025-12-31"]);
  const y25 = v.years[2];
  assert.equal(y25.revenue, 1000);
  assert.equal(y25.netIncome, 70);
  assert.equal(y25.operatingIncome, 100);
  assert.equal(y25.capex, 30);
  assert.equal(y25.equity, 600);
  assert.equal(y25.cash, 150);
  // Long-term debt 200 + (no DebtCurrent: long-term current 30 + short-term 10) = 240
  assert.equal(y25.totalDebt, 240);
  // the cover-page count 32 days after the year end
  assert.equal(y25.shares, 105);
  assert.equal(y25.sharesAt, "2026-02-01");
  assert.equal(v.years[0].shares, 95);
  assert.equal(v.years[0].totalDebt, 230);
  assert.deepEqual(v.balance, { end: "2025-12-31", currentAssets: 500, currentLiabilities: 250, totalLiabilities: 600, retainedEarnings: 300, totalAssets: 1200 });
  // Piotroski (filings xbrl.ts measuresAt): ROA 70/1100 > 0; CFO 110 > 0; ROA up from 50/1000; CFO > NI; leverage
  // 200/1150 below 220/1050; current ratio 2.0 above 1.8; shares UP (105 vs 100): fails; gross margin 0.40 above 0.378;
  // asset turnover 1000/1100 above 900/1000. 8 of 9.
  assert.equal(v.quality.fscore, 8);
  close(v.quality.accruals, (70 - 110) / 1150); // (NI - CFO) / mean assets
  close(v.quality.interestCover, 5); // 100 / 20
  close(v.quality.shareChange12m, Math.log(105 / 100));
  // 105 now (2026-02-01) against 90 three years earlier (2023-02-01): +16.67%
  assert.ok(v.dilution3y);
  close(v.dilution3y.change, 105 / 90 - 1);
  assert.equal(v.dilution3y.from, "2023-02-01");
});

test("valueFacts: total liabilities from liabilities-and-equity less equity when Liabilities is not filed; nothing for junk", () => {
  const f = file();
  const g = f.facts["us-gaap"] as Record<string, unknown>;
  delete g.Liabilities;
  g.LiabilitiesAndStockholdersEquity = usd(instRows({ 2025: 1200 }));
  const v = valueFacts(f, "2026-03-01");
  assert.equal(v?.balance?.totalLiabilities, 600); // 1200 - 600
  assert.equal(valueFacts(null, "2026-03-01"), null);
  assert.equal(valueFacts(file(), "not a day"), null);
  const empty = valueFacts({ facts: {} }, "2026-03-01");
  assert.deepEqual(empty?.years, []);
  assert.equal(empty?.balance, null);
  assert.equal(empty?.quality.fscore, null);
});

test("valueFacts: a year not ended by the read day is not used; a restated year keeps its latest filing", () => {
  const f = file();
  const g = f.facts["us-gaap"] as Record<string, { units: { USD: Row[] } }>;
  // The 2024 revenue restated in the 2025 10-K.
  g.Revenues.units.USD.push({ start: "2024-01-01", end: "2024-12-31", val: 905, form: "10-K", filed: "2026-02-15" });
  const v = valueFacts(f, "2026-03-01");
  assert.equal(v?.years[1].revenue, 905);
  // Read before the 2025 year ended: 2025 is not a year yet.
  const early = valueFacts(file(), "2025-12-01");
  assert.deepEqual(early?.years.map((y) => y.end), ["2023-12-31", "2024-12-31"]);
});

test("the SEC reader keeps the value figures beside the parsed copy from the same file (one request), and keeps them on a failed re-read", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec("create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());");
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never;
  const { loadFundamentals, kvGet } = await import("../company-fundamentals.server.ts");
  let asked = 0;
  let fail = false;
  const deps = { sql, tickers: async () => ({ HAND: "0000000042" }), factsJson: async () => (asked++, fail ? null : file()) };
  const now = Date.parse("2026-03-01T15:00:00Z");
  await loadFundamentals("HAND", 10, now, deps);
  assert.equal(asked, 1);
  const kept = await kvGet<{ value?: { readDay: string; quality: { fscore: number | null }; years: unknown[] } }>(sql, "sec-fundamentals:HAND");
  assert.equal(kept?.value?.readDay, "2026-03-01");
  assert.equal(kept?.value?.quality.fscore, 8);
  assert.equal(kept?.value?.years.length, 3);
  fail = true;
  await loadFundamentals("HAND", 10, now + 25 * 3600_000, deps);
  assert.equal(asked, 2);
  const after = await kvGet<{ ok: boolean; value?: { readDay: string } }>(sql, "sec-fundamentals:HAND");
  assert.equal(after?.ok, false);
  assert.equal(after?.value?.readDay, "2026-03-01", "a failed re-read keeps the last value figures");
  await pg.close();
});
