// src3 (free sources round 3, G2): Kalshi's settled-market archive for the markets the grader can no longer reach, and
// old stored results checked against both exchanges (register 2026-12-25-src3-kalshi-archive-settle). The pure rules,
// then the run against an in-memory Postgres (PGLite) with every migration applied and a fake exchange. No network.
//   node --experimental-strip-types --test src/lib/src3/src3.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { emptyRead, readKalshiMarkets, readPolymarketMarkets } from "../bets-guard.ts";
import {
  ARCHIVE_KEY,
  archiveNote,
  archiveRows,
  compareStored,
  countVerdicts,
  dayOf,
  historicalMarketsUrl,
  KALSHI_PER_ASK,
  keptAfter,
  MAX_REQUESTS,
  parseCutoff,
  type ArchiveRun,
} from "./archive.ts";

const BASE = "https://api.elections.kalshi.com/trade-api/v2";

test("the cutoff: Kalshi's market_settled_ts as ISO (a string, or seconds or milliseconds); anything else is unread", () => {
  assert.equal(parseCutoff({ market_settled_ts: "2026-10-02T00:00:00Z", trades_created_ts: "2026-09-01T00:00:00Z" }), "2026-10-02T00:00:00.000Z");
  assert.equal(parseCutoff({ market_settled_ts: 1790899200 }), "2026-10-02T00:00:00.000Z");
  assert.equal(parseCutoff({ market_settled_ts: 1790899200000 }), "2026-10-02T00:00:00.000Z");
  assert.equal(parseCutoff({ market_settled_ts: "soon" }), null);
  assert.equal(parseCutoff({}), null);
  assert.equal(parseCutoff(null), null);
});

test("the archive request: /historical/markets with the tickers filter, at most the grader's 60 a request", () => {
  const ids = Array.from({ length: 70 }, (_, i) => `KX-${i}`);
  const url = historicalMarketsUrl(BASE, ids);
  assert.ok(url.startsWith(`${BASE}/historical/markets?limit=100&tickers=KX-0,KX-1,`));
  assert.equal(new URL(url).searchParams.get("tickers")!.split(",").length, KALSHI_PER_ASK);
  assert.equal(historicalMarketsUrl(BASE, ["A B"]), `${BASE}/historical/markets?limit=100&tickers=A%20B`);
});

test("stuck markets: only the archive's own yes, no or void writes, by the grader's rule; open, pending and not returned write nothing, and no ceiling void", () => {
  const ids = ["K-YES", "K-NO", "K-VOID", "K-OPEN", "K-PEND", "K-GONE"];
  const read = readKalshiMarkets(ids, [
    { ticker: "K-YES", result: "yes", status: "finalized" },
    { ticker: "K-NO", result: "no", status: "finalized" },
    { ticker: "K-VOID", result: "void", status: "finalized" },
    { ticker: "K-OPEN", result: "", status: "active" },
    { ticker: "K-PEND", result: "", status: "closed" },
    { ticker: "NOT-ASKED", result: "yes" },
  ]);
  assert.deepEqual(archiveRows(ids, read), [
    { venue: "kalshi", id: "K-YES", yes: true },
    { venue: "kalshi", id: "K-NO", yes: false },
    { venue: "kalshi", id: "K-VOID", yes: null, reason: "exchange-void" },
  ]);
  assert.deepEqual(countVerdicts(ids, "kalshi", read), { yes: 1, no: 1, void: 1, open: 1, pending: 1, "not returned": 1 });
});

test("old results: same, flipped, unsettled and not returned; a difference is listed with what was stored and what is said now", () => {
  const stored = [
    { venue: "kalshi", id: "A", yes: true },
    { venue: "kalshi", id: "B", yes: true },
    { venue: "kalshi", id: "C", yes: false },
    { venue: "kalshi", id: "D", yes: false },
  ];
  const read = readKalshiMarkets(["A", "B", "C", "D"], [
    { ticker: "A", result: "yes" },
    { ticker: "B", result: "no" },
    { ticker: "C", result: "voided" },
  ]);
  const c = compareStored(stored, read);
  assert.deepEqual({ ...c, examples: undefined }, { asked: 4, same: 1, flipped: 1, unsettled: 1, notReturned: 1, examples: undefined });
  assert.deepEqual(c.examples, [
    { key: "kalshi|B", stored: "yes", now: "no" },
    { key: "kalshi|C", stored: "no", now: "void" },
  ]);
  // Polymarket by the grader's own reading: paid one side in full, or still open.
  const p = compareStored(
    [
      { venue: "polymarket", id: "1", yes: false },
      { venue: "polymarket", id: "2", yes: true },
    ],
    readPolymarketMarkets(["1", "2"], [
      { id: 1, closed: true, outcomePrices: '["0","1"]', umaResolutionStatus: "resolved" },
      { id: "2", closed: false, outcomePrices: '["0.6","0.4"]' },
    ]),
  );
  assert.deepEqual([p.same, p.flipped, p.unsettled, p.notReturned], [1, 0, 1, 0]);
});

