// The shipped 2022-2026 House record merged with what the collector stores: a report the database read wins, the
// record fills the rest; stocks-only, who-chose and late filters; one stock, one member, the summary windows; the
// SPY-at-trade fill; and the collector leaving reports the record holds alone. In-memory Postgres, no network.
//   node --experimental-strip-types --test src/lib/congress-history.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import { historyRecords, type HistoryData } from "./congress-history.ts";
import {
  INDEX_FEED,
  LEGISLATORS_FEED,
  buildViews,
  congressActivityFrom,
  collectCongressTrades,
  fillSpyTrade,
  forgetViews,
  loadCongressMemberFrom,
  loadCongressPageFrom,
  loadCongressStockFrom,
  loadCongressSummaryFrom,
  useHistory,
  type CollectOptions,
} from "./congress-trades.server.ts";

const NOW = Date.parse("2026-12-07T15:00:00Z");

/** A tiny record: report A (also read by the database), report B (record only), report C (a scanned paper filing). */
function fakeRecord(): HistoryData {
  return {
    builtAt: "2026-12-07T00:00:00Z",
    from: "2026-11-10",
    to: "2026-11-25",
    pricesTo: "2026-12-04",
    counts: { reports: 3, text: 2, scanned: 1, unreadable: 0, rows: 5 },
    filings: [
      ["20030001", 2026, "Hon. Jane Doe", "CA12", "2026-11-25", "D000001", "t"],
      ["20030002", 2026, "Hon. John Roe", "TX02", "2026-11-20", "R000002", "t"],
      ["8220003", 2026, "Hon. John Roe", "TX02", "2026-11-10", "R000002", "s"],
    ],
    members: { D000001: ["Jane Doe", "D"], R000002: ["John Roe", "R"] },
    assets: ["Apple Inc.", "Microsoft Corporation", "US Treasury Bill", "NVIDIA Corporation"],
    amounts: ["$1,001 - $15,000", "$15,001 - $50,000", "$1,000,001 - $5,000,000"],
    texts: ["Independent professionally managed account."],
    rows: [
      // Report A as the record has it (the database's copy must win).
      [0, 1, "s", 0, "AAPL", "ST", "s", "b", "2026-11-01", 0, -1, "o", -1, 200, 500, 210, "2026-11-26", 505],
      // Report B: an own buy, a managed sale filed late, a bond buy (no ticker), a spouse buy.
      [1, 1, "s", 3, "NVDA", "ST", "s", "b", "2026-11-03", 2, -1, "o", -1, 140, 501, 150, "2026-11-21", 506],
      [1, 2, "s", 1, "MSFT", "ST", "s", "s", "2026-09-01", 1, 0, "m", 0, 400, 480, 410, "2026-11-21", 506],
      [1, 3, "s", 2, null, null, "b", "b", "2026-11-05", 1, -1, "o", -1, null, null, null, null, null],
      [1, 4, "p", 0, "AAPL", "ST", "s", "b", "2026-11-04", 0, -1, "s", -1, 201, 502, 210, "2026-11-21", 506],
    ],
    seats: { "119": { D000001: [["HSBA", null]], R000002: [["HSIF", "Chair"]] } },
    seatDays: { "119": "2026-06-30" },
    committeeNames: { HSBA: "Financial Services", HSIF: "Energy and Commerce" },
  };
}

async function dbWithReportA() {
  const sql = await migratedDb();
  await sql`insert into congress_filings (doc_id, year, filer_last, filer_first, state_dst, filing_date, status, rows, bioguide) values ('20030001', 2026, 'Doe', 'Jane', 'CA12', '2026-11-25', 'text', 1, 'D000001')`;
  await sql`insert into congress_trades (doc_id, n, bioguide, filer, state_dst, filing_date, owner, asset, ticker, ticker_from, code, asset_type, tx, tx_date, amount, amount_lo, amount_hi, px_trade)
    values ('20030001', 1, 'D000001', 'Hon. Jane Doe', 'CA12', '2026-11-25', 'self', 'Apple Inc.', 'AAPL', 'report', 'ST', 'stock', 'buy', '2026-11-02', '$15,001 - $50,000', 15001, 50000, 199)`;
  return sql;
}

test("the record decodes to the database's row shape", () => {
  const rows = historyRecords(fakeRecord());
  assert.equal(rows.length, 5);
  const msft = rows.find((r) => r.ticker === "MSFT")!;
  assert.equal(msft.doc_id, "20030002");
  assert.equal(msft.tx, "sell");
  assert.equal(msft.who, "managed");
  assert.equal(msft.why, "Independent professionally managed account.");
  assert.equal(msft.amount_lo, 15001);
  assert.equal(msft.amount_hi, 50000);
  assert.equal(rows.find((r) => r.asset_type === "bond")!.ticker, null);
  assert.equal(rows.find((r) => r.owner === "spouse")!.who, "spouse");
});

