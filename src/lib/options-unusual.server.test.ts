// Options round 2, the server side: what the options flow reader is asked to read next (hot snapshots, the coverage
// rotation), what each chain read stores (card, prints, day aggregate, coverage, the after-close card row), the
// cluster list, the grader (a fake Yahoo spark answer) and the loaders. In-memory Postgres (PGLite), the saved SOFI
// chain, no network.
//
//   node --experimental-strip-types --test src/lib/options-unusual.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "./db.ts";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";
import { parseNasdaqChain, type NasdaqChain } from "./options-flow.ts";

aliasImports({ "@/lib/db": DB_STUB });
const srv = await import("./options-unusual.server.ts");
const { CARD_DAY_KIND, CARD_PREFIX, CLUSTER_DAY_KIND, COVERAGE_KEY, ROTATION_DAILY_MAX, TALLY_KEY, UDAY_PREFIX, extraTasks, gradeOptionsCards, loadStockCard, loadUnusualView, outcomeOf, planExtra, rollOver, takeChains, writeClusterDay } = srv;
type CardStore = import("./options-unusual.server.ts").CardStore;
type DayAgg = import("./options-unusual.server.ts").DayAgg;
type Coverage = import("./options-unusual.server.ts").Coverage;

const ALL = JSON.parse(readFileSync(new URL("./__fixtures__/nasdaq-option-chain-SOFI-all-2026-12-06.json", import.meta.url), "utf8"));
const SOFI = parseNasdaqChain(ALL, "SOFI")!;
/** The same chain with every volume scaled (a later snapshot of the day). */
const scaled = (ch: NasdaqChain, f: number): NasdaqChain => ({ ...ch, contracts: ch.contracts.map((c) => ({ ...c, volume: Math.round(c.volume * f) })) });

async function kv<T>(sql: Sql, key: string): Promise<T | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return r ? ((typeof r.value === "string" ? JSON.parse(r.value) : r.value) as T) : null;
}
async function put(sql: Sql, key: string, value: unknown) {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
}
async function fresh(): Promise<Sql> {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql;
  return sql;
}

test("plan: hot snapshots in market hours first (index funds lead), then the rotation, hot names first, then the longest unread", () => {
  const base = { nowMs: Date.parse("2026-12-08T16:00:00Z"), hot: ["NVDA", "SOFI"], universe: ["AAA", "BBB", "NVDA", "SOFI"], last: { AAA: "2026-12-01", BBB: "2026-11-20", NVDA: "2026-12-08" } as Record<string, string>, vDay: "2026-12-08", extraToday: 0, done: new Set<string>(["SOFI"]) };
  const open = planExtra({ ...base, open: true, snapAt: { SPY: Date.parse("2026-12-08T15:30:00Z") } });
  assert.deepEqual(open.filter((t) => t.kind === "snapshot").map((t) => t.symbol), ["QQQ", "IWM", "NVDA"]);
  assert.deepEqual(open.filter((t) => t.kind === "rotation").map((t) => t.symbol), ["BBB", "AAA"]);
  const closed = planExtra({ ...base, open: false, snapAt: {} });
  assert.ok(closed.every((t) => t.kind === "rotation"));
  assert.equal(planExtra({ ...base, open: false, snapAt: {}, extraToday: ROTATION_DAILY_MAX }).length, 0, "the daily cap stops the rotation");
});

