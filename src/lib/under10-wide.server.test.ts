// The wide Under $10 list against an in-memory database with every migration applied: the list moving on from a stored
// listing, the table built from stored SEC figures, the "sec figures" step keeping both and reading the list's
// companies at the backlog pace, and nothing written to a registered record. No network.
//
//   node --experimental-strip-types --test src/lib/under10-wide.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { WIDE_KEY, type WideQuote, type WideState } from "./under10-wide.ts";
import type { FundPeriod, Fundamentals } from "./outside/sec-facts.ts";

aliasImports();
const { advanceWideList, buildWideView, loadWideView } = await import("./under10-wide.server.ts");
const { collectSecFigures } = await import("./sec-figures.server.ts");

type Db = Awaited<ReturnType<typeof migratedDb>>;
const NOW = Date.parse("2026-12-15T02:00:00Z");
const ENDS = ["2024-12-31", "2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];
const period = (end: string, revenue: number): FundPeriod => ({ end, form: "10-Q", revenue, grossProfit: revenue * 0.35, operatingIncome: null, netIncome: null, epsDiluted: null, operatingCashFlow: -3e6, capex: null, freeCashFlow: null, cash: 24e6, totalDebt: 5e6, netDebt: null, totalAssets: null, equity: null, sharesOutstanding: 100e6, dilutedShares: null, grossMargin: null, operatingMargin: null, netMargin: null, derived: [] });
const funds = (revs: number[]): Fundamentals => ({ entity: "Made Up Corp", quarters: revs.map((v, i) => period(ENDS[ENDS.length - revs.length + i], v)), years: [], ttm: { end: null, basis: null, revenue: null, netIncome: null, eps: null, operatingCashFlow: null, freeCashFlow: null }, shares: { value: 100e6, asOf: "2026-09-30", basis: "cover page" }, latest: { end: "2026-09-30", cash: 24e6, totalDebt: 5e6, netDebt: null, equity: null, totalAssets: null }, filed: "2026-11-05", tags: {} });
const keep = (sql: Db, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
const quote = (s: string, price: number, vol = 1e6): WideQuote => ({ s, price, chg: 0.02, vol, name: `${s} Inc`, sec: "Technology" });
const KINDS = new Map([["MADE", { kind: "s", etf: false, name: "Made Up Corp" }], ["ADRX", { kind: "a", etf: false, name: "Adr X" }], ["FUNDX", { kind: "f", etf: true, name: "A Fund" }], ["WRNT", { kind: "w", etf: false, name: "A Warrant" }]]);
const deps = (rows: WideQuote[] | null) => ({ listing: async () => ({ rows, note: rows ? null : "the scans have not finished" }), kinds: async () => KINDS });
const quotesDay = (sql: Db, day: string, at: string) => keep(sql, "day-quotes", { day, at, rows: {} });

test("the list moves on once per whole listing: common stocks and ADRs under $10, never a fund or a warrant", async () => {
  const sql = await migratedDb();
  assert.equal((await advanceWideList(sql, new Date(NOW), deps([]))).note, "wide list waits for the first day's listing");
  await quotesDay(sql, "2026-12-14", "2026-12-14T22:00:00Z");
  const waiting = await advanceWideList(sql, new Date(NOW), deps(null));
  assert.deepEqual([waiting.changed, waiting.note], [false, "wide list waits for the whole listing of 2026-12-14"]);
  const rows = [quote("MADE", 4.2, 5e6), quote("ADRX", 8, 1e6), quote("FUNDX", 7), quote("WRNT", 0.4), quote("UNLISTED", 3, 2e6), quote("BIGCO", 180)];
  const first = await advanceWideList(sql, new Date(NOW), deps(rows));
  assert.equal(first.changed, true);
  assert.deepEqual(Object.keys(first.state!.members).sort(), ["ADRX", "MADE", "UNLISTED"]);
  // Asked again with nothing newer kept: no listing is read and nothing moves.
  let asked = 0;
  const again = await advanceWideList(sql, new Date(NOW), { ...deps(rows), listing: async () => { asked++; return { rows, note: null }; } });
  assert.deepEqual([again.changed, asked], [false, 0]);
  // The next session: MADE rises above $10 and stays marked; NEWLOW joins as new.
  await quotesDay(sql, "2026-12-15", "2026-12-15T22:00:00Z");
  const next = await advanceWideList(sql, new Date(NOW + 86_400_000), deps([quote("MADE", 10.4), quote("ADRX", 8.1), quote("NEWLOW", 9.2)]));
  assert.deepEqual(next.state!.members.MADE.above, { since: "2026-12-15", sessions: 1 });
  assert.equal(next.state!.members.NEWLOW.since, "2026-12-15");
  assert.match(next.note ?? "", /^wide list 2026-12-15: 1 joined, 0 left$/);
  const [kept] = await sql<{ value: WideState }>`select value from kv where key = ${WIDE_KEY}`;
  assert.equal(kept.value.day, "2026-12-15");
});

test("the table is built from stored SEC figures: a full row, an unread row and a row with no quarters", async () => {
  const sql = await migratedDb();
  await quotesDay(sql, "2026-12-14", "2026-12-14T22:00:00Z");
  await keep(sql, "sec-fundamentals:MADE", { at: NOW - 3600_000, ok: true, cik: "0001234567", data: funds([20e6, 21e6, 22e6, 23e6, 25e6, 27e6, 29e6, 32e6]) });
  await keep(sql, "revgrowth-evidence:MADE", { cik: "0001234567", period: "2026-09-30", filed: "2026-11-05", salesGrowth: 0.39, items: [], notRead: [] });
  await keep(sql, "sec-fundamentals:ADRX", { at: NOW - 3600_000, ok: true, cik: "0000000042", data: { ...funds([]), years: [period("2025-12-31", 900e6)] } });
  const { state } = await advanceWideList(sql, new Date(NOW), deps([quote("MADE", 4.2, 5e6), quote("ADRX", 8, 5e5), quote("UNLISTED", 3, 2e6)]));
  const view = await buildWideView(sql, state!, NOW, Infinity, deps([]));
  assert.ok(view);
  assert.deepEqual(view.rows.map((r) => r.s), ["MADE", "UNLISTED", "ADRX"], "most traded first");
  const [made, unread, adr] = view.rows;
  assert.deepEqual([made.st, made.hasRev, made.badge, made.rangeBadge, made.complete, Math.round((made.yoy as number) * 100), made.runway], ["ok", true, "did not pass", "passed", true, 39, 8]);
  assert.deepEqual([unread.st, unread.complete], ["unread", false]);
  assert.equal(adr.st, "no-quarters");
  assert.match(adr.why ?? "", /files yearly figures only/);
  assert.deepEqual(view.counts, { members: 3, under: 3, above: 0, newThisWeek: 0, withQuarters: 1, complete: 1, unread: 1, noQuarters: 1 });
  assert.deepEqual((await loadWideView(sql))?.counts, view.counts);
  // Building the table queues nobody and writes no estimate.
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from kv where key = 'growth-card-queue'`)[0].n, 0);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from estimates`)[0].n, 0);
});