test("a report the database read wins; the record fills the rest; stocks only by default with the hidden rows counted", async () => {
  useHistory(fakeRecord());
  forgetViews();
  const sql = await dbWithReportA();
  const b = await buildViews(sql, NOW);
  assert.equal(b.views.length, 5, "1 database row + 4 record rows from report B");
  const a = b.views.filter((v) => v.docId === "20030001");
  assert.equal(a.length, 1);
  assert.equal(a[0].source, "store");
  assert.equal(a[0].amount, "$15,001 - $50,000", "the database's copy, not the record's");
  assert.equal(a[0].member, "Jane Doe");
  assert.equal(b.views.filter((v) => v.source === "record").length, 4);
  assert.equal(b.meta.total.rows, 5);
  assert.equal(b.meta.total.buys, 4);
  assert.equal(b.meta.total.sales, 1);
  assert.equal(b.meta.record?.rows, 5);
  assert.equal(b.scanned.length, 1);
  assert.equal(b.scanned[0].docId, "8220003");
  // Mid-Congress seats from the record, and overlap worked out from them.
  const nvda = b.views.find((v) => v.ticker === "NVDA")!;
  assert.equal(nvda.seatsKind, "mid-Congress");
  assert.equal(nvda.party, "R");
  assert.ok(nvda.committees.includes("Energy and Commerce"));
  // The late sale: 80 days from trade to disclosure, 35 past the limit.
  const msft = b.views.find((v) => v.ticker === "MSFT")!;
  assert.equal(msft.lagDays, 80);
  assert.equal(msft.late, 35);
  assert.equal(msft.who, "managed");

  const page = await loadCongressPageFrom(sql, {}, NOW);
  assert.equal(page.total, 4, "the bond has no ticker: hidden by Stocks only");
  assert.equal(page.hidden, 1);
  assert.deepEqual(page.split, { own: 2, spouse: 1, joint: 0, child: 0, managed: 1 });
  const every = await loadCongressPageFrom(sql, { allAssets: true }, NOW);
  assert.equal(every.total, 5);
  assert.equal(every.hidden, 0);
  assert.equal((await loadCongressPageFrom(sql, { who: "managed" }, NOW)).total, 1);
  assert.equal((await loadCongressPageFrom(sql, { who: "spouse" }, NOW)).rows[0].ticker, "AAPL");
  const late = await loadCongressPageFrom(sql, { lateOnly: true }, NOW);
  assert.deepEqual(late.rows.map((r) => r.ticker), ["MSFT"]);
  const paged = await loadCongressPageFrom(sql, { limit: 2, offset: 2 }, NOW);
  assert.equal(paged.rows.length, 2);
  assert.equal(paged.total, 4);
  useHistory(null);
});

test("tabs28: one stock's page answers the same from its own rows as from the whole record", async () => {
  useHistory(fakeRecord());
  const sql = await dbWithReportA();
  const ask = async (whole: boolean) => {
    const out = [];
    for (const t of ["AAPL", "MSFT", "NVDA", "ZZZZ"]) {
      forgetViews();
      if (whole) await buildViews(sql, NOW);
      const page = await loadCongressPageFrom(sql, { ticker: t, limit: 100, panel: true }, NOW);
      out.push({ t, rows: page.rows, total: page.total, split: page.split, leans: page.leans, year: page.thisYear, stock: await loadCongressStockFrom(sql, t, NOW), act: await congressActivityFrom(sql, [t], 90, NOW) });
    }
    return out;
  };
  const own = await ask(false);
  assert.deepEqual(own, await ask(true));
  assert.equal(own[0].total, 2, "AAPL: the database's row and report B's; report A's shipped copy is not counted twice");
  // What a stock's rows left behind is never taken for the whole record.
  forgetViews();
  await loadCongressStockFrom(sql, "AAPL", NOW);
  assert.equal((await loadCongressPageFrom(sql, {}, NOW)).total, 4);
  assert.equal((await loadCongressPageFrom(sql, { ticker: "AAPL" }, NOW)).members.length > 1, true, "the tab's own ticker filter keeps every member in its list");
  useHistory(null);
});

test("one stock and one member from every stored trade", async () => {
  useHistory(fakeRecord());
  forgetViews();
  const sql = await dbWithReportA();
  const s = await loadCongressStockFrom(sql, "aapl", NOW);
  assert.equal(s.ticker, "AAPL");
  assert.equal(s.total, 2);
  assert.equal(s.buys, 2);
  assert.equal(s.members.length, 2);
  assert.deepEqual(s.marks, [
    { day: "2026-11-20", buys: 1, sells: 0 },
    { day: "2026-11-25", buys: 1, sells: 0 },
  ]);
  assert.equal(s.split.spouse, 1);
  const m = await loadCongressMemberFrom(sql, "R000002", NOW);
  assert.ok(m);
  assert.equal(m.name, "John Roe");
  assert.equal(m.trades, 4);
  assert.equal(m.buys, 3);
  assert.equal(m.sells, 1);
  assert.equal(m.late, 1);
  assert.equal(m.managedShare, 0.25);
  assert.equal(m.committees[0].short, "Energy and Commerce");
  assert.equal(await loadCongressMemberFrom(sql, "X000000", NOW), null);
  useHistory(null);
});

