// growthCardFor against an in-memory database with every migration applied: a card built from SEC-filed quarters for a
// stock on no list, the one-line reasons, the queue a never-read company joins, and the "sec figures" step serving
// that queue first and keeping the asked-for card's evidence. No network.
//
//   node --experimental-strip-types --test src/lib/growth-card.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { CARD_QUEUE_KEY } from "./growth-card.ts";
import type { FundPeriod, Fundamentals } from "./outside/sec-facts.ts";

aliasImports();
const { growthCardFor, lastClose, queueCard } = await import("./growth-card.server.ts");
const { collectSecFigures } = await import("./sec-figures.server.ts");

type Db = Awaited<ReturnType<typeof migratedDb>>;
const NOW = Date.parse("2026-12-12T15:00:00Z");
const ENDS = ["2024-12-31", "2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];
const period = (end: string, revenue: number | null, over: Partial<FundPeriod> = {}): FundPeriod => ({
  end, form: "10-Q", revenue, grossProfit: revenue == null ? null : revenue * 0.35, operatingIncome: null, netIncome: null, epsDiluted: null, operatingCashFlow: -3e6, capex: null, freeCashFlow: null,
  cash: 24e6, totalDebt: 5e6, netDebt: null, totalAssets: null, equity: null, sharesOutstanding: end <= "2025-09-30" ? 100e6 : 125e6, dilutedShares: null, grossMargin: null, operatingMargin: null, netMargin: null, derived: [], ...over,
});
const funds = (revs: Array<number | null>, years: FundPeriod[] = []): Fundamentals => ({
  entity: "Made Up Corp", quarters: revs.map((v, i) => period(ENDS[ENDS.length - revs.length + i], v)), years,
  ttm: { end: null, basis: null, revenue: null, netIncome: null, eps: null, operatingCashFlow: null, freeCashFlow: null },
  shares: { value: 125e6, asOf: "2026-09-30", basis: "cover page" }, latest: { end: "2026-09-30", cash: 24e6, totalDebt: 5e6, netDebt: null, equity: null, totalAssets: null }, filed: "2026-11-05", tags: {},
});
const keep = (sql: Db, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
const deps = (listed: { kind: string; etf: boolean; name?: string } | null = { kind: "s", etf: false, name: "Made Up Corp - Common Stock" }) => ({ now: NOW, listed: async () => listed, stories: async () => [{ title: "Made Up Corp wins a contract", url: "https://example.com/a", date: "2026-12-10T12:00:00Z" }, { title: "An old story", url: "https://example.com/b", date: "2026-10-01T12:00:00Z" }] });

test("a stock on no list gets the whole card from its SEC-filed quarters", async () => {
  const sql = await migratedDb();
  await keep(sql, "sec-fundamentals:MADE", { at: NOW - 3600_000, ok: true, cik: "0001234567", data: funds([20e6, 21e6, 22e6, 23e6, 25e6, 27e6, 29e6, 32e6]) });
  await keep(sql, "day-quotes", { day: "2026-12-11", at: "2026-12-11T22:00:00Z", rows: { MADE: [4.2, 4.0, 900000] } });
  const card = await growthCardFor("made", { sql, name: "MADE", deps: deps() }); // a page that knows only the ticker
  assert.ok(card);
  assert.equal(card.status, "ok");
  assert.equal(card.why, null);
  assert.equal(card.symbol, "MADE");
  assert.equal(card.name, "Made Up Corp - Common Stock");
  assert.equal(card.source, "SEC filings (10-Q, 10-K)");
  assert.deepEqual([card.closeDay, card.row?.close], ["2026-12-11", 4.2]);
  assert.equal(card.small, true);
  assert.equal(card.quartersOnFile, 8);
  const r = card.row!;
  assert.equal(r.quarters.length, 8);
  assert.equal(r.facts?.latestEnd, "2026-09-30");
  assert.equal(r.facts?.revenue, 32e6);
  assert.equal(r.trend?.bars.length, 8);
  assert.equal(r.trend?.margins.length, 8, "gross margin from the same filings");
  assert.equal(r.trend?.ocf.length, 8);
  assert.equal(r.trend?.runway?.quarters, 8, "$24M of cash over a $3M quarterly outflow");
  assert.equal(r.trend?.dilution?.note, "shares +25% in a year", "from the SEC copy's own share counts");
  assert.equal(r.trend?.headlines.length, 1, "the news store's stories of the last 14 days");
  assert.equal(r.outlook?.cls, "ok");
  assert.equal(r.outlook?.badge, "did not pass");
  assert.equal(r.outlook?.rangeBadge, "passed");
  assert.match(r.summary, /^Revenue up 39% on a year ago/);
  assert.match(card.business ?? "", /^Latest quarter \(to 2026-09-30\) revenue \$32M, up 39% on a year ago · cash covers about 8 quarters at the latest quarter's burn · shares \+25% in a year\.$/);
  // The latest report's evidence has not been read: the company waits in the queue for it.
  assert.equal(card.queued, true);
  const [q] = await sql<{ value: Record<string, number> }>`select value from kv where key = ${CARD_QUEUE_KEY}`;
  assert.deepEqual(Object.keys(q.value), ["MADE"]);
});

test("priced at $42 with over $100 million of revenue, the card is read against all companies", async () => {
  const sql = await migratedDb();
  await keep(sql, "sec-fundamentals:BIGG", { at: NOW - 3600_000, ok: true, cik: "0007654321", data: funds([200e6, 210e6, 220e6, 230e6, 250e6, 270e6, 290e6, 320e6]) });
  await sql`insert into closes_daily (symbol, day, close, adj_factor, source) values ('BIGG', '2026-12-10', 21, 2, 'yahoo-spark'), ('BIGG', '2026-12-09', 20, 2, 'yahoo-spark')`;
  assert.deepEqual(await lastClose(sql, "BIGG"), { close: 42, day: "2026-12-10", source: "the stored daily closes" });
  const card = await growthCardFor("BIGG", { sql, name: "Big Growth Inc", deps: deps(null) });
  assert.equal(card?.status, "ok");
  assert.equal(card?.name, "Big Growth Inc", "the page's own name for the company wins");
  assert.equal(card?.small, false);
  assert.match(card?.row?.outlook?.rangeBadgeTitle ?? "", /on all companies/);
});

test("a company never read says figures are being fetched and joins the queue; nothing is fetched here", async () => {
  const sql = await migratedDb();
  const card = await growthCardFor("NEWCO", { sql, deps: deps() });
  assert.equal(card?.status, "unread");
  assert.equal(card?.row, null);
  assert.match(card?.why ?? "", /^Figures being fetched/);
  assert.equal(card?.queued, true);
  const [q] = await sql<{ value: Record<string, number> }>`select value from kv where key = ${CARD_QUEUE_KEY}`;
  assert.deepEqual(Object.keys(q.value), ["NEWCO"]);
  // A second look does not move it back in the line.
  const at = q.value.NEWCO;
  await growthCardFor("NEWCO", { sql, deps: { ...deps(), now: NOW + 60_000 } });
  const [q2] = await sql<{ value: Record<string, number> }>`select value from kv where key = ${CARD_QUEUE_KEY}`;
  assert.equal(q2.value.NEWCO, at);
});

test("funds, foreign filers and symbols the SEC does not list say why and are not queued", async () => {
  const sql = await migratedDb();
  const fund = await growthCardFor("FUNDX", { sql, deps: deps({ kind: "f", etf: true }) });
  assert.deepEqual([fund?.status, fund?.queued, /is a fund/.test(fund?.why ?? "")], ["no-quarters", false, true]);
  await keep(sql, "sec-fundamentals:ADRX", { at: NOW - 3600_000, ok: true, cik: "0000000042", data: { ...funds([]), years: [period("2025-12-31", 900e6, { form: "20-F" })] } });
  const adr = await growthCardFor("ADRX", { sql, deps: deps({ kind: "a", etf: false }) });
  assert.deepEqual([adr?.status, adr?.queued], ["no-quarters", false]);
  assert.match(adr?.why ?? "", /files yearly figures only/);
  await keep(sql, "sec-fundamentals:NOCIK", { at: NOW - 3600_000, ok: true, cik: null, data: null });
  const none = await growthCardFor("NOCIK", { sql, deps: deps(null) });
  assert.deepEqual([none?.status, none?.queued], ["no-quarters", false]);
  assert.match(none?.why ?? "", /Not on the SEC's list/);
  assert.equal(await growthCardFor("BTC-USD", { sql, deps: deps() }), null, "not a stock symbol");
  const rows = await sql<{ n: number }>`select count(*)::int as n from kv where key = ${CARD_QUEUE_KEY}`;
  assert.equal(rows[0].n, 0);
});

test("a company with cash figures but no revenue still gets a card; three quarters say it cannot be judged yet", async () => {
  const sql = await migratedDb();
  await keep(sql, "sec-fundamentals:PRER", { at: NOW - 3600_000, ok: true, cik: "0000000077", data: funds([null, null, null, null, null, null]) });
  const pre = await growthCardFor("PRER", { sql, deps: deps() });
  assert.equal(pre?.status, "ok");
  assert.equal(pre?.row?.facts, null);
  assert.equal(pre?.quartersOnFile, 0);
  assert.match(pre?.business ?? "", /^No revenue figure on file/);
  await keep(sql, "sec-fundamentals:IPOO", { at: NOW - 3600_000, ok: true, cik: "0000000078", data: funds([5e6, 6e6, 7e6]) });
  const ipo = await growthCardFor("IPOO", { sql, deps: deps() });
  assert.equal(ipo?.quartersOnFile, 3);
  assert.equal(ipo?.row?.outlook?.cls, "too-few");
  assert.equal(ipo?.queued, false, "no evidence is wanted for a company that cannot be judged yet");
});

test("the sec figures step reads asked-for companies first, keeps their evidence and takes them out of the queue", async () => {
  const sql = await migratedDb();
  await queueCard(sql, "ASKED", NOW - 60_000);
  await queueCard(sql, "LATER", NOW - 30_000);
  const q = (start: string, end: string, val: number, filed: string) => ({ start, end, val, form: "10-Q", filed, accn: "0001234567-26-000123", fy: 2026, fp: "Q3" });
  const bal = (end: string, val: number) => ({ end, val, form: "10-Q", filed: "2026-11-05", accn: "0001234567-26-000123" });
  const spans: Array<[string, string]> = [["2025-07-01", "2025-09-30"], ["2025-10-01", "2025-12-31"], ["2026-01-01", "2026-03-31"], ["2026-04-01", "2026-06-30"], ["2026-07-01", "2026-09-30"]];
  const facts = { cik: 1234567, entityName: "Asked Corp", facts: { "us-gaap": { Revenues: { units: { USD: spans.map(([s, e], i) => q(s, e, [20e6, 22e6, 24e6, 26e6, 30e6][i], i === 4 ? "2026-11-05" : "2026-08-05")) } }, ContractWithCustomerLiabilityCurrent: { units: { USD: [bal("2025-09-30", 5e6), bal("2026-09-30", 9e6)] } } } } };
  const asked: string[] = [];
  const note = await collectSecFigures(sql, {
    now: NOW,
    deps: { contact: true, onLists: ["BOARD", "CARD"], cheap: ["CARD"], universe: ["BIG"], pauseMs: 0, read: async (s) => { asked.push(s); return s === "ASKED" ? { paused: false, status: "ok", raw: facts } : s === "LATER" ? { paused: false, status: "error" } : { paused: false, status: "ok" }; } },
  });
  assert.deepEqual(asked, ["ASKED", "LATER", "CARD", "BOARD", "BIG"], "the asks first, oldest first");
  assert.match(note, /; 1 asked-for company served, 1 waiting; wide list waits for the first day.s listing$/);
  const [kept] = await sql<{ value: { period: string } }>`select value from kv where key = 'revgrowth-evidence:ASKED'`;
  assert.equal(kept.value.period, "2026-09-30");
  const [left] = await sql<{ value: Record<string, number> }>`select value from kv where key = ${CARD_QUEUE_KEY}`;
  assert.deepEqual(Object.keys(left.value), ["LATER"], "a read that did not answer stays asked");
});

test("a company whose only quarter is twelve years old gets no latest-quarter reading, on its page or in a table", async () => {
  // Alibaba's shape (owner 2026-12-12): one quarter from its 2014 listing papers, yearly reports (20-F) ever since.
  const sql = await migratedDb();
  const old = period("2014-06-30", 2.5e9, { operatingCashFlow: 1e9, cash: 9e9, form: "F-1" });
  const data = { ...funds([]), entity: "Yearly Filer Ltd", quarters: [old], years: [period("2025-03-31", 130e9, { form: "20-F" }), period("2026-03-31", 140e9, { form: "20-F" })] };
  await keep(sql, "sec-fundamentals:YRLY", { at: NOW - 3600_000, ok: true, cik: "0001577552", data });
  await keep(sql, "day-quotes", { day: "2026-12-11", at: "2026-12-11T22:00:00Z", rows: { YRLY: [8.4, 8.1, 900000] } });
  const card = await growthCardFor("YRLY", { sql, deps: deps({ kind: "a", etf: false, name: "Yearly Filer Ltd - ADS" }) });
  assert.ok(card);
  assert.equal(card.status, "no-quarters");
  assert.equal(card.row, null, "no revenue, burn, runway or growth reading from that quarter");
  assert.equal(card.business, null);
  assert.equal(card.queued, false, "there is nothing newer for the SEC step to read");
  assert.match(card.why ?? "", /^No recent quarterly figures: the last quarter on file ended 2014-06-30; this company files yearly \(a foreign company on form 20-F or 40-F/);
  assert.doesNotMatch(JSON.stringify(card), /Latest quarter|no cash burn/);
  // The table loader assembles the same way.
  const { growthCardsFor } = await import("./growth-card.server.ts");
  const many = await growthCardsFor(sql, [{ symbol: "YRLY", name: "Yearly Filer Ltd" }], { now: NOW });
  assert.equal(many.get("YRLY")?.card.row, null);
  assert.match(many.get("YRLY")?.card.why ?? "", /^No recent quarterly figures/);
  // A quarterly filer whose newest quarter is two quarters back keeps its card.
  await keep(sql, "sec-fundamentals:LATE", { at: NOW - 3600_000, ok: true, cik: "0001000001", data: { ...funds([20e6, 21e6, 22e6, 23e6, 25e6, 27e6, 29e6, null]) } });
  const late = await growthCardFor("LATE", { sql, deps: deps() });
  assert.equal(late?.status, "ok");
  assert.equal(late?.row?.facts?.latestEnd, "2026-06-30");
});