test("extra tasks read the universe from OCC's newest stored day (names on the site's list only) and the hot lists", async () => {
  const sql = await fresh();
  const detail = { day: "2026-12-07", v: { SOFI: [1, 1], NOTLISTED: [1, 1], AAPL: [5, 5] } };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at) values ('options-day', 'occ', '2026-12-07', now(), 3, ${JSON.stringify(detail)}::jsonb, now())`;
  await put(sql, "explosive-board", { rows: [{ s: "AAPL" }] });
  const tasks = await extraTasks(sql, new Date("2026-12-08T03:00:00Z"), new Set());
  const cov = await kv<Coverage>(sql, COVERAGE_KEY);
  assert.ok(cov!.universe.includes("SOFI") && cov!.universe.includes("AAPL") && cov!.universe.includes("SPY"));
  assert.ok(!cov!.universe.includes("NOTLISTED"));
  assert.equal(tasks[0].symbol, "AAPL", "a hot name leads the rotation");
});

test("a day of reads: an intraday snapshot, a later one (prints are the difference), the after-close read writes the card row once", async () => {
  const sql = await fresh();
  const n1 = await takeChains(sql, [{ symbol: "SOFI", chain: scaled(SOFI, 0.5), kind: "snapshot" }], new Date("2026-12-08T17:00:00Z"));
  assert.match(n1, /^options cards 1/);
  let s = (await kv<CardStore>(sql, `${CARD_PREFIX}SOFI`))!;
  assert.equal(s.day, "2026-12-08");
  assert.equal(s.snaps.length, 1);
  assert.ok(s.rows.length > 0 && s.rows.every((r) => r.from === null));
  await takeChains(sql, [{ symbol: "SOFI", chain: SOFI, kind: "snapshot" }], new Date("2026-12-08T20:30:00Z"));
  s = (await kv<CardStore>(sql, `${CARD_PREFIX}SOFI`))!;
  assert.equal(s.snaps.length, 2);
  const second = s.rows.filter((r) => r.to === "2026-12-08T20:30:00.000Z");
  assert.ok(second.length > 0 && second.every((r) => r.from === "2026-12-08T17:00:00.000Z"));
  const big = second.find((r) => r.id === "SOFI270108C00013500")!;
  assert.equal(big.print, 12141 - Math.round(12141 * 0.5));
  assert.equal(big.lateDay, false, "the window began before 2 pm");
  const agg = (await kv<DayAgg>(sql, `${UDAY_PREFIX}2026-12-08`))!;
  assert.equal(agg.reads, 2);
  assert.equal(agg.symbols, 1);
  assert.equal((await sql`select 1 from estimates where kind = ${CARD_DAY_KIND}`).length, 0, "no card row during the session");
  // After the close: the card row for the session, once.
  await takeChains(sql, [{ symbol: "SOFI", chain: SOFI, kind: "rotation" }], new Date("2026-12-08T22:00:00Z"));
  await takeChains(sql, [{ symbol: "SOFI", chain: SOFI, kind: "rotation" }], new Date("2026-12-08T23:00:00Z"));
  const rows = await sql<{ slot: string; quoted: number; detail: { ucs: number; iv: number } }>`select slot, quoted, detail from estimates where kind = ${CARD_DAY_KIND} and subject = 'SOFI'`;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].slot, "2026-12-08");
  assert.equal(rows[0].detail.ucs, 1);
  const cov = (await kv<Coverage>(sql, COVERAGE_KEY))!;
  assert.deepEqual(cov.days.map((d) => [d.day, d.read, d.hot]), [["2026-12-08", 1, 2]]);
  assert.equal(cov.last.SOFI, "2026-12-08");
  // The next day rolls the store over: yesterday's rows and open interest become history.
  await takeChains(sql, [{ symbol: "SOFI", chain: SOFI, kind: "snapshot" }], new Date("2026-12-09T15:00:00Z"));
  s = (await kv<CardStore>(sql, `${CARD_PREFIX}SOFI`))!;
  assert.equal(s.day, "2026-12-09");
  assert.equal(s.prevDay, "2026-12-08");
  assert.ok(s.prevRows.length > 0);
  assert.equal(s.hist.length, 1);
  assert.ok(s.card.oiChange !== null, "open interest change against the stored day");
  const view = await loadStockCard(sql, "sofi");
  assert.ok(view.store && !("hist" in view.store) && !("snaps" in view.store));
});

test("roll-over is pure and keeps 20 days of history", () => {
  const store = { day: "d1", rows: [1], hist: Array.from({ length: 20 }, (_, i) => ({ day: `c${i}`, vol: {}, oi: {} })), today: { day: "d1", vol: {}, oi: {} }, card: { oiByStrike: [[1, 2, 3]], skew: { skew: 0.1 } } } as unknown as CardStore;
  const r = rollOver(store, "d2");
  assert.equal(r.hist.length, 20);
  assert.equal(r.hist[19].day, "d1");
  assert.equal(r.prevSkew, 0.1);
  assert.equal(rollOver(r, "d2"), r);
});

test("the cluster list is written once, after 22:30 UTC, and the loader serves the day with chips", async () => {
  const sql = await fresh();
  await takeChains(sql, [{ symbol: "SOFI", chain: SOFI, kind: "rotation" }], new Date("2026-12-08T21:30:00Z"));
  assert.equal(await writeClusterDay(sql, new Date("2026-12-08T22:00:00Z")), "");
  assert.match(await writeClusterDay(sql, new Date("2026-12-08T22:40:00Z")), /cluster list for 2026-12-08/);
  assert.equal(await writeClusterDay(sql, new Date("2026-12-08T23:40:00Z")), "");
  const [row] = await sql<{ detail: { top: Array<{ symbol: string; direction: string }> } }>`select detail from estimates where kind = ${CLUSTER_DAY_KIND}`;
  assert.deepEqual(row.detail.top.map((c) => c.symbol), ["SOFI"]);
  await put(sql, "squeeze-watch", { rows: [{ s: "SOFI" }] });
  const view = await loadUnusualView(sql, new Date("2026-12-08T23:00:00Z"));
  assert.equal(view.today?.day, "2026-12-08");
  assert.ok(view.chips.SOFI?.includes("Squeeze watch"));
  assert.ok(view.clusters.length > 0);
});

test("outcomes start from the close after the reading; the grader fills the tallies from a Yahoo answer", async () => {
  const days = Array.from({ length: 30 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
  const series = { days, closes: days.map((_, i) => 100 + i) };
  const o = outcomeOf(series, days[2])!;
  assert.equal(o.r1, 104 / 103 - 1);
  assert.equal(o.abs1, Math.abs(103 / 102 - 1));
  assert.ok(o.r20 != null && o.rv20 != null);
  assert.equal(outcomeOf(series, "2027-05-05"), null);

  const sql = await fresh();
  await takeChains(sql, [{ symbol: "SOFI", chain: SOFI, kind: "rotation" }], new Date("2026-12-08T22:40:00Z"));
  const stamps: number[] = [];
  const closes: number[] = [];
  let t = Date.parse("2026-09-01T20:00:00Z");
  while (t < Date.parse("2027-02-15T00:00:00Z")) {
    const d = new Date(t).getUTCDay();
    if (d !== 0 && d !== 6) {
      stamps.push(t / 1000);
      closes.push(10 + stamps.length * 0.01);
    }
    t += 86400_000;
  }
  const real = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    asked.push(String(url));
    const syms = decodeURIComponent(/symbols=([^&]+)/.exec(String(url))![1]).split(",");
    return new Response(JSON.stringify({ spark: { result: syms.map((s) => ({ symbol: s, response: [{ timestamp: stamps, indicators: { quote: [{ close: closes }] } }] })) } }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    assert.equal(await gradeOptionsCards(sql, { now: new Date("2026-12-20T12:00:00Z") }), "options cards grading: nothing due");
    const note = await gradeOptionsCards(sql, { now: new Date("2027-02-01T12:00:00Z") });
    assert.match(note, /options cards graded 2026-12-08: 1 stocks/);
    assert.match(note, /unusual clusters graded 2026-12-08: 1/);
    assert.ok(asked.every((u) => u.includes("range=6mo")));
  } finally {
    globalThis.fetch = real;
  }
  const tally = await kv<{ clusters: { verdict: string; events: number }; ivRank: { verdict: string } }>(sql, TALLY_KEY);
  assert.equal(tally?.clusters.verdict, "collecting");
  assert.equal(tally?.clusters.events, 1);
  assert.equal((await sql`select 1 from estimates where kind = ${CARD_DAY_KIND} and graded_at is null`).length, 0);
});

test("a next-morning read (after OCC's overnight update) updates the card but not the day's open-interest baseline", async () => {
  assert.equal(srv.isNextMorning("2026-12-09", 7 * 60, "2026-12-08"), true);
  assert.equal(srv.isNextMorning("2026-12-09", 60, "2026-12-08"), false);
  assert.equal(srv.isNextMorning("2026-12-08", 20 * 60, "2026-12-08"), false);
  const sql = await fresh();
  await takeChains(sql, [{ symbol: "SOFI", chain: SOFI, kind: "rotation" }], new Date("2026-12-08T22:00:00Z"));
  const evening = (await kv<CardStore>(sql, `${CARD_PREFIX}SOFI`))!;
  const bumped: NasdaqChain = { ...SOFI, contracts: SOFI.contracts.map((c) => ({ ...c, openInterest: c.openInterest == null ? null : c.openInterest + 7 })) };
  await takeChains(sql, [{ symbol: "SOFI", chain: bumped, kind: "confirm" }], new Date("2026-12-09T12:30:00Z"));
  const morning = (await kv<CardStore>(sql, `${CARD_PREFIX}SOFI`))!;
  assert.equal(morning.day, "2026-12-08");
  assert.deepEqual(morning.today.oi, evening.today.oi);
  assert.deepEqual(morning.dayOi, evening.card.oiByStrike);
  assert.notDeepEqual(morning.card.oiByStrike, evening.card.oiByStrike, "the card on screen shows the newest open interest");
  await takeChains(sql, [{ symbol: "SOFI", chain: bumped, kind: "snapshot" }], new Date("2026-12-09T15:00:00Z"));
  const next = (await kv<CardStore>(sql, `${CARD_PREFIX}SOFI`))!;
  assert.deepEqual(next.prevOi, evening.card.oiByStrike);
  assert.ok(next.card.oiChange!.length > 0 && next.card.oiChange!.every((o) => o.calls % 7 === 0 && o.puts % 7 === 0));
});
