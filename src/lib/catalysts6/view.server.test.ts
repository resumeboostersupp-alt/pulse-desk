// The Catalysts view's catalysts6 additions against an in-memory database with every migration applied: earnings past
// 45 days from the stored calendar, ex-dividend days (declared held back while Marketstack's gate is shut, the rhythm
// estimate shown), lock-ups from the IPO tables, and the past results moves and filing links. No network.
//
//   node --experimental-strip-types --test src/lib/catalysts6/view.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { moreEvents, enrich } = await import("./view.server.ts");

const TODAY = "2026-12-14";
const UNTIL = "2027-03-14";

test("moreEvents: whole earnings calendar, ex-dividend from the estimate and declared (shown before the comparison, labelled), lock-ups from the IPO tables", async () => {
  const sql = await migratedDb();
  const cal = { source: "Alpha Vantage earnings calendar", readAt: "2026-12-14T09:00:00Z", days: { "2027-02-26": { at: "x", ok: true, rows: [["NKE", "a", null, null], ["ZZZZ", "b", null, null]] }, "2026-12-16": { at: "x", ok: true, rows: [["HAVE", "a", null, null]] } } };
  await sql`insert into kv (key, value, at) values ('catalysts-calendar', ${JSON.stringify(cal)}::jsonb, now())`;
  await sql`insert into kv (key, value, at) values ('dividends-view', ${JSON.stringify({ rows: [{ s: "KO", nextEst: "2027-03-01", freq: "quarterly", variable: false, lastAmt: 0.51, lastDay: "2026-11-28" }] })}::jsonb, now())`;
  await sql`insert into marketstack_dividends (symbol, ex_day, amount) values ('PEP', '2027-01-05', 1.42)`;
  await sql`insert into ipo_companies (cik, company, ticker, priced, accession, ipo, checked_at) values ('1', 'Newco Inc', 'NEWC', '2026-07-01', '0000000001-26-000001', true, now())`;
  const listed = new Set(["NKE", "HAVE", "KO", "PEP", "NEWC"]);
  const got = await moreEvents(sql, { today: TODAY, until: UNTIL, have: [{ date: "2026-12-16", symbol: "HAVE", kind: "earnings", title: "", confidence: "estimated", source: "", url: null }], listed: (s) => listed.has(s) });
  const keys = got.events.map((e) => `${e.kind}:${e.symbol}:${e.date}:${e.confidence}`).sort();
  assert.deepEqual(keys, ["earnings:NKE:2027-02-26:estimated", "ex-dividend:KO:2027-03-01:estimated", "ex-dividend:PEP:2027-01-05:declared", "lockup:NEWC:2026-12-28:estimated"]);
  // stocks6 (owner 2026-12-14): figures not yet compared are shown, labelled "Marketstack, not yet cross-checked".
  assert.equal(got.counts.divHeld, 0, "PEP's declared date is shown before Marketstack's comparison");
  assert.equal(got.counts.earningsExtra, 1);
  assert.equal(got.counts.avThrough, "2027-02-26");
});

test("enrich: past results moves as sizes and the filing links, from the stored filing list and closes", async () => {
  const sql = await migratedDb();
  await sql`insert into securities (security_id, kind, cik, first_seen, last_seen) values ('s1', 's', '320193', '2020-01-01', '2026-12-14')`;
  await sql`insert into security_ids (security_id, scheme, value, valid_from) values ('s1', 'yahoo', 'AAPL', '2020-01-01')`;
  await sql`insert into sec_filings (cik, accession, form, filed, items, primary_doc) values
    ('320193', '0000320193-26-000100', '8-K', '2026-10-30', '2.02,9.01', 'a8k.htm'),
    ('320193', '0000320193-26-000050', '8-K', '2026-07-30', '2.02', 'b8k.htm'),
    ('320193', '0000320193-26-000101', '10-K', '2026-10-31', '', 'k.htm')`;
  await sql`insert into closes_daily (symbol, day, close) values ('AAPL', '2026-10-29', 100), ('AAPL', '2026-11-02', 90), ('AAPL', '2026-07-29', 50), ('AAPL', '2026-07-31', 55)`;
  const row = { date: "2027-01-28", symbol: "AAPL", kind: "earnings" } as never;
  const got = (await enrich(sql, [row], TODAY)).get("AAPL")!;
  assert.equal(got.past!.n, 2);
  assert.deepEqual(got.past!.moves.map((m) => [m.day, Number(m.size.toFixed(3))]), [["2026-10-30", 0.1], ["2026-07-30", 0.1]]);
  assert.deepEqual(got.links.map((l) => l.label), ["Last results 8-K (2026-10-30)", "Latest 10-K (2026-10-31)", "All SEC filings"]);
});

test("filingUrl: a stored filing's own page, or null for anything malformed", async () => {
  const { filingUrl } = await import("../catalysts5/calendar.server.ts");
  assert.equal(filingUrl("0000320193", "0000320193-26-000100", "a8k.htm"), "https://www.sec.gov/Archives/edgar/data/320193/000032019326000100/a8k.htm");
  assert.equal(filingUrl("320193", "0000320193-26-000100", "../x"), "https://www.sec.gov/Archives/edgar/data/320193/000032019326000100/0000320193-26-000100-index.htm");
  assert.equal(filingUrl("320193", "bad", "a.htm"), null);
  assert.equal(filingUrl(null, "0000320193-26-000100"), null);
});
