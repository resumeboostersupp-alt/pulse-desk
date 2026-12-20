// The breakout forward collector, grader and loaders, run against an in-memory Postgres (PGLite) and a fake price
// feed that serves made-up daily charts. No network.
//
//   node --experimental-strip-types --test src/lib/breakout-forward.server.test.ts
import { closeAfter } from "./test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { BOUGHT_OUT_KEY, DAY_KIND, GROWTH_KEY, RADAR_KEY, REFUSAL_KEY, TALLY_KEY, collectBreakoutForward, loadBreakoutChecklist, loadBreakoutRadar, throughFor, windowAt, type Fetcher, type ForwardDeps } from "./breakout-forward.server.ts";
import type { ListKind } from "./breakout-forward.ts";
import { noteState } from "./collector-budget.ts";

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

const MARKETS: Array<[string, string, string, ListKind]> = [
  ["AAA", "AAA", "Alpha", "equity"],
  ["BBB", "BBB", "Beta", "equity"],
  ["CCC", "CCC", "Gamma", "equity"],
  ["BTC-USD", "BTC-USD", "Bitcoin", "crypto"],
  ["ES=F", "ES=F", "S&P futures", "futures"],
];

/** A made-up series: the close on a date is fixed by the date, so two reads agree on every shared day. */
function chart(symbol: string, kind: ListKind, last: string) {
  const ts: number[] = [];
  const o: number[] = [];
  const h: number[] = [];
  const l: number[] = [];
  const c: number[] = [];
  const v: number[] = [];
  const seed = [...symbol].reduce((a, ch) => a + ch.charCodeAt(0), 0);
  for (let d = Date.parse("2024-06-01T00:00:00Z"); d <= Date.parse(`${last}T00:00:00Z`); d += 86400_000) {
    const wd = new Date(d).getUTCDay();
    if (kind !== "crypto" && (wd === 0 || wd === 6)) continue;
    const i = (d - Date.parse("2024-06-01T00:00:00Z")) / 86400_000;
    const close = 50 * (1 + 0.002 * i) * (1 + 0.05 * Math.sin((i + seed) / 9));
    ts.push(d / 1000 + 14.5 * 3600);
    o.push(close * 0.995);
    h.push(close * 1.01);
    l.push(close * 0.99);
    c.push(close);
    v.push(1_000_000 + 1000 * ((i * 7 + seed) % 50));
  }
  return { chart: { result: [{ timestamp: ts, indicators: { quote: [{ open: o, high: h, low: l, close: c, volume: v }] } }] } };
}

function feed(last: string, opts: { refuse?: boolean; unknown?: string } = {}): { fetch: Fetcher; urls: string[] } {
  const urls: string[] = [];
  const fetcher: Fetcher = async (url) => {
    urls.push(url);
    if (opts.refuse) return new Response("slow down", { status: 429, headers: { "content-type": "text/plain" } });
    const symbol = decodeURIComponent(new URL(url).pathname.split("/").pop()!);
    if (symbol === opts.unknown) return new Response("{}", { status: 404, headers: { "content-type": "application/json" } });
    const kind = MARKETS.find((m) => m[1] === symbol)?.[3] ?? "equity";
    return new Response(JSON.stringify(chart(symbol, kind, last)), { status: 200, headers: { "content-type": "application/json" } });
  };
  return { fetch: fetcher, urls };
}

const deps = (f: Fetcher): ForwardDeps => ({
  fetch: f,
  pauseMs: 0,
  markets: MARKETS,
  quarters: async () => [
    { end: "2025-03-31", epsDiluted: 1, revenue: 100 },
    { end: "2025-06-30", epsDiluted: 1, revenue: 100 },
    { end: "2025-09-30", epsDiluted: 1, revenue: 100 },
    { end: "2026-03-31", epsDiluted: 1.1, revenue: 104 },
    { end: "2026-06-30", epsDiluted: 1.2, revenue: 110 },
    { end: "2026-09-30", epsDiluted: 1.5, revenue: 125 },
  ],
  shortReadings: async () => new Map([["AAA", { daysToCover: 6.5, short: 1000, date: "2026-11-28" }]]),
});

test("the read window: after 21:30 UTC on the session, shut at 13:30 UTC on the next", () => {
  assert.equal(windowAt(Date.parse("2026-12-07T21:00:00Z")), null);
  assert.equal(windowAt(Date.parse("2026-12-07T22:00:00Z"))?.day, "2026-12-07");
  assert.equal(windowAt(Date.parse("2026-12-08T13:00:00Z"))?.day, "2026-12-07");
  assert.equal(windowAt(Date.parse("2026-12-08T14:00:00Z")), null);
  assert.equal(throughFor("crypto", "2026-12-07", Date.parse("2026-12-07T22:00:00Z")), "2026-12-06");
  assert.equal(throughFor("equity", "2026-12-07", Date.parse("2026-12-07T22:00:00Z")), "2026-12-07");
});

