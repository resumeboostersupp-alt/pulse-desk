// tabs25: the Breakout watchlist's growth cells fill on the passes after a session is written. In-memory Postgres
// (PGLite) and a made-up price feed; no network.
import { closeAfter } from "./test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { DAY_KIND, collectBreakoutForward, loadBreakoutRadar, type Fetcher, type ForwardDeps } from "./breakout-forward.server.ts";
import { GROWTH_PER_RUN, type ListKind } from "./breakout-forward.ts";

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

const N = GROWTH_PER_RUN * 2 + 2;
const MARKETS = Array.from({ length: N }, (_, i) => [`S${i}`, `S${i}`, `Stock ${i}`, "equity"] as [string, string, string, ListKind]);
const DAY = 86400_000;
const START = Date.parse("2024-06-01T00:00:00Z");
const feed: Fetcher = async (url) => {
  const seed = Number(decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "").slice(1));
  const days = Array.from({ length: (Date.parse("2026-12-07T00:00:00Z") - START) / DAY + 1 }, (_, i) => i).filter((i) => ![0, 6].includes(new Date(START + i * DAY).getUTCDay()));
  const close = days.map((i) => 50 * (1 + 0.002 * i) * (1 + 0.05 * Math.sin((i + seed) / 9)));
  const quote = { open: close.map((c) => c * 0.995), high: close.map((c) => c * 1.01), low: close.map((c) => c * 0.99), close, volume: close.map(() => 1_000_000) };
  const body = { chart: { result: [{ timestamp: days.map((i) => (START + i * DAY) / 1000 + 14.5 * 3600), indicators: { quote: [quote] } }] } };
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
};
const QUARTERS = [
  { end: "2025-06-30", epsDiluted: 1, revenue: 100 },
  { end: "2025-09-30", epsDiluted: 1, revenue: 100 },
  { end: "2026-06-30", epsDiluted: 1.2, revenue: 110 },
  { end: "2026-09-30", epsDiluted: 1.5, revenue: 125 },
];

test("every stock's growth is read within the session's passes; one that cannot be read does not hold up the others", async () => {
  const sql = await memoryDb();
  const asked: string[] = [];
  const bad = new Set(Array.from({ length: GROWTH_PER_RUN }, (_, i) => `S${i}`));
  const deps: ForwardDeps = {
    fetch: feed,
    pauseMs: 0,
    markets: MARKETS,
    shortReadings: async () => new Map(),
    quarters: async (s) => {
      asked.push(s);
      return bad.has(s) ? undefined : QUARTERS;
    },
  };
  const at = (min: number) => new Date(Date.parse("2026-12-07T22:00:00Z") + min * 60_000);
  assert.match(await collectBreakoutForward(sql, { now: at(0), budgetMs: 30_000, deps }), /wrote 2026-12-07/);
  const [before] = await sql<{ detail: unknown }>`select detail from estimates where kind = ${DAY_KIND}`;
  assert.equal(asked.length, GROWTH_PER_RUN, "the session's own pass asks for six");
  const note = await collectBreakoutForward(sql, { now: at(30), budgetMs: 30_000, deps });
  assert.match(note, /already written; growth read for 6 of 6 stocks asked/, "the next pass asks for the others, not the six that failed");
  await collectBreakoutForward(sql, { now: at(60), budgetMs: 30_000, deps });
  const rows = (await loadBreakoutRadar(sql, at(61).getTime())).radar?.rows ?? [];
  assert.equal(rows.filter((r) => r.extras?.growth).length, N - bad.size, "every readable stock shows growth the same evening");
  const s = rows.find((r) => r.id === "S7");
  assert.ok(Math.abs((s?.extras?.growth?.epsYoy[0] ?? 0) - 0.5) < 1e-9);
  assert.equal(s?.flags.canslim, true, "and its growth leg is worked out");
  assert.equal(rows.find((r) => r.id === "S0")?.extras?.growth ?? null, null, "an unread one stays empty");
  const [after] = await sql<{ detail: unknown }>`select detail from estimates where kind = ${DAY_KIND}`;
  assert.deepEqual(after.detail, before.detail, "the session's forward record is untouched");
});

test("a pass with nothing due asks for nothing", async () => {
  const sql = await memoryDb();
  let asked = 0;
  const deps: ForwardDeps = {
    fetch: feed,
    pauseMs: 0,
    markets: MARKETS.slice(0, 3),
    shortReadings: async () => new Map(),
    quarters: async () => {
      asked++;
      return QUARTERS;
    },
  };
  await collectBreakoutForward(sql, { now: new Date("2026-12-07T22:00:00Z"), budgetMs: 30_000, deps });
  assert.equal(asked, 3);
  assert.equal(await collectBreakoutForward(sql, { now: new Date("2026-12-07T22:30:00Z"), budgetMs: 30_000, deps }), "breakout forward: 2026-12-07 already written");
  assert.equal(asked, 3);
});