test("the summary: most bought over 30 and 90 days by members and by amount, and the late filers", async () => {
  useHistory(fakeRecord());
  forgetViews();
  const sql = await dbWithReportA();
  const s = await loadCongressSummaryFrom(sql, { days: 90, now: NOW });
  assert.deepEqual(s.windows.map((w) => w.days), [30, 90]);
  const w30 = s.windows[0];
  assert.equal(w30.from, "2026-11-07");
  assert.equal(w30.trades, 4);
  assert.equal(w30.byMembers.bought[0].ticker, "AAPL", "two members bought AAPL");
  assert.equal(w30.byAmount.bought[0].ticker, "NVDA", "the $1M-$5M buy leads by amount");
  assert.equal(w30.byMembers.sold[0].ticker, "MSFT");
  assert.equal(s.late.members, 1);
  assert.equal(s.late.rows[0].name, "John Roe");
  assert.equal(s.late.rows[0].maxLate, 35);
  assert.equal(s.split.managed, 1);
  assert.equal(s.split.own, 3);
  useHistory(null);
});

test("SPY at the trade date is filled once for rows priced without it", async () => {
  useHistory(null);
  forgetViews();
  const sql = await dbWithReportA();
  const days = ["2026-10-30", "2026-11-02", "2026-11-03"];
  const asked: string[][] = [];
  const spark = async (symbols: string[]) => {
    asked.push(symbols);
    return new Map([["SPY", { days, closes: [600, 601.5, 603] }]]);
  };
  const note = await fillSpyTrade(sql, spark, () => NOW);
  assert.deepEqual(asked, [["SPY"]]);
  assert.match(note, /filled on 1 of 1 rows/);
  const [row] = await sql<{ spy_trade: number }>`select spy_trade from congress_trades where doc_id = '20030001'`;
  assert.equal(Number(row.spy_trade), 601.5);
  assert.equal(await fillSpyTrade(sql, spark, () => NOW), "", "nothing left to fill");
});

test("the collector does not ask the House for a report the record already holds", async () => {
  useHistory(fakeRecord());
  forgetViews();
  const sql = await migratedDb();
  const at = new Date(NOW).toISOString();
  await sql`insert into kv (key, value, at) values (${INDEX_FEED}, ${JSON.stringify({ read: at, at: NOW, years: [2025, 2026], listed: 0 })}::jsonb, ${at}), (${LEGISLATORS_FEED}, ${JSON.stringify({ read: at, at: NOW, members: [] })}::jsonb, ${at})`;
  await sql`insert into congress_filings (doc_id, year, filer_last, filer_first, state_dst, filing_date) values ('20030002', 2026, 'Roe', 'John', 'TX02', '2026-11-20'), ('20039999', 2026, 'New', 'Ann', 'NY01', '2026-12-04')`;
  const calls: string[] = [];
  const fetchImpl = (async (url: string) => {
    calls.push(url);
    return new Response("", { status: 404 });
  }) as unknown as NonNullable<CollectOptions["fetchImpl"]>;
  const note = await collectCongressTrades(sql, { fetchImpl, spark: async () => new Map(), gapMs: 0, now: () => NOW });
  assert.match(note, /1 listed reports already in the shipped 2022-2026 record/);
  assert.ok(!calls.some((u) => u.includes("20030002")), "the record's report is not fetched");
  assert.ok(calls.some((u) => u.includes("20039999.pdf")), "a new report still is");
  const st = await sql<{ doc_id: string; status: string }>`select doc_id, status from congress_filings order by doc_id`;
  assert.deepEqual(
    st.map((r) => [r.doc_id, r.status]),
    [
      ["20030002", "history"],
      ["20039999", "missing"],
    ],
  );
  useHistory(null);
});

test("the shipped record itself: 2022 to now, buys and sales, every row decodable", async () => {
  const { congressHistory: d } = await import("./congress-history-data.ts");
  const rows = historyRecords(d);
  assert.equal(rows.length, d.counts.rows);
  assert.ok(rows.length > 20_000, `${rows.length} rows`);
  assert.ok(d.from <= "2022-01-31" && d.to >= "2026-11-01", `${d.from} to ${d.to}`);
  const buys = rows.filter((r) => r.tx === "buy").length;
  const sales = rows.filter((r) => r.tx === "sell" || r.tx === "partial sale").length;
  assert.ok(buys > 9_000 && sales > 9_000, `${buys} buys, ${sales} sales`);
  const docs = new Set(d.filings.map((f) => f[0]));
  assert.equal(docs.size, d.filings.length, "one entry per report");
  for (const r of rows) {
    assert.ok(r.doc_id && r.filing_date >= "2022-01-01" && r.amount !== undefined);
    assert.ok(["own", "spouse", "joint", "child", "managed"].includes(r.who));
    if (r.who === "managed") assert.ok(r.why, `${r.doc_id}:${r.n} managed without the words that say so`);
  }
});