test("writes a session, then grades it 60 bars later from the same daily reads", async () => {
  const sql = await memoryDb();
  const first = feed("2026-12-07");
  const note = await collectBreakoutForward(sql, { now: new Date("2026-12-07T22:00:00Z"), budgetMs: 30_000, deps: deps(first.fetch) });
  assert.match(note, /wrote 2026-12-07: 5 markets read, 0 not answered/);
  assert.equal(noteState(note), "ok");
  assert.equal(first.urls.length, 5);
  assert.ok(first.urls.every((u) => u.startsWith("https://query1.finance.yahoo.com/v8/finance/chart/") && u.endsWith("range=2y")));
  const [row] = await sql<{ detail: { ids: string[]; flags: string[]; barDays: string[] } }>`select detail from estimates where kind = ${DAY_KIND} and slot = '2026-12-07'`;
  assert.deepEqual([...row.detail.ids].sort(), ["AAA", "BBB", "BTC-USD", "CCC", "ES=F"]);
  const btc = row.detail.ids.indexOf("BTC-USD");
  assert.equal(row.detail.barDays[btc], "2026-12-06");
  const again = await collectBreakoutForward(sql, { now: new Date("2026-12-07T23:00:00Z"), deps: deps(first.fetch) });
  assert.match(again, /already written/);

  const view = await loadBreakoutRadar(sql, Date.parse("2026-12-07T23:00:00Z"));
  assert.equal(view.daysWritten, 1);
  assert.equal(view.radar?.rows.length, 5);
  const aaa = view.radar?.rows.find((r) => r.id === "AAA");
  assert.equal(aaa?.extras?.daysToCover, 6.5);
  assert.equal(aaa?.flags.crowdedShort, true);
  assert.equal(aaa?.flags.epsAccelerating, true);
  assert.equal(view.radar?.rows.find((r) => r.id === "BTC-USD")?.flags.rvol2, null, "no volume rules for coins");

  // 2027-03-10: every market has 60 bars after its bar day. Sessions between are written skipped.
  const later = feed("2027-03-10");
  const note2 = await collectBreakoutForward(sql, { now: new Date("2027-03-10T22:00:00Z"), budgetMs: 30_000, deps: deps(later.fetch) });
  assert.match(note2, /wrote 2027-03-10/);
  assert.match(note2, /1 earlier session graded/);
  const [graded] = await sql<{ outcome: { o: unknown[] } | string; graded_at: string | null }>`select outcome, graded_at from estimates where kind = ${DAY_KIND} and slot = '2026-12-07'`;
  assert.ok(graded.graded_at);
  const o = (typeof graded.outcome === "string" ? JSON.parse(graded.outcome) : graded.outcome).o;
  assert.equal(o.length, 5);
  assert.ok(o.every((x: unknown) => Array.isArray(x) && x.length === 3));
  const [tally] = await sql<{ value: unknown }>`select value from kv where key = ${TALLY_KEY}`;
  assert.ok(tally);
  const v2 = await loadBreakoutRadar(sql, Date.parse("2027-03-10T23:00:00Z"));
  assert.ok(v2.daysSkipped > 40, "sessions no run reached are counted as skipped");
  assert.equal(v2.daysGraded, 1);
  assert.equal(v2.tally?.daysGraded, 1);
});

