// Tests for "Company figures from its filings". Hand-written companyfacts fixtures in the SEC's documented shape and a
// fake fetch only: no live SEC answer was seen on the machine these were written on, and nothing here touches a network.
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { SecRefused, fetchCompanyFactsJson, parseFundamentals, safeDiv, valuation, type Fundamentals } from "./outside/sec-facts.ts";
import { SEC_REFUSAL_KEY, kvGet, kvSet, loadFundamentals, secPausedAt, secSymbol } from "./company-fundamentals.server.ts";

type F = { start?: string; end: string; val: number; form: string; filed: string; fy?: number; fp?: string };
const M = 1e6;
const QE = ["03-31", "06-30", "09-30", "12-31"];
const FILED = (y: number, q: number) => (q < 3 ? `${y}-${["05", "08", "11"][q]}-01` : `${y + 1}-02-15`);

/** A year's facts as a company files them: three-month figures plus year-to-date totals in each 10-Q, the year in the 10-K. */
function income(y: number, qs: number[]): F[] {
  const out: F[] = [];
  let ytd = 0;
  qs.forEach((v, q) => {
    ytd += v;
    const end = `${y}-${QE[q]}`;
    const form = q === 3 ? "10-K" : "10-Q";
    if (q < 3) out.push({ start: `${y}-${["01-01", "04-01", "07-01"][q]}`, end, val: v, form, filed: FILED(y, q) });
    if (q > 0) out.push({ start: `${y}-01-01`, end, val: ytd, form, filed: FILED(y, q) });
  });
  return out;
}
/** A cash-flow item: filed only as the year to date (the first quarter's three months are also the year to date). */
function cashflow(y: number, qs: number[]): F[] {
  let ytd = 0;
  return qs.map((v, q) => {
    ytd += v;
    return { start: `${y}-01-01`, end: `${y}-${QE[q]}`, val: ytd, form: q === 3 ? "10-K" : "10-Q", filed: FILED(y, q) };
  });
}
const instants = (vals: number, days: string[]): F[] => days.map((end) => ({ end, val: vals, form: end.endsWith("12-31") ? "10-K" : "10-Q", filed: "2026-11-01" }));

const REV: Record<number, number[]> = { 2024: [100, 110, 120, 130], 2025: [140, 150, 160, 170], 2026: [180, 190, 200] };
const series = (f: (v: number) => number, kind: typeof income) => Object.entries(REV).flatMap(([y, qs]) => kind(Number(y), qs.map((v) => f(v) * M)));
const QUARTER_ENDS = Object.entries(REV).flatMap(([y, qs]) => qs.map((_, q) => `${y}-${QE[q]}`));