function run(over: Partial<ArchiveRun> = {}): ArchiveRun {
  return {
    day: "2026-12-26",
    at: "2026-12-26T02:05:00.000Z",
    dry: false,
    requests: 4,
    refused: [],
    cutoff: "2026-10-02T00:00:00.000Z",
    stuck: { total: 3, asked: 3, said: { yes: 1, no: 1, void: 0, open: 0, pending: 0, "not returned": 1 }, settled: 2, voided: 0, written: 2, sample: [] },
    cross: { kalshi: { asked: 10, same: 10, flipped: 0, unsettled: 0, notReturned: 0, examples: [] }, polymarket: { asked: 5, same: 4, flipped: 1, unsettled: 0, notReturned: 0, examples: [] }, kalshiArchive: 6, kalshiLive: 4 },
    ...over,
  };
}

test("the kept row adds each run to the totals and keeps the archived ids, newest first; the note says every count", () => {
  const one = keptAfter(null, run(), ["K1", "K2"]);
  const two = keptAfter(one, run({ day: "2026-12-27", at: "2026-12-27T02:05:00.000Z" }), ["K3"]);
  assert.equal(two.runs, 2);
  assert.equal(two.since, "2026-12-26T02:05:00.000Z");
  assert.deepEqual(two.totals, { settled: 4, voided: 0, flipped: 2, unsettled: 0, checked: 30 });
  assert.deepEqual(two.settledIds, ["K3", "K1", "K2"]);
  assert.equal(
    archiveNote(run()),
    "Kalshi archive cutoff 2026-10-02; stuck 3 (asked 3: settled 2, void 0, not in the archive 1; written 2); old results checked: Kalshi 10 (same 10, flipped 0, unsettled 0, not returned 0), Polymarket 5 (same 4, flipped 1, unsettled 0, not returned 0); 4 requests",
  );
  assert.match(archiveNote(run({ dry: true, cutoff: null, refused: ["kalshi /historical/cutoff 429"] })), /cutoff unread; .*dry, nothing written.*refused: kalshi \/historical\/cutoff 429 \(stopped\)$/);
  assert.equal(dayOf(Date.UTC(2026, 11, 31, 23, 59)), "2026-12-31");
});

// ---------------------------------------------------------------- the run, on a migrated database and a fake exchange

async function db() {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const guard = await import("../bets-guard.ts");
  guard.forgetTurns();
  guard.forgetRefusals();
  const server = await import("./archive.server.ts");
  return { sql, server };
}

async function seed(sql: Awaited<ReturnType<typeof db>>["sql"]) {
  const check = (id: string, asks: number) => sql.query(`insert into bet_grade_checks (venue, id, asked_at, verdict, asks) values ('kalshi', $1, now() - interval '1 hour', 'missing', $2)`, [id, asks]);
  await check("K-STUCK", 5);
  await check("K-CEIL", 3);
  await check("K-ONCE", 1);
  await check("K-HAS", 4);
  await check("K-GONE", 6);
  await sql.query(`insert into bet_grade_checks (venue, id, asked_at, verdict, asks) values ('kalshi', 'K-STALE', now() - interval '9 days', 'missing', 9)`);
  await sql.query(`insert into bet_results (venue, id, yes, reason, checked_at) values ('kalshi', 'K-CEIL', null, 'ceiling', now() - interval '2 days')`);
  await sql.query(`insert into bet_results (venue, id, yes, checked_at) values ('kalshi', 'K-HAS', true, now() - interval '2 days')`);
  await sql.query(`insert into bet_results (venue, id, yes, checked_at) values ('kalshi', 'R-OLD', true, now() - interval '40 days'), ('kalshi', 'R-LIVE', false, now() - interval '35 days'), ('kalshi', 'R-NEW', true, now() - interval '5 days'), ('polymarket', '77', false, now() - interval '45 days')`);
}

