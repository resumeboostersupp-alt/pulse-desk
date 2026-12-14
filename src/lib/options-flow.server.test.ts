// The options-flow collector, its next-morning check, the forward-test rows, the grader and the loaders, against an
// in-memory Postgres (PGLite, every migration applied) and a fake Nasdaq that answers with the saved SOFI chain.
// No network.
//
//   node --experimental-strip-types --test src/lib/options-flow.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "./db.ts";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const flow = await import("./options-flow.server.ts");
const { BASE_KIND, DAY_PREFIX, EVENT_KIND, OWN_REFUSAL_KEY, QUALITY_KEY, SYM_PREFIX, TALLY_KEY, TODAY_KEY, collectOptionsFlow, gradeOptionsFlow, loadFlowView, loadStockFlow, focusList, FIXED_FOCUS } = flow;
type TodayCache = import("./options-flow.server.ts").TodayCache;

const ALL = JSON.parse(readFileSync(new URL("./__fixtures__/nasdaq-option-chain-SOFI-all-2026-12-06.json", import.meta.url), "utf8")) as { data: { table: { rows: Array<Record<string, unknown>> } } };
const NAMES = new Map([["SOFI", "SoFi Technologies"], ["AAA", "Aaa Corp"], ["BBB", "Bbb Corp"]]);
const json = (body: unknown, status = 200, type = "application/json") => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": type } });

/** The saved chain, with the Jan 8 2027 $13.50 call's open interest set to `oi` and, when `bump`, every other figure moved by one. */
function chainWith(oi: number | null, bump = false) {
  const c = structuredClone(ALL);
  for (const r of c.data.table.rows) {
    if (typeof r.drillDownURL === "string" && r.drillDownURL.endsWith("sofi--270108c00013500") && oi != null) r.c_Openinterest = String(oi);
    else if (bump && typeof r.c_Openinterest === "string" && /^\d/.test(r.c_Openinterest)) r.c_Openinterest = String(Number(r.c_Openinterest.replace(/,/g, "")) + 1);
  }
  return c;
}

type Calls = { urls: string[] };
const fetcher = (calls: Calls, answer: (url: string) => Response) => async (url: string) => {
  calls.urls.push(url);
  return answer(url);
};

