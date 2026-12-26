// The squeeze watch's collector step, forward record, grader and loaders against an in-memory Postgres (PGLite, every
// migration applied), seeded with the stored shapes other readers write, and a fake Yahoo spark feed. No network.
//
//   node --experimental-strip-types --test src/lib/squeeze.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const S = await import("./squeeze.server.ts");
const { SI_INDEX_KEY, siDateKey } = await import("./short-interest.ts");

const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value) values (${key}, ${JSON.stringify(value)}::jsonb) on conflict (key) do update set value = excluded.value`;
const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => ((await sql<{ value: T }>`select value from kv where key = ${key}`)[0]?.value ?? null);

const DAY = "2026-12-07";
const seen = Date.parse("2026-12-04T12:00:00Z") / 1000;

async function seed(sql: Sql): Promise<void> {
  // FINRA: AAA heavily shorted and rising, BBB light; 30 filler rows so ranks mean something; ZZZ unknown (999.99).
  const rows: Record<string, unknown> = { AAA: [3_000_000, 2_000_000, 300_000, 10, seen, ""], BBB: [100_000, 120_000, 200_000, 0.5, seen, ""], CCC: [900_000, 800_000, 300_000, 3, seen, ""], ZZZ: [5, 5, 0, 999.99, seen, ""] };
  for (let i = 0; i < 30; i++) rows[`F${i}`] = [100_000, 100_000, 100_000, 1 + i / 10, seen, ""];
  await put(sql, SI_INDEX_KEY, { dates: [{ date: "2026-11-28", firstSeen: "2026-12-04T12:00:00.000Z", lastRead: "2026-12-04T12:00:00.000Z", total: 34, nextOffset: 34, complete: true, kept: 34, backfilled: false }], probes: {} });
  await put(sql, siDateKey("2026-11-28"), rows);
  // The Explosive board for D: AAA charted with every chart part on; BBB charted, parts off; DDD not charted.
  const row = (s: string, sq: unknown, extra: Record<string, unknown> = {}) => ({ s, n: `${s} Corp`, sec: "Health Care", ind: "x", cap: 5e8, band: "under10", price: 5, chg: 0.02, gap: null, rvol: 1, rvolBasis: "50d", dollarVol: 5e6, fromHigh: null, ret20: null, ex1d: false, dtc: null, siDate: "2026-11-28", siChange: null, regSho: false, earnings: null, options: { label: "calls-heavy", pct: 0.9, share: 0.8, calls: 1, puts: 1, topFifth: true, day: DAY }, media: null, health: null, ingredients: [], parts: 0, tested: [], lined: false, charted: sq != null, ...(sq ? { sq } : {}), ...extra });
  await put(sql, "explosive-board", {
    registerId: "x", version: "board-v1", day: DAY, builtAt: "2026-12-07T22:00:00.000Z",
    rows: [
      row("AAA", { above20: true, rvol2in5: true, up5: true, vwap: [4, 3.5, 3] }),
      row("BBB", { above20: false, rvol2in5: false, up5: false, vwap: [null, null, null] }),
      row("DDD", null),
    ],
  });
  // The Under $10 context: CCC with a digest (30 closes ending high) and SEC shares; AAA also tracked there.
  const daily = Array.from({ length: 30 }, (_, i) => [`2026-11-${String(i + 1).padStart(2, "0")}`, i < 25 ? 2 : 2.5, null]);
  await put(sql, "cheap-context", {
    symbols: {
      CCC: { breakout: { at: 1, data: { day: DAY, close: 2.5, bars: 300, stage: null, flags: { rvol2: true }, fired: {}, setups: {}, rvol: 2.5, gap: null, ret1: 0.05, max21: null, daily } }, shares: { at: 1, data: { now: 9_000_000, nowAsOf: "2026-09-30", yearAgo: 6_000_000, yearAgoAsOf: "2025-09-30", growth: 0.5, shrankByHalf: false, cash: null, cashAsOf: null, burn: null, burnQuarter: null, runwayQuarters: null, noBurn: false } }, filings: { at: 1, data: { exchange: null, eightK90: 0, lastEightK: null, listingNotice: null, offerings: [], offerings365: 1, form4s91: 0 } } },
      AAA: { shares: { at: 1, data: { now: 15_000_000, nowAsOf: "2026-09-30", yearAgo: null, yearAgoAsOf: null, growth: null, shrankByHalf: false, cash: null, cashAsOf: null, burn: null, burnQuarter: null, runwayQuarters: null, noBurn: false } } },
    },
    finraDays: [{ day: DAY, v: { CCC: [400, 1000] } }],
    finra: null,
    // audit26: the context step has read every tracked chart after the session settled (the records wait for this).
    chartsFor: { session: DAY, due: 0, tracked: 2, at: 1 },
    ranAt: null,
    note: null,
  });
  // Catalysts: AAA reports in 3 sessions; BBB and CCC read with nothing ahead.
  await put(sql, "catalysts-next", { at: "2026-12-07T20:00:00.000Z", day: DAY, recs: { AAA: { e: ["2026-12-10", "a", 1] } }, read: ["AAA", "BBB", "CCC"], refused: false });
}

test("pure helpers: ranks, catalyst window, next event, digest chart, events", () => {
  const ranks = S.dtcRanks({ A: [1, 1, 1, 1, 0, ""], B: [1, 1, 1, 5, 0, ""], C: [1, 1, 1, 999.99, 0, ""] });
  assert.deepEqual([...ranks], [["A", 0], ["B", 1]]);
  assert.equal(S.catalystWithin10(DAY, { e: ["2026-12-10", "a", 1] }, true, null), true);
  assert.equal(S.catalystWithin10(DAY, { e: ["2026-12-30", "a", 1] }, true, null), false);
  assert.equal(S.catalystWithin10(DAY, undefined, false, null), null);
  assert.equal(S.catalystWithin10(DAY, undefined, false, { date: "2026-12-09", when: "ahead" }), true);
  assert.deepEqual(S.nextCompanyEvent(DAY, { e: ["2026-12-10", "a", 0], x: "2026-12-08" }), { date: "2026-12-08", what: "ex-dividend" });
  assert.equal(S.digestChart(null), null);
  assert.deepEqual(S.labelsAfterDay(["d0", ...Array.from({ length: 20 }, (_, i) => `d${i + 1}`)], [10, 11.5, ...Array.from({ length: 19 }, () => 10)], "d0"), [1, 0, 0, 0]);
  assert.equal(S.labelsAfterDay(["d0", "d1"], [1, 1], "d0"), null);
});

test("the step builds the view from the store, writes the record once, the alerts, and the loaders read it", async () => {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql;
  await seed(sql);
  const msg = await S.collectSqueezeWatch(sql, { now: new Date("2026-12-07T22:30:00Z") });
  assert.match(msg, /record for 2026-12-07 written \(3 scored, 2 on the watch\)/);
  const view = await kv<import("./squeeze.server.ts").SqueezeView>(sql, S.VIEW_KEY);
  assert.ok(view);
  const by = new Map(view!.rows.map((r) => [r.s, r]));
  const a = by.get("AAA")!;
  assert.deepEqual(a.lists, ["explosive", "under10"]);
  assert.equal(a.inputs.dtcRank, 1);
  assert.equal(a.inputs.catalyst, true);
  assert.equal(a.watch, true);
  assert.equal(a.score, 5);
  assert.equal(a.siPctOut, 0.2);
  assert.equal(a.inputs.optionsHot, true);
  assert.deepEqual(a.vwap, [4, 3.5, 3]);
  assert.equal(by.get("BBB")!.watch, false);
  assert.equal(by.has("DDD"), false, "a row with no chart read is not on the watch view");
  const c = by.get("CCC")!;
  assert.deepEqual(c.lists, ["under10"]);
  assert.equal(c.inputs.above20, true);
  assert.equal(c.inputs.rvol2, true);
  assert.equal(c.watch, true, "SI rising, above the 20-day, 2x volume and an upper DTC rank put it on the watch");
  assert.equal(c.shortVolShare?.share, 0.4);
  assert.equal(c.dilution?.offerings365, 1);
  const alerts = await kv<{ events: Array<{ kind: string; symbol: string }> }>(sql, S.ALERTS_KEY);
  assert.deepEqual(alerts!.events.map((e) => `${e.kind}:${e.symbol}`).sort(), ["momentum-confirmed:AAA", "momentum-confirmed:CCC", "squeeze-watch:AAA", "squeeze-watch:CCC"]);
  // A second run the same evening writes no second record.
  const again = await S.collectSqueezeWatch(sql, { now: new Date("2026-12-07T23:30:00Z") });
  assert.doesNotMatch(again, /record for/);
  const recs = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${S.DAY_KIND}`;
  assert.equal(recs[0].n, 1);
  // Outside the window (during the next session) nothing is written.
  await sql`delete from estimates where kind = ${S.DAY_KIND}`;
  await S.collectSqueezeWatch(sql, { now: new Date("2026-12-08T15:00:00Z") });
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${S.DAY_KIND}`)[0].n, 0);
  // Loaders.
  const load = await S.readSqueezeView(sql);
  assert.equal(load.view?.rows.length, 3);
  const one = await S.readSqueezeFor(sql, "aaa");
  assert.equal(one.row?.s, "AAA");
  const off = await S.readSqueezeFor(sql, "F3");
  assert.equal(off.row?.s, "F3", "a stock on no list still gets its FINRA reading");
  assert.equal(off.row?.score, null, "but no score without a chart");
  assert.equal((await S.readSqueezeFor(sql, "NOPE")).row, null);
});

test("the grader labels due records from the spark feed and fills the tally; a refusal stops it", async () => {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql;
  await seed(sql);
  await S.collectSqueezeWatch(sql, { now: new Date("2026-12-07T22:30:00Z") });
  const days: string[] = [];
  for (let d = Date.parse("2026-11-01T00:00:00Z"); d <= Date.parse("2027-01-20T00:00:00Z"); d += 86400_000) {
    const wd = new Date(d).getUTCDay();
    if (wd !== 0 && wd !== 6) days.push(new Date(d).toISOString().slice(0, 10));
  }
  const urls: string[] = [];
  const fake = async (url: string) => {
    urls.push(url);
    const syms = (new URL(url).searchParams.get("symbols") ?? "").split(",");
    return new Response(JSON.stringify({ spark: { result: syms.map((s) => ({ symbol: s, response: [{ timestamp: days.map((d) => Date.parse(`${d}T21:00:00Z`) / 1000), indicators: { quote: [{ close: days.map((d) => (s === "AAA" && d > DAY ? 6 : 5)) }] } }] })) } }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const early = await S.gradeSqueezeWatch(sql, { now: new Date("2026-12-20T22:00:00Z"), fetch: fake, pauseMs: 0 });
  assert.match(early, /graded 0/);
  assert.equal(urls.length, 0, "nothing due, nothing read");
  const msg = await S.gradeSqueezeWatch(sql, { now: new Date("2027-01-12T22:00:00Z"), fetch: fake, pauseMs: 0 });
  assert.match(msg, /graded 1/);
  const [row] = await sql<{ outcome: { labels: Record<string, number[]> } }>`select outcome from estimates where kind = ${S.DAY_KIND}`;
  assert.deepEqual(row.outcome.labels.AAA, [1, 0, 0, 0]);
  assert.deepEqual(row.outcome.labels.BBB, [0, 0, 0, 0]);
  const tally = await kv<{ verdict: string; graded: number }>(sql, S.TALLY_KEY);
  assert.equal(tally!.verdict, "COLLECTING");
  assert.equal(tally!.graded, 1);

  const sql2 = await migratedDb();
  await seed(sql2);
  await S.collectSqueezeWatch(sql2, { now: new Date("2026-12-07T22:30:00Z") });
  const refused = await S.gradeSqueezeWatch(sql2, { now: new Date("2027-01-12T22:00:00Z"), fetch: async () => new Response("", { status: 429 }), pauseMs: 0 });
  assert.match(refused, /grading stopped/);
  assert.ok(await kv(sql2, "explosive-board-yahoo-refusal"), "the shared Yahoo refusal record is written");
});
