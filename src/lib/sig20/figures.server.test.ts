// sig20 against an in-memory database with every migration applied: the copies already kept and a copy read from the SEC
// are both checked, the registered reading that must not move does not, and the counts name no company. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { parseFundamentals } from "../outside/sec-facts.ts";
import { valueFacts } from "../value/facts.ts";

aliasImports();
const { sweepCopies } = await import("../sig19/revenue.server.ts");
const { loadFundamentals } = await import("../company-fundamentals.server.ts");
const { keptReports } = await import("../buys7/accel.server.ts");
const { revenuePart } = await import("../audit29/revenue-part.server.ts");
const { wrongCounts } = await import("./figures.server.ts");

const NOW = Date.parse("2026-12-12T15:00:00Z");
type Row = { start: string; end: string; val: number; form: string; filed: string };
const QE = ["03-31", "06-30", "09-30", "12-31"], QS = ["01-01", "04-01", "07-01", "10-01"];
const flow = (v: number, year = 4): Row[] => [2024, 2025, 2026].flatMap((y) => [0, 1, 2, 3].filter((q) => y < 2026 || q < 3).flatMap((q): Row[] => {
  const r = { start: `${y}-${QS[q]}`, end: `${y}-${QE[q]}`, val: v, form: q === 3 ? "10-K" : "10-Q", filed: q === 3 ? `${y + 1}-02-15` : `${y}-${["05", "08", "11"][q]}-01` };
  return q === 3 ? [r, { ...r, start: `${y}-01-01`, val: v * year }] : [r];
}));
const SALES = "RevenueFromContractWithCustomerExcludingAssessedTax";
const file = (tags: Record<string, Row[]>) => ({ entityName: "Made Up", facts: { dei: {}, "us-gaap": Object.fromEntries(Object.entries({ [SALES]: flow(100e6), NetIncomeLoss: flow(10e6), NetCashProvidedByUsedInOperatingActivities: flow(12e6), ...tags }).map(([t, r]) => [t, { units: { USD: r } }])) } });
// Cash and profit whose quarters miss their year; sales whose nine months of 2025 were filed again after the year.
const nine = (v: number, filed: string): Row => ({ start: "2025-01-01", end: "2025-09-30", val: v, form: "10-Q", filed });
const BAD = file({ NetIncomeLoss: flow(10e6, 8), NetCashProvidedByUsedInOperatingActivities: flow(12e6, 9) });
const RESTATED = file({ [SALES]: [...flow(100e6).filter((r) => !(r.start === "2025-10-01")), nine(300e6, "2025-11-01"), nine(180e6, "2026-11-01"),
  ...[0, 1, 2].map((q): Row => ({ start: `2025-${QS[q]}`, end: `2025-${QE[q]}`, val: 60e6, form: "10-Q", filed: "2026-11-01" }))] });
const copy = (j: unknown) => ({ at: NOW - 3_600_000, ok: true, cik: "0001", data: parseFundamentals(j), value: valueFacts(j, "2026-12-01") });
type Db = Awaited<ReturnType<typeof migratedDb>>;
const put = (sql: Db, key: string, v: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(v)}::jsonb, now())`;
const get = async (sql: Db, s: string) => { const [r] = await sql<{ value: any }>`select value from kv where key = ${`sec-fundamentals:${s}`}`; return typeof r.value === "string" ? JSON.parse(r.value) : r.value; };

test("the kept copies are checked once, the registered list still reads as filed, and the counts name nobody", async () => {
  const sql = await migratedDb();
  await put(sql, "sec-fundamentals:BADX", copy(BAD));
  await put(sql, "sec-fundamentals:SOLDX", copy(RESTATED));
  await put(sql, "sec-fundamentals:FINEX", copy(file({})));
  const before = await keptReports(sql, ["BADX", "SOLDX", "FINEX"]), part = (await revenuePart(sql, new Map())).all;
  assert.match((await sweepCopies(sql))!, /3 kept copies .*all checked$/);
  const bad = await get(sql, "BADX"), sold = await get(sql, "SOLDX");
  assert.deepEqual([bad.data.ttm.netIncome, bad.data.ttm.operatingCashFlow, bad.data.ttm.revenue], [null, null, 400e6]);
  assert.deepEqual([sold.data.ttm.revenue, sold.data.held, sold.data.quarters.find((q: { end: string }) => q.end === "2025-12-31").revenue], [null, undefined, null]);
  assert.deepEqual(await get(sql, "FINEX"), JSON.parse(JSON.stringify(copy(file({})))));
  assert.deepEqual(await keptReports(sql, ["BADX", "SOLDX", "FINEX"]), before);
  assert.deepEqual((await revenuePart(sql, new Map())).all, part);
  const n = await wrongCounts(sql);
  assert.deepEqual([n.copies, n.withAFigureSetAsideOrMended, n.restated.sales], [3, 2, 1]);
  assert.deepEqual(n.byReason, { "netIncome: year": 1, "operatingCashFlow: year": 1, "revenue: restated": 1 });
  assert.deepEqual(n.newestNotKnown, { netIncome: 1, operatingCashFlow: 1, revenue: 1 });
  assert.deepEqual([n.valueCheckMet, n.stockBuysShown], [{ notABuyCall: true, withAMarkInAnyPeriod: 0, withANewestFigureNotKnown: 0 }, { names: 0, withAMarkInAnyPeriod: 0 }]);
  assert.doesNotMatch(JSON.stringify(n), /BADX|SOLDX|FINEX/);
});

test("a copy read from the SEC is checked before it is kept, and a later file that agrees shows the figures again", async () => {
  const sql = await migratedDb();
  const load = (j: unknown, at: number) => loadFundamentals("BADX", 10, at, { sql, tickers: async () => ({ BADX: "0001" }), factsJson: async () => j });
  assert.equal((await load(BAD, NOW)).data!.ttm.netIncome, null);
  assert.ok((await get(sql, "BADX")).data.wrong);
  const later = await load(file({}), NOW + 2 * 86_400_000);
  assert.deepEqual([later.data!.ttm.netIncome, later.data!.wrong], [40e6, undefined]);
});
