// audit26 (register 2026-12-26-audit26-squeeze-under10-chart-for-session): the Under $10 chart a squeeze record reads.
// Against an in-memory Postgres (PGlite, every migration) with a fake Yahoo; no request leaves the test. Made-up stocks.
//   node --experimental-strip-types --test src/lib/audit26/audit26.test.ts   (run by scripts/audit26-suite.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "../db.ts";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const { breakoutDigest } = await import("../cheap-breakout.ts");
const { chartDue, recordsReady, settledAt } = await import("./chart-due.ts");
const { collectCheapContext, CONTEXT_KEY } = await import("../cheap-context.server.ts");
const S = await import("../squeeze.server.ts");
const { SI_INDEX_KEY, siDateKey } = await import("../short-interest.ts");

const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value) values (${key}, ${JSON.stringify(value)}::jsonb) on conflict (key) do update set value = excluded.value`;
const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => ((await sql<{ value: T }>`select value from kv where key = ${key}`)[0]?.value ?? null);

/** Weekday sessions up to and including `last` (no holiday inside the span used here). */
function weekdays(last: string, n: number): string[] {
  const out: string[] = [];
  for (let d = Date.parse(`${last}T00:00:00Z`); out.length < n; d -= 86400_000) {
    const w = new Date(d).getUTCDay();
    if (w !== 0 && w !== 6) out.unshift(new Date(d).toISOString().slice(0, 10));
  }
  return out;
}

/** Yahoo's daily chart shape: one bar per day stamped at the 09:30 New York open (14:30Z in winter). */
function chartJson(days: readonly string[], closes: readonly number[]) {
  return {
    chart: {
      result: [
        {
          meta: { currency: "USD", exchangeName: "NCM", fullExchangeName: "NasdaqCM", instrumentType: "EQUITY" },
          timestamp: days.map((d) => Date.parse(`${d}T14:30:00Z`) / 1000),
          indicators: { quote: [{ open: closes.map((c) => c), high: closes.map((c) => c), low: closes.map((c) => c), close: [...closes], volume: closes.map(() => 1_000_000) }] },
        },
      ],
      error: null,
    },
  };
}

const D = "2026-12-22"; // a Tuesday: the close is 21:00Z, settled at 21:20Z
const DAYS = weekdays(D, 300);

test("a chart read while a session trades ends at the session before; read after the settle it ends at that session", () => {
  const closes = DAYS.map((_, i) => (i === DAYS.length - 1 ? 2.9 : 2));
  const during = breakoutDigest(chartJson(DAYS, closes), "2026-12-21")!;
  assert.equal(during.day, "2026-12-21", "the unfinished bar of the 22nd is not the newest");
  assert.equal(during.close, 2);
  assert.equal(during.daily.at(-1)?.[0], "2026-12-21");
  const after = breakoutDigest(chartJson(DAYS, closes), D)!;
  assert.equal(after.day, D);
  assert.equal(after.close, 2.9);
  // Without a cut the digest reads as before (the page's own reads of a stored answer).
  assert.equal(breakoutDigest(chartJson(DAYS, closes))!.day, D);
});

test("chartDue and recordsReady: once per settled session; the records wait for 0 charts due, at most 6 hours after the close", () => {
  const settled = settledAt(D)!;
  assert.equal(new Date(settled).toISOString(), "2026-12-22T21:20:00.000Z");
  assert.equal(new Date(settledAt("2026-12-24")!).toISOString(), "2026-12-24T18:20:00.000Z", "the half day settles 20 minutes after its 13:00 close");
  assert.equal(chartDue(undefined, D), true);
  assert.equal(chartDue({ at: settled - 1 }, D), true);
  assert.equal(chartDue({ at: settled }, D), false);
  assert.equal(chartDue({ at: null }, D), true);
  const close = Date.parse("2026-12-22T21:00:00Z");
  assert.deepEqual(recordsReady({ session: D, due: 0, tracked: 30, at: 0 }, D, close + 3600_000), { ready: true, due: 0, why: "every tracked Under $10 chart was read after the session settled" });
  assert.equal(recordsReady({ session: D, due: 6, tracked: 30, at: 0 }, D, close + 3600_000).ready, false);
  assert.match(recordsReady({ session: D, due: 6, tracked: 30, at: 0 }, D, close + 3600_000).why, /^6 Under \$10 charts still to read after the close$/);
  assert.deepEqual(recordsReady({ session: D, due: 6, tracked: 30, at: 0 }, D, close + 6 * 3600_000), { ready: true, due: 6, why: "6 hours after the close" });
  assert.equal(recordsReady({ session: "2026-12-21", due: 0, tracked: 30, at: 0 }, D, close + 3600_000).ready, false, "a report for the session before does not count");
  assert.equal(recordsReady(null, D, close + 3600_000).ready, false);
  assert.equal(recordsReady({ session: "2026-12-23", due: 9, tracked: 30, at: 0 }, D, close + 3600_000).ready, true);
});

async function seedTracked(sql: Sql, n: number): Promise<string[]> {
  const syms = Array.from({ length: n }, (_, i) => `T${String(i).padStart(2, "0")}`);
  const ins = (kind: string, subject: string, detail: unknown) =>
    sql`insert into estimates (kind, subject, slot, due_at, detail) values (${kind}, ${subject}, ${D}, now(), ${JSON.stringify(detail)}::jsonb)`;
  await ins("cheap-base", "group", { day: D, members: syms.map((s) => [s, 2]), counted: { A: [], B: [] } });
  for (const [i, s] of syms.entries()) await ins("cheap-a", s, { close: 2, rank: i + 1, name: `${s} Inc`, ret20: 0.1, volumeMultiple: 2 });
  return syms;
}

test("the context step: a chart read during the session is read again after it settles, once; at most 24 a run; the queue is reported", async () => {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql;
  await seedTracked(sql, 30);
  const asked: string[] = [];
  let last = 2.9;
  const fetch = (async (input: string | URL) => {
    const url = String(input);
    asked.push(url);
    if (url.includes("finance.yahoo.com")) return new Response(JSON.stringify(chartJson(DAYS, DAYS.map((_, i) => (i === DAYS.length - 1 ? last : 2)))), { status: 200, headers: { "content-type": "application/json" } });
    return new Response("not posted", { status: 404 });
  }) as typeof globalThis.fetch;
  const run = (iso: string) => {
    const t = Date.parse(iso);
    return collectCheapContext(sql as never, t + 25_000, t, { sql: sql as never, fetch, clock: () => t, pace: async () => undefined });
  };
  const yahoo = () => asked.filter((u) => u.includes("finance.yahoo.com")).length;
  type Ctx = { symbols: Record<string, { chart?: { at: number }; breakout?: { at: number; data: { day: string; close: number } | null } }>; chartsFor?: { session: string; due: number; tracked: number } };

  // 16:00Z on D, the session trading: 24 charts read (the cap), each ending at the 21st.
  await run("2026-12-22T16:00:00Z");
  assert.equal(yahoo(), 24);
  let ctx = (await kv<Ctx>(sql, CONTEXT_KEY))!;
  assert.equal(ctx.symbols.T00.breakout?.data?.day, "2026-12-21", "no unfinished bar");
  assert.deepEqual(ctx.chartsFor && [ctx.chartsFor.session, ctx.chartsFor.due, ctx.chartsFor.tracked], ["2026-12-21", 6, 30]);
  await run("2026-12-22T16:30:00Z");
  assert.equal(yahoo(), 30, "the other 6, nothing read twice before the settle");
  ctx = (await kv<Ctx>(sql, CONTEXT_KEY))!;
  assert.equal(ctx.chartsFor?.due, 0);

  // 21:30Z, after D settled at 21:20Z: every chart is due again, 24 this run, the rest next run.
  last = 3.1;
  await run("2026-12-22T21:30:00Z");
  assert.equal(yahoo(), 54);
  ctx = (await kv<Ctx>(sql, CONTEXT_KEY))!;
  assert.deepEqual([ctx.symbols.T00.breakout?.data?.day, ctx.symbols.T00.breakout?.data?.close], [D, 3.1]);
  assert.deepEqual(ctx.chartsFor && [ctx.chartsFor.session, ctx.chartsFor.due], [D, 6]);
  await run("2026-12-22T22:00:00Z");
  assert.equal(yahoo(), 60);
  assert.equal((await kv<Ctx>(sql, CONTEXT_KEY))!.chartsFor?.due, 0);

  // The next morning and again during the next session: nothing more until that session settles.
  await run("2026-12-23T09:00:00Z");
  await run("2026-12-23T18:00:00Z");
  assert.equal(yahoo(), 60, "one read per chart per session");
});

// ------------------------------------------------------------------ the squeeze records wait for the charts

const seen = Date.parse("2026-12-18T12:00:00Z") / 1000;
async function seedSqueeze(sql: Sql, chartsFor: unknown): Promise<void> {
  const rows: Record<string, unknown> = { CCC: [900_000, 800_000, 300_000, 3, seen, ""] };
  for (let i = 0; i < 30; i++) rows[`F${i}`] = [100_000, 100_000, 100_000, 1 + i / 10, seen, ""];
  await put(sql, SI_INDEX_KEY, { dates: [{ date: "2026-12-15", firstSeen: "2026-12-18T12:00:00.000Z", lastRead: "2026-12-18T12:00:00.000Z", total: 31, nextOffset: 31, complete: true, kept: 31, backfilled: false }], probes: {} });
  await put(sql, siDateKey("2026-12-15"), rows);
  await put(sql, "explosive-board", { registerId: "x", version: "board-v1", day: D, builtAt: "2026-12-22T21:40:00.000Z", rows: [] });
  const daily = Array.from({ length: 30 }, (_, i) => [DAYS[DAYS.length - 30 + i], i < 25 ? 2 : 2.5, null]);
  await put(sql, "cheap-context", {
    symbols: { CCC: { breakout: { at: Date.parse("2026-12-22T21:30:00Z"), data: { day: D, close: 2.5, bars: 300, stage: null, flags: { rvol2: true }, fired: {}, setups: {}, rvol: 2.5, gap: null, ret1: 0.05, max21: null, daily } } } },
    finra: null,
    ...(chartsFor ? { chartsFor } : {}),
    ranAt: null,
    note: null,
  });
  await put(sql, "catalysts-next", { at: "2026-12-22T20:00:00.000Z", day: D, recs: { CCC: { e: ["2026-12-26", "a", 1] } }, read: ["CCC"], refused: false });
}

const records = async (sql: Sql) => sql<{ detail: { scored: unknown[]; under10Due?: number | null } }>`select detail from estimates where kind = ${S.DAY_KIND} and slot = ${D}`;

test("a session's squeeze records wait while Under $10 charts are still due after the close, and are written at 0 or 6 hours after the close", async () => {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql;
  await seedSqueeze(sql, { session: D, due: 5, tracked: 30, at: Date.parse("2026-12-22T22:00:00Z") });
  const early = await S.collectSqueezeWatch(sql, { now: new Date("2026-12-22T22:30:00Z") });
  assert.match(early, /records for 2026-12-22 wait: 5 Under \$10 charts still to read after the close/);
  assert.equal((await records(sql)).length, 0, "no record while 5 tracked charts are a session behind");
  const late = await S.collectSqueezeWatch(sql, { now: new Date("2026-12-23T03:00:00Z") });
  assert.match(late, /record for 2026-12-22 written \(1 scored/);
  const [r] = await records(sql);
  assert.equal(r.detail.under10Due, 5, "the record says how many charts were still due when it was written");

  const sql2 = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql2;
  await seedSqueeze(sql2, { session: D, due: 0, tracked: 30, at: Date.parse("2026-12-22T23:10:00Z") });
  assert.match(await S.collectSqueezeWatch(sql2, { now: new Date("2026-12-22T23:30:00Z") }), /record for 2026-12-22 written \(1 scored/);
  assert.equal((await records(sql2))[0].detail.under10Due, 0);

  // A context value from before this rule (no report yet) waits too, until the step reports or 6 hours pass.
  const sql3 = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql3;
  await seedSqueeze(sql3, null);
  assert.match(await S.collectSqueezeWatch(sql3, { now: new Date("2026-12-22T23:30:00Z") }), /wait: the context step has not run since the session settled/);
  assert.equal((await records(sql3)).length, 0);
});

test("the session-counted record is written only in the run that wrote squeeze-v1's record (exactly its stocks)", async () => {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql;
  await seedSqueeze(sql, { session: D, due: 0, tracked: 30, at: 0 });
  // squeeze-v1's record of D already stored by an earlier build, with no session-counted record beside it.
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${S.DAY_KIND}, 'day', ${D}, now(), 0, ${JSON.stringify({ day: D, scored: [], notScored: {} })}::jsonb)`;
  await S.collectSqueezeWatch(sql, { now: new Date("2026-12-22T23:30:00Z") });
  const n = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = 'squeeze-sessions-day'`;
  assert.equal(n[0].n, 0, "not rebuilt from a later view beside a record it does not match");
});

// ------------------------------------------------------------------ the read-only sizing route

test("step=records: rows left out a session behind, charts due at the write, scored prices against the stored close, H2/H5 rows with no daily bar", async () => {
  const { recordLines, forwardLines } = await import("./records.ts");
  const lines = recordLines(
    [{ slot: "2026-12-24", madeAt: "2026-12-24T20:39:10Z", detail: { scored: [["AAA", 2, 0, 8.585], ["BBB", 2, 0, 4.72], ["CCC", 1, 0, 3]], notScored: { "chart not for this session": 6, "a part was not read": 1 } } }],
    [{ symbol: "AAA", day: "2026-12-24", close: 8.51 }, { symbol: "BBB", day: "2026-12-24", close: 4.72 }],
  );
  assert.deepEqual(lines[0], { day: "2026-12-24", madeAt: "2026-12-24T20:39:10Z", scored: 3, chartNotForSession: 6, leftOutShare: 0.6, under10Due: null, priced: { compared: 2, same: 1, differ: 1, examples: [["AAA", 8.585, 8.51]] } });
  const fw = forwardLines([{ day: "2026-12-23", rows: [{ ex: null, gap: null, tier: null, cost: null, rvol5: 2 }, { ex: false, gap: 0.01, tier: "B", cost: 0.01, rvol5: 1 }] }]);
  assert.deepEqual(fw, [{ day: "2026-12-23", rows: 2, noDailyBar: 1, skipped: null }]);

  const sql = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('squeeze-watch-day', 'day', '2026-12-24', now(), 0, ${JSON.stringify({ day: "2026-12-24", scored: [["AAA", 2, 0, 8.585], ["BBB", 2, 0, 4.72]], notScored: { "chart not for this session": 2 }, under10Due: 0 })}::jsonb)`;
  // screen_days has many required columns; every one but the three read here is filled with a zero or false.
  const cols = await sql<{ c: string; t: string }>`select column_name as c, data_type as t from information_schema.columns where table_name = 'screen_days' and is_nullable = 'NO' and column_default is null`;
  const fill = (c: string, t: string) => (c === "symbol" ? "'AAA'" : c === "day" ? "'2026-12-24'" : c === "close" ? "8.51" : t === "boolean" ? "false" : /char|text/.test(t) ? "''" : "0");
  await sql.query(`insert into screen_days (${cols.map((x) => x.c).join(", ")}) values (${cols.map((x) => fill(x.c, x.t)).join(", ")})`);
  await put(sql, "cheap-context", { symbols: {}, finra: null, chartsFor: { session: "2026-12-24", due: 0, tracked: 2, at: 1 }, ranAt: null, note: null });
  await put(sql, "explosive-days", ["2026-12-23"]);
  await put(sql, "explosive-day:2026-12-23", { day: "2026-12-23", rows: [{ ex: null, gap: null, tier: null, cost: null, rvol5: 2 }] });
  const { readRecords } = await import("./records.server.ts");
  const r = (await readRecords(sql)) as { squeezeV1: Array<{ under10Due: number | null; priced: { compared: number; differ: number } }>; explosiveForward: Array<{ noDailyBar: number }>; chartsFor: { due: number } };
  assert.deepEqual([r.squeezeV1[0].under10Due, r.squeezeV1[0].priced.compared, r.squeezeV1[0].priced.differ], [0, 1, 1]);
  assert.equal(r.explosiveForward[0].noDailyBar, 1);
  assert.equal(r.chartsFor.due, 0);
  const { readFileSync } = await import("node:fs");
  const route = readFileSync(new URL("../../routes/api/collect.ts", import.meta.url), "utf8");
  const block = route.slice(route.indexOf('params.get("only") === "audit26"'), route.indexOf('params.get("only") === "occ-retry"'));
  assert.match(block, /tickWindowOpen\(new Date\(\)\)/);
  assert.match(block, /step === "records"/);
  assert.doesNotMatch(readFileSync(new URL("./records.server.ts", import.meta.url), "utf8"), /\b(insert|update|delete)\s+(into|from)?\s*\w/i, "only selects");
});