function fixture() {
  const revenue = series((v) => v, income);
  // A restatement: the second quarter of 2025, filed at 150 and restated at 155 a year later.
  revenue.push({ start: "2025-04-01", end: "2025-06-30", val: 155 * M, form: "10-Q", filed: "2026-08-01" });
  // An 8-K figure is not a 10-Q or 10-K and is left out.
  revenue.push({ start: "2026-07-01", end: "2026-09-30", val: 999 * M, form: "8-K", filed: "2026-10-20" });
  return {
    cik: 1234,
    entityName: "Example Widgets Inc",
    facts: {
      dei: {
        EntityCommonStockSharesOutstanding: { units: { shares: [{ end: "2026-07-25", val: 10.2 * M, form: "10-Q", filed: "2026-08-01" }, { end: "2026-10-25", val: 10 * M, form: "10-Q", filed: "2026-11-01" }] } },
      },
      "us-gaap": {
        // The old revenue tag: whole years before the switch, and one quarter the new tag also covers (the new tag wins).
        SalesRevenueNet: {
          units: {
            USD: [
              { start: "2021-01-01", end: "2021-12-31", val: 300 * M, form: "10-K", filed: "2022-02-15" },
              { start: "2022-01-01", end: "2022-12-31", val: 340 * M, form: "10-K", filed: "2023-02-15" },
              { start: "2023-01-01", end: "2023-12-31", val: 400 * M, form: "10-K", filed: "2024-02-15" },
              { start: "2024-01-01", end: "2024-03-31", val: 1 * M, form: "10-Q", filed: "2024-05-01" },
            ],
          },
        },
        Revenues: { units: { USD: revenue } },
        GrossProfit: { units: { USD: series((v) => v * 0.4, income) } },
        OperatingIncomeLoss: { units: { USD: series((v) => v * 0.2, income) } },
        NetIncomeLoss: { units: { USD: series((v) => v * 0.1, income) } },
        EarningsPerShareDiluted: { units: { "USD/shares": series((v) => v / 100 / M, income) } },
        WeightedAverageNumberOfDilutedSharesOutstanding: { units: { shares: series(() => 10, income) } },
        NetCashProvidedByUsedInOperatingActivities: { units: { USD: series((v) => v * 0.25, cashflow) } },
        PaymentsToAcquirePropertyPlantAndEquipment: { units: { USD: series((v) => v * 0.05, cashflow) } },
        CashAndCashEquivalentsAtCarryingValue: { units: { USD: instants(50 * M, QUARTER_ENDS) } },
        LongTermDebtNoncurrent: { units: { USD: instants(80 * M, QUARTER_ENDS) } },
        LongTermDebtCurrent: { units: { USD: instants(20 * M, QUARTER_ENDS) } },
        Assets: { units: { USD: instants(500 * M, QUARTER_ENDS) } },
        StockholdersEquity: { units: { USD: instants(200 * M, QUARTER_ENDS) } },
        // A balance-sheet figure wrongly given a period is not a moment and is left out.
        CommonStockSharesOutstanding: { units: { shares: [{ start: "2026-07-01", end: "2026-09-30", val: 1, form: "10-Q", filed: "2026-11-01" }] } },
      },
    },
  };
}