async function kv<T>(sql: Sql, key: string): Promise<T | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return r ? ((typeof r.value === "string" ? JSON.parse(r.value) : r.value) as T) : null;
}
async function put(sql: Sql, key: string, value: unknown) {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
}

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql;
  await put(sql, "options-board", { day: "2026-12-07", unusual: [{ symbol: "SOFI", stock: true, multiple: 4.2 }], active: [] });
  const detail = { day: "2026-12-07", v: { SOFI: [129221, 63817], AAA: [10, 10], BBB: [5, 5], SPY: [1, 1] }, rows: 140000, adjustedRows: 0, fetchedAt: "2026-12-07T22:00:00Z" };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at) values ('options-day', 'occ', '2026-12-07', '2026-12-07T21:00:00Z', 4, ${JSON.stringify(detail)}::jsonb, now())`;
  return sql;
}

const deps = (calls: Calls, answer: (url: string) => Response) => ({ fetch: fetcher(calls, answer), pauseMs: 0, names: NAMES, alertSymbols: [], big: false as const });

test("focus list: OCC unusual stocks first, then the busiest, then the fixed list; symbols checked", () => {
  const f = focusList([], { day: "2026-12-07", unusual: [{ symbol: "ZZZ", multiple: 3 }, { symbol: "YYY", multiple: 9 }, { symbol: "FUND", stock: false, multiple: 20 }], active: [{ symbol: "XXX" }] }, ["bad sym", "qqq"]);
  assert.deepEqual(f.slice(0, 3), ["YYY", "ZZZ", "XXX"]);
  assert.ok(!f.includes("FUND") && !f.includes("BAD SYM"));
  assert.equal(f.filter((s) => s === "QQQ").length, 1);
  assert.equal(f.length, 3 + FIXED_FOCUS.length);
});

test("session read after the close, next-morning check, the test rows, then grading and the tally", async () => {
  const sql = await seeded();
  const calls: Calls = { urls: [] };
  // Monday 2026-12-07 after the close: the session read.
  const note = await collectOptionsFlow(sql, { now: new Date("2026-12-07T22:00:00Z"), deps: deps(calls, () => json(chainWith(null))) });
  assert.match(note, /^options flow read 15 chains, \d+ flagged(; options cards 15, .*)?$/);
  assert.equal(calls.urls.length, 15);
  assert.match(calls.urls[0], /\/api\/quote\/SOFI\/option-chain\?assetclass=stocks&limit=1000&offset=0&fromdate=all/);
  assert.ok(calls.urls.some((u) => /\/quote\/SPY\/option-chain\?assetclass=etf/.test(u)));
  const rec = (await kv<{ reads: Record<string, { flagged: Array<{ id: string; test: boolean; oi: number | null }> }> }>(sql, `${DAY_PREFIX}2026-12-07`))!;
  const top = rec.reads.SOFI.flagged.find((f) => f.id === "SOFI270108C00013500")!;
  assert.equal(top.test, true);
  assert.equal(top.oi, 902);
  const today = (await kv<TodayCache>(sql, TODAY_KEY))!;
  assert.equal(today.symbols.SOFI.day, "2026-12-07");
  assert.equal(today.symbols.SOFI.kind, "session");
  assert.equal(today.symbols.SOFI.occMultiple, 4.2);
  assert.equal(today.symbols.SOFI.callHeavyUnusual, false);
  assert.ok(today.symbols.SOFI.rows.some((r) => r.id === "SOFI270108C00013500" && r.name === "SoFi Technologies"));
  assert.ok((await kv(sql, `${SYM_PREFIX}SOFI`)) != null);
  assert.ok((await kv(sql, QUALITY_KEY)) != null);

  // A second pass in the same window reads nothing again.
  calls.urls = [];
  assert.equal(await collectOptionsFlow(sql, { now: new Date("2026-12-07T23:00:00Z"), deps: deps(calls, () => json(chainWith(null))) }), "options flow: every focus chain is up to date");
  assert.equal(calls.urls.length, 0);

  // Tuesday before 14:00 UTC: no confirmation yet, and outside the session-read window.
  calls.urls = [];
  assert.equal(await collectOptionsFlow(sql, { now: new Date("2026-12-08T12:00:00Z"), deps: deps(calls, () => json(chainWith(null))) }), "options flow waits for the next session");

  // Tuesday 15:00 UTC: open interest has moved overnight; the flagged call's rose by 8,098 against 12,141 traded.
  calls.urls = [];
  const n2 = await collectOptionsFlow(sql, { now: new Date("2026-12-08T15:00:00Z"), deps: deps(calls, () => json(chainWith(9000, true))) });
  assert.match(n2, /wrote 1 test rows/);
  const events = await sql<{ subject: string; slot: string; detail: { confirmed: boolean; contracts: Array<{ id: string; confirmation: string | null }> } }>`select subject, slot, detail from estimates where kind = ${EVENT_KIND}`;
  assert.equal(events.length, 1);
  assert.equal(events[0].subject, "SOFI");
  assert.equal(events[0].detail.confirmed, true);
  assert.equal(events[0].detail.contracts.find((c) => c.id === "SOFI270108C00013500")?.confirmation, "opened (confirmed next day)");
  const [base] = await sql<{ detail: { members: string[]; occDay: string } }>`select detail from estimates where kind = ${BASE_KIND} and slot = '2026-12-07'`;
  assert.deepEqual(base.detail.members, ["AAA", "BBB", "SOFI"]);
  const after = (await kv<TodayCache>(sql, TODAY_KEY))!;
  assert.equal(after.confirmed?.day, "2026-12-07");
  assert.ok(after.confirmed?.rows.some((r) => r.id === "SOFI270108C00013500" && r.confirmation === "opened (confirmed next day)" && r.oiAfter === 9000));
  assert.equal(after.symbols.SOFI.day, "2026-12-08");

  // Grading: Yahoo closes where SOFI gains 10% over the 20 sessions after the Dec 8 close and the base stays flat.
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    const syms = decodeURIComponent(/symbols=([^&]+)/.exec(url)?.[1] ?? "").split(",");
    const stamps: number[] = [];
    for (let d = Date.parse("2026-12-01T00:00:00Z"); d <= Date.parse("2027-01-30T00:00:00Z"); d += 86400_000) if (![0, 6].includes(new Date(d).getUTCDay())) stamps.push(d / 1000 + 20 * 3600);
    const result = syms.map((s) => ({ symbol: s, response: [{ timestamp: stamps, indicators: { quote: [{ close: stamps.map((_, i) => (s === "SOFI" ? 10 * (1 + 0.005 * i) : 10)) }] } }] }));
    return json({ spark: { result } });
  }) as typeof fetch;
  try {
    const g = await gradeOptionsFlow(sql, new Date("2027-01-20T12:00:00Z"));
    assert.match(g, /^options flow graded 2026-12-07: 1 stock-days against 3 base stocks$/);
  } finally {
    globalThis.fetch = realFetch;
  }
  const [graded] = await sql<{ outcome: { ret20: number; ret5: number } }>`select outcome from estimates where kind = ${EVENT_KIND}`;
  assert.ok(graded.outcome.ret20 > 0.05 && graded.outcome.ret5 > 0);
  const tally = (await kv<{ primary: { verdict: string; sessions: number }; events: number }>(sql, TALLY_KEY))!;
  assert.equal(tally.primary.verdict, "collecting");
  assert.equal(tally.events, 1);
  assert.equal(await gradeOptionsFlow(sql, new Date("2027-01-21T12:00:00Z")), "options flow grading: nothing due");

  const view = await loadFlowView(sql);
  assert.ok(view.today && view.tally && view.quality);
  assert.equal(view.refused, null);
});

test("a next-morning read before the overnight update counts nothing and waits 30 minutes", async () => {
  const sql = await seeded();
  const calls: Calls = { urls: [] };
  await collectOptionsFlow(sql, { now: new Date("2026-12-07T22:00:00Z"), deps: deps(calls, () => json(chainWith(null))) });
  calls.urls = [];
  await collectOptionsFlow(sql, { now: new Date("2026-12-08T14:05:00Z"), deps: deps(calls, () => json(chainWith(null))) });
  assert.equal((await sql`select 1 from estimates where kind = ${EVENT_KIND}`).length, 0);
  const rec = (await kv<{ confirms: Record<string, { updated: boolean; tries: number }> }>(sql, `${DAY_PREFIX}2026-12-07`))!;
  assert.deepEqual(rec.confirms.SOFI, { ...rec.confirms.SOFI, updated: false, tries: 1 });
  // Twenty minutes later SOFI is not asked again for its check (the table's intraday reads are fresh too).
  calls.urls = [];
  await collectOptionsFlow(sql, { now: new Date("2026-12-08T14:25:00Z"), deps: deps(calls, () => json(chainWith(null))) });
  assert.equal(calls.urls.length, 0);
});

test("a refusal stops this reader and every Nasdaq reader, and nothing is asked again", async () => {
  for (const answer of [() => json({}, 403), () => json("<html>challenge</html>", 200, "text/html"), () => json({}, 429)]) {
    const sql = await seeded();
    const calls: Calls = { urls: [] };
    const note = await collectOptionsFlow(sql, { now: new Date("2026-12-07T22:00:00Z"), deps: deps(calls, answer) });
    assert.match(note, /^options flow stopped: api\.nasdaq\.com refused/);
    assert.equal(calls.urls.length, 1);
    assert.ok((await kv<{ at: string }>(sql, OWN_REFUSAL_KEY))?.at);
    assert.ok((await kv<Record<string, unknown>>(sql, "cheap-growth-refusal"))?.["api.nasdaq.com"]);
    calls.urls = [];
    assert.match(await collectOptionsFlow(sql, { now: new Date("2026-12-07T23:00:00Z"), deps: deps(calls, () => json(chainWith(null))) }), /stopped/);
    const page = await loadStockFlow(sql, "AAPL", { fetch: fetcher(calls, () => json(chainWith(null))), now: new Date("2026-12-07T23:00:00Z") });
    assert.match(page.note ?? "", /Not read now/);
    assert.equal(calls.urls.length, 0);
  }
});

test("another Nasdaq reader's refusal pauses this one before it asks; a 5xx is only 'not answered'", async () => {
  const sql = await seeded();
  const calls: Calls = { urls: [] };
  await put(sql, "analyst-insider-refusal", { host: "api.nasdaq.com", status: 403, at: "2026-12-01T00:00:00Z" });
  assert.match(await collectOptionsFlow(sql, { now: new Date("2026-12-07T22:00:00Z"), deps: deps(calls, () => json(chainWith(null))) }), /^options flow paused/);
  assert.equal(calls.urls.length, 0);
  const sql2 = await seeded();
  const n = await collectOptionsFlow(sql2, { now: new Date("2026-12-07T22:00:00Z"), deps: deps(calls, () => json({}, 503)) });
  assert.equal(n, "options flow read 0 chains, 3 not answered, 12 wait for the next pass");
  assert.equal(await kv(sql2, OWN_REFUSAL_KEY), null);
});

test("the stock card: a stored summary is reused within the hour; otherwise one read, then not again for an hour", async () => {
  const sql = await seeded();
  const calls: Calls = { urls: [] };
  const now = new Date("2026-12-07T22:00:00Z");
  const first = await loadStockFlow(sql, "sofi", { fetch: fetcher(calls, () => json(chainWith(null))), now });
  assert.equal(calls.urls.length, 1);
  assert.equal(first.stored?.summary.symbol, "SOFI");
  assert.equal(first.stored?.kind, "page");
  const again = await loadStockFlow(sql, "SOFI", { fetch: fetcher(calls, () => json(chainWith(null))), now: new Date("2026-12-07T22:30:00Z") });
  assert.equal(calls.urls.length, 1);
  assert.equal(again.stored?.readAt, first.stored?.readAt);
  const none = await loadStockFlow(sql, "NOPE", { fetch: fetcher(calls, () => json({ data: null })), now });
  assert.equal(none.stored, null);
  assert.match(none.note ?? "", /no option chain/);
  assert.match((await loadStockFlow(sql, "not a symbol!")).note ?? "", /Not a stock symbol/);
});