function fakeExchange(asked: string[], opts: { cutoffStatus?: number } = {}) {
  const kalshiArchive: Record<string, Record<string, unknown>> = { "K-STUCK": { result: "yes", status: "finalized" }, "K-CEIL": { result: "no", status: "finalized" }, "R-OLD": { result: "no", status: "finalized" } };
  const kalshiLive: Record<string, Record<string, unknown>> = { "R-LIVE": { result: "no", status: "finalized" } };
  return (async (input: string | URL) => {
    const url = decodeURIComponent(String(input));
    asked.push(url);
    const u = new URL(url);
    const tickers = (u.searchParams.get("tickers") ?? "").split(",");
    if (u.hostname === "api.elections.kalshi.com") {
      if (u.pathname.endsWith("/historical/cutoff")) return opts.cutoffStatus ? new Response("slow down", { status: opts.cutoffStatus }) : Response.json({ market_settled_ts: "2026-10-02T00:00:00Z", trades_created_ts: "2026-10-02T00:00:00Z", orders_updated_ts: "2026-10-02T00:00:00Z" });
      const from = u.pathname.endsWith("/historical/markets") ? kalshiArchive : kalshiLive;
      return Response.json({ cursor: "", markets: tickers.filter((t) => from[t]).map((ticker) => ({ ticker, ...from[ticker] })) });
    }
    if (u.hostname === "gamma-api.polymarket.com") return Response.json(u.searchParams.getAll("id").includes("77") ? [{ id: "77", closed: true, outcomePrices: '["0","1"]', umaResolutionStatus: "resolved" }] : []);
    throw new Error(`no network in this test (${url})`);
  }) as typeof fetch;
}

async function withFetch<T>(f: typeof fetch, body: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  globalThis.fetch = f;
  try {
    return await body();
  } finally {
    globalThis.fetch = real;
  }
}

test("the dry probe asks the cutoff, the archive for the stuck markets and the old results, the live list for the rest and Polymarket once, and writes nothing", async () => {
  const { sql, server } = await db();
  await seed(sql);
  const asked: string[] = [];
  const out = await withFetch(fakeExchange(asked), () => server.runArchiveCheck(sql, { dry: true }));
  assert.equal(out.ran, true, out.note);
  assert.equal(out.ok, true);
  const r = out.run!;
  assert.equal(r.cutoff, "2026-10-02T00:00:00.000Z");
  // Stuck: left out at least twice, asked in the last 3 days, no result or a ceiling void. Not K-ONCE, K-HAS or K-STALE.
  assert.equal(r.stuck.total, 3);
  assert.deepEqual(r.stuck.said, { yes: 1, no: 1, void: 0, open: 0, pending: 0, "not returned": 1 });
  assert.deepEqual([r.stuck.settled, r.stuck.written], [2, 0]);
  assert.deepEqual(r.stuck.sample.map((s) => [s.id, s.said]), [["K-GONE", "not returned"], ["K-STUCK", "yes"], ["K-CEIL", "no"]]);
  // Old results: R-OLD in the archive (flipped), R-LIVE in the live list (same); R-NEW is audit23's age, not asked.
  assert.deepEqual([r.cross.kalshi.asked, r.cross.kalshi.same, r.cross.kalshi.flipped, r.cross.kalshiArchive, r.cross.kalshiLive], [2, 1, 1, 1, 1]);
  assert.deepEqual(r.cross.kalshi.examples, [{ key: "kalshi|R-OLD", stored: "yes", now: "no" }]);
  assert.deepEqual([r.cross.polymarket.asked, r.cross.polymarket.same], [1, 1]);
  assert.equal(r.requests, 5);
  assert.ok(r.requests <= MAX_REQUESTS);
  assert.equal(asked.length, 5);
  assert.ok(asked[0].endsWith("/historical/cutoff"));
  assert.ok(!asked.some((u) => /R-NEW|K-ONCE|K-HAS|K-STALE/.test(u)));
  assert.ok(asked.some((u) => u.includes("gamma-api.polymarket.com/markets?closed=any") && u.includes("id=77")));
  // Nothing written: no new result, the ceiling void and the flipped result as they were, no kept row.
  const res = await sql<{ id: string; yes: boolean | null; reason: string | null }>`select id, yes, reason from bet_results where venue = 'kalshi' order by id`;
  assert.deepEqual(res.map((x) => [x.id, x.yes, x.reason]), [["K-CEIL", null, "ceiling"], ["K-HAS", true, null], ["R-LIVE", false, null], ["R-NEW", true, null], ["R-OLD", true, null]]);
  assert.equal((await sql`select 1 from kv where key = ${ARCHIVE_KEY}`).length, 0);
});

