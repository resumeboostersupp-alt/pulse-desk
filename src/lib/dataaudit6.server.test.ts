// dataaudit6: the server-side findings against an in-memory Postgres (PGLite, every migration applied). No network.
//
//   node --experimental-strip-types --test src/lib/dataaudit6.server.test.ts
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const flow = await import("./options-flow.server.ts");
const si = await import("./short-interest.server.ts");
const congress = await import("./congress-trades.server.ts");

async function db(): Promise<Sql> {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql;
  return sql;
}
const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;

test("G5 (M32): the Options tab's table says the reader is stopped when another Nasdaq reader's refusal stopped it", async () => {
  const sql = await db();
  // api.nasdaq.com refused the Under $10 reader (the shared record); the option-chain reader's own key is never written.
  await put(sql, "cheap-growth-refusal", { "api.nasdaq.com": { status: 403, at: "2026-12-08T15:00:00Z" } });
  await put(sql, flow.TODAY_KEY, { symbols: {}, confirmed: null });
  const view = await flow.loadFlowView(sql);
  assert.match(view.refused ?? "", /api\.nasdaq\.com refused/);
  assert.match(view.refused ?? "", /2026-12-08/);
});

test("G4 (M21): a company that files as a foreign issuer is marked 'US venues only' on the short-interest lists", async () => {
  const sql = await db();
  const meta = { date: "2026-11-28", firstSeen: "2026-12-04T00:00:00Z", lastRead: "2026-12-04T00:00:00Z", total: 3, nextOffset: 3, complete: true, kept: 3, backfilled: false };
  const prior = { ...meta, date: "2026-11-14" };
  await put(sql, "short-interest-index", { dates: [meta, prior], probes: {} });
  // [short, previous, adv, daysToCover, firstSeenSec, flags]
  await put(sql, "short-interest:2026-11-28", { CNQ: [7_250_000, 1_000_000, 2_000_000, 3.6, 1764806400, ""], AAPL: [130_000_000, 120_000_000, 50_000_000, 2.6, 1764806400, ""] });
  await put(sql, "short-interest:2026-11-14", { CNQ: [1_000_000, 900_000, 2_000_000, 0.5, 1764806400, ""], AAPL: [120_000_000, 110_000_000, 50_000_000, 2.4, 1764806400, ""] });
  await sql`insert into securities (security_id, kind, name, exchange, cik, first_seen, last_seen) values ('US-CNQ', 's', 'Canadian Natural Resources', 'N', '1017413', '2026-01-01', '2026-12-01'), ('US-AAPL', 's', 'Apple', 'Q', '320193', '2026-01-01', '2026-12-01')`;
  await sql`insert into security_ids (security_id, scheme, value, valid_from) values ('US-CNQ', 'yahoo', 'CNQ', '2026-01-01'), ('US-AAPL', 'yahoo', 'AAPL', '2026-01-01')`;
  await sql`insert into sec_filings (cik, accession, form, filed) values ('1017413', '0001-26-000001', '6-K', now()::date - 30), ('320193', '0002-26-000001', '10-Q', now()::date - 30)`;
  const load = await si.loadShortInterest(new Date());
  const cnq = load.board!.rises.find((r) => r.symbol === "CNQ")!;
  const aapl = load.board!.rises.find((r) => r.symbol === "AAPL")!;
  assert.equal(cnq.foreign, true);
  assert.ok(!aapl.foreign);
});

test("G2 (D6 left open): a trade price read before a split is divided by it even after a later column moved priced_at", async () => {
  const sql = await db();
  await sql`insert into congress_filings (doc_id, year, filer_last, filer_first, state_dst, filing_date, status, rows) values ('D1', 2026, 'Doe', 'Jane', 'CA01', '2026-12-01', 'text', 1)`;
  // px_trade read 12-01 (pre-split basis, 100); px_disclosed read 12-20 (post-split basis, 52); a 2-for-1 on 12-10.
  await sql`insert into congress_trades (doc_id, n, filer, state_dst, filing_date, owner, asset, ticker, asset_type, tx, tx_date, amount, px_trade, px_trade_at, px_disclosed, px_disclosed_at, px_disclosed_day, priced_at)
    values ('D1', 1, 'Jane Doe', 'CA01', '2026-12-01', 'self', 'Zed Corp', 'ZED', 'stock', 'P', '2026-11-20', '$1,001 - $15,000', 100, '2026-12-01T21:30:00Z', 52, '2026-12-20T21:30:00Z', '2026-12-18', '2026-12-20T21:30:00Z')`;
  await sql`insert into marketstack_splits (symbol, day, factor) values ('ZED', '2026-12-10', 2)`;
  congress.forgetViews();
  const built = await congress.buildViews(sql, Date.parse("2026-12-21T15:00:00Z"));
  const v = built.views.find((x) => x.ticker === "ZED")!;
  assert.equal(v.pxTrade, 50);
  assert.equal(v.pxDisclosed, 52);
});
