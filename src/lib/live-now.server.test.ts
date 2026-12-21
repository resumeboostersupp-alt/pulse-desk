// The Live tab's second-round loader against an in-memory Postgres (PGlite) and a fake fetch serving saved Yahoo
// answers. No network.
//   node --experimental-strip-types --test src/lib/live-now.server.test.ts
import { closeAfter } from "./test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "./db.ts";
import { BREADTH_KEY, INTRADAY_KEY, breadthKept, loadLiveNow } from "./live-now.server.ts";

const fixture = (name: string) => readFileSync(new URL(`../../data/fixtures/live-now/${name}`, import.meta.url), "utf8");

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table screen_days (symbol text not null, day date not null, close double precision not null, ret1 double precision not null,
      ret5 double precision not null, ret20 double precision not null, z double precision, surge boolean not null, plunge boolean not null,
      high63 boolean not null, low63 boolean not null, primary key (symbol, day));
    create table price_adjustments (symbol text not null, effective date not null, factor double precision not null, primary key (symbol, effective));
    create view screen_days_adj as select s.*, s.close * coalesce((select exp(sum(ln(a.factor))) from price_adjustments a where a.symbol = s.symbol and a.effective > s.day), 1) as close_adj from screen_days s;
    create table closes_daily (symbol text not null, day date not null, close double precision not null, adj_factor double precision not null default 1, primary key (symbol, day));`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

function fakeYahoo(status = 200) {
  const calls: string[] = [];
  const f = (async (url: string | URL) => {
    calls.push(String(url));
    if (status !== 200) return new Response("no", { status });
    const u = String(url);
    const body = u.includes("/v7/finance/spark") ? fixture("yahoo-spark-1mo.json") : u.includes("/chart/SPY") ? fixture("yahoo-spy-5m.json") : JSON.stringify({ chart: { result: [] } });
    return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { f, calls };
}

const kvSet = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value) values (${key}, ${JSON.stringify(value)}::jsonb)`;

