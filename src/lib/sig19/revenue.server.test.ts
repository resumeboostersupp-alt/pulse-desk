// sig19 against an in-memory database with every migration applied: a copy read from the SEC and the copies already kept
// are both checked, every reader then sees "not known", the registered readings that must not move do not. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { parseFundamentals } from "../outside/sec-facts.ts";
import { valueFacts } from "../value/facts.ts";

aliasImports();
const S = await import("./revenue.server.ts");
const { loadFundamentals } = await import("../company-fundamentals.server.ts");
const { collectSecFigures, secFiguresFor, secFilingFor } = await import("../sec-figures.server.ts");
const { keptReports } = await import("../buys7/accel.server.ts");
const { growthCardFor } = await import("../growth-card.server.ts");
const { revenuePart } = await import("../audit29/revenue-part.server.ts");
type Db = Awaited<ReturnType<typeof migratedDb>>;

const NOW = Date.parse("2026-12-12T15:00:00Z");
type Row = { start: string; end: string; val: number; form: string; filed: string };
const QE = ["03-31", "06-30", "09-30", "12-31"], QS = ["01-01", "04-01", "07-01", "10-01"];
const flow = (v: number): Row[] => [2024, 2025, 2026].flatMap((y) => [0, 1, 2, 3].filter((q) => y < 2026 || q < 3).flatMap((q): Row[] => {
  const r = { start: `${y}-${QS[q]}`, end: `${y}-${QE[q]}`, val: v, form: q === 3 ? "10-K" : "10-Q", filed: q === 3 ? `${y + 1}-02-15` : `${y}-${["05", "08", "11"][q]}-01` };
  return q === 3 ? [r, { ...r, start: `${y}-01-01`, val: v * 4 }] : [r];
}));
const CONTRACT = "RevenueFromContractWithCustomerExcludingAssessedTax";
const file = (tags: Record<string, number>) => ({ entityName: "Made Up", facts: { dei: {}, "us-gaap": Object.fromEntries(Object.entries({ NetIncomeLoss: 40e6, NetCashProvidedByUsedInOperatingActivities: 60e6, ...tags }).map(([t, v]) => [t, { units: { USD: flow(v) } }])) } });
const RENT = file({ [CONTRACT]: 4e6, OperatingLeaseLeaseIncome: 96e6 }), SHOP = file({ [CONTRACT]: 100e6 });
const copy = (j: unknown, at = NOW - 3_600_000) => ({ at, ok: true, cik: "0001", data: parseFundamentals(j), value: valueFacts(j, "2026-12-01") });
const put = (sql: Db, key: string, v: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(v)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
const get = async (sql: Db, key: string) => { const [r] = await sql<{ value: any }>`select value from kv where key = ${key}`; return typeof r?.value === "string" ? JSON.parse(r.value) : r?.value; };
const ENDS = ["2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];
const figs = (v: number) => ({ readAt: "2026-12-01T00:00:00Z", status: "ok", figures: { quarters: ENDS.map((end) => ({ end, revenue: { lo: v, hi: v }, exact: true })) } });

test("the kept copies are worked through once from the store while the SEC is paused, and the registered inputs do not move", async () => {
  const sql = await migratedDb();
  await put(sql, "sec-fundamentals:RENTX", copy(RENT));
  await put(sql, "sec-fundamentals:SHOPX", copy(SHOP));
  await put(sql, "sec-fundamentals:TWO-B", copy(SHOP));
  await put(sql, "sec-fundamentals:NONEX", { at: NOW, ok: true, cik: null, data: null });
  await put(sql, "growth-any-figs:TWO.B", figs(300e6));
  await put(sql, "sec-refusal", { at: NOW - 1000, status: 403 });
  const before = await keptReports(sql, ["RENTX", "SHOPX"]);
  const partBefore = await revenuePart(sql, new Map());
  const note = await collectSecFigures(sql, { now: NOW, deps: { contact: true, wide: null } });
  assert.match(note, /paused/);
  assert.match(note, /4 kept copies checked for part-only revenue \(4 so far, 2 set aside\); all checked/);
  assert.equal((await get(sql, "sec-fundamentals:RENTX")).data.held.why, "cash");
  assert.equal((await get(sql, "sec-fundamentals:TWO-B")).data.held.why, "second source", "a share class is matched in either spelling");
  assert.deepEqual(await get(sql, "sec-fundamentals:SHOPX"), JSON.parse(JSON.stringify(copy(SHOP))), "a whole copy is not touched");
  assert.equal(await S.sweepCopies(sql), null, "done once");
  assert.deepEqual([...(await S.revenueHeld(sql, ["RENTX", "SHOPX", "TWO.B"]))].sort(), ["RENTX", "TWO.B"]);

  assert.deepEqual(await keptReports(sql, ["RENTX", "SHOPX"]), before, "buys7 reads the figures as filed");
  assert.deepEqual((await revenuePart(sql, new Map())).all, partBefore.all, "the audit counts what was filed");
  const seen = (await secFiguresFor(sql, ["RENTX"])).get("RENTX")!;
  assert.ok(seen.figures!.quarters.every((q) => q.revenue == null));
  assert.ok(seen.figures!.flows!.some((f) => f.ocf === 60e6), "cash stands");
  assert.equal((await secFilingFor(sql, ["RENTX"])).get("RENTX")!.newestEnd, "2026-09-30");
  const deps = { now: NOW, listed: async () => ({ kind: "s", etf: false, name: "Made Up" }), stories: async () => [] };
  const card = await growthCardFor("RENTX", { sql, deps });
  assert.equal(card!.row, null);
  assert.match(card!.why!, /^Revenue not known: the revenue read from its filings is below the cash it took/);

  const h = await S.heldCounts(sql, new Map([["RENTX", "Real Estate"]]));
  assert.deepEqual([h.copies, h.held, h.showSecondSource, h.byWhy, h.bySector], [3, 2, 1, { cash: 1, "second source": 1 }, { "Real Estate": 1, "not known": 1 }]);
  assert.doesNotMatch(JSON.stringify(h), /RENTX|TWO|SHOPX/);
});

test("audit30: a year its quarters do not add up to is set aside by the sweep, and the acceleration list still reads as filed", async () => {
  const sql = await migratedDb();
  // The nine months of 2025 were filed again at 120 after a sale; the year was not.
  const j = file({ [CONTRACT]: 100e6 }) as any, rows = j.facts["us-gaap"][CONTRACT].units.USD as Row[];
  j.facts["us-gaap"][CONTRACT].units.USD = [...rows.filter((r) => !(r.end === "2025-12-31" && r.start === "2025-10-01") && !(r.end === "2025-09-30")),
    { start: "2025-07-01", end: "2025-09-30", val: 40e6, form: "10-Q", filed: "2026-11-01" }, { start: "2025-01-01", end: "2025-09-30", val: 120e6, form: "10-Q", filed: "2026-11-01" }];
  const raw = copy(j);
  assert.equal(raw.data.quarters.find((q) => q.end === "2025-12-31")!.revenue, 280e6);
  await put(sql, "sec-fundamentals:SOLDX", raw);
  await put(sql, "sec-fundamentals:SHOPX", copy(SHOP));
  const before = await keptReports(sql, ["SOLDX", "SHOPX"]);
  assert.match((await S.sweepCopies(sql))!, /2 kept copies .* 1 set aside/);
  const got = await get(sql, "sec-fundamentals:SOLDX");
  assert.deepEqual([got.data.held.why, got.data.ttm.revenue], ["year", null]);
  assert.deepEqual(await keptReports(sql, ["SOLDX", "SHOPX"]), before);
  assert.deepEqual([...(await S.revenueHeld(sql, ["SOLDX", "SHOPX"]))], ["SOLDX"]);
  const h = await S.heldCounts(sql, new Map());
  assert.deepEqual([h.byWhy, h.quartersOnly], [{ year: 1 }, { copies: 0, twelveMonthsFromTheYear: 0 }]);
});

test("audit30: a year that is the twelve months is mended, the kept quarters still read as filed, and the newest quarter counts as read", async () => {
  const sql = await migratedDb();
  const c = copy(SHOP), four = c.data.quarters.slice(-4).map((q) => q.end);
  c.data.years = [{ ...c.data.years.at(-1)!, end: four[3], revenue: 300e6 }];
  await put(sql, "sec-fundamentals:FISCX", c);
  const before = await keptReports(sql, ["FISCX"]);
  await S.sweepCopies(sql);
  const got = await get(sql, "sec-fundamentals:FISCX");
  assert.deepEqual([got.data.held, got.data.ttm.revenue, got.data.quarters.at(-1).revenue], [undefined, 300e6, null]);
  assert.deepEqual(await keptReports(sql, ["FISCX"]), before);
  assert.equal((await secFilingFor(sql, ["FISCX"])).get("FISCX")!.newestEnd, four[3]);
  assert.deepEqual((await S.heldCounts(sql, new Map())).quartersOnly, { copies: 1, twelveMonthsFromTheYear: 1 });
  assert.equal((await revenuePart(sql, new Map())).all.copies, 1);
});

test("the sweep moves on in parts and leaves a copy written meanwhile alone", async () => {
  const sql = await migratedDb();
  for (const s of ["AAX", "BBX", "CCX"]) await put(sql, `sec-fundamentals:${s}`, copy(RENT));
  assert.match((await S.sweepCopies(sql, 2))!, /^2 kept copies .*2 set aside\)$/);
  assert.equal((await get(sql, "sec-fundamentals:CCX")).data.held, undefined);
  assert.match((await S.sweepCopies(sql, 2))!, /all checked$/);
  assert.equal((await get(sql, "sec-fundamentals:CCX")).data.held.why, "cash");
});

test("a copy read from the SEC is checked before it is kept", async () => {
  const sql = await migratedDb();
  await put(sql, "cheap-growth-figs:RENTX", figs(100e6));
  const deps = (j: unknown) => ({ sql, tickers: async () => ({ RENTX: "0001", SHOPX: "0002" }), factsJson: async () => j });
  const v = await loadFundamentals("RENTX", 10, NOW, deps(RENT));
  assert.equal(v.status, "ok");
  assert.equal(v.data!.held!.why, "cash");
  assert.deepEqual(v.data!.held!.other!.quarters.at(-1), ["2026-09-30", 100e6, 100e6]);
  assert.equal(v.valuation.priceToSales.value, null);
  const k = await get(sql, "sec-fundamentals:RENTX");
  assert.deepEqual([k.data.ttm.revenue, k.data.held.ttm, k.value.v], [null, 16e6, 2]);
  assert.equal(k.data.revTags.OperatingLeaseLeaseIncome.q["2026-09-30"], 96e6);
  assert.equal((await loadFundamentals("SHOPX", 10, NOW, deps(SHOP))).data!.held, undefined);
});

test("the corpus counts agreement before and after; the held-out half is only counted until it is ready", async () => {
  const sql = await migratedDb();
  const names = Array.from({ length: 12 }, (_, i) => `R${i}X`);
  for (const s of names) { await put(sql, `sec-fundamentals:${s}`, copy(RENT)); await put(sql, `growth-any-figs:${s}`, figs(100e6)); }
  await S.sweepCopies(sql);
  const work = names.filter((s) => !S.heldOut(s)).length;
  const c = await S.corpus(sql, new Map(names.map((s) => [s, "Real Estate"])));
  assert.deepEqual([c.comparable, c.withTags, c.ready], [12, 12, false]);
  assert.deepEqual(c.work.all, { compared: work, before: 0, after: work, better: work, worse: 0, noFigure: 0 });
  assert.deepEqual(c.work.chosen, { "Real Estate": { landlord: work } });
  assert.deepEqual(Object.keys(c.heldOut), ["compared", "note"]);
});

test("records already written are counted, not changed", async () => {
  const sql = await migratedDb();
  await put(sql, "sec-fundamentals:RENTX", copy(RENT));
  await S.sweepCopies(sql);
  const detail = { names: [["RENTX", "A", 1, 1, 1, 0], ["SHOPX", "A", 1, 1, 1, 0]] };
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, detail) values ('value1-month', 'stocks', '2026-12-01', now(), now(), ${JSON.stringify(detail)}::jsonb)`;
  const r = await S.recordsCount(sql);
  assert.deepEqual([r.companiesSetAside, r.records.map((x) => [x.kind, x.names, x.setAside])], [1, [["value1-month", 2, 1]]]);
  assert.deepEqual(await S.runSig19(sql, new URLSearchParams("step=x")), { ok: false, error: "step must be held, corpus or records" });
});