test("the sec figures step keeps the list, reads its companies at the backlog pace and rebuilds the table", async () => {
  const sql = await migratedDb();
  await quotesDay(sql, "2026-12-14", "2026-12-14T22:00:00Z");
  // 60 companies under $10, none read: more than an ordinary pass, so the backlog limits apply (40 a pass).
  const rows = Array.from({ length: 60 }, (_, i) => quote(`W${String(i).padStart(2, "0")}`, 2 + i / 100, (60 - i) * 1e5));
  const asked: string[] = [];
  const note = await collectSecFigures(sql, {
    now: NOW,
    budgetMs: 30_000,
    deps: { contact: true, onLists: ["BOARD"], cheap: [], asked: [], universe: [], pauseMs: 0, wideDeps: deps(rows), read: async (s) => { asked.push(s); await keep(sql, `sec-fundamentals:${s}`, { at: NOW, ok: true, cik: "1", data: funds([20e6, 21e6, 22e6, 23e6, 25e6, 27e6, 29e6, 32e6]) }); return { paused: false, status: "ok" }; } },
  });
  assert.equal(asked.length, 40, "the backlog pace: 40 companies a pass");
  assert.deepEqual(asked.slice(0, 3), ["BOARD", "W00", "W01"], "the lists first, then the wide list most traded first");
  assert.match(note, /^sec figures read 40 with figures, 0 without; 21 due.*\(had 30 s, slowest read .*; wide list 2026-12-14: 60 joined, 0 left; wide list 60 under \$10 \(39 with SEC quarters, 0 cards complete, 21 not read yet\), 0 new this week, 0 now above \$10$/);
  const view = await loadWideView(sql);
  assert.equal(view?.rows.length, 60);
  assert.equal(view?.rows.filter((r) => r.st === "ok").length, 39);
  // With nothing due beyond an ordinary pass, the ordinary limits apply again (20 s), and the table is not rebuilt for nothing.
  const quiet = await collectSecFigures(sql, { now: NOW + 60_000, budgetMs: 30_000, deps: { contact: true, onLists: [], cheap: [], asked: [], universe: [], pauseMs: 0, wideDeps: deps(rows), read: async (s) => { await keep(sql, `sec-fundamentals:${s}`, { at: NOW + 60_000, ok: true, cik: "1", data: funds([20e6, 21e6, 22e6, 23e6, 25e6, 27e6, 29e6, 32e6]) }); return { paused: false, status: "ok" }; } } });
  assert.match(quiet, /^sec figures read 21 with figures, 0 without; 0 due.*\(had 20 s, /);
  assert.match(quiet, /wide list 60 under \$10 \(60 with SEC quarters, 0 cards complete, 0 not read yet\)/);
  // No SEC contact on this server: the list is still kept and its line is still in the note.
  const off = await collectSecFigures(sql, { now: NOW + 120_000, deps: { contact: false, wideDeps: deps(rows) } });
  assert.match(off, /^sec figures not run: no SEC contact .*; wide list 60 under \$10/);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from estimates`)[0].n, 0, "no forward estimate is written for the wide list");
});
