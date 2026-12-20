// Review tests for the live picks engine (src/lib/picks.server.ts): a run stopped part-way through
// the month's writes, and a refusal seen by another reader of the same host. In-memory Postgres
// (PGLite) and a fake feed; no network.
//
//   node --experimental-strip-types --test src/lib/picks.server.review.test.ts
import { closeAfter } from "./test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { AVOID_KIND, BUY_KIND, LIST_KIND, monthsEnding, stepPicks, type Fetcher, type PicksState, type UniverseRow } from "./picks.server.ts";
import { picksEngineResults } from "./picks-engine-results.ts";

const HOST = "https://query1.finance.yahoo.com/";

async function memoryDb(): Promise<{ sql: Sql; failWhen: (f: ((text: string, values: unknown[]) => boolean) | null) => void }> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());`);
  let fail: ((text: string, values: unknown[]) => boolean) | null = null;
  const run = async <T,>(text: string, params: unknown[]) => {
    if (fail && fail(text, params)) {
      fail = null;
      throw new Error("the run was stopped here");
    }
    return (await pg.query<T>(text, params)).rows;
  };
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return { sql, failWhen: (f) => (fail = f) };
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SECTORS = ["Technology", "Finance", "Health Care", "Industrials", "Consumer Discretionary", "Energy", "Utilities", "Real Estate"];
const SESSIONS: string[] = [];
for (let t = Date.parse("2021-06-01T00:00:00Z"); t <= Date.parse("2027-02-28T00:00:00Z"); t += 86400000) {
  const d = new Date(t);
  if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) SESSIONS.push(d.toISOString().slice(0, 10));
}

function market(): { universe: UniverseRow[]; closes: Map<string, number[]> } {
  const seen = new Map<string, string>();
  for (const e of [...picksEngineResults.lastLists.buy, ...picksEngineResults.lastLists.avoid]) seen.set(e.symbol, e.sector);
  const universe: UniverseRow[] = [...seen].map(([s, sec]) => ({ s, n: `${s} Inc.`, sec }));
  for (let k = 0; universe.length < 200; k++) universe.push({ s: `Z${String(k).padStart(3, "0")}`, n: `Filler ${k}`, sec: SECTORS[k % SECTORS.length] });
  const rand = mulberry32(7);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const closes = new Map<string, number[]>();
  for (const m of universe) {
    let p = 10 + rand() * 140;
    const sd = 0.01 + rand() * 0.02;
    closes.set(m.s, SESSIONS.map(() => (p *= Math.exp(sd * normal()))));
  }
  return { universe, closes };
}

function feed(mk: ReturnType<typeof market>, now: Date): { fetch: Fetcher; urls: string[] } {
  const urls: string[] = [];
  const exists = (day: string) => Date.parse(`${day}T21:00:00Z`) <= now.getTime();
  const fetcher: Fetcher = async (url) => {
    urls.push(url);
    const u = new URL(url);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    if (u.pathname === "/v7/finance/spark") {
      const months = monthsEnding(now.toISOString().slice(0, 7), 60);
      const result = (u.searchParams.get("symbols") ?? "").split(",").map((s) => {
        const ends = new Map<string, number>();
        SESSIONS.forEach((day, k) => exists(day) && ends.set(day.slice(0, 7), mk.closes.get(s)![k]));
        const have = months.filter((m) => ends.has(m));
        return { symbol: s, response: [{ timestamp: have.map((m) => Date.parse(`${m}-01T05:00:00Z`) / 1000), indicators: { quote: [{ close: have.map((m) => ends.get(m)!) }] } }] };
      });
      return json({ spark: { result } });
    }
    const symbol = decodeURIComponent(u.pathname.split("/").pop()!);
    const idx = SESSIONS.map((d, k) => [d, k] as const).filter(([d]) => d >= "2025-12-01" && exists(d));
    return json({ chart: { result: [{ timestamp: idx.map(([d]) => Date.parse(`${d}T14:30:00Z`) / 1000), indicators: { quote: [{ close: idx.map(([, k]) => mk.closes.get(symbol)![k]) }] } }] } });
  };
  return { fetch: fetcher, urls };
}

const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => {
  const [row] = await sql<{ value: T }>`select value from kv where key = ${key}`;
  return row ? row.value : null;
};
const rows = async (sql: Sql) => (await sql<{ n: number }>`select count(*)::int as n from estimates where kind in (${BUY_KIND}, ${AVOID_KIND}, ${LIST_KIND})`)[0].n;

const early = new Date("2027-01-01T03:00:00Z");
const late = new Date("2027-01-04T15:00:00Z");

test("a run stopped after the rows went in is finished later, even after the open, without touching the rows", { timeout: 120_000 }, async () => {
  const mk = market();
  const { sql, failWhen } = await memoryDb();
  const f = feed(mk, early);
  const opts = { budgetMs: 60_000, fetch: f.fetch, pauseMs: 0, universe: mk.universe, minStocks: 100 };
  // Stop the run at its first account write, after the rows are in.
  failWhen((text, values) => /insert into kv/.test(text) && values.includes("picks-paper-plain"));
  await assert.rejects(stepPicks(sql, early, opts), /stopped here/);
  assert.equal(await rows(sql), 42, "every row went in with one statement");
  assert.equal(await kv(sql, "picks-state"), null);
  const before = await sql`select id, kind, subject, slot, made_at::text, detail::text from estimates order by id`;
  const reads = f.urls.length;
  // The next run comes after the next month's first session opened.
  const note = await stepPicks(sql, late, opts);
  assert.match(note, /written .*finished after a run stopped part-way/);
  assert.equal(f.urls.length, reads, "nothing read to finish");
  assert.deepEqual(await sql`select id, kind, subject, slot, made_at::text, detail::text from estimates order by id`, before, "no row added or changed");
  const state = (await kv<PicksState>(sql, "picks-state"))!;
  assert.equal(state.asOf, "2026-12");
  assert.ok(await kv(sql, "picks-paper-plain"));
  assert.ok(await kv(sql, "picks-paper-stops"));
  assert.equal(await kv(sql, "picks-skipped"), null, "not recorded as skipped");
  assert.match(await stepPicks(sql, late, opts), /done for 2026-12/);
});

test("a run stopped before the rows went in is skipped once the open has passed", { timeout: 120_000 }, async () => {
  const mk = market();
  const { sql, failWhen } = await memoryDb();
  const f = feed(mk, early);
  const opts = { budgetMs: 60_000, fetch: f.fetch, pauseMs: 0, universe: mk.universe, minStocks: 100 };
  // The picks rows' own insert; the rules' forward record writes to the same table first and is allowed through.
  failWhen((text, values) => /insert into estimates/.test(text) && !values.includes("rule-flag"));
  await assert.rejects(stepPicks(sql, early, opts), /stopped here/);
  assert.equal(await rows(sql), 0);
  const reads = f.urls.length;
  assert.match(await stepPicks(sql, late, opts), /skipped 2026-12: it was not complete/);
  assert.equal(f.urls.length, reads);
  assert.equal(await rows(sql), 0, "never written late");
  assert.equal(await kv(sql, "picks-state"), null);
});

test("a run stopped before the rows went in, finished before the open, writes them then", { timeout: 120_000 }, async () => {
  const mk = market();
  const { sql, failWhen } = await memoryDb();
  const f = feed(mk, early);
  const opts = { budgetMs: 60_000, fetch: f.fetch, pauseMs: 0, universe: mk.universe, minStocks: 100 };
  // The picks rows' own insert; the rules' forward record writes to the same table first and is allowed through.
  failWhen((text, values) => /insert into estimates/.test(text) && !values.includes("rule-flag"));
  await assert.rejects(stepPicks(sql, early, opts), /stopped here/);
  const reads = f.urls.length;
  assert.match(await stepPicks(sql, new Date("2027-01-01T04:00:00Z"), opts), /written/);
  assert.equal(f.urls.length, reads, "the fixed inputs are reused, nothing read again");
  assert.equal(await rows(sql), 42);
});

test("a fresh refusal seen by another reader of the same host pauses these reads too", { timeout: 60_000 }, async () => {
  const mk = market();
  const { sql } = await memoryDb();
  const f = feed(mk, early);
  await sql`insert into kv (key, value) values ('model-portfolio-refusal', ${JSON.stringify({ host: "query1.finance.yahoo.com", status: 429, at: "2027-01-01T01:00:00.000Z" })}::jsonb)`;
  assert.match(await stepPicks(sql, early, { fetch: f.fetch, pauseMs: 0, universe: mk.universe, minStocks: 100 }), /paused for a day/);
  assert.equal(f.urls.length, 0);
  assert.ok(f.urls.every((u) => u.startsWith(HOST)));
});