test("switched on, once a day: the stuck markets the archive settles are written by the grader's rule, the ceiling void replaced, a flipped old result never changed", async () => {
  const { sql, server } = await db();
  await seed(sql);
  const asked: string[] = [];
  const off = await withFetch(fakeExchange(asked), () => server.runArchiveCheck(sql, { dry: false }));
  assert.equal(off.ran, false);
  assert.match(off.note, /off/);
  assert.equal(asked.length, 0);
  await server.archiveSwitch(sql, true);
  const on = await withFetch(fakeExchange(asked), () => server.runArchiveCheck(sql, { dry: false }));
  assert.equal(on.ran, true, on.note);
  assert.equal(on.run!.stuck.written, 2);
  const res = await sql<{ id: string; yes: boolean | null; reason: string | null }>`select id, yes, reason from bet_results where venue = 'kalshi' order by id`;
  assert.deepEqual(res.map((x) => [x.id, x.yes, x.reason]), [["K-CEIL", false, null], ["K-HAS", true, null], ["K-STUCK", true, null], ["R-LIVE", false, null], ["R-NEW", true, null], ["R-OLD", true, null]]);
  const kept = await server.readArchiveKept(sql);
  assert.equal(kept.on, true);
  assert.equal(kept.kept!.runs, 1);
  assert.deepEqual(kept.kept!.settledIds.sort(), ["K-CEIL", "K-STUCK"]);
  assert.equal(kept.kept!.totals.flipped, 1);
  // The same day again asks nothing.
  const n = asked.length;
  const again = await withFetch(fakeExchange(asked), () => server.runArchiveCheck(sql, { dry: false }));
  assert.equal(again.ran, false);
  assert.match(again.note, /already ran today/);
  assert.equal(asked.length, n);
  // Off again: nothing asked.
  await server.archiveSwitch(sql, false);
  assert.equal((await server.readArchiveKept(sql)).on, false);
});

test("a refusal of the cutoff stops every Kalshi request at once and is written down for the other readers; Polymarket is its own exchange", async () => {
  const { sql, server } = await db();
  await seed(sql);
  const asked: string[] = [];
  const out = await withFetch(fakeExchange(asked, { cutoffStatus: 429 }), () => server.runArchiveCheck(sql, { dry: true }));
  assert.equal(out.ok, false);
  assert.deepEqual(out.run!.refused, ["kalshi /historical/cutoff 429"]);
  assert.equal(asked.filter((u) => u.includes("kalshi.com")).length, 1);
  assert.equal(asked.filter((u) => u.includes("polymarket.com")).length, 1);
  const [row] = await sql<{ value: Record<string, unknown> }>`select value from kv where key = 'exchange-refusals'`;
  assert.ok(Object.keys(row.value).some((k) => k.startsWith("api.elections.kalshi.com")));
});

test("never while the collector is grading or another grading call holds the lease", async () => {
  const { sql, server } = await db();
  await seed(sql);
  const asked: string[] = [];
  await sql.query(`insert into kv (key, value, at) values ('grade-run', '"collector"'::jsonb, now())`);
  const busy = await withFetch(fakeExchange(asked), () => server.runArchiveCheck(sql, { dry: true }));
  assert.equal(busy.ran, false);
  assert.match(busy.note, /collector is grading/);
  assert.equal(asked.length, 0);
});

test("wiring: the route's modes, the workflow's once-a-window call (a warning, never a red run), the register entry", () => {
  const route = readFileSync(new URL("../../routes/api/bets14.ts", import.meta.url), "utf8");
  for (const m of ["src3-archive", "src3-on", "src3-off"]) assert.ok(route.includes(`"${m}"`), m);
  assert.match(route, /runArchiveCheck\(sql, \{ dry: url\.searchParams\.get\("dry"\) === "1" \}\)/);
  const wf = readFileSync(new URL("../../../.github/workflows/bets-grade.yml", import.meta.url), "utf8");
  assert.match(wf, /api\/bets14\?mode=src3-archive"/);
  assert.match(wf, /::warning::src3 archive/);
  assert.ok(!/::error::src3/.test(wf));
  const reg = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string; expected?: string }> };
  const entry = reg.entries.find((t) => t.id === "2026-12-25-src3-kalshi-archive-settle");
  assert.ok(entry && entry.expected && entry.expected.length > 40);
});