const near = (a: number | null | undefined, b: number, msg?: string) => assert.ok(a != null && Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${msg ?? ""} ${a} != ${b}`);

test("the parser: eight quarters and four years, year-to-date totals split, Q4 = year minus nine months, restatements and tag switches", () => {
  const f = parseFundamentals(fixture());
  assert.equal(f.entity, "Example Widgets Inc");
  assert.deepEqual(f.quarters.map((q) => q.end), ["2024-12-31", "2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"]);
  assert.deepEqual(f.years.map((y) => y.end), ["2022-12-31", "2023-12-31", "2024-12-31", "2025-12-31"]);
  assert.deepEqual(f.years.map((y) => (y.revenue ?? 0) / M), [340, 400, 460, 620], "older years come from the old tag; the newer tag fills the rest");
  assert.deepEqual(f.quarters.map((q) => (q.revenue ?? 0) / M), [130, 140, 155, 160, 170, 180, 190, 200], "restated Q2 2025 is 155; the 8-K's 999 is ignored; Q4s are derived");
  assert.equal(f.tags.revenue, "Revenues");

  const q4 = f.quarters.find((q) => q.end === "2025-12-31")!;
  assert.equal(q4.form, "10-K");
  assert.ok(q4.derived.includes("revenue") && q4.derived.includes("epsDiluted"), "a fourth quarter is marked as worked out");
  near(q4.epsDiluted, 1.7);
  near(q4.netIncome, 17 * M);
  // Cash flow is filed year to date only: every quarter but the first is a subtraction.
  const q3 = f.quarters.find((q) => q.end === "2026-09-30")!;
  near(q3.operatingCashFlow, 50 * M);
  near(q3.capex, 10 * M);
  near(q3.freeCashFlow, 40 * M);
  assert.ok(q3.derived.includes("operatingCashFlow") && !q3.derived.includes("revenue"));
  assert.ok(!f.quarters.find((q) => q.end === "2026-03-31")!.derived.includes("operatingCashFlow"), "the first quarter's year to date is its three months");
  near(q3.dilutedShares, 10 * M, "averages are read for three months, never subtracted");
  assert.equal(q4.dilutedShares, null, "a fourth-quarter average is not filed and cannot be worked out by subtraction");

  near(q3.grossMargin, 0.4);
  near(q3.operatingMargin, 0.2);
  near(q3.netMargin, 0.1);
  // Balance sheet: moments matched by their day; total debt is long-term plus current.
  assert.equal(q3.cash, 50 * M);
  assert.equal(q3.totalDebt, 100 * M);
  assert.equal(q3.netDebt, 50 * M);
  assert.equal(q3.totalAssets, 500 * M);
  assert.equal(q3.equity, 200 * M);
  assert.equal(q3.sharesOutstanding, 10 * M, "the cover-page count dated after the quarter ended");
  assert.equal(f.years[0].cash, null, "no balance sheet on file for 2022: a dash, not a zero");

  assert.deepEqual([f.ttm.basis, f.ttm.end], ["four quarters", "2026-09-30"]);
  near(f.ttm.revenue, 740 * M);
  near(f.ttm.netIncome, 74 * M);
  near(f.ttm.eps, 7.4);
  near(f.ttm.freeCashFlow, 148 * M);
  assert.deepEqual(f.shares, { value: 10 * M, asOf: "2026-10-25", basis: "cover page" });
  assert.deepEqual(f.latest, { end: "2026-09-30", cash: 50 * M, totalDebt: 100 * M, netDebt: 50 * M, equity: 200 * M, totalAssets: 500 * M });
  assert.equal(f.filed, "2026-11-01");
  assert.ok(!JSON.stringify(f).includes("NaN"));
});

test("valuation: market value and ratios at a price; zero or negative bases are 'not meaningful', missing figures are missing", () => {
  const f = parseFundamentals(fixture());
  const v = valuation(f, 30);
  near(v.marketValue, 300 * M);
  near(v.priceToEarnings.value, 30 / 7.4);
  near(v.priceToSales.value, 300 / 740);
  near(v.priceToBook.value, 1.5);
  near(v.fcfYield.value, 148 / 300);

  const loss: Fundamentals = { ...f, ttm: { ...f.ttm, eps: -1.2, freeCashFlow: -10 * M, revenue: 0 }, latest: { ...f.latest!, equity: -5 * M } };
  const w = valuation(loss, 30);
  assert.deepEqual(w.priceToEarnings, { value: null, why: "not meaningful" });
  assert.deepEqual(w.priceToBook, { value: null, why: "not meaningful" });
  assert.deepEqual(w.priceToSales, { value: null, why: "not meaningful" });
  near(w.fcfYield.value, -10 / 300, "a negative cash flow over a positive market value is a negative yield");

  const none = valuation(f, null);
  assert.equal(none.marketValue, null);
  assert.deepEqual(none.priceToEarnings, { value: null, why: "missing" });
  assert.deepEqual(valuation(f, Number.NaN).priceToSales, { value: null, why: "missing" });
  assert.deepEqual(valuation(null, 30).priceToBook, { value: null, why: "missing" });
  assert.equal(safeDiv(1, 0), null);
  assert.equal(safeDiv(1, -2), null);
  assert.equal(safeDiv(null, 2), null);
  assert.equal(safeDiv(3, 2), 1.5);
});

test("the parser on odd input: never throws, never NaN; a fiscal year alone gives the twelve months; other debt tags", () => {
  for (const bad of [null, undefined, 3, "x", {}, { facts: null }, { facts: { "us-gaap": { Revenues: { units: { USD: [null, { val: "1" }, { start: "2025-01-01", end: "2025-03-31", val: Infinity, form: "10-Q" }] } } } } }]) {
    const f = parseFundamentals(bad);
    assert.equal(f.quarters.length + f.years.length, 0);
    assert.equal(f.ttm.basis, null);
    assert.equal(f.shares, null);
  }
  const yearOnly = parseFundamentals({
    facts: {
      "us-gaap": {
        Revenues: { units: { USD: [{ start: "2025-01-01", end: "2025-12-31", val: 400, form: "10-K", filed: "2026-02-01" }] } },
        CostOfRevenue: { units: { USD: [{ start: "2025-01-01", end: "2025-12-31", val: 300, form: "10-K", filed: "2026-02-01" }] } },
        DebtLongtermAndShorttermCombinedAmount: { units: { USD: [{ end: "2025-12-31", val: 70, form: "10-K", filed: "2026-02-01" }] } },
        LongTermDebtNoncurrent: { units: { USD: [{ end: "2025-12-31", val: 999, form: "10-K", filed: "2026-02-01" }] } },
        CommonStockSharesOutstanding: { units: { shares: [{ end: "2025-12-31", val: 8, form: "10-K", filed: "2026-02-01" }] } },
      },
    },
  });
  assert.deepEqual([yearOnly.ttm.basis, yearOnly.ttm.revenue], ["fiscal year", 400]);
  assert.equal(yearOnly.years[0].grossProfit, 100, "gross profit from revenue minus the cost of revenue when no gross profit is tagged");
  assert.equal(yearOnly.years[0].totalDebt, 70, "a combined debt figure is used as it is");
  assert.deepEqual(yearOnly.shares, { value: 8, asOf: "2025-12-31", basis: "balance sheet" });
  assert.equal(yearOnly.years[0].netMargin, null, "no net income: a dash");
});

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec("create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());");
  return (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never;
}

test("the loader: one facts request a day per symbol, the ticker list kept 30 days, unknown symbols, refusals pause every SEC read for a day", async () => {
  const sql = await memory();
  const now = Date.parse("2026-12-05T15:00:00Z");
  let tickerCalls = 0;
  const asked: string[] = [];
  const deps = {
    sql,
    tickers: async () => {
      tickerCalls += 1;
      return { WIDG: "0000001234", "BRK-B": "0001067983" };
    },
    factsJson: async (cik: string) => {
      asked.push(cik);
      return fixture();
    },
  };
  const v = await loadFundamentals("widg", 30, now, deps);
  assert.equal(v.status, "ok");
  assert.equal(v.symbol, "WIDG");
  assert.equal(v.note, null);
  near(v.valuation.marketValue, 300 * M);
  assert.equal(v.data!.quarters.length, 8);
  assert.deepEqual(asked, ["0000001234"], "one facts request for the view");
  const again = await loadFundamentals("WIDG", 31, now + 3 * 3600_000, deps);
  assert.equal(asked.length, 1, "kept a day");
  near(again.valuation.marketValue, 310 * M, "the ratios follow the price handed in");
  await loadFundamentals("WIDG", 30, now + 25 * 3600_000, deps);
  assert.equal(asked.length, 2, "read again after a day");
  assert.equal(tickerCalls, 1, "the CIK is kept with the figures, and the list for 30 days");
  await loadFundamentals("BRK.B", 30, now, deps);
  assert.equal(tickerCalls, 1, "another symbol is found in the kept list");
  assert.equal(asked[2], "0001067983");

  const nobody = await loadFundamentals("ZZZZ", 30, now, deps);
  assert.equal(nobody.status, "none");
  assert.match(nobody.note ?? "", /no entry for this symbol/);
  assert.equal(asked.length, 3, "no facts request for a symbol the SEC does not list");
  assert.equal((await loadFundamentals("bad symbol!", 30, now, deps)).status, "none");
  assert.equal(secSymbol(" brk.b "), "BRK-B");
  assert.equal(secSymbol("^GSPC"), null);

  // A facts file that holds nothing readable.
  const empty = await loadFundamentals("WIDG", 30, now, { sql: await memory(), tickers: deps.tickers, factsJson: async () => ({ facts: {} }) });
  assert.equal(empty.status, "none");
  assert.equal(empty.data, null);
  // A failed read: nothing kept yet, tried again after an hour, not before.
  let fails = 0;
  const failing = { sql: await memory(), tickers: deps.tickers, factsJson: async () => { fails += 1; return null; } };
  assert.equal((await loadFundamentals("WIDG", 30, now, failing)).status, "unread");
  await loadFundamentals("WIDG", 30, now + 10 * 60_000, failing);
  assert.equal(fails, 1);
  await loadFundamentals("WIDG", 30, now + 61 * 60_000, failing);
  assert.equal(fails, 2);

  // A refusal: written to the shared key, and nothing more is asked for a day, for any symbol.
  const sql2 = await memory();
  let n = 0;
  const refusing = { sql: sql2, tickers: deps.tickers, factsJson: async () => { n += 1; throw new SecRefused(429); } };
  const r = await loadFundamentals("WIDG", 30, now, refusing);
  assert.equal(r.paused, true);
  assert.match(r.note ?? "", /turned a request from this site down/);
  assert.equal((await kvGet<{ status: number }>(sql2, SEC_REFUSAL_KEY))?.status, 429);
  const tickersBefore = tickerCalls;
  const later = await loadFundamentals("BRK-B", 30, now + 3600_000, { ...refusing, tickers: deps.tickers });
  assert.equal(n, 1, "nothing asked while paused");
  assert.equal(tickerCalls, tickersBefore, "not even the ticker list");
  assert.equal(later.paused, true);
  await loadFundamentals("WIDG", 30, now + 25 * 3600_000, refusing);
  assert.equal(n, 2, "asked again a day later");

  // The older SEC check's own pause is honoured too (read, never written).
  const sql3 = await memory();
  await kvSet(sql3, "sec-pause", { until: new Date(now + 5 * 3600_000).toISOString(), status: 403 });
  assert.notEqual(await secPausedAt(sql3, now), null);
  assert.equal(await secPausedAt(sql3, now + 6 * 3600_000), null);
});

test("the request itself: nothing is asked without a declared contact; with one, a single companyfacts URL", async () => {
  const saved = { c: process.env.SEC_CONTACT, d: process.env.SEC_DATA };
  try {
    delete process.env.SEC_CONTACT;
    delete process.env.SEC_DATA;
    let calls = 0;
    const fake = (async () => { calls += 1; return new Response("{}"); }) as typeof fetch;
    assert.equal(await fetchCompanyFactsJson("0000001234", fake), null);
    assert.equal(calls, 0);
    process.env.SEC_CONTACT = "Test client ops@example.invalid";
    const urls: string[] = [];
    const ok = (async (url: string, init: RequestInit) => {
      urls.push(url);
      assert.match(String((init.headers as Record<string, string>)["User-Agent"]), /^PulseDesk /);
      return new Response(JSON.stringify(fixture()), { status: 200 });
    }) as unknown as typeof fetch;
    const json = await fetchCompanyFactsJson("0000001234", ok);
    assert.deepEqual(urls, ["https://data.sec.gov/api/xbrl/companyfacts/CIK0000001234.json"]);
    assert.equal(parseFundamentals(json).quarters.length, 8);
    const refused = (async () => new Response("no", { status: 403 })) as typeof fetch;
    await assert.rejects(fetchCompanyFactsJson("0000001234", refused), SecRefused);
    assert.equal(await fetchCompanyFactsJson("0000001234", (async () => new Response("", { status: 404 })) as typeof fetch), null);
  } finally {
    if (saved.c === undefined) delete process.env.SEC_CONTACT;
    else process.env.SEC_CONTACT = saved.c;
    if (saved.d === undefined) delete process.env.SEC_DATA;
    else process.env.SEC_DATA = saved.d;
  }
});