test("a refusal pauses reads for a day and no other host is tried", async () => {
  const sql = await memoryDb();
  const f = feed("2026-12-07", { refuse: true });
  const note = await collectBreakoutForward(sql, { now: new Date("2026-12-07T22:00:00Z"), deps: deps(f.fetch) });
  assert.match(note, /turned a request down \(429\)/);
  assert.equal(noteState(note), "degraded");
  assert.equal(f.urls.length, 1);
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${REFUSAL_KEY}`;
  assert.ok(r);
  const g = feed("2026-12-07");
  const paused = await collectBreakoutForward(sql, { now: new Date("2026-12-07T23:00:00Z"), deps: deps(g.fetch) });
  assert.match(paused, /paused/);
  assert.equal(g.urls.length, 0);
});

test("waits while the exploder forward test is reading the same host", async () => {
  const sql = await memoryDb();
  await sql`insert into kv (key, value) values ('exploder-forward-stage', ${JSON.stringify({ phase: "stocks", shutsAt: "2026-12-08T13:30:00Z" })}::jsonb)`;
  const f = feed("2026-12-07");
  const note = await collectBreakoutForward(sql, { now: new Date("2026-12-07T22:00:00Z"), deps: deps(f.fetch) });
  assert.match(note, /waits/);
  assert.equal(noteState(note), "ok");
  assert.equal(f.urls.length, 0);
});

test("a market the feed does not know is named as failed; an unknown market graded after 90 days counts as no price unless bought out", async () => {
  const sql = await memoryDb();
  const f = feed("2026-12-07", { unknown: "CCC" });
  const note = await collectBreakoutForward(sql, { now: new Date("2026-12-07T22:00:00Z"), deps: deps(f.fetch) });
  assert.match(note, /4 markets read, 1 not answered/);
  const g = feed("2027-03-10", { unknown: "BBB" });
  await sql`insert into kv (key, value) values (${BOUGHT_OUT_KEY}, ${JSON.stringify({ BBB: "bought out" })}::jsonb)`;
  await collectBreakoutForward(sql, { now: new Date("2027-03-10T22:00:00Z"), budgetMs: 30_000, deps: deps(g.fetch) });
  const [graded] = await sql<{ detail: { ids: string[] }; outcome: { o: unknown[] } | string }>`select detail, outcome from estimates where kind = ${DAY_KIND} and slot = '2026-12-07'`;
  const o = (typeof graded.outcome === "string" ? JSON.parse(graded.outcome) : graded.outcome).o;
  assert.equal(o[graded.detail.ids.indexOf("BBB")], "b");
});

test("the checklist: the stored row for a listed market, one read for a market off the list", async () => {
  const sql = await memoryDb();
  const f = feed("2026-12-07");
  await collectBreakoutForward(sql, { now: new Date("2026-12-07T22:00:00Z"), deps: deps(f.fetch) });
  const listed = await loadBreakoutChecklist("AAA", "equity", "Alpha", { ...deps(f.fetch), sql, now: Date.parse("2026-12-07T23:00:00Z") });
  assert.equal(listed.source, "radar");
  const before = f.urls.length;
  const off = await loadBreakoutChecklist("ZZZ", "equity", "Zeta", { ...deps(f.fetch), sql, now: Date.parse("2026-12-07T23:00:00Z") });
  assert.equal(off.source, "read");
  assert.equal(off.rankedAgainstList, true);
  assert.equal(f.urls.length, before + 1);
  const memo = await loadBreakoutChecklist("ZZZ", "equity", "Zeta", { ...deps(f.fetch), sql, now: Date.parse("2026-12-07T23:30:00Z") });
  assert.equal(memo.source, "read");
  assert.equal(f.urls.length, before + 1, "kept for the day");
  const [radar] = await sql<{ value: unknown }>`select value from kv where key = ${RADAR_KEY}`;
  assert.ok(radar);
});

test("explosive round 3: the finishing run stores each coin's and future's readings (coins with volume, futures without)", async () => {
  const sql = await memoryDb();
  const f = feed("2026-12-07");
  await collectBreakoutForward(sql, { now: new Date("2026-12-07T22:00:00Z"), deps: deps(f.fetch) });
  const view = await loadBreakoutRadar(sql, Date.parse("2026-12-07T23:00:00Z"));
  assert.ok(view.assets, "the asset readings are stored with the radar");
  assert.equal(view.assets!.day, "2026-12-07");
  const ids = view.assets!.rows.map((r) => r.id).sort();
  assert.deepEqual(ids, ["BTC-USD", "ES=F"], "stocks are left out");
  const btc = view.assets!.rows.find((r) => r.id === "BTC-USD")!;
  const es = view.assets!.rows.find((r) => r.id === "ES=F")!;
  assert.equal(btc.group, "coin");
  assert.equal(es.group, "index");
  assert.notEqual(btc.reading.rvol, null, "coins carry volume");
  assert.equal(es.reading.rvol, null, "futures carry none");
  assert.equal(es.flags.A4, null);
  assert.ok(Number.isFinite(btc.reading.r63 ?? NaN));
  // One coin and one index future: classes under five markets leave the ranked readings empty.
  assert.equal(btc.flags.A1, null);
});

test("bug sweep 2026-12-07: a failed write of the coin and futures readings is named in the note and reads as a failed step", async () => {
  const base = await memoryDb();
  // The same database, except that any write of the asset readings key throws.
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    if (values.includes("explosive-asset-readings") && /insert into kv/.test(strings.join("?"))) throw new Error("value too long");
    return (base as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown[]>)(strings, ...values);
  }) as unknown as Sql;
  sql.query = base.query;
  const f = feed("2026-12-07");
  const note = await collectBreakoutForward(sql, { now: new Date("2026-12-07T22:00:00Z"), deps: deps(f.fetch) });
  assert.match(note, /wrote 2026-12-07: 5 markets read/, "the session itself is still written");
  assert.match(note, /coin and futures readings could not be stored \(value too long\)/);
  assert.equal(noteState(note), "failed");
  const view = await loadBreakoutRadar(base, Date.parse("2026-12-07T23:00:00Z"));
  assert.ok(view.radar, "the radar is stored");
  assert.equal(view.assets, null);
});

test("tabs15: an SEC copy that could not be read is not stored as no growth; a stored no-growth is asked again after a day", async () => {
  const sql = await memoryDb();
  const f = feed("2026-12-07");
  let unread = true;
  const asked: string[] = [];
  const d: ForwardDeps = { ...deps(f.fetch), quarters: async (s) => { asked.push(s); return unread ? undefined : (deps(f.fetch).quarters!)(s, 0); } };
  await collectBreakoutForward(sql, { now: new Date("2026-12-07T22:00:00Z"), budgetMs: 30_000, deps: d });
  const [k1] = await sql<{ value: Record<string, unknown> | string }>`select value from kv where key = ${GROWTH_KEY}`;
  const v1 = typeof k1.value === "string" ? JSON.parse(k1.value) : k1.value;
  assert.ok(asked.length > 0, "the run asked for the stocks' quarters");
  assert.deepEqual(Object.keys(v1), [], "nothing stored for an unread copy");
  // Readable now: the next run stores the growth.
  unread = false;
  await collectBreakoutForward(sql, { now: new Date("2026-12-08T22:00:00Z"), budgetMs: 30_000, deps: d });
  const [k2] = await sql<{ value: Record<string, { growth: unknown }> | string }>`select value from kv where key = ${GROWTH_KEY}`;
  const v2 = (typeof k2.value === "string" ? JSON.parse(k2.value) : k2.value) as Record<string, { growth: unknown }>;
  assert.ok(Object.values(v2).some((x) => x.growth != null), "growth stored once the copy reads");
});

test("tabs19: growth comes first from the SEC copies already kept in the store, with no request; the rest are asked six a run", async () => {
  const sql = await memoryDb();
  const f = feed("2026-12-07");
  const at = Date.parse("2026-12-07T20:00:00Z");
  const copy = { at, ok: true, cik: 1, data: { quarters: [
    { end: "2025-06-30", epsDiluted: 1, revenue: 100 },
    { end: "2025-09-30", epsDiluted: 1, revenue: 100 },
    { end: "2026-06-30", epsDiluted: 1.2, revenue: 110 },
    { end: "2026-09-30", epsDiluted: 1.5, revenue: 125 },
  ] } };
  await sql`insert into kv (key, value, at) values (${"sec-fundamentals:AAA"}, ${JSON.stringify(copy)}::jsonb, now())`;
  const asked: string[] = [];
  const d: ForwardDeps = { ...deps(f.fetch), quarters: async (s) => { asked.push(s); return undefined; } };
  await collectBreakoutForward(sql, { now: new Date("2026-12-07T22:00:00Z"), budgetMs: 30_000, deps: d });
  const [k] = await sql<{ value: Record<string, { at: number; growth: { epsYoy: Array<number | null>; salesYoy: Array<number | null> } | null }> | string }>`select value from kv where key = ${GROWTH_KEY}`;
  const v = (typeof k.value === "string" ? JSON.parse(k.value) : k.value) as Record<string, { at: number; growth: { epsYoy: Array<number | null>; salesYoy: Array<number | null> } | null }>;
  assert.equal(v.AAA?.at, at, "stored at the kept copy's read time");
  assert.ok(Math.abs((v.AAA?.growth?.epsYoy[0] ?? 0) - 0.5) < 1e-9, "EPS 1.5 on 1.0 a year ago");
  assert.ok(Math.abs((v.AAA?.growth?.salesYoy[0] ?? 0) - 0.25) < 1e-9, "sales 125 on 100 a year ago");
  assert.ok(!asked.includes("AAA"), "no SEC request for a stock with a kept copy");
  assert.ok(asked.includes("BBB") && !v.BBB, "a stock with no kept copy is still asked; unread stores nothing");
});
