// The ticker profile, run against an in-memory Postgres (PGlite): sector and peers from the stock list file, and past
// halts, House trades and unusual-options days from the stores their own readers write. No network.
//
//   node --experimental-strip-types --test src/lib/ticker-profile.server.test.ts
import { closeAfter } from "./test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { loadTickerProfileFrom, peersOf } from "./ticker-profile.server.ts";

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table congress_trades (doc_id text, n int, ticker text, tx text, tx_date date, filing_date date not null, filer text not null, amount text not null);`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

test("peers: same industry by size, topped up from the sector when the industry is thin", () => {
  const m = [
    { s: "AAA", n: "A", sec: "Tech", ind: "Chips", cap: 10 },
    { s: "BBB", n: "B", sec: "Tech", ind: "Chips", cap: 30 },
    { s: "CCC", n: "C", sec: "Tech", ind: "Chips", cap: 20 },
    { s: "DDD", n: "D", sec: "Tech", ind: "Chips", cap: 5 },
    { s: "EEE", n: "E", sec: "Tech", ind: "Software", cap: 50 },
  ];
  const p = peersOf("AAA", m);
  assert.equal(p.from, "industry");
  assert.deepEqual(p.peers.map((x) => x.symbol), ["BBB", "CCC", "DDD"]);
  assert.equal(p.peers[0].cap, 30e6, "Nasdaq's millions become dollars");
  const e = peersOf("EEE", m);
  assert.equal(e.from, "sector");
  assert.deepEqual(e.peers.map((x) => x.symbol), ["BBB", "CCC", "AAA", "DDD"]);
  assert.deepEqual(peersOf("ZZZ", m), { peers: [], from: null });
});

test("profile reads the stock list and every past event, and each part fails on its own", async () => {
  const sql = await memoryDb();
  const now = Date.parse("2026-12-07T15:00:00Z");
  await sql`insert into estimates (kind, subject, slot, due_at, detail) values ('halt', 'AAPL', '2026-11-03T10:15:00', now(), '{}'::jsonb), ('halt', 'MSFT', '2026-11-04T10:15:00', now(), '{}'::jsonb), ('halt', 'AAPL', '2023-01-03T10:15:00', now(), '{}'::jsonb)`;
  await sql`insert into congress_trades values ('d1', 1, 'AAPL', 'buy', '2026-10-01', '2026-10-20', 'Doe, Jane', '$1,001 - $15,000'), ('d1', 2, 'AAPL', 'sell', null, '2026-11-20', 'Roe, Rob', '$15,001 - $50,000'), ('d2', 1, 'MSFT', 'buy', '2026-10-01', '2026-10-20', 'Doe, Jane', '$1,001 - $15,000')`;
  await sql`insert into kv (key, value) values ('options-unusual-day:2026-12-01', ${JSON.stringify({ rows: [{ symbol: "AAPL", type: "C" }, { symbol: "NVDA" }] })}::jsonb), ('options-unusual-day:2026-12-02', ${JSON.stringify({ rows: [{ symbol: "NVDA" }] })}::jsonb)`;
  const p = await loadTickerProfileFrom(sql, "aapl", now);
  assert.equal(p.symbol, "AAPL");
  assert.equal(p.sector, "Technology");
  assert.equal(p.sectorFund, "XLK");
  assert.ok(p.cap && p.cap > 1e11 && p.capAt && p.capLast);
  assert.ok(p.peers.length > 0 && !p.peers.some((x) => x.symbol === "AAPL"));
  assert.deepEqual(
    p.events.map((e) => [e.day, e.kind]),
    [
      ["2026-10-01", "house-buy"],
      ["2026-11-03", "halt"],
      ["2026-11-20", "house-sell"],
      ["2026-12-01", "unusual-options"],
    ],
  );
  assert.match(p.events[0].text, /bought \(Doe, Jane/);
  assert.deepEqual(p.notes, []);

  // A store that is missing (no congress_trades table) costs only its own part.
  const bare = await memoryDb();
  await bare`drop table congress_trades`;
  const q = await loadTickerProfileFrom(bare, "AAPL", now);
  assert.deepEqual(q.notes, ["House trades were not read."]);
  assert.equal(q.sector, "Technology");

  // No database: the list's facts still come back; an unknown symbol has none.
  const noDb = await loadTickerProfileFrom(null, "AAPL", now);
  assert.equal(noDb.events.length, 0);
  const unknown = await loadTickerProfileFrom(null, "NOPE123", now);
  assert.equal(unknown.sector, null);
  assert.equal(unknown.peers.length, 0);
});