/** 300 sessions of two stocks: UP climbs every day (a new high), DN falls (a new low). */
async function seedScreen(sql: Sql) {
  const rows: Array<[string, string, number, number]> = [];
  const start = Date.parse("2025-10-01T00:00:00Z");
  for (let i = 0; i < 300; i++) {
    const day = new Date(start + i * 86400_000).toISOString().slice(0, 10);
    rows.push(["UP", day, 100 + i, 0.01], ["DN", day, 400 - i, -0.01]);
  }
  rows.push(["NEW", "2026-07-27", 5, 0.02]);
  const json = JSON.stringify(rows.map(([symbol, day, close, ret1]) => ({ symbol, day, close, ret1 })));
  await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63)
    select r.symbol, r.day::date, r.close, r.ret1, 0, 0, null, false, false, false, false from jsonb_to_recordset(${json}::jsonb) as r(symbol text, day text, close float8, ret1 float8)`;
}

test("loadLiveNow: every stored block, put/call, the Yahoo read kept in kv, breadth kept an hour", async () => {
  const sql = await memoryDb();
  const now = Date.parse("2026-12-07T15:00:00Z"); // Monday 10:00 ET
  await seedScreen(sql);
  await kvSet(sql, "premarket-scan", { day: "2026-12-07", at: "2026-12-07T14:20:00Z", closeDay: "2026-12-04", asked: 900, traded: 120, rows: [{ symbol: "GAPR", prevClose: 10, price: 12, gap: 0.2, multiple: 5, tradedAt: "2026-12-07T14:19:00Z" }] });
  await sql`insert into estimates (kind, subject, slot, due_at, detail) values
    ('halt', 'HLT', '2026-12-07T09:45:00', now(), ${JSON.stringify({ symbol: "HLT", haltAt: "2026-12-07T14:45:00.000Z", code: "LUDP", resumption: null })}::jsonb),
    ('halt', 'OLD', '2026-12-04T10:00:00', now(), ${JSON.stringify({ symbol: "OLD", haltAt: "2026-12-04T15:00:00.000Z", code: "T1", resumption: null })}::jsonb),
    ('cheap-base', 'base', '2026-12-04', now(), '{}'::jsonb),
    ('cheap-a', 'PENNY', '2026-12-04', now(), ${JSON.stringify({ name: "Penny", close: 3.2, ret20: 0.3, volumeMultiple: 2.5, rank: 2 })}::jsonb),
    ('cheap-b', 'DIME', '2026-12-04', now(), ${JSON.stringify({ name: "Dime", close: 8.1, ret20: 0.1, volumeMultiple: 1.2, rank: 1 })}::jsonb),
    ('cheap-a', 'STALE', '2026-12-03', now(), ${JSON.stringify({ close: 1, rank: 1 })}::jsonb)`;
  await kvSet(sql, "options-flow-today", {
    builtAt: "2026-12-07T14:50:00Z",
    symbols: {
      AAA: { readAt: "2026-12-07T14:40:00Z", day: "2026-12-07", callPremium: 300, putPremium: 100, callVolume: 1000, putVolume: 500, rows: [{ type: "C", strike: 50, expiry: "2026-12-19", premium: 2.5e5, volume: 4000, openInterest: 900, flags: ["vol>3xOI"] }, { type: "P", strike: 40, expiry: "2026-12-19", premium: 1e6, volume: 9000, openInterest: 10, flags: ["whale"] }, { type: "C", strike: 60, expiry: "2026-12-19", premium: 1e3, volume: 5, openInterest: 900, flags: [] }] },
      BBB: { readAt: "2026-12-07T13:00:00Z", day: "2026-12-07", callPremium: 100, putPremium: 100, callVolume: 1000, putVolume: 500, rows: [] },
    },
    confirmed: null,
    lastPass: null,
  });
  await kvSet(sql, "explosive-board", { day: "2026-12-04", builtAt: "2026-12-05T02:00:00Z", rows: Array.from({ length: 50 }, (_, i) => ({ s: `X${i}`, price: 5 + i, rvol: i === 0 ? 4.2 : null, rvolBasis: i === 0 ? "50d" : null })) });
  await kvSet(sql, "squeeze-watch", { day: "2026-12-04", rows: [{ s: "X0", watch: true, stages: [{ id: "accumulation", on: true }, { id: "supply", on: true }, { id: "catalyst", on: false }, { id: "initiation", on: null }, { id: "acceleration", on: null }] }, { s: "ELSEWHERE", watch: true, stages: [{ id: "supply", on: true }] }] });
  await kvSet(sql, "squeeze-alerts", { at: "2026-12-07T14:55:00Z", day: "2026-12-04", events: [{ id: "a", kind: "squeeze-watch", symbol: "X0", title: "X0 joined the short squeeze watch" }] });
  await kvSet(sql, "alerts-today", { at: "2026-12-07T14:58:00Z", day: "2026-12-07", events: [{ id: "1", day: "2026-12-07", kind: "move", symbol: "MOV", title: "Up 12% today", body: "" }] });

  const y = fakeYahoo();
  const got = await loadLiveNow(sql, now, { fetch: y.f, now });
  assert.equal(got.premarket?.rows[0].symbol, "GAPR");
  assert.deepEqual(got.halts?.map((h) => [h.symbol, h.resumed]), [["HLT", false]]);
  assert.ok(got.halts![0].words.length > 0);
  assert.deepEqual(got.flow?.calls.map((c) => [c.symbol, c.strike]), [["AAA", 50]], "flagged calls only; puts and unflagged calls left out");
  assert.deepEqual(got.flow?.putCall, { chains: 2, byPremium: 0.5, byVolume: 0.5 });
  assert.equal(got.flow?.readAt, "2026-12-07T14:40:00Z");
  assert.equal(got.explosive?.rows.length, 40);
  assert.deepEqual(got.explosive?.rows[0], { symbol: "X0", price: 5, rvol: 4.2, rvolBasis: "50d" });
  assert.deepEqual(got.under10?.rows.map((r) => r.symbol), ["DIME", "PENNY"]);
  assert.equal(got.under10?.day, "2026-12-04");
  assert.deepEqual(got.alerts?.events, [{ symbol: "MOV", title: "Up 12% today" }]);
  assert.deepEqual(got.squeeze, { X0: "On watch · 2/5 · Supply constraint" }, "only strip symbols");
  assert.deepEqual(got.squeezeNew, { at: "2026-12-07T14:55:00Z", day: "2026-12-04", events: [{ symbol: "X0", title: "X0 joined the short squeeze watch" }] });
  // Breadth: last stored day 2026-07-27 (UP new high, DN new low; NEW has one session and only counts as an advancer).
  assert.equal(got.breadth?.day, "2026-07-27");
  assert.deepEqual([got.breadth?.up, got.breadth?.down, got.breadth?.highs, got.breadth?.lows, got.breadth?.counted52, got.breadth?.above50, got.breadth?.counted50], [2, 1, 1, 1, 2, 0.5, 2]);
  assert.equal(got.intraday.data?.charts.length, 1, "SPY parsed; QQQ's empty answer skipped");
  assert.equal(Object.keys(got.intraday.data?.sectors ?? {}).length, 12);
  assert.equal(y.calls.length, 3);
  assert.ok(y.calls.every((u) => new URL(u).host === "query1.finance.yahoo.com"));

  // jobs1: Nasdaq's table stopped on 2026-12-08; the newer Alpaca table (same entry shape) is read instead, its flags in words.
  await sql`insert into kv (key, value, at) values ('options-big-today', ${JSON.stringify({ builtAt: "2026-12-07T15:20:00Z", symbols: { CCC: { readAt: "2026-12-07T15:10:00Z", day: "2026-12-07", callPremium: 50, putPremium: 150, callVolume: 200, putVolume: 600, rows: [{ type: "C", strike: 12, expiry: "2026-12-19", premium: 9e4, volume: 3000, openInterest: 100, flags: ["vol-oi"] }] } } })}::jsonb, now() + interval '1 minute')`;
  const fromAlpaca = await loadLiveNow(sql, now, { fetch: y.f, now });
  assert.deepEqual(fromAlpaca.flow?.calls.map((c) => [c.symbol, c.strike]), [["CCC", 12]], "the newer table wins");
  assert.equal(fromAlpaca.flow?.readAt, "2026-12-07T15:10:00Z");
  assert.match(fromAlpaca.flow?.calls[0].flags[0] ?? "", /open interest/, "Alpaca's flag ids are shown in words");

  // A second view inside five minutes: Yahoo is not asked again; breadth comes from kv.
  await sql`delete from screen_days`;
  const again = await loadLiveNow(sql, now + 60_000, { fetch: y.f, now: now + 60_000 });
  assert.equal(y.calls.length, 3);
  assert.equal(again.breadth?.day, "2026-07-27");
  const [kept] = await sql<{ n: number }>`select count(*)::int as n from kv where key in (${BREADTH_KEY}, ${INTRADAY_KEY})`;
  assert.equal(kept.n, 2);
  // Over an hour later with no stored sessions left, the last breadth is kept rather than lost.
  assert.equal((await breadthKept(sql, now + 2 * 3600_000))?.day, "2026-07-27");
});

test("loadLiveNow: empty store gives nulls, and a Yahoo refusal pauses the read for a day", async () => {
  const sql = await memoryDb();
  const now = Date.parse("2026-12-07T15:00:00Z");
  const y = fakeYahoo(429);
  const got = await loadLiveNow(sql, now, { fetch: y.f, now });
  assert.equal(got.premarket, null);
  assert.deepEqual(got.halts, []);
  assert.equal(got.flow?.calls.length, 0);
  assert.equal(got.explosive, null);
  assert.deepEqual(got.under10?.rows, []);
  assert.equal(got.breadth, null);
  assert.equal(got.squeeze, null);
  assert.equal(got.squeezeNew, null);
  assert.equal(got.intraday.data, null);
  assert.match(got.intraday.note ?? "", /turned a request down/);
  assert.equal(y.calls.length, 1, "stops at the first refusal");
  await loadLiveNow(sql, now + 10 * 60_000, { fetch: y.f, now: now + 10 * 60_000 });
  assert.equal(y.calls.length, 1, "not asked again within the day");
});
